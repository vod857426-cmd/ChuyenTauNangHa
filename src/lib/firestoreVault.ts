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
import {
  deleteItemFromServerMirror,
  gatherAllRecoverableVaultData,
  syncItemsToServerMirror,
} from './legacyCloudRecovery';
import { uploadSharedMediaAsset, uploadSharedMediaDataUrl } from './sharedMedia';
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

const DELETED_ITEMS_STORAGE_KEY = 'atelier_deleted_shared_item_ids_v1';

export function readDeletedItemIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(DELETED_ITEMS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

export function rememberDeletedItemId(itemId: string): void {
  if (!itemId) return;
  try {
    const set = readDeletedItemIds();
    set.add(itemId);
    const trimmed = Array.from(set).slice(-500);
    window.localStorage.setItem(DELETED_ITEMS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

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
      void syncItemsToServerMirror(list, true);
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
 * Automatically restores all previously saved prompts, commands, links, chat themes,
 * and uploaded images across:
 * - Previous Firebase project sessions cached in browser IndexedDB (`firebaseLocalStorageDb`,
 *   including the original `ai-studio-32183a36-46e6-43ff-9479-8ed6079fbbeb` database)
 * - Legacy per-user `/users/{uid}/items` collections for any local user UID
 * - The server-side shared vault mirror (`/api/shared-vault/bootstrap`)
 * - All uploaded image blobs stored in IndexedDB (`atelier_prompt_local_assets`)
 * and syncs them into `/shared_items` and `/shared_media` for every account and device.
 */
export async function migrateLegacyUserItemsToShared(
  uid: string,
  existingSharedItems: PromptItem[]
): Promise<LegacyRestoreResult> {
  if (!uid) return { migratedItemsCount: 0, syncedMediaCount: 0 };

  const existingById = new Map<string, PromptItem>();
  const referencedMediaIds = new Set<string>();
  for (const item of existingSharedItems) {
    existingById.set(item.id, item);
    if (Array.isArray(item.mediaItems)) {
      for (const m of item.mediaItems) {
        if (m?.id) referencedMediaIds.add(m.id);
      }
    }
  }

  let migratedItemsCount = 0;
  let syncedMediaCount = 0;
  const uploadedMediaIdSet = new Set<string>();

  const syncMediaListToSharedCloud = async (
    preferredOwnerUid: string,
    mediaList: PromptItem['mediaItems']
  ) => {
    if (!Array.isArray(mediaList) || mediaList.length === 0) return;
    for (const m of mediaList) {
      if (!m || !m.id) continue;
      referencedMediaIds.add(m.id);
      if (m.kind !== 'image' || !m.isLocal || uploadedMediaIdSet.has(m.id)) continue;
      try {
        const stored = await loadItemMediaBlobAnyOwner(preferredOwnerUid || uid, m.id);
        if (!stored || stored.mediaKind !== 'image') continue;
        const ok = await uploadSharedMediaAsset(uid, m.id, stored.blob);
        if (ok) {
          uploadedMediaIdSet.add(m.id);
          syncedMediaCount += 1;
        }
      } catch {
        // Continue restoring remaining images even if one fails
      }
    }
  };

  // Gather recoverable items & media from previous Firebase project sessions, server mirror, and IndexedDB
  const recovered = await gatherAllRecoverableVaultData(uid);

  // 1. Upload all cloud media assets recovered from previous Firebase project databases
  for (const mediaAsset of recovered.mediaAssets) {
    if (uploadedMediaIdSet.has(mediaAsset.mediaId)) continue;
    try {
      const ok = await uploadSharedMediaDataUrl(uid, mediaAsset.mediaId, mediaAsset.dataUrl);
      if (ok) {
        uploadedMediaIdSet.add(mediaAsset.mediaId);
        syncedMediaCount += 1;
      }
    } catch {
      // Non-fatal
    }
  }

  // 2. Upload all local image blobs found in IndexedDB (`atelier_prompt_local_assets`)
  for (const localEntry of recovered.localMediaEntries) {
    if (localEntry.mediaKind !== 'image' || uploadedMediaIdSet.has(localEntry.mediaId)) continue;
    try {
      const ok = await uploadSharedMediaAsset(uid, localEntry.mediaId, localEntry.blob);
      if (ok) {
        uploadedMediaIdSet.add(localEntry.mediaId);
        syncedMediaCount += 1;
      }
    } catch {
      // Non-fatal
    }
  }

  const deletedItemIds = readDeletedItemIds();
  try {
    const bootRes = await fetch('/api/shared-vault/bootstrap');
    if (bootRes.ok) {
      const bootData = (await bootRes.json()) as { deletedIds?: unknown };
      if (Array.isArray(bootData.deletedIds)) {
        for (const id of bootData.deletedIds) {
          if (typeof id === 'string' && id) deletedItemIds.add(id);
        }
      }
    }
  } catch {
    // Non-fatal
  }

  const upsertCandidateItem = async (rawId: string, raw: Partial<PromptItem>, sourceUid: string) => {
    if (rawId && deletedItemIds.has(rawId)) return;
    const targetId = VALID_ID_REGEX.test(rawId) ? rawId : generateSafeDocId('prompt');
    if (deletedItemIds.has(targetId)) return;
    const cleanMedia = sanitizeMediaItems(raw.mediaItems ?? []);

    await syncMediaListToSharedCloud(sourceUid || uid, cleanMedia);

    const docRef = doc(db, 'shared_items', targetId);
    let alreadyShared = existingById.get(targetId);
    if (!alreadyShared) {
      try {
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          alreadyShared = { id: targetId, ...(snap.data() as Omit<PromptItem, 'id'>) };
          existingById.set(targetId, alreadyShared);
        }
      } catch {
        // Proceed to creation attempt if getDoc is not cached
      }
    }

    if (alreadyShared) {
      const existingMediaCount = Array.isArray(alreadyShared.mediaItems)
        ? alreadyShared.mediaItems.length
        : 0;
      if (existingMediaCount === 0 && cleanMedia.length > 0) {
        try {
          await updateDoc(docRef, {
            lastEditedBy: uid,
            mediaItems: cleanMedia,
            updatedAt: serverTimestamp(),
          });
          migratedItemsCount += 1;
        } catch {
          // Non-fatal
        }
      }
      return;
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
      existingById.set(targetId, { id: targetId, ...payload } as unknown as PromptItem);
      migratedItemsCount += 1;
    } catch {
      // Isolate per-document errors so every other item still restores
    }
  };

  // 3. Restore all items recovered from previous Firebase project databases & server mirror
  for (const entry of recovered.items) {
    const ownerUid = typeof entry.data.uid === 'string' ? entry.data.uid : uid;
    await upsertCandidateItem(entry.id, entry.data, ownerUid);
  }

  // 4. Also check current Firestore database /users/{candidateUid}/items directly via SDK
  for (const candidateUid of recovered.candidateUids) {
    try {
      const legacyQ = query(
        collection(db, 'users', candidateUid, 'items'),
        where('uid', '==', candidateUid)
      );
      const snap = await getDocs(legacyQ);
      for (const d of snap.docs) {
        await upsertCandidateItem(d.id, d.data() as Partial<PromptItem>, candidateUid);
      }
    } catch {
      // Legacy collection for another UID may be restricted or empty
    }
  }

  // 5. Ensure any local uploaded images on already-shared items are synced to /shared_media
  for (const item of existingSharedItems) {
    await syncMediaListToSharedCloud(item.uid || uid, item.mediaItems);
  }

  // 6. Mirror all shared items to backend server SQLite table for instant cross-account/device backup
  await syncItemsToServerMirror(Array.from(existingById.values()));

  // 8. Record automatic cloud backup entry if anything was restored
  if (migratedItemsCount > 0 || syncedMediaCount > 0) {
    try {
      const parts: string[] = [];
      if (migratedItemsCount > 0) parts.push(`${migratedItemsCount} mục prompt/link/lệnh`);
      if (syncedMediaCount > 0) parts.push(`${syncedMediaCount} ảnh đính kèm`);
      await recordAutoBackupLog(
        uid,
        `Tự động khôi phục & đồng bộ ${parts.join(' và ')} vào không gian chung`,
        existingById.size
      );
    } catch {
      // Non-fatal backup log error
    }
  }

  return { migratedItemsCount, syncedMediaCount };
}

export async function createPromptItem(
  uid: string,
  values: PromptFormValues,
  customId?: string
): Promise<PromptItem> {
  const itemId =
    customId && VALID_ID_REGEX.test(customId) ? customId : generateSafeDocId('prompt');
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

  const cleanMedia = sanitizeMediaItems(values.mediaItems);
  const cleanTags = parseTagsText(values.tagsText);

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
    tags: cleanTags,
    mediaItems: cleanMedia,
    pinned: Boolean(values.pinned),
    copyCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const nowMs = Date.now();
  const createdItem: PromptItem = {
    id: itemId,
    uid,
    visibility: 'shared',
    lastEditedBy: uid,
    section: payload.section,
    characterName,
    title,
    itemType: payload.itemType,
    category,
    promptText: payload.promptText,
    negativePrompt: payload.negativePrompt,
    url: payload.url,
    notes: payload.notes,
    tags: cleanTags,
    mediaItems: cleanMedia,
    pinned: payload.pinned,
    copyCount: 0,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  try {
    await setDoc(doc(db, 'shared_items', itemId), payload);
    void syncItemsToServerMirror([createdItem]);
    return createdItem;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePromptItem(
  uid: string,
  itemId: string,
  values: PromptFormValues
): Promise<PromptItem> {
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

  const cleanMedia = sanitizeMediaItems(values.mediaItems);
  const cleanTags = parseTagsText(values.tagsText);

  const updatedFields = {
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
    tags: cleanTags,
    mediaItems: cleanMedia,
    pinned: Boolean(values.pinned),
    updatedAt: serverTimestamp(),
  };

  const nowMs = Date.now();
  const updatedItem: PromptItem = {
    id: itemId,
    uid,
    visibility: 'shared',
    lastEditedBy: uid,
    section: updatedFields.section,
    characterName,
    title,
    itemType: updatedFields.itemType,
    category,
    promptText: updatedFields.promptText,
    negativePrompt: updatedFields.negativePrompt,
    url: updatedFields.url,
    notes: updatedFields.notes,
    tags: cleanTags,
    mediaItems: cleanMedia,
    pinned: updatedFields.pinned,
    copyCount: 0,
    updatedAtMs: nowMs,
  };

  try {
    await updateDoc(doc(db, 'shared_items', itemId), updatedFields);
    void syncItemsToServerMirror([updatedItem]);
    return updatedItem;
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

export async function deletePromptItem(uid: string, itemId: string): Promise<void> {
  const path = `shared_items/${itemId}`;
  rememberDeletedItemId(itemId);
  try {
    await deleteDoc(doc(db, 'shared_items', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  await deleteItemFromServerMirror(itemId);
  if (uid && VALID_ID_REGEX.test(uid)) {
    try {
      await deleteDoc(doc(db, 'users', uid, 'items', itemId));
    } catch {
      // Legacy per-user doc may not exist; ignore
    }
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
  const samples: Array<{ id: string; values: PromptFormValues }> = [
    {
      id: 'sample_kaelen_chuyen_sinh',
      values: {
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
    },
    {
      id: 'sample_linh_dan_game',
      values: {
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
    },
    {
      id: 'sample_he_thong_fix',
      values: {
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
    },
  ];

  for (const sample of samples) {
    await createPromptItem(uid, sample.values, sample.id);
  }
  await recordAutoBackupLog(uid, 'Tự động sao lưu: Tạo 3 mẫu prompt Creator gợi ý', samples.length);
}

export async function seedSampleChatThemes(uid: string): Promise<void> {
  const samples: Array<{ id: string; values: PromptFormValues }> = [
    {
      id: 'sample_theme_rung_nang',
      values: {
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
    },
    {
      id: 'sample_theme_thu_phap',
      values: {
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
    },
  ];

  for (const sample of samples) {
    await createPromptItem(uid, sample.values, sample.id);
  }
  await recordAutoBackupLog(uid, 'Tự động sao lưu: Tạo 2 mẫu Theme Giao Diện Chat', samples.length);
}

export async function syncDriveChuyenSinhPrompts(
  uid: string,
  existingIds: Set<string>
): Promise<number> {
  const { DRIVE_CHUYEN_SINH_PROMPTS } = await import('../data/driveChuyenSinhPrompts');
  const deletedIds = readDeletedItemIds();
  let createdCount = 0;

  for (const entry of DRIVE_CHUYEN_SINH_PROMPTS) {
    if (existingIds.has(entry.id) || deletedIds.has(entry.id)) continue;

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

interface DriveArchiveBundleItem {
  id: string;
  section: 'prompt' | 'chat_theme';
  category: string;
  characterName: string;
  title: string;
  itemType: 'prompt' | 'link' | 'both';
  promptText: string;
  negativePrompt?: string;
  url?: string;
  notes?: string;
  tags?: string[];
  mediaItems?: PromptItem['mediaItems'];
  pinned?: boolean;
}

interface DriveArchiveBundleUpdate {
  id: string;
  section?: 'prompt' | 'chat_theme';
  category?: string;
  characterName?: string;
  title?: string;
  promptText?: string;
  url?: string;
  mediaItems?: PromptItem['mediaItems'];
}

interface DriveArchiveBundlePayload {
  version: string;
  items: DriveArchiveBundleItem[];
  updates: DriveArchiveBundleUpdate[];
}

export interface DriveArchiveSyncResult {
  createdCount: number;
  updatedCount: number;
  mediaCount: number;
}

/**
 * One-time idempotent sync that imports the curated Google Drive archive
 * (prompts, links, commands, chat themes, Thẻ 1 Creators, and embedded images)
 * into Firestore `/shared_items` & `/shared_media`, strictly respecting deleted tombstones.
 */
export async function syncDriveArchiveBundleToShared(
  uid: string,
  existingItems: PromptItem[]
): Promise<DriveArchiveSyncResult> {
  if (!uid) return { createdCount: 0, updatedCount: 0, mediaCount: 0 };

  const deletedIds = readDeletedItemIds();
  // Also merge server-side deleted tombstones if reachable
  try {
    const bootRes = await fetch('/api/shared-vault/bootstrap');
    if (bootRes.ok) {
      const bootData = (await bootRes.json()) as { deletedIds?: unknown };
      if (Array.isArray(bootData.deletedIds)) {
        for (const id of bootData.deletedIds) {
          if (typeof id === 'string' && id) deletedIds.add(id);
        }
      }
    }
  } catch {
    // Non-fatal on static hosting (e.g. Vercel)
  }

  const [itemsRes, mediaRes] = await Promise.all([
    fetch('/data/drive-archive-items-v1.json'),
    fetch('/data/drive-archive-media-v1.json'),
  ]);
  if (!itemsRes.ok) {
    return { createdCount: 0, updatedCount: 0, mediaCount: 0 };
  }

  const bundle = (await itemsRes.json()) as DriveArchiveBundlePayload;
  const mediaMap: Record<string, string> = mediaRes.ok
    ? ((await mediaRes.json()) as Record<string, string>)
    : {};

  const existingById = new Map<string, PromptItem>();
  for (const item of existingItems) {
    existingById.set(item.id, item);
  }

  // Track which media IDs are actually referenced by non-deleted items/updates
  const neededMediaIds = new Set<string>();
  for (const entry of bundle.items || []) {
    if (!entry?.id || deletedIds.has(entry.id)) continue;
    for (const m of entry.mediaItems || []) {
      if (m?.id) neededMediaIds.add(m.id);
    }
  }
  for (const upd of bundle.updates || []) {
    if (!upd?.id || deletedIds.has(upd.id)) continue;
    for (const m of upd.mediaItems || []) {
      if (m?.id && mediaMap[m.id]) neededMediaIds.add(m.id);
    }
  }

  let mediaCount = 0;
  for (const mediaId of neededMediaIds) {
    const dataUrl = mediaMap[mediaId];
    if (!dataUrl) continue;
    try {
      const ok = await uploadSharedMediaDataUrl(uid, mediaId, dataUrl);
      if (ok) mediaCount += 1;
    } catch {
      // Non-fatal: individual media upload errors won't block text sync
    }
  }

  let createdCount = 0;
  for (const entry of bundle.items || []) {
    if (!entry?.id || !VALID_ID_REGEX.test(entry.id)) continue;
    if (deletedIds.has(entry.id) || existingById.has(entry.id)) continue;

    const docRef = doc(db, 'shared_items', entry.id);
    try {
      const already = await getDoc(docRef);
      if (already.exists()) continue;

      const urlCheck = validateHttpUrl(entry.url || '');
      const cleanTags = Array.isArray(entry.tags)
        ? parseTagsText(entry.tags.join(', '))
        : [];
      const cleanMedia = sanitizeMediaItems(entry.mediaItems || []);

      await setDoc(docRef, {
        uid,
        visibility: 'shared' as const,
        lastEditedBy: uid,
        section: sanitizeVaultSection(entry.section),
        characterName: clampString(entry.characterName || 'GGAI Community', LIMITS.characterName),
        title: clampString(entry.title || 'Tài liệu Drive', LIMITS.title),
        itemType: sanitizeItemType(entry.itemType),
        category: clampString(entry.category || 'Khác', LIMITS.category) || 'Khác',
        promptText: clampRawString((entry.promptText || '').trim(), LIMITS.promptText),
        negativePrompt: clampRawString((entry.negativePrompt || '').trim(), LIMITS.negativePrompt),
        url: urlCheck.valid ? urlCheck.sanitized : '',
        notes: clampRawString((entry.notes || '').trim(), LIMITS.notes),
        tags: cleanTags,
        mediaItems: cleanMedia,
        pinned: Boolean(entry.pinned),
        copyCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdCount += 1;
    } catch {
      // Continue syncing remaining items if a single doc fails
    }
  }

  const CREATOR_CANONICAL_MAP: Record<string, string> = {
    'fleuer de pivoine': 'Fleur de Pivoine',
    'fleur de pivoine': 'Fleur de Pivoine',
    'vườn anh đào của hana-chan': 'Vườn anh đào của Hana-chan',
    'ăn gà luộc không': 'Ăn Gà Luộc Không',
    'hành tinh nhỏ của cá mèo': 'Hành tinh nhỏ của Cá Mèo',
    'mèo xù thích thỏ bác sĩ': 'Mèo xù thích thỏ bác sĩ',
    'những tia nắng của komorebi': 'Những tia nắng của Komorebi',
    'dearly, nellie.': 'Dearly, nellie.',
    'fr discord creator': 'Fr Discord Creator',
  };

  const canonicalizeCreator = (name: string): string => {
    const trimmed = name.trim();
    return CREATOR_CANONICAL_MAP[trimmed.toLowerCase()] ?? trimmed;
  };

  let updatedCount = 0;
  const updatedIds = new Set<string>();
  for (const upd of bundle.updates || []) {
    if (!upd?.id || !VALID_ID_REGEX.test(upd.id) || deletedIds.has(upd.id)) continue;
    const current = existingById.get(upd.id);
    if (!current) {
      if (!upd.title || !upd.characterName) continue;
      const docRef = doc(db, 'shared_items', upd.id);
      try {
        const already = await getDoc(docRef);
        if (already.exists()) continue;
        const urlCheck = validateHttpUrl(upd.url || '');
        const cleanMedia = sanitizeMediaItems(upd.mediaItems || []);
        const nextSection = sanitizeVaultSection(upd.section || 'chat_theme');
        await setDoc(docRef, {
          uid,
          visibility: 'shared' as const,
          lastEditedBy: uid,
          section: nextSection,
          characterName: clampString(canonicalizeCreator(upd.characterName), LIMITS.characterName),
          title: clampString(upd.title, LIMITS.title),
          itemType: sanitizeItemType(urlCheck.valid && urlCheck.sanitized ? 'both' : 'prompt'),
          category: clampString(upd.category || 'Khác', LIMITS.category) || 'Khác',
          promptText: clampRawString((upd.promptText || '').trim(), LIMITS.promptText),
          negativePrompt: '',
          url: urlCheck.valid ? urlCheck.sanitized : '',
          notes: '',
          tags: nextSection === 'chat_theme' ? ['theme', 'giao diện chat', 'ggai'] : [],
          mediaItems: cleanMedia,
          pinned: false,
          copyCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        createdCount += 1;
      } catch {
        // Non-fatal
      }
      continue;
    }

    const nextCreator = clampString(
      canonicalizeCreator(upd.characterName || current.characterName),
      LIMITS.characterName
    );
    const nextSection = upd.section ? sanitizeVaultSection(upd.section) : sanitizeVaultSection(current.section);
    const nextCategory = upd.category
      ? clampString(upd.category, LIMITS.category) || current.category
      : current.category;
    const currentPrompt = current.promptText || '';
    const updPrompt = upd.promptText || '';
    const nextPrompt =
      updPrompt.length > currentPrompt.length
        ? clampRawString(updPrompt.trim(), LIMITS.promptText)
        : currentPrompt;

    const currentMedia = Array.isArray(current.mediaItems) ? current.mediaItems : [];
    const mergedMedia = [...currentMedia];
    if (Array.isArray(upd.mediaItems)) {
      for (const m of upd.mediaItems) {
        if (!m?.id || mergedMedia.length >= LIMITS.mediaMaxCount) continue;
        if (!mergedMedia.some((em) => em.id === m.id)) {
          mergedMedia.push(m);
        }
      }
    }
    const cleanMedia = sanitizeMediaItems(mergedMedia);

    const urlCheck = validateHttpUrl(current.url || upd.url || '');
    const nextUrl = urlCheck.valid ? urlCheck.sanitized : current.url || '';

    const hasChanges =
      nextCreator !== current.characterName ||
      nextSection !== sanitizeVaultSection(current.section) ||
      nextCategory !== current.category ||
      nextPrompt !== currentPrompt ||
      nextUrl !== (current.url || '') ||
      cleanMedia.length !== currentMedia.length;

    if (!hasChanges) continue;

    try {
      await updateDoc(doc(db, 'shared_items', upd.id), {
        lastEditedBy: uid,
        section: nextSection,
        category: nextCategory,
        characterName: nextCreator,
        promptText: nextPrompt,
        url: nextUrl,
        mediaItems: cleanMedia,
        updatedAt: serverTimestamp(),
      });
      updatedIds.add(upd.id);
      updatedCount += 1;
    } catch {
      // Non-fatal
    }
  }

  // Second pass: normalize any remaining existing items whose Creator name has a known typo/case variant
  for (const current of existingItems) {
    if (!current?.id || updatedIds.has(current.id) || deletedIds.has(current.id)) continue;
    const canonical = clampString(canonicalizeCreator(current.characterName || ''), LIMITS.characterName);
    if (!canonical || canonical === current.characterName) continue;
    try {
      await updateDoc(doc(db, 'shared_items', current.id), {
        lastEditedBy: uid,
        characterName: canonical,
        updatedAt: serverTimestamp(),
      });
      updatedCount += 1;
    } catch {
      // Non-fatal
    }
  }

  if (createdCount > 0 || updatedCount > 0) {
    try {
      await recordAutoBackupLog(
        uid,
        `Đồng bộ bộ Drive: Thêm ${createdCount} mục mới, chuẩn hóa ${updatedCount} mục & ${mediaCount} ảnh`,
        existingItems.length + createdCount
      );
    } catch {
      // Non-fatal
    }
  }

  return { createdCount, updatedCount, mediaCount };
}

