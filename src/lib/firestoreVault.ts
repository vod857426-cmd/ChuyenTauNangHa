import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { generateSafeDocId } from './crypto';
import { loadItemMediaBlobAnyOwner } from './localBgStore';
import { uploadSharedMediaAsset } from './sharedMedia';
import {
  clampRawString,
  clampString,
  LIMITS,
  parseTagsText,
  sanitizeAppearanceForWrite,
  sanitizeItemType,
  sanitizeMediaItems,
  sanitizeVaultSection,
  VALID_ID_REGEX,
  validateHttpUrl,
} from './validation';
import type {
  AppearanceSettings,
  AutoBackupLog,
  PromptDraft,
  PromptFormValues,
  PromptItem,
  UserVaultProfile,
} from '../types/vault';
import { DEFAULT_APPEARANCE_LIGHT } from './theme';

export async function getUserVaultProfile(uid: string): Promise<UserVaultProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserVaultProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createUserVaultProfile(params: {
  uid: string;
  email: string;
  displayName: string;
  passwordHash: string;
  passwordSalt: string;
  passwordHint: string;
}): Promise<void> {
  const path = `users/${params.uid}`;
  try {
    await setDoc(doc(db, 'users', params.uid), {
      uid: params.uid,
      email: params.email,
      displayName: clampString(params.displayName || '', LIMITS.displayName),
      passwordHash: params.passwordHash,
      passwordSalt: params.passwordSalt,
      passwordHint: clampString(params.passwordHint || '', LIMITS.passwordHint),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  // Initialize default appearance document immediately after parent vault creation (non-fatal)
  try {
    await saveAppearanceSettings(params.uid, DEFAULT_APPEARANCE_LIGHT);
  } catch {
    // Non-fatal: workspace defaults cleanly and saves appearance on first customization
  }
}

export async function updateVaultPassword(params: {
  uid: string;
  passwordHash: string;
  passwordSalt: string;
  passwordHint: string;
}): Promise<void> {
  const path = `users/${params.uid}`;
  try {
    await updateDoc(doc(db, 'users', params.uid), {
      passwordHash: params.passwordHash,
      passwordSalt: params.passwordSalt,
      passwordHint: clampString(params.passwordHint || '', LIMITS.passwordHint),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveAppearanceSettings(
  uid: string,
  settings: Omit<AppearanceSettings, 'uid' | 'updatedAt'>
): Promise<void> {
  const path = `users/${uid}/appearance/current`;
  const clean = sanitizeAppearanceForWrite(uid, settings);
  try {
    await setDoc(doc(db, 'users', uid, 'appearance', 'current'), {
      ...clean,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeAppearanceSettings(
  uid: string,
  onData: (settings: AppearanceSettings | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/appearance/current`;
  return onSnapshot(
    doc(db, 'users', uid, 'appearance', 'current'),
    (snap) => {
      onData(snap.exists() ? (snap.data() as AppearanceSettings) : null);
    },
    (error) => {
      if (!auth.currentUser) return;
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

// =========================================================================
// SHARED COLLABORATIVE PROMPTS, COMMANDS, THEMES & LINKS (/shared_items)
// Synced in real time & auto-backed up across all authenticated accounts/devices
// =========================================================================

export function subscribePromptItems(
  _uid: string,
  onData: (items: PromptItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'shared_items';
  const q = query(collection(db, 'shared_items'), where('visibility', '==', 'shared'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: PromptItem[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PromptItem, 'id'>),
      }));
      onData(list);
    },
    (error) => {
      if (!auth.currentUser) return;
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export interface LegacyRestoreResult {
  migratedItemsCount: number;
  syncedMediaCount: number;
}

/**
 * Automatically restores any previously saved per-user items from /users/{uid}/items,
 * legacy backup logs from /users/{uid}/backups, and locally uploaded images from IndexedDB
 * into the public shared collections (/shared_items, /shared_backups, /shared_media)
 * so all prompts, commands, links, and uploaded images remain preserved and visible
 * across every account and device.
 */
export async function migrateLegacyUserItemsToShared(
  uid: string,
  existingSharedItems: PromptItem[]
): Promise<LegacyRestoreResult> {
  if (!uid) return { migratedItemsCount: 0, syncedMediaCount: 0 };

  const existingById = new Map<string, PromptItem>();
  for (const item of existingSharedItems) {
    existingById.set(item.id, item);
  }

  let migratedItemsCount = 0;
  let syncedMediaCount = 0;

  const syncMediaListToSharedCloud = async (
    preferredOwnerUid: string,
    mediaList: PromptItem['mediaItems']
  ) => {
    if (!Array.isArray(mediaList) || mediaList.length === 0) return;
    for (const m of mediaList) {
      if (!m || !m.id || m.kind !== 'image' || !m.isLocal) continue;
      try {
        const stored = await loadItemMediaBlobAnyOwner(preferredOwnerUid || uid, m.id);
        if (!stored || stored.mediaKind !== 'image') continue;
        const ok = await uploadSharedMediaAsset(uid, m.id, stored.blob);
        if (ok) syncedMediaCount += 1;
      } catch {
        // Continue restoring remaining images even if one fails
      }
    }
  };

  // 1. Restore all legacy items from /users/{uid}/items into /shared_items
  try {
    const legacyQ = query(collection(db, 'users', uid, 'items'), where('uid', '==', uid));
    const snap = await getDocs(legacyQ);

    for (const d of snap.docs) {
      const targetId = VALID_ID_REGEX.test(d.id) ? d.id : generateSafeDocId('prompt');
      const raw = d.data() as Partial<PromptItem>;
      const cleanMedia = sanitizeMediaItems(raw.mediaItems ?? []);

      // Always ensure any locally uploaded images from this legacy item are synced to /shared_media
      await syncMediaListToSharedCloud(uid, cleanMedia);

      const alreadyShared = existingById.get(targetId);
      if (alreadyShared) {
        // If already in shared_items but missing its legacy media attachments, restore them
        const existingMediaCount = Array.isArray(alreadyShared.mediaItems)
          ? alreadyShared.mediaItems.length
          : 0;
        if (existingMediaCount === 0 && cleanMedia.length > 0) {
          try {
            await updateDoc(doc(db, 'shared_items', targetId), {
              lastEditedBy: uid,
              mediaItems: cleanMedia,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-fatal
          }
        }
        continue;
      }

      try {
        const urlCheck = validateHttpUrl(typeof raw.url === 'string' ? raw.url : '');
        const characterName =
          clampString(raw.characterName || 'Không tên', LIMITS.characterName) || 'Không tên';
        const title = clampString(raw.title || 'Mục đã lưu', LIMITS.title) || 'Mục đã lưu';
        const category = clampString(raw.category || 'Khác', LIMITS.category) || 'Khác';

        const cleanTags = Array.isArray(raw.tags)
          ? raw.tags
              .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
              .map((t) => clampString(t, LIMITS.tagMaxLength))
              .filter((t) => t.length > 0)
              .slice(0, LIMITS.tagsMaxCount)
          : [];

        const payload = {
          uid,
          visibility: 'shared' as const,
          lastEditedBy: uid,
          section: sanitizeVaultSection(raw.section),
          characterName,
          title,
          itemType: sanitizeItemType(typeof raw.itemType === 'string' ? raw.itemType : ''),
          category,
          promptText: clampRawString(
            typeof raw.promptText === 'string' ? raw.promptText : '',
            LIMITS.promptText
          ),
          negativePrompt: clampRawString(
            typeof raw.negativePrompt === 'string' ? raw.negativePrompt : '',
            LIMITS.negativePrompt
          ),
          url: urlCheck.valid ? urlCheck.sanitized : '',
          notes: clampRawString(typeof raw.notes === 'string' ? raw.notes : '', LIMITS.notes),
          tags: cleanTags,
          mediaItems: cleanMedia,
          pinned: Boolean(raw.pinned),
          copyCount: Math.max(0, Math.min(1000000, Math.floor(Number(raw.copyCount) || 0))),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        await setDoc(doc(db, 'shared_items', targetId), payload);
        migratedItemsCount += 1;
      } catch {
        // Isolate per-document errors so every other legacy item still restores
      }
    }
  } catch {
    // Legacy collection may be empty or unavailable for new accounts
  }

  // 2. Also ensure any local uploaded images on already-shared items are synced to /shared_media
  for (const item of existingSharedItems) {
    await syncMediaListToSharedCloud(item.uid || uid, item.mediaItems);
  }

  // 3. Record automatic cloud backup entry if anything was restored
  if (migratedItemsCount > 0 || syncedMediaCount > 0) {
    try {
      const parts: string[] = [];
      if (migratedItemsCount > 0) parts.push(`${migratedItemsCount} mục prompt/link/lệnh`);
      if (syncedMediaCount > 0) parts.push(`${syncedMediaCount} ảnh đính kèm`);
      await recordAutoBackupLog(
        uid,
        `Tự động khôi phục & đồng bộ ${parts.join(' và ')} vào không gian chung`,
        existingSharedItems.length + migratedItemsCount
      );
    } catch {
      // Non-fatal backup log error
    }
  }

  return { migratedItemsCount, syncedMediaCount };
}

export async function createPromptItem(
  uid: string,
  values: PromptFormValues
): Promise<string> {
  const itemId = generateSafeDocId('prompt');
  const path = `shared_items/${itemId}`;
  const urlCheck = validateHttpUrl(values.url);
  if (!urlCheck.valid) {
    throw new Error(urlCheck.error || 'Đường dẫn chưa hợp lệ.');
  }

  const characterName = clampString(values.characterName, LIMITS.characterName);
  const title = clampString(values.title, LIMITS.title);
  const category = clampString(values.category || 'Khác', LIMITS.category) || 'Khác';

  if (!characterName || !title) {
    throw new Error('Vui lòng nhập tên Creator và tiêu đề.');
  }

  const payload = {
    uid,
    visibility: 'shared' as const,
    lastEditedBy: uid,
    section: sanitizeVaultSection(values.section),
    characterName,
    title,
    itemType: sanitizeItemType(values.itemType),
    category,
    promptText: clampRawString(values.promptText.trim(), LIMITS.promptText),
    negativePrompt: clampRawString(values.negativePrompt.trim(), LIMITS.negativePrompt),
    url: urlCheck.sanitized,
    notes: clampRawString(values.notes.trim(), LIMITS.notes),
    tags: parseTagsText(values.tagsText),
    mediaItems: sanitizeMediaItems(values.mediaItems),
    pinned: Boolean(values.pinned),
    copyCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'shared_items', itemId), payload);
    return itemId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePromptItem(
  uid: string,
  itemId: string,
  values: PromptFormValues
): Promise<void> {
  const path = `shared_items/${itemId}`;
  const urlCheck = validateHttpUrl(values.url);
  if (!urlCheck.valid) {
    throw new Error(urlCheck.error || 'Đường dẫn chưa hợp lệ.');
  }

  const characterName = clampString(values.characterName, LIMITS.characterName);
  const title = clampString(values.title, LIMITS.title);
  const category = clampString(values.category || 'Khác', LIMITS.category) || 'Khác';

  if (!characterName || !title) {
    throw new Error('Vui lòng nhập tên Creator và tiêu đề.');
  }

  try {
    await updateDoc(doc(db, 'shared_items', itemId), {
      lastEditedBy: uid,
      section: sanitizeVaultSection(values.section),
      characterName,
      title,
      itemType: sanitizeItemType(values.itemType),
      category,
      promptText: clampRawString(values.promptText.trim(), LIMITS.promptText),
      negativePrompt: clampRawString(values.negativePrompt.trim(), LIMITS.negativePrompt),
      url: urlCheck.sanitized,
      notes: clampRawString(values.notes.trim(), LIMITS.notes),
      tags: parseTagsText(values.tagsText),
      mediaItems: sanitizeMediaItems(values.mediaItems),
      pinned: Boolean(values.pinned),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function movePromptItemDestination(
  uid: string,
  itemId: string,
  nextSection: 'prompt' | 'chat_theme',
  nextCategory: string
): Promise<void> {
  const path = `shared_items/${itemId}`;
  const cleanSection = sanitizeVaultSection(nextSection);
  const cleanCategory = clampString(nextCategory || 'Khác', LIMITS.category) || 'Khác';
  try {
    await updateDoc(doc(db, 'shared_items', itemId), {
      lastEditedBy: uid,
      section: cleanSection,
      category: cleanCategory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function togglePromptPin(
  uid: string,
  itemId: string,
  nextPinned: boolean
): Promise<void> {
  const path = `shared_items/${itemId}`;
  try {
    await updateDoc(doc(db, 'shared_items', itemId), {
      lastEditedBy: uid,
      pinned: Boolean(nextPinned),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function incrementPromptCopyCount(
  _uid: string,
  itemId: string,
  currentCount: number
): Promise<void> {
  const path = `shared_items/${itemId}`;
  try {
    await updateDoc(doc(db, 'shared_items', itemId), {
      copyCount: Math.max(0, Math.floor(currentCount)) + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePromptItem(_uid: string, itemId: string): Promise<void> {
  const path = `shared_items/${itemId}`;
  try {
    await deleteDoc(doc(db, 'shared_items', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function savePromptDraft(
  uid: string,
  values: PromptFormValues
): Promise<void> {
  const path = `users/${uid}/drafts/active`;
  try {
    await setDoc(doc(db, 'users', uid, 'drafts', 'active'), {
      uid,
      editingItemId: clampRawString(values.editingItemId || '', 128),
      section: sanitizeVaultSection(values.section),
      characterName: clampRawString(values.characterName || '', LIMITS.characterName),
      title: clampRawString(values.title || '', LIMITS.title),
      itemType: sanitizeItemType(values.itemType),
      category: clampRawString(values.category || '', LIMITS.category),
      promptText: clampRawString(values.promptText || '', LIMITS.promptText),
      negativePrompt: clampRawString(values.negativePrompt || '', LIMITS.negativePrompt),
      url: clampRawString(values.url || '', LIMITS.url),
      notes: clampRawString(values.notes || '', LIMITS.notes),
      tagsText: clampRawString(values.tagsText || '', LIMITS.tagsText),
      mediaItems: sanitizeMediaItems(values.mediaItems),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function clearPromptDraft(uid: string): Promise<void> {
  const path = `users/${uid}/drafts/active`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'drafts', 'active'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePromptDraft(
  uid: string,
  onData: (draft: PromptDraft | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/drafts/active`;
  return onSnapshot(
    doc(db, 'users', uid, 'drafts', 'active'),
    (snap) => {
      onData(snap.exists() ? (snap.data() as PromptDraft) : null);
    },
    (error) => {
      if (!auth.currentUser) return;
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function recordAutoBackupLog(
  uid: string,
  actionLabel: string,
  itemCount: number
): Promise<void> {
  const backupId = generateSafeDocId('bak');
  const path = `shared_backups/${backupId}`;
  try {
    await setDoc(doc(db, 'shared_backups', backupId), {
      uid,
      visibility: 'shared' as const,
      actionLabel: clampString(actionLabel, LIMITS.actionLabel) || 'Tự động sao lưu đồng bộ',
      itemCount: Math.max(0, Math.floor(itemCount)),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAutoBackupLogs(
  _uid: string,
  onData: (logs: AutoBackupLog[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'shared_backups';
  const q = query(collection(db, 'shared_backups'), where('visibility', '==', 'shared'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: AutoBackupLog[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AutoBackupLog, 'id'>),
        }))
        .sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        })
        .slice(0, 40);
      onData(list);
    },
    (error) => {
      if (!auth.currentUser) return;
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function seedSampleCharacters(uid: string): Promise<void> {
  const samples: PromptFormValues[] = [
    {
      editingItemId: '',
      section: 'prompt',
      characterName: 'Kaelen — Kiếm Sĩ Sương Mù',
      title: 'Khởi đầu xuyên không kiếm hiệp ánh sáng điện ảnh',
      itemType: 'both',
      category: 'Chuyển Sinh',
      promptText:
        'Editorial cinematic portrait of a weathered silver-haired swordsman in a charcoal wool cloak, standing beside a tall rain-streaked stone window at dawn, dramatic natural side lighting, fine linen and brushed steel textures, muted slate and warm amber palette, 35mm film grain, shallow depth of field --ar 3:4 --v 6.1',
      negativePrompt: 'plastic skin, overly saturated neon, anime glossy highlights, blurry eyes',
      url: 'https://docs.midjourney.com/docs/character-reference',
      notes: 'Dùng kèm --cref và --cw 80 để giữ nhất quán khuôn mặt qua nhiều bối cảnh.',
      tagsText: 'chuyển sinh, kiếm sĩ, điện ảnh, ánh sáng tự nhiên',
      mediaItems: [],
      pinned: true,
    },
    {
      editingItemId: '',
      section: 'prompt',
      characterName: 'Linh Đan — NPC Xưởng Gốm',
      title: 'Thiết lập tính cách & bảng trạng thái nhập vai Game',
      itemType: 'prompt',
      category: 'Game',
      promptText:
        'Bạn nhập vai Linh Đan, 26 tuổi, một nghệ nhân làm gốm thủ công tại xưởng nhỏ ven sông Hồng. Cách nói chuyện điềm tĩnh, tinh tế, hay ví von cảm xúc với đất sét, men gốm và nhiệt độ lò nung. Luôn lắng nghe kỹ, trả lời súc tích, ấm áp và không sáo rỗng.',
      negativePrompt: 'Không dùng ngôn ngữ quá kịch tính hoặc câu trả lời quá dài dòng.',
      url: '',
      notes: 'Phù hợp dùng làm System Prompt cho hội thoại nhập vai hoặc xây dựng kịch bản game RPG.',
      tagsText: 'game, nhập vai, system prompt, việt nam',
      mediaItems: [],
      pinned: false,
    },
    {
      editingItemId: '',
      section: 'prompt',
      characterName: 'Hệ Thống — Fix Lỗi Hội Thoại',
      title: 'Lệnh sửa lỗi lặp từ & giữ đúng ngôi kể Creator',
      itemType: 'both',
      category: 'Fix',
      promptText:
        'OOC: Hãy dừng lặp lại cấu trúc câu từ các lượt trước, giữ đúng tính cách Creator đã thiết lập và chỉ mô tả hành động/lời thoại của Creator của bạn, tuyệt đối không viết thay lời thoại hay hành động của người chơi.',
      negativePrompt: 'Không thoát vai đột ngột, không giải thích dài dòng ngoài lề.',
      url: 'https://docs.sillytavern.app/usage/prompts/',
      notes: 'Dùng chèn nhanh khi Creator bị lặp thoại, sai ngôi kể hoặc lạc bối cảnh.',
      tagsText: 'fix, chống lặp, sửa lỗi, ooc',
      mediaItems: [],
      pinned: false,
    },
  ];

  for (const sample of samples) {
    await createPromptItem(uid, sample);
  }
  await recordAutoBackupLog(uid, 'Tự động sao lưu: Tạo 3 mẫu prompt Creator gợi ý', samples.length);
}

export async function seedSampleChatThemes(uid: string): Promise<void> {
  const samples: PromptFormValues[] = [
    {
      editingItemId: '',
      section: 'chat_theme',
      characterName: 'SillyTavern / Chat RPG',
      title: 'Theme Rừng Nắng & Viền Vàng Ánh Sao',
      itemType: 'prompt',
      category: 'Khác',
      promptText: `:root {
  --chat-bg: rgba(24, 18, 12, 0.72);
  --bubble-bot: rgba(34, 26, 17, 0.84);
  --bubble-user: rgba(74, 54, 24, 0.78);
  --gold-border: rgba(246, 213, 134, 0.52);
  --gold-glow: 0 0 18px rgba(246, 213, 134, 0.28);
}
.mes {
  backdrop-filter: blur(14px);
  border: 1px solid var(--gold-border);
  border-radius: 18px;
  box-shadow: var(--gold-glow);
}`,
      negativePrompt: 'Tránh để độ mờ nền quá cao làm mất chi tiết tranh phong cảnh phía sau.',
      url: '',
      notes: 'Dán vào mục Custom CSS của SillyTavern hoặc trình duyệt chat để tạo giao diện kính mờ viền vàng lấp lánh.',
      tagsText: 'theme, glassmorphism, vàng gold, sillytavern',
      mediaItems: [],
      pinned: true,
    },
    {
      editingItemId: '',
      section: 'chat_theme',
      characterName: 'Khung Chat Thư Pháp Cổ Điển',
      title: 'Prompt định dạng khung thoại & trạng thái Creator',
      itemType: 'both',
      category: 'Khác',
      promptText:
        'Ở cuối mỗi lượt phản hồi, luôn trình bày hộp trạng thái gọn gàng với ký hiệu ✦ gồm: [Địa điểm], [Tâm trạng], [Trang phục hiện tại] và [Suy nghĩ thầm kín] trong một khung trích dẫn tinh tế.',
      negativePrompt: 'Không lạm dụng emoji rực rỡ; giữ giọng văn trang nhã, giàu hình ảnh.',
      url: 'https://docs.sillytavern.app/usage/core-concepts/user-interface/',
      notes: 'Kết hợp tốt với nền rừng nắng hoặc thư viện cổ điển, có thể đính kèm ảnh chụp màn hình chat minh họa.',
      tagsText: 'khung trạng thái, roleplay, giao diện chat, cổ điển',
      mediaItems: [],
      pinned: false,
    },
  ];

  for (const sample of samples) {
    await createPromptItem(uid, sample);
  }
  await recordAutoBackupLog(uid, 'Tự động sao lưu: Tạo 2 mẫu Theme Giao Diện Chat', samples.length);
}

export async function syncDriveChuyenSinhPrompts(
  uid: string,
  existingIds: Set<string>
): Promise<number> {
  const { DRIVE_CHUYEN_SINH_PROMPTS } = await import('../data/driveChuyenSinhPrompts');
  let createdCount = 0;

  for (const entry of DRIVE_CHUYEN_SINH_PROMPTS) {
    if (existingIds.has(entry.id)) continue;

    const path = `shared_items/${entry.id}`;
    const docRef = doc(db, 'shared_items', entry.id);
    const already = await getDoc(docRef);
    if (already.exists()) continue;

    const urlCheck = validateHttpUrl(entry.url);
    const payload = {
      uid,
      visibility: 'shared' as const,
      lastEditedBy: uid,
      section: sanitizeVaultSection(entry.section),
      characterName: clampString(entry.characterName, LIMITS.characterName),
      title: clampString(entry.title, LIMITS.title),
      itemType: sanitizeItemType(entry.itemType),
      category: clampString(entry.category || 'Chuyển Sinh', LIMITS.category) || 'Chuyển Sinh',
      promptText: clampRawString(entry.promptText.trim(), LIMITS.promptText),
      negativePrompt: clampRawString(entry.negativePrompt.trim(), LIMITS.negativePrompt),
      url: urlCheck.valid ? urlCheck.sanitized : '',
      notes: clampRawString(entry.notes.trim(), LIMITS.notes),
      tags: parseTagsText(entry.tagsText),
      mediaItems: [],
      pinned: Boolean(entry.pinned),
      copyCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(docRef, payload);
      createdCount += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  if (createdCount > 0) {
    await recordAutoBackupLog(
      uid,
      `Tự động sao lưu đồng bộ: Nhập ${createdCount} lệnh Chuyển Sinh (Hành tinh nhỏ của Cá Mèo)`,
      existingIds.size + createdCount
    );
  }

  return createdCount;
}
