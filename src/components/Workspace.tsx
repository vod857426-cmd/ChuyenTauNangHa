import React, { useEffect, useMemo, useRef, useState } from 'react';
import { signOut, type User } from 'firebase/auth';
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileEdit,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Lock,
  Menu,
  MessageSquareHeart,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  clearAccountDraft,
  createAccountPromptItem,
  deleteAccountPromptItem,
  fetchAccountVaultBootstrap,
  incrementAccountPromptCopy,
  logoutAccount,
  moveAccountPromptItem,
  recordAccountBackupLog,
  saveAccountAppearance,
  toggleAccountPromptPin,
} from '../lib/accountApi';
import { auth } from '../lib/firebase';
import {
  clearPromptDraft,
  deletePromptItem,
  incrementPromptCopyCount,
  migrateLegacyUserItemsToShared,
  movePromptItemDestination,
  recordAutoBackupLog,
  saveAppearanceSettings,
  seedSampleCharacters,
  seedSampleChatThemes,
  subscribeAutoBackupLogs,
  subscribePromptDraft,
  subscribePromptItems,
  syncDriveArchiveBundleToShared,
  syncDriveChuyenSinhPrompts,
  togglePromptPin,
} from '../lib/firestoreVault';
import { deleteItemMediaBlob } from '../lib/localBgStore';
import { deleteSharedMediaAsset } from '../lib/sharedMedia';
import {
  EASE_OUT_EXPO,
  INDICATOR_SPRING,
  NATURAL_SPRING,
  smoothScrollToId,
  smoothScrollToTop,
} from '../lib/motion';
import {
  CONNECTED_REALM_SCENES,
  DEFAULT_APPEARANCE_LIGHT,
  getContrastTextForHex,
  hexToRgba,
} from '../lib/theme';
import { matchesSearchQuery } from '../lib/search';
import { getSafeExternalHref } from '../lib/validation';
import type {
  AppearanceSettings,
  AutoBackupLog,
  ItemType,
  MediaAttachment,
  PromptDraft,
  PromptFormValues,
  PromptItem,
  UserVaultProfile,
  VaultSection,
} from '../types/vault';
import { AppearancePanel } from './AppearancePanel';
import { FramedAvatar } from './AvatarFrame';
import { AvatarProfileModal, AvatarProfilePanel } from './AvatarProfileModal';
import { BackupSecurityPanel } from './BackupSecurityPanel';
import { CelestialDivider, FairytaleButton, GoldFrameSparkles } from './GoldOrnament';
import { GoldenFoxIcon } from './GoldenFoxLogo';
import { MediaAttachmentView } from './MediaAttachmentPreview';
import {
  PROMPT_SUBCATEGORIES,
  PromptEditorModal,
  REMOVED_CHAT_THEME_CATEGORIES,
} from './PromptEditorModal';
import { ScrollytellingScene } from './ScrollytellingScene';

type SceneId = 'ws-vault' | 'ws-chat-themes' | 'ws-settings';
type SettingsSubTab = 'profile' | 'appearance' | 'backup';
type TypeFilter = 'all' | ItemType;
type SortKey = 'pinned_recent' | 'most_used' | 'alpha';

interface WorkspaceProps {
  user: User | null;
  profile: UserVaultProfile;
  appearance: Omit<AppearanceSettings, 'uid' | 'updatedAt'>;
  onAppearanceLocalUpdate: (next: Omit<AppearanceSettings, 'uid' | 'updatedAt'>) => void;
  onProfileUpdated: (next: UserVaultProfile) => void;
  onLockVault: () => void;
}

const EMPTY_PROMPT_FORM: PromptFormValues = {
  editingItemId: '',
  section: 'prompt',
  characterName: '',
  title: '',
  itemType: 'both',
  category: 'Khác',
  promptText: '',
  negativePrompt: '',
  url: '',
  notes: '',
  tagsText: '',
  mediaItems: [],
  pinned: false,
};

const NAMED_PROMPT_SUBCATEGORIES = new Set<string>(['NSFW', 'Game', 'Chuyển Sinh', 'Fix']);
const INITIAL_VISIBLE_ITEMS = 4;

function matchesPromptSubCategory(itemCategory: string, selectedSubCategory: string): boolean {
  if (selectedSubCategory === 'all') return true;
  if (selectedSubCategory === 'Khác') {
    return itemCategory === 'Khác' || !NAMED_PROMPT_SUBCATEGORIES.has(itemCategory);
  }
  return itemCategory === selectedSubCategory;
}

const WORKSPACE_SCENES: Array<{ id: SceneId; label: string }> = [
  { id: 'ws-vault', label: 'Prompt Lệnh' },
  { id: 'ws-chat-themes', label: 'Theme Chat' },
  { id: 'ws-settings', label: 'Cài đặt' },
];

function itemTypeLabel(type: ItemType, isChatTheme = false): string {
  if (type === 'prompt') return isChatTheme ? 'Mã / Prompt Theme' : 'Prompt lệnh';
  if (type === 'link') return 'Link tham khảo';
  return isChatTheme ? 'Theme & Link' : 'Prompt & Link';
}

function formatHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function Workspace({
  user,
  profile,
  appearance,
  onAppearanceLocalUpdate,
  onProfileUpdated,
  onLockVault,
}: WorkspaceProps) {
  const uid = profile.uid;
  const isAccountMode = profile.authMode === 'account';
  const displayLabel = profile.nickname || profile.displayName || profile.username || 'Không gian cá nhân';

  const [activeScene, setActiveScene] = useState<SceneId>('ws-vault');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('profile');
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [items, setItems] = useState<PromptItem[]>([]);
  const [itemsLoaded, setItemsLoaded] = useState(false);
  const [draft, setDraft] = useState<PromptDraft | null>(null);
  const [backupLogs, setBackupLogs] = useState<AutoBackupLog[]>([]);

  // Page 1 (Prompt Lệnh) filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCharacter, setSelectedCharacter] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [sortBy, setSortBy] = useState<SortKey>('pinned_recent');

  // Page 2 (Theme Giao Diện Chat) filters
  const [themeSearchQuery, setThemeSearchQuery] = useState('');
  const [selectedThemeCreator, setSelectedThemeCreator] = useState<string>('all');

  // Show max 4 items initially per main page with "Xem Thêm" / "Ẩn bớt"
  const [showAllPrompts, setShowAllPrompts] = useState(false);
  const [showAllThemes, setShowAllThemes] = useState(false);

  const [editorInitial, setEditorInitial] = useState<PromptFormValues | null>(null);
  const [viewingItem, setViewingItem] = useState<PromptItem | null>(null);
  const [movingItem, setMovingItem] = useState<PromptItem | null>(null);
  const [movingBusy, setMovingBusy] = useState(false);
  const [zoomedMedia, setZoomedMedia] = useState<{ url: string; caption: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastBackupNotice, setLastBackupNotice] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string>('');
  const [seedingPrompts, setSeedingPrompts] = useState(false);
  const [seedingThemes, setSeedingThemes] = useState(false);
  const [restoringLegacy, setRestoringLegacy] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const appearanceSaveTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const driveSyncAttemptedRef = useRef(false);
  const legacyMigrationAttemptedRef = useRef(false);
  const promptsGridRef = useRef<HTMLDivElement | null>(null);
  const themesGridRef = useRef<HTMLDivElement | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(''), 3200);
  };

  const stampAutoBackupTime = () => {
    const t = new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setLastBackupNotice(`Đã tự động sao lưu lúc ${t}`);
  };

  // Track visible 100vh scrollytelling section for fixed glass navbar & vertical progress rail
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveScene(entry.target.id as SceneId);
          }
        }
      },
      { threshold: 0.34 }
    );

    WORKSPACE_SCENES.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  // Load / subscribe shared collaborative prompts & automatic cloud backup logs
  useEffect(() => {
    driveSyncAttemptedRef.current = false;
    legacyMigrationAttemptedRef.current = false;
    setItemsLoaded(false);

    if (isAccountMode) {
      let cancelled = false;
      void fetchAccountVaultBootstrap()
        .then((boot) => {
          if (cancelled) return;
          setItems(boot.items);
          setDraft(boot.draft);
          setBackupLogs(boot.backups);
          if (boot.appearance) {
            onAppearanceLocalUpdate({ ...DEFAULT_APPEARANCE_LIGHT, ...boot.appearance });
          }
          setItemsLoaded(true);
        })
        .catch(() => {
          if (!cancelled) setItemsLoaded(true);
        });
      return () => {
        cancelled = true;
      };
    }

    let active = true;
    let firestoreReceived = false;

    // Fetch server-side shared vault mirror only as a fast initial fallback before Firestore snapshot arrives
    void fetch('/api/shared-vault/bootstrap')
      .then((res) => (res.ok ? res.json() : null))
      .then((boot: { items?: PromptItem[] } | null) => {
        if (!active || firestoreReceived || !boot || !Array.isArray(boot.items) || boot.items.length === 0) {
          return;
        }
        setItems(boot.items);
      })
      .catch(() => {
        // Non-fatal
      });

    const unsubItems = subscribePromptItems(
      uid,
      (nextItems) => {
        firestoreReceived = true;
        setItems(nextItems);
        setItemsLoaded(true);
      },
      () => {
        setItemsLoaded(true);
      }
    );
    const unsubDraft = subscribePromptDraft(
      uid,
      (nextDraft) => {
        setDraft(nextDraft);
      },
      () => {
        // Ignore transient or post-logout draft subscription errors
      }
    );
    const unsubLogs = subscribeAutoBackupLogs(
      uid,
      (nextLogs) => {
        setBackupLogs(nextLogs);
      },
      () => {
        // Ignore transient or post-logout backup log subscription errors
      }
    );

    return () => {
      active = false;
      unsubItems();
      unsubDraft();
      unsubLogs();
    };
  }, [uid, isAccountMode]);

  const handleRestoreLegacyData = async () => {
    setRestoringLegacy(true);
    try {
      const result = await migrateLegacyUserItemsToShared(uid, items);
      if (result.migratedItemsCount > 0 || result.syncedMediaCount > 0) {
        stampAutoBackupTime();
        const parts: string[] = [];
        if (result.migratedItemsCount > 0) parts.push(`${result.migratedItemsCount} mục prompt/link/lệnh`);
        if (result.syncedMediaCount > 0) parts.push(`${result.syncedMediaCount} ảnh tải lên`);
        showToast(`Đã khôi phục & sao lưu ${parts.join(' và ')} vào bộ nhớ chung cho mọi thiết bị.`);
      } else {
        stampAutoBackupTime();
        showToast('Tất cả prompt lệnh, link và ảnh tải lên đã được đồng bộ đầy đủ.');
      }
      return result;
    } finally {
      setRestoringLegacy(false);
    }
  };

  // Sequential startup restoration & sync:
  // 1) Restore all legacy per-user prompts, commands, links & uploaded images into /shared_items & /shared_media
  // 2) Ensure the 11 curated Drive "LỆNH CHUYỂN SINH - NÂNG CẤP" prompts exist if missing
  useEffect(() => {
    if (!itemsLoaded || legacyMigrationAttemptedRef.current) return;
    legacyMigrationAttemptedRef.current = true;
    driveSyncAttemptedRef.current = true;

    const storageKey = 'atelier_drive_sync_cameo_chuyensinh_shared_v1';
    const existingIds = new Set(items.map((item) => item.id));

    if (isAccountMode) {
      const accountArchiveKey = 'atelier_drive_archive_bundle_v1_account_done';
      const alreadyHasDriveItems = items.some((item) => item.id.startsWith('drive_cs_'));
      let archiveDone = false;
      try {
        archiveDone = window.localStorage.getItem(accountArchiveKey) === 'done';
      } catch {
        archiveDone = false;
      }
      if (alreadyHasDriveItems && archiveDone) return;

      void (async () => {
        try {
          const createdList: PromptItem[] = [];
          if (!alreadyHasDriveItems) {
            const { DRIVE_CHUYEN_SINH_PROMPTS } = await import('../data/driveChuyenSinhPrompts');
            for (const entry of DRIVE_CHUYEN_SINH_PROMPTS) {
              if (existingIds.has(entry.id)) continue;
              const created = await createAccountPromptItem(
                {
                  editingItemId: '',
                  section: entry.section,
                  characterName: entry.characterName,
                  title: entry.title,
                  itemType: entry.itemType,
                  category: entry.category || 'Chuyển Sinh',
                  promptText: entry.promptText,
                  negativePrompt: entry.negativePrompt,
                  url: entry.url,
                  notes: entry.notes,
                  tagsText: entry.tagsText,
                  mediaItems: [],
                  pinned: entry.pinned,
                },
                entry.id
              );
              if (created) {
                createdList.push(created);
                existingIds.add(created.id);
              }
            }
          }

          if (!archiveDone) {
            const res = await fetch('/data/drive-archive-items-v1.json');
            if (res.ok) {
              const bundle = (await res.json()) as {
                items?: Array<{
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
                }>;
              };
              for (const entry of bundle.items || []) {
                if (existingIds.has(entry.id)) continue;
                const created = await createAccountPromptItem(
                  {
                    editingItemId: '',
                    section: entry.section,
                    characterName: entry.characterName,
                    title: entry.title,
                    itemType: entry.itemType,
                    category: entry.category || 'Khác',
                    promptText: entry.promptText || '',
                    negativePrompt: entry.negativePrompt || '',
                    url: entry.url || '',
                    notes: entry.notes || '',
                    tagsText: (entry.tags || []).join(', '),
                    mediaItems: entry.mediaItems || [],
                    pinned: Boolean(entry.pinned),
                  },
                  entry.id
                );
                if (created) {
                  createdList.push(created);
                  existingIds.add(created.id);
                }
              }
              try {
                window.localStorage.setItem(accountArchiveKey, 'done');
              } catch {
                // Ignore storage quota errors
              }
            }
          }

          if (createdList.length > 0) {
            setItems((prev) => [...createdList, ...prev]);
            const log = await recordAccountBackupLog(
              `Tự động sao lưu: Nhập ${createdList.length} mục prompt, link, theme từ Drive`,
              existingIds.size
            );
            setBackupLogs((prev) => [log, ...prev]);
            stampAutoBackupTime();
            showToast(`Đã cập nhật thêm ${createdList.length} mục prompt, link, theme và ảnh từ Drive.`);
          }
        } catch {
          driveSyncAttemptedRef.current = false;
        }
      })();
      return;
    }

    void (async () => {
      try {
        // Step 1: Restore all legacy prompts, commands, links & uploaded images first
        const { migratedItemsCount, syncedMediaCount } = await migrateLegacyUserItemsToShared(
          uid,
          items
        );
        if (migratedItemsCount > 0 || syncedMediaCount > 0) {
          stampAutoBackupTime();
          const parts: string[] = [];
          if (migratedItemsCount > 0) parts.push(`${migratedItemsCount} mục prompt/link/lệnh`);
          if (syncedMediaCount > 0) parts.push(`${syncedMediaCount} ảnh đính kèm`);
          showToast(`Đã khôi phục & đồng bộ ${parts.join(' và ')} vào bộ nhớ công khai chung.`);
        }

        // Step 2: Sync curated Drive Chuyển Sinh prompts if missing
        const alreadyHasDriveItems = items.some((item) => item.id.startsWith('drive_cs_'));
        let driveFlagDone = false;
        try {
          driveFlagDone = window.localStorage.getItem(storageKey) === 'done' && alreadyHasDriveItems;
        } catch {
          driveFlagDone = alreadyHasDriveItems;
        }

        if (!alreadyHasDriveItems && !driveFlagDone) {
          const addedCount = await syncDriveChuyenSinhPrompts(uid, existingIds);
          try {
            window.localStorage.setItem(storageKey, 'done');
          } catch {
            // Ignore storage quota errors
          }
          if (addedCount > 0) {
            stampAutoBackupTime();
            showToast(
              `Đã tự động thêm ${addedCount} lệnh Chuyển Sinh (Hành tinh nhỏ của Cá Mèo) vào bộ nhớ công khai chung.`
            );
          }
        }

        // Step 3: One-time sync of the full Drive Archive bundle (prompts, links, themes, Thẻ 1 Creators & 29 embedded images)
        const archiveSyncKey = 'atelier_drive_archive_bundle_v3_done';
        let archiveFlagDone = false;
        try {
          archiveFlagDone = window.localStorage.getItem(archiveSyncKey) === 'done';
        } catch {
          archiveFlagDone = false;
        }

        if (!archiveFlagDone) {
          const result = await syncDriveArchiveBundleToShared(uid, items);
          try {
            window.localStorage.setItem(archiveSyncKey, 'done');
          } catch {
            // Ignore storage quota errors
          }
          if (result.createdCount > 0 || result.updatedCount > 0) {
            stampAutoBackupTime();
            showToast(
              `Đã cập nhật ${result.createdCount} mục mới, chuẩn hóa ${result.updatedCount} mục & tải ${result.mediaCount} ảnh từ Drive.`
            );
          }
        }
      } catch {
        legacyMigrationAttemptedRef.current = false;
        driveSyncAttemptedRef.current = false;
      }
    })();
  }, [itemsLoaded, items, uid, isAccountMode]);

  const glideToScene = (
    targetId: SceneId,
    e?: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>
  ) => {
    e?.preventDefault();
    setMobileNavOpen(false);
    if (targetId === 'ws-vault') {
      smoothScrollToTop(700);
    } else {
      smoothScrollToId(targetId, 0, 920, 'power3InOut');
    }
  };

  const handleAppearanceChange = (
    next: Omit<AppearanceSettings, 'uid' | 'updatedAt'>,
    label?: string
  ) => {
    onAppearanceLocalUpdate(next);
    if (appearanceSaveTimerRef.current) {
      window.clearTimeout(appearanceSaveTimerRef.current);
    }
    appearanceSaveTimerRef.current = window.setTimeout(async () => {
      try {
        if (isAccountMode) {
          await saveAccountAppearance(next);
          stampAutoBackupTime();
          if (label) {
            const log = await recordAccountBackupLog(`Tự động sao lưu: ${label}`, items.length);
            setBackupLogs((prev) => [log, ...prev]);
          }
        } else {
          await saveAppearanceSettings(uid, next);
          stampAutoBackupTime();
          if (label) {
            await recordAutoBackupLog(uid, `Tự động sao lưu: ${label}`, items.length);
          }
        }
      } catch {
        // Non-fatal if user signed out before debounce timer fired
      }
    }, 380);
  };

  // Partition vault items into Page 1 (Prompt Lệnh) & Page 2 (Theme Giao Diện Chat)
  const promptSectionItems = useMemo(
    () => items.filter((item) => (item.section ?? 'prompt') === 'prompt'),
    [items]
  );

  const chatThemeItems = useMemo(
    () => items.filter((item) => item.section === 'chat_theme'),
    [items]
  );

  const normalizeCreatorKey = (name: string) => {
    const trimmed = name.trim().toLowerCase();
    if (trimmed === 'fleuer de pivoine') return 'fleur de pivoine';
    return trimmed;
  };

  // Scope Prompt Creators to the currently selected category so counts & Creator pills match every tab accurately
  const categoryScopedPromptItems = useMemo(
    () => promptSectionItems.filter((item) => matchesPromptSubCategory(item.category, selectedCategory)),
    [promptSectionItems, selectedCategory]
  );

  const allPromptCreatorCount = useMemo(() => {
    const keys = new Set<string>();
    for (const item of promptSectionItems) {
      const key = normalizeCreatorKey(item.characterName);
      if (key) keys.add(key);
    }
    return keys.size;
  }, [promptSectionItems]);

  const characterSummaries = useMemo(() => {
    const map = new Map<
      string,
      { name: string; total: number; promptCount: number; linkCount: number; latestMs: number }
    >();
    for (const item of categoryScopedPromptItems) {
      const key = normalizeCreatorKey(item.characterName);
      if (!key) continue;
      const existing = map.get(key) ?? {
        name: item.characterName.trim(),
        total: 0,
        promptCount: 0,
        linkCount: 0,
        latestMs: 0,
      };
      existing.total += 1;
      if (item.promptText.trim()) existing.promptCount += 1;
      if (item.url.trim()) existing.linkCount += 1;
      const updatedMs = item.updatedAt?.toMillis?.() ?? item.updatedAtMs ?? 0;
      if (updatedMs > existing.latestMs) existing.latestMs = updatedMs;
      map.set(key, existing);
    }
    return Array.from(map.values()).sort(
      (a, b) => b.total - a.total || a.name.localeCompare(b.name, 'vi')
    );
  }, [categoryScopedPromptItems]);

  const themeCreatorSummaries = useMemo(() => {
    const map = new Map<string, { name: string; total: number; latestMs: number }>();
    for (const item of chatThemeItems) {
      const key = normalizeCreatorKey(item.characterName);
      if (!key) continue;
      const existing = map.get(key) ?? {
        name: item.characterName.trim(),
        total: 0,
        latestMs: 0,
      };
      existing.total += 1;
      const updatedMs = item.updatedAt?.toMillis?.() ?? item.updatedAtMs ?? 0;
      if (updatedMs > existing.latestMs) existing.latestMs = updatedMs;
      map.set(key, existing);
    }
    return Array.from(map.values()).sort(
      (a, b) => b.total - a.total || a.name.localeCompare(b.name, 'vi')
    );
  }, [chatThemeItems]);

  const allUniqueCreatorNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      const key = normalizeCreatorKey(item.characterName);
      if (key && !map.has(key)) {
        map.set(key, item.characterName.trim());
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [items]);

  // Reset selected Creator if the newly chosen category no longer contains that Creator
  useEffect(() => {
    if (selectedCharacter === 'all') return;
    const selectedKey = normalizeCreatorKey(selectedCharacter);
    const existsInCategory = characterSummaries.some(
      (c) => normalizeCreatorKey(c.name) === selectedKey
    );
    if (!existsInCategory) {
      setSelectedCharacter('all');
    }
  }, [selectedCategory, characterSummaries, selectedCharacter]);

  // Reset selected Theme Creator if that Creator no longer has any themes
  useEffect(() => {
    if (selectedThemeCreator === 'all') return;
    const selectedKey = normalizeCreatorKey(selectedThemeCreator);
    const existsInThemes = themeCreatorSummaries.some(
      (c) => normalizeCreatorKey(c.name) === selectedKey
    );
    if (!existsInThemes) {
      setSelectedThemeCreator('all');
    }
  }, [themeCreatorSummaries, selectedThemeCreator]);

  const promptSubCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: promptSectionItems.length,
    };
    for (const subCat of PROMPT_SUBCATEGORIES) {
      counts[subCat] = 0;
    }
    for (const item of promptSectionItems) {
      if (NAMED_PROMPT_SUBCATEGORIES.has(item.category)) {
        counts[item.category] = (counts[item.category] ?? 0) + 1;
      } else {
        counts['Khác'] = (counts['Khác'] ?? 0) + 1;
      }
    }
    return counts;
  }, [promptSectionItems]);

  const promptTypeCounts = useMemo(() => {
    const selectedKey = selectedCharacter === 'all' ? '' : normalizeCreatorKey(selectedCharacter);
    const counts: Record<TypeFilter, number> = {
      all: 0,
      prompt: 0,
      link: 0,
      both: 0,
    };
    for (const item of promptSectionItems) {
      if (selectedKey && normalizeCreatorKey(item.characterName) !== selectedKey) continue;
      if (!matchesPromptSubCategory(item.category, selectedCategory)) continue;
      counts.all += 1;
      if (item.itemType === 'prompt' || item.itemType === 'link' || item.itemType === 'both') {
        counts[item.itemType] += 1;
      }
    }
    return counts;
  }, [promptSectionItems, selectedCharacter, selectedCategory]);

  useEffect(() => {
    setShowAllPrompts(false);
  }, [searchQuery, selectedCharacter, selectedCategory, typeFilter, sortBy]);

  useEffect(() => {
    setShowAllThemes(false);
  }, [themeSearchQuery, selectedThemeCreator]);

  const filteredPrompts = useMemo(() => {
    const selectedKey = selectedCharacter === 'all' ? '' : normalizeCreatorKey(selectedCharacter);
    return promptSectionItems
      .filter((item) => {
        if (selectedKey && normalizeCreatorKey(item.characterName) !== selectedKey) return false;
        if (!matchesPromptSubCategory(item.category, selectedCategory)) return false;
        if (typeFilter !== 'all' && item.itemType !== typeFilter) return false;
        return matchesSearchQuery(
          [
            item.characterName,
            item.title,
            item.category,
            item.promptText,
            item.negativePrompt,
            item.url,
            item.notes,
            item.tags.join(' '),
            Array.isArray(item.mediaItems)
              ? item.mediaItems.map((m) => m.caption).join(' ')
              : '',
          ],
          searchQuery
        );
      })
      .sort((a, b) => {
        const ta = a.updatedAt?.toMillis?.() ?? a.updatedAtMs ?? 0;
        const tb = b.updatedAt?.toMillis?.() ?? b.updatedAtMs ?? 0;
        if (sortBy === 'most_used') {
          return b.copyCount - a.copyCount || tb - ta;
        }
        if (sortBy === 'alpha') {
          return a.characterName.localeCompare(b.characterName) || a.title.localeCompare(b.title);
        }
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return tb - ta;
      });
  }, [promptSectionItems, searchQuery, selectedCharacter, selectedCategory, typeFilter, sortBy]);

  const filteredChatThemes = useMemo(() => {
    const selectedKey =
      selectedThemeCreator === 'all' ? '' : normalizeCreatorKey(selectedThemeCreator);
    return chatThemeItems
      .filter((item) => {
        if (selectedKey && normalizeCreatorKey(item.characterName) !== selectedKey) return false;
        return matchesSearchQuery(
          [
            item.characterName,
            item.title,
            item.category,
            item.promptText,
            item.negativePrompt,
            item.url,
            item.notes,
            item.tags.join(' '),
            Array.isArray(item.mediaItems)
              ? item.mediaItems.map((m) => m.caption).join(' ')
              : '',
          ],
          themeSearchQuery
        );
      })
      .sort((a, b) => {
        const ta = a.updatedAt?.toMillis?.() ?? a.updatedAtMs ?? 0;
        const tb = b.updatedAt?.toMillis?.() ?? b.updatedAtMs ?? 0;
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return tb - ta;
      });
  }, [chatThemeItems, themeSearchQuery, selectedThemeCreator]);

  const visiblePrompts = useMemo(
    () => (showAllPrompts ? filteredPrompts : filteredPrompts.slice(0, INITIAL_VISIBLE_ITEMS)),
    [filteredPrompts, showAllPrompts]
  );

  const visibleChatThemes = useMemo(
    () => (showAllThemes ? filteredChatThemes : filteredChatThemes.slice(0, INITIAL_VISIBLE_ITEMS)),
    [filteredChatThemes, showAllThemes]
  );

  const scrollToContainerTopIfAbove = (ref: React.RefObject<HTMLDivElement | null>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < 110) {
      const targetY = Math.max(0, window.scrollY + rect.top - 110);
      window.scrollTo({ top: targetY, behavior: 'smooth' });
    }
  };

  const handleCollapsePrompts = () => {
    setShowAllPrompts(false);
    window.requestAnimationFrame(() => scrollToContainerTopIfAbove(promptsGridRef));
  };

  const handleCollapseThemes = () => {
    setShowAllThemes(false);
    window.requestAnimationFrame(() => scrollToContainerTopIfAbove(themesGridRef));
  };

  const pinnedPromptCount = useMemo(
    () => promptSectionItems.filter((i) => i.pinned).length,
    [promptSectionItems]
  );

  const pinnedThemeCount = useMemo(
    () => chatThemeItems.filter((i) => i.pinned).length,
    [chatThemeItems]
  );

  const totalPinnedCount = useMemo(() => items.filter((i) => i.pinned).length, [items]);

  const openNewEditor = (
    targetSection: VaultSection = 'prompt',
    presetCharacterName = '',
    presetCategory = ''
  ) => {
    const resolvedCategory =
      targetSection === 'chat_theme'
        ? presetCategory || 'Khác'
        : presetCategory || (selectedCategory !== 'all' ? selectedCategory : 'Khác');

    setEditorInitial({
      ...EMPTY_PROMPT_FORM,
      section: targetSection,
      category: resolvedCategory,
      characterName:
        presetCharacterName ||
        (targetSection === 'prompt'
          ? selectedCharacter !== 'all'
            ? selectedCharacter
            : ''
          : selectedThemeCreator !== 'all'
            ? selectedThemeCreator
            : ''),
    });
  };

  const openEditEditor = (item: PromptItem) => {
    setViewingItem(null);
    setEditorInitial({
      editingItemId: item.id,
      section: item.section ?? 'prompt',
      characterName: item.characterName,
      title: item.title,
      itemType: item.itemType,
      category: item.category,
      promptText: item.promptText,
      negativePrompt: item.negativePrompt,
      url: item.url,
      notes: item.notes,
      tagsText: item.tags.join(', '),
      mediaItems: Array.isArray(item.mediaItems) ? item.mediaItems : [],
      pinned: item.pinned,
    });
  };

  const handleResumeDraft = () => {
    if (!draft) return;
    setEditorInitial({
      editingItemId: draft.editingItemId || '',
      section: draft.section ?? 'prompt',
      characterName: draft.characterName || '',
      title: draft.title || '',
      itemType: draft.itemType || 'both',
      category: draft.category || 'Khác',
      promptText: draft.promptText || '',
      negativePrompt: draft.negativePrompt || '',
      url: draft.url || '',
      notes: draft.notes || '',
      tagsText: draft.tagsText || '',
      mediaItems: Array.isArray(draft.mediaItems) ? draft.mediaItems : [],
      pinned: false,
    });
  };

  const handleCopyText = async (item: PromptItem, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(`${item.id}_${label}`);
      window.setTimeout(() => setCopiedId(null), 1600);
      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, copyCount: it.copyCount + 1 } : it))
      );
      if (isAccountMode) {
        await incrementAccountPromptCopy(item.id);
      } else {
        await incrementPromptCopyCount(uid, item.id, item.copyCount);
      }
      stampAutoBackupTime();
      showToast(`Đã sao chép ${label}.`);
    } catch {
      showToast('Không thể truy cập bộ nhớ tạm của trình duyệt.');
    }
  };

  const handleTogglePin = async (item: PromptItem) => {
    const nextPinned = !item.pinned;
    setItems((prev) =>
      prev.map((it) =>
        it.id === item.id ? { ...it, pinned: nextPinned, updatedAtMs: Date.now() } : it
      )
    );
    if (isAccountMode) {
      await toggleAccountPromptPin(item.id, nextPinned);
    } else {
      await togglePromptPin(uid, item.id, nextPinned);
      await recordAutoBackupLog(
        uid,
        `Tự động sao lưu: ${item.pinned ? 'Bỏ ghim' : 'Ghim'} "${item.title.slice(0, 60)}"`,
        items.length
      );
    }
    stampAutoBackupTime();
    showToast(item.pinned ? 'Đã bỏ ghim mục này.' : 'Đã ghim lên đầu danh sách.');
  };

  const handleDeleteItem = async (item: PromptItem) => {
    const remainingItems = items.filter((it) => it.id !== item.id);
    // Immediately remove the deleted item and close its detail modal so UI updates instantaneously
    setItems(remainingItems);
    setConfirmDeleteId(null);
    if (viewingItem?.id === item.id) setViewingItem(null);
    if (movingItem?.id === item.id) setMovingItem(null);

    if (
      selectedCharacter !== 'all' &&
      item.characterName === selectedCharacter &&
      !remainingItems.some(
        (it) => (it.section ?? 'prompt') === 'prompt' && it.characterName === selectedCharacter
      )
    ) {
      setSelectedCharacter('all');
    }

    try {
      if (isAccountMode) {
        await deleteAccountPromptItem(item.id);
      } else {
        await deletePromptItem(uid, item.id);
      }

      if (Array.isArray(item.mediaItems)) {
        for (const m of item.mediaItems) {
          if (m.id) {
            void deleteItemMediaBlob(uid, m.id);
            if (item.uid && item.uid !== uid) {
              void deleteItemMediaBlob(item.uid, m.id);
            }
            if (m.kind === 'image') {
              void deleteSharedMediaAsset(m.id);
            }
          }
        }
      }

      if (isAccountMode) {
        const log = await recordAccountBackupLog(
          `Tự động sao lưu: Xóa "${item.title.slice(0, 60)}"`,
          remainingItems.length
        );
        setBackupLogs((prev) => [log, ...prev]);
      } else {
        await recordAutoBackupLog(
          uid,
          `Tự động sao lưu: Xóa "${item.title.slice(0, 60)}"`,
          remainingItems.length
        );
      }

      stampAutoBackupTime();
      showToast('Đã xóa vĩnh viễn mục này cùng toàn bộ nội dung và ảnh đính kèm.');
    } catch {
      // Restore item in UI only if server/Firestore delete actually failed
      setItems((prev) => (prev.some((it) => it.id === item.id) ? prev : [item, ...prev]));
      showToast('Không thể xóa mục này lúc này. Vui lòng thử lại.');
    }
  };

  const handleMoveItem = async (
    item: PromptItem,
    nextSection: VaultSection,
    nextCategory: string
  ) => {
    setMovingBusy(true);
    try {
      const destLabel =
        nextSection === 'chat_theme'
          ? 'Theme Giao Diện Chat'
          : `Prompt Lệnh · ${nextCategory}`;

      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? { ...it, section: nextSection, category: nextCategory, updatedAtMs: Date.now() }
            : it
        )
      );

      if (isAccountMode) {
        await moveAccountPromptItem(item.id, nextSection, nextCategory);
        const log = await recordAccountBackupLog(
          `Tự động sao lưu: Chuyển "${item.title.slice(0, 50)}" sang ${destLabel}`,
          items.length
        );
        setBackupLogs((prev) => [log, ...prev]);
      } else {
        await movePromptItemDestination(uid, item.id, nextSection, nextCategory);
        await recordAutoBackupLog(
          uid,
          `Tự động sao lưu: Chuyển "${item.title.slice(0, 50)}" sang ${destLabel}`,
          items.length
        );
      }

      if (viewingItem?.id === item.id) {
        setViewingItem({ ...viewingItem, section: nextSection, category: nextCategory });
      }
      setMovingItem(null);
      stampAutoBackupTime();
      showToast(`Đã chuyển "${item.title.slice(0, 42)}" sang ${destLabel}.`);
    } catch {
      showToast('Không thể chuyển mục lúc này. Vui lòng thử lại.');
    } finally {
      setMovingBusy(false);
    }
  };

  const handleSeedPrompts = async () => {
    setSeedingPrompts(true);
    try {
      if (isAccountMode) {
        const samples: PromptFormValues[] = [
          {
            editingItemId: '',
            section: 'prompt',
            characterName: 'Kaelen — Kiếm Sĩ Sương Mù',
            title: 'Khởi đầu xuyên không kiếm hiệp ánh sáng điện ảnh',
            itemType: 'both',
            category: 'Chuyển Sinh',
            promptText:
              'Editorial cinematic portrait of a weathered silver-haired swordsman in a charcoal wool cloak, standing beside a tall rain-streaked stone window at dawn, dramatic natural side lighting --ar 3:4 --v 6.1',
            negativePrompt: 'plastic skin, overly saturated neon, blurry eyes',
            url: 'https://docs.midjourney.com/docs/character-reference',
            notes: 'Dùng kèm --cref để giữ nhất quán khuôn mặt qua nhiều bối cảnh.',
            tagsText: 'chuyển sinh, kiếm sĩ, điện ảnh',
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
              'Bạn nhập vai Linh Đan, 26 tuổi, nghệ nhân làm gốm thủ công tại xưởng nhỏ ven sông Hồng. Cách nói chuyện điềm tĩnh, tinh tế, ấm áp.',
            negativePrompt: 'Không dùng ngôn ngữ quá kịch tính.',
            url: '',
            notes: 'Phù hợp dùng làm System Prompt nhập vai RPG.',
            tagsText: 'game, nhập vai, system prompt',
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
              'OOC: Hãy dừng lặp lại cấu trúc câu từ các lượt trước, giữ đúng tính cách Creator đã thiết lập và chỉ mô tả hành động/lời thoại của Creator của bạn.',
            negativePrompt: 'Không thoát vai đột ngột.',
            url: 'https://docs.sillytavern.app/usage/prompts/',
            notes: 'Dùng chèn nhanh khi Creator bị lặp thoại.',
            tagsText: 'fix, chống lặp, sửa lỗi',
            mediaItems: [],
            pinned: false,
          },
        ];
        const added: PromptItem[] = [];
        for (const s of samples) {
          const item = await createAccountPromptItem(s);
          if (item) added.push(item);
        }
        setItems((prev) => [...added, ...prev]);
        const log = await recordAccountBackupLog(
          'Tự động sao lưu: Tạo 3 mẫu prompt Creator gợi ý',
          items.length + added.length
        );
        setBackupLogs((prev) => [log, ...prev]);
      } else {
        await seedSampleCharacters(uid);
      }
      stampAutoBackupTime();
      showToast('Đã tạo 3 mẫu prompt Creator gợi ý và tự động sao lưu.');
    } finally {
      setSeedingPrompts(false);
    }
  };

  const handleSeedThemes = async () => {
    setSeedingThemes(true);
    try {
      if (isAccountMode) {
        const samples: PromptFormValues[] = [
          {
            editingItemId: '',
            section: 'chat_theme',
            characterName: 'SillyTavern / Chat RPG',
            title: 'Theme Rừng Nắng & Viền Vàng Ánh Sao',
            itemType: 'prompt',
            category: 'Khác',
            promptText: `:root {\n  --chat-bg: rgba(24, 18, 12, 0.72);\n  --gold-border: rgba(246, 213, 134, 0.52);\n}`,
            negativePrompt: 'Tránh để độ mờ nền quá cao.',
            url: '',
            notes: 'Dán vào Custom CSS của SillyTavern.',
            tagsText: 'theme, glassmorphism, vàng gold',
            mediaItems: [],
            pinned: true,
          },
        ];
        const added: PromptItem[] = [];
        for (const s of samples) {
          const item = await createAccountPromptItem(s);
          if (item) added.push(item);
        }
        setItems((prev) => [...added, ...prev]);
        const log = await recordAccountBackupLog(
          'Tự động sao lưu: Tạo mẫu Theme Giao Diện Chat',
          items.length + added.length
        );
        setBackupLogs((prev) => [log, ...prev]);
      } else {
        await seedSampleChatThemes(uid);
      }
      stampAutoBackupTime();
      showToast('Đã tạo mẫu Theme Giao Diện Chat và tự động sao lưu.');
    } finally {
      setSeedingThemes(false);
    }
  };

  const handleSignOut = async () => {
    if (appearanceSaveTimerRef.current) {
      window.clearTimeout(appearanceSaveTimerRef.current);
      appearanceSaveTimerRef.current = null;
    }
    onLockVault();
    try {
      if (isAccountMode) {
        await logoutAccount();
      } else {
        await signOut(auth);
      }
    } catch {
      // Ignore sign-out network errors after locking local session
    }
  };

  // Always display the connected default 3-scene woodland backdrop
  const isDark = appearance.mode === 'dark';
  const accentTextColor = getContrastTextForHex(appearance.accentColor);
  const cardBg = hexToRgba(appearance.surfaceColor, isDark ? 0.82 : 0.92);
  const codeBlockBg = isDark ? 'rgba(0, 0, 0, 0.34)' : 'rgba(15, 23, 42, 0.055)';
  const cardBorderClass = isDark ? 'border-amber-200/30' : 'border-amber-600/25';
  const cardMutedStyle = { opacity: 0.74 };
  const activeMotion = 'both' as const;

  const hasResumableDraft = Boolean(
    draft &&
      (draft.title.trim() ||
        draft.promptText.trim() ||
        draft.url.trim() ||
        (draft.mediaItems && draft.mediaItems.length > 0))
  );

  // Reusable gold-framed card renderer for both Prompt Lệnh & Theme Giao Diện Chat
  const renderVaultCard = (item: PromptItem, isChatThemeCard = false) => {
    const safeHref = getSafeExternalHref(item.url);
    const promptCopied = copiedId === `${item.id}_prompt`;
    const linkCopied = copiedId === `${item.id}_link`;
    const mediaList: MediaAttachment[] = Array.isArray(item.mediaItems) ? item.mediaItems : [];
    const imageCount = mediaList.filter((m) => m.kind === 'image').length;
    const videoCount = mediaList.filter((m) => m.kind === 'video').length;

    return (
      <motion.article
        key={item.id}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
        className="gold-frame-soft rounded-2xl p-3.5 sm:p-4 backdrop-blur-xl flex flex-col justify-between gap-2.5 transition-all"
        style={{ backgroundColor: cardBg, color: appearance.textColor }}
      >
        <GoldFrameSparkles density="minimal" />

        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div
              className="flex flex-wrap items-center gap-1.5 text-xs min-w-0"
              style={cardMutedStyle}
            >
              <button
                type="button"
                onClick={() => {
                  if (isChatThemeCard) {
                    setSelectedThemeCreator(item.characterName);
                  } else {
                    setSelectedCharacter(item.characterName);
                  }
                }}
                className="font-semibold hover:underline underline-offset-2 truncate max-w-[200px] cursor-pointer px-1 rounded"
                style={{ color: appearance.accentColor, opacity: 1 }}
                title={`Lọc theo Creator ${item.characterName}`}
              >
                {item.characterName}
              </button>
              {!isChatThemeCard ? (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedCategory(
                        NAMED_PROMPT_SUBCATEGORIES.has(item.category) ? item.category : 'Khác'
                      )
                    }
                    className="px-2 py-0.5 rounded-full border border-amber-300/35 bg-amber-200/10 text-[11px] font-medium hover:border-amber-200/75 cursor-pointer"
                    style={{ opacity: 1 }}
                    title={`Lọc theo mục ${item.category}`}
                  >
                    {item.category}
                  </button>
                </>
              ) : (
                item.category &&
                item.category !== 'Khác' &&
                !REMOVED_CHAT_THEME_CATEGORIES.has(item.category) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{item.category}</span>
                  </>
                )
              )}
              <span aria-hidden="true">·</span>
              <span>{itemTypeLabel(item.itemType, isChatThemeCard)}</span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setMovingItem(item)}
                aria-label="Chuyển sang mục lớn khác"
                title="Chuyển sang mục lớn khác"
                className="p-1.5 rounded-lg opacity-65 hover:opacity-100 hover:text-[#fce29f] cursor-pointer"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleTogglePin(item)}
                aria-label={item.pinned ? 'Bỏ ghim' : 'Ghim lên đầu'}
                title={item.pinned ? 'Bỏ ghim' : 'Ghim lên đầu'}
                className="p-1.5 rounded-lg cursor-pointer"
                style={{
                  opacity: item.pinned ? 1 : 0.55,
                  color: item.pinned ? appearance.accentColor : undefined,
                }}
              >
                <Pin className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => openEditEditor(item)}
                aria-label="Chỉnh sửa"
                title="Chỉnh sửa"
                className="p-1.5 rounded-lg opacity-65 hover:opacity-100 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(item.id)}
                aria-label="Xóa mục"
                title="Xóa mục"
                className="p-1.5 rounded-lg opacity-65 hover:opacity-100 hover:text-red-500 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <h3 className="text-base font-semibold leading-snug tracking-tight">
            <button
              type="button"
              onClick={() => setViewingItem(item)}
              className="text-left hover:underline underline-offset-4 cursor-pointer rounded"
            >
              {item.title}
            </button>
          </h3>

          {/* Attached Illustration Images & Video Preview Strip (Click to inspect full media & details) */}
          {mediaList.length > 0 && (
            <button
              type="button"
              onClick={() => setViewingItem(item)}
              className="block w-full text-left space-y-2 rounded-xl p-1.5 -mx-1.5 hover:bg-amber-200/10 cursor-pointer"
              title="Bấm để xem ảnh, video minh họa & mô tả chi tiết"
            >
              <div
                className={`grid gap-2 ${
                  mediaList.length === 1
                    ? 'grid-cols-1'
                    : mediaList.length === 2
                      ? 'grid-cols-2'
                      : 'grid-cols-3'
                }`}
              >
                {mediaList.slice(0, 3).map((m) => (
                  <MediaAttachmentView
                    key={m.id}
                    uid={uid}
                    ownerUid={item.uid}
                    item={m}
                    mode="thumb"
                  />
                ))}
              </div>
              <div className="flex items-center justify-between text-[11px] px-1" style={cardMutedStyle}>
                <span className="inline-flex items-center gap-2">
                  {imageCount > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <ImageIcon className="w-3 h-3" />
                      {imageCount} ảnh
                    </span>
                  )}
                  {videoCount > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Film className="w-3 h-3" />
                      {videoCount} video
                    </span>
                  )}
                </span>
                <span style={{ color: appearance.accentColor, opacity: 1 }}>
                  {mediaList.length > 3 ? `+${mediaList.length - 3} tệp nữa · ` : ''}Bấm xem chi tiết
                </span>
              </div>
            </button>
          )}

          {item.promptText && (
            <div
              onClick={() => setViewingItem(item)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setViewingItem(item);
                }
              }}
              className={`rounded-xl border p-2.5 text-xs leading-relaxed font-mono cursor-pointer hover:border-amber-300/65 transition-colors ${cardBorderClass}`}
              style={{ backgroundColor: codeBlockBg }}
            >
              <p className="line-clamp-3 whitespace-pre-wrap break-words">{item.promptText}</p>
            </div>
          )}

          {safeHref && (
            <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium hover:underline underline-offset-4 truncate"
                style={{ color: appearance.accentColor }}
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{formatHost(safeHref)}</span>
                <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
              </a>
              <button
                type="button"
                onClick={() => void handleCopyText(item, safeHref, 'link')}
                className="px-2 py-1 rounded-md text-[11px] opacity-75 hover:opacity-100 cursor-pointer whitespace-nowrap shrink-0"
              >
                {linkCopied ? 'Đã chép link' : 'Chép link'}
              </button>
            </div>
          )}

          {item.notes && (
            <p className="text-xs leading-relaxed line-clamp-2" style={cardMutedStyle}>
              {item.notes}
            </p>
          )}
        </div>

        <div
          className={`pt-2.5 border-t flex flex-wrap items-center justify-between gap-2.5 ${cardBorderClass}`}
        >
          <div
            className="flex flex-wrap items-center gap-1.5 text-[11px] min-w-0"
            style={cardMutedStyle}
          >
            {item.tags.length > 0 ? (
              item.tags.slice(0, 4).map((tag, idx) => (
                <span key={tag} className="truncate">
                  {idx > 0 && (
                    <span className="mr-1.5" aria-hidden="true">
                      ·
                    </span>
                  )}
                  {tag}
                </span>
              ))
            ) : (
              <span className="tabular-nums">Đã chép {item.copyCount} lần</span>
            )}
          </div>

          {confirmDeleteId === item.id ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-red-500">Xác nhận xóa?</span>
              <button
                type="button"
                onClick={() => void handleDeleteItem(item)}
                className="px-2.5 py-1 text-xs font-medium rounded-full bg-red-600 text-white cursor-pointer"
              >
                Xóa
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-2.5 py-1 text-xs rounded-full cursor-pointer opacity-75 hover:opacity-100"
              >
                Hủy
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              {item.promptText && (
                <FairytaleButton
                  size="xs"
                  variant="primary"
                  onClick={() => void handleCopyText(item, item.promptText, 'prompt')}
                >
                  {promptCopied ? (
                    <Check className="ft-icon w-3.5 h-3.5" />
                  ) : (
                    <Copy className="ft-icon w-3.5 h-3.5 text-[#fbe4a4]" />
                  )}
                  <span className="font-semibold">
                    {promptCopied
                      ? 'Đã sao chép'
                      : isChatThemeCard
                        ? 'Sao chép Theme'
                        : 'Sao chép prompt'}
                  </span>
                </FairytaleButton>
              )}
              <FairytaleButton
                size="xs"
                variant="glass"
                onClick={() => setViewingItem(item)}
              >
                <span>Xem chi tiết</span>
              </FairytaleButton>
            </div>
          )}
        </div>
      </motion.article>
    );
  };

  return (
    <div className="relative w-full bg-[#15130d] text-white overflow-x-clip">
      {/* Shared Hidden GPU SVG Micro-Sharpen Filters (keeps 3 woodland paintings razor-sharp without halos) */}
      <svg
        width="0"
        height="0"
        className="fixed w-0 h-0 overflow-hidden pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <filter
            id="atelier-sharpen-subtle"
            colorInterpolationFilters="sRGB"
            x="0%"
            y="0%"
            width="100%"
            height="100%"
          >
            <feConvolveMatrix
              order="3"
              kernelMatrix="0 -0.14 0 -0.14 1.56 -0.14 0 -0.14 0"
              divisor="1"
              edgeMode="duplicate"
              preserveAlpha="true"
            />
          </filter>
          <filter
            id="atelier-sharpen-strong"
            colorInterpolationFilters="sRGB"
            x="0%"
            y="0%"
            width="100%"
            height="100%"
          >
            <feConvolveMatrix
              order="3"
              kernelMatrix="0 -0.32 0 -0.32 2.28 -0.32 0 -0.32 0"
              divisor="1"
              edgeMode="duplicate"
              preserveAlpha="true"
            />
          </filter>
        </defs>
      </svg>

      {/* STRICTLY FIXED FLOATING GLASSMORPHIC GOLD-ORNAMENTED TOP NAVBAR */}
      <motion.header
        initial={{ opacity: 0, y: -14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
        className="fixed top-4 sm:top-6 inset-x-0 z-40 px-4 sm:px-6 pointer-events-none"
      >
        <div className="max-w-5xl mx-auto pointer-events-auto">
          <div className="gold-frame flex items-center justify-between gap-8 px-4 sm:px-6 h-14 rounded-2xl bg-[#1a130c]/58 backdrop-blur-xl">
            <GoldFrameSparkles density="minimal" rounded="2xl" />

            {/* Zone 1: Golden Fox Brand Crest + Wordmark (Brisk Scroll-Back-to-Top) */}
            <a
              href="#ws-vault"
              onClick={(e) => glideToScene('ws-vault', e)}
              className="btn-lift inline-flex items-center gap-2.5 text-amber-50 font-semibold tracking-tight whitespace-nowrap shrink-0 rounded-full px-1 py-1"
            >
              <GoldenFoxIcon size={30} />
              <span className="text-sm sm:text-base bg-gradient-to-r from-[#fffdf0] via-[#fce29a] to-[#f2c45e] bg-clip-text text-transparent drop-shadow-[0_1px_6px_rgba(248,214,126,0.32)]">
                Khu Vườn Nắng Hạ
              </span>
            </a>

            {/* Zone 2: 3 Clean Single-Line Scrollytelling Scene Links */}
            <nav
              aria-label="Điều hướng không gian làm việc"
              className="hidden md:flex items-center gap-8 text-sm text-amber-50/82"
            >
              {WORKSPACE_SCENES.map((scene) => {
                const active = activeScene === scene.id;
                return (
                  <a
                    key={scene.id}
                    href={`#${scene.id}`}
                    onClick={(e) => glideToScene(scene.id, e)}
                    className={`relative py-1 transition-colors whitespace-nowrap shrink-0 ${
                      active ? 'text-[#fff5cf] font-semibold' : 'hover:text-white'
                    }`}
                  >
                    <span>{scene.label}</span>
                    {active && (
                      <motion.span
                        layoutId="workspace-nav-active"
                        transition={INDICATOR_SPRING}
                        aria-hidden="true"
                        className="absolute left-0 right-0 -bottom-1 h-[2px] bg-gradient-to-r from-amber-200/20 via-[#f8d986] to-amber-200/20 rounded-full shadow-[0_0_8px_rgba(248,217,134,0.85)]"
                      />
                    )}
                  </a>
                );
              })}
            </nav>

            {/* Zone 3: Primary Action CTA + Clickable Framed User Avatar */}
            <div className="flex items-center gap-2.5 shrink-0">
              <FairytaleButton
                size="sm"
                variant="primary"
                onClick={() =>
                  openNewEditor(activeScene === 'ws-chat-themes' ? 'chat_theme' : 'prompt')
                }
              >
                <Plus className="ft-icon w-3.5 h-3.5 shrink-0 text-[#fbe4a4]" />
                <span className="font-semibold">Thêm mới</span>
              </FairytaleButton>

              <FramedAvatar
                uid={uid}
                avatarSrc={profile.avatarDataUrl}
                frameId={profile.avatarFrameId || 'acanthus_crest'}
                customFrames={profile.customFrames}
                displayName={displayLabel}
                size="sm"
                onClick={() => setAvatarModalOpen(true)}
                title={`Hồ sơ & Khung Avatar (${displayLabel})`}
              />

              <button
                type="button"
                onClick={() => setMobileNavOpen((v) => !v)}
                aria-label="Mở menu điều hướng"
                className="md:hidden p-2 rounded-full text-amber-100 hover:bg-white/15 cursor-pointer"
              >
                {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Mobile Collapsed Gold Glass Menu */}
          <AnimatePresence>
            {mobileNavOpen && (
              <motion.div
                initial={{ opacity: 0, y: -10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
                className="md:hidden mt-2.5 rounded-2xl gold-frame bg-[#1a130c]/90 backdrop-blur-2xl p-3.5 flex flex-col gap-2 text-sm shadow-2xl"
              >
                <GoldFrameSparkles density="minimal" />
                {WORKSPACE_SCENES.map((scene) => (
                  <a
                    key={scene.id}
                    href={`#${scene.id}`}
                    onClick={(e) => glideToScene(scene.id, e)}
                    className={`px-3 py-2 rounded-xl transition-colors ${
                      activeScene === scene.id
                        ? 'gold-pill-active font-semibold'
                        : 'text-amber-50/85 hover:bg-white/10'
                    }`}
                  >
                    {scene.label}
                  </a>
                ))}
                <FairytaleButton
                  size="sm"
                  variant="glass"
                  fullWidth
                  onClick={() => {
                    setMobileNavOpen(false);
                    onLockVault();
                  }}
                >
                  <Lock className="ft-icon w-3.5 h-3.5 text-[#f6d586]" />
                  <span>Khóa lại ngay</span>
                </FairytaleButton>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.header>

      {/* Subtle Vertical Chapter Progress Rail (Desktop xl+) */}
      <nav
        aria-label="Tiến trình không gian"
        className="hidden xl:flex fixed right-6 top-1/2 -translate-y-1/2 z-30 flex-col items-end gap-3.5"
      >
        {WORKSPACE_SCENES.map((scene) => {
          const isActive = activeScene === scene.id;
          return (
            <button
              key={scene.id}
              type="button"
              onClick={(e) => glideToScene(scene.id, e)}
              aria-label={`Chuyển tới ${scene.label}`}
              className="group flex items-center gap-2.5 px-2 py-1 rounded-full cursor-pointer"
            >
              <span
                className={`text-[11px] font-medium transition-all duration-200 whitespace-nowrap ${
                  isActive
                    ? 'opacity-95 translate-x-0 text-[#fff3cd]'
                    : 'opacity-0 translate-x-2 group-hover:opacity-85 group-hover:translate-x-0 text-amber-100/80'
                }`}
              >
                {scene.label}
              </span>
              <span
                className={`block rounded-full transition-all duration-300 ${
                  isActive
                    ? 'w-7 h-1.5 bg-[#f7d784] shadow-[0_0_12px_rgba(247,215,132,0.85)]'
                    : 'w-2 h-1.5 bg-amber-100/45 group-hover:bg-[#f7d784] group-hover:w-4'
                }`}
              />
            </button>
          );
        })}
      </nav>

      {/* =====================================================================
          TRANG 1 / 3 (100vh): TỔNG HỢP PROMPT LỆNH — TÁN CÂY CỔ THỤ
          ===================================================================== */}
      <ScrollytellingScene
        id="ws-vault"
        mediaSrc={CONNECTED_REALM_SCENES.canopy}
        mediaKind="image"
        gradientBackground="linear-gradient(135deg, #272215 0%, #5c4b27 52%, #1d1a12 100%)"
        overlayOpacity={0.34}
        blurPx={0}
        motionMode={activeMotion}
        strongSharpen={false}
        lightTint="rgba(255, 224, 152, 0.30)"
        bottomBlendColor="#1e1a12"
        silhouette="canopy"
        silhouetteFill="#1e1a12"
        sunbeams={true}
        petals={true}
        butterflies={true}
        showFoliage={true}
      >
        <div className="min-h-screen flex flex-col justify-between max-w-6xl w-full mx-auto px-5 sm:px-8 lg:px-10 pt-24 pb-16 space-y-4">
          {/* Left-Aligned Calligraphy Editorial Header & Vault Metrics */}
          <div className="flex flex-wrap items-end justify-between gap-5">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
              className="flex items-center gap-4 sm:gap-5 max-w-2xl"
            >
              <FramedAvatar
                uid={uid}
                avatarSrc={profile.avatarDataUrl}
                frameId={profile.avatarFrameId || 'acanthus_crest'}
                customFrames={profile.customFrames}
                displayName={displayLabel}
                size="md"
                onClick={() => setAvatarModalOpen(true)}
                title="Bấm để đổi ảnh Avatar & chọn khung hoa văn"
              />
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-medium text-amber-100/92 truncate">
                  ✦ {displayLabel}
                  {profile.username ? ` (@${profile.username})` : ''}
                  {profile.email ? ` · ${profile.email}` : ''}
                </p>
                <h1
                  className="font-calligraphy vault-headline"
                  style={{ fontSize: 'clamp(2.2rem, 3.8vw, 3.35rem)' }}
                >
                  {selectedCharacter === 'all' ? 'Tổng hợp Prompt Lệnh' : selectedCharacter}
                </h1>
                <CelestialDivider variant="star" align="left" />
                <div className="flex flex-wrap items-center gap-2 text-xs text-amber-50/88 tabular-nums pt-0.5">
                  <span className="font-semibold text-[#fce29f]">
                    Tổng {items.length} lệnh lưu trữ ({promptSectionItems.length} prompt &amp; link ·{' '}
                    {chatThemeItems.length} theme)
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedCategory === 'all' && selectedCharacter === 'all'
                      ? `${allUniqueCreatorNames.length} Creator (${allPromptCreatorCount} mục Prompt)`
                      : `${characterSummaries.length} / ${allPromptCreatorCount} Creator`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {totalPinnedCount} đã ghim
                    {pinnedPromptCount !== totalPinnedCount ? ` (${pinnedPromptCount} prompt)` : ''}
                  </span>
                  {lastBackupNotice && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#fce29f]">{lastBackupNotice}</span>
                    </>
                  )}
                </div>
              </div>
            </motion.div>

            <div className="flex flex-wrap items-center gap-2.5">
              <FairytaleButton
                size="sm"
                variant="glass"
                disabled={restoringLegacy}
                onClick={() => void handleRestoreLegacyData()}
              >
                <RotateCcw
                  className={`ft-icon w-3.5 h-3.5 text-[#f8dc92] ${
                    restoringLegacy ? 'animate-spin' : ''
                  }`}
                />
                <span>{restoringLegacy ? 'Đang khôi phục...' : 'Khôi phục & Sao lưu'}</span>
              </FairytaleButton>

              <FairytaleButton
                size="sm"
                variant="glass"
                onClick={() => setAvatarModalOpen(true)}
              >
                <Sparkles className="ft-icon w-3.5 h-3.5 text-[#f8dc92]" />
                <span>Avatar &amp; Khung</span>
              </FairytaleButton>

              <FairytaleButton
                size="sm"
                variant="glass"
                onClick={(e) => {
                  setSettingsSubTab('appearance');
                  glideToScene('ws-settings', e);
                }}
              >
                <Sparkles className="ft-icon w-3.5 h-3.5 text-[#f8dc92]" />
                <span>Giao diện</span>
              </FairytaleButton>

              <FairytaleButton size="sm" variant="glass" onClick={onLockVault}>
                <Lock className="ft-icon w-3.5 h-3.5 text-[#f8dc92]" />
                <span>Khóa lại</span>
              </FairytaleButton>
            </div>
          </div>

          {/* Automatic Draft Recovery Notice */}
          <AnimatePresence>
            {hasResumableDraft && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
                className="gold-frame-soft rounded-2xl bg-[#1a130c]/68 backdrop-blur-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-50 min-w-0">
                  <FileEdit className="w-4 h-4 text-[#f6d586] shrink-0" />
                  <span className="truncate">
                    Có bản nháp tự động sao lưu chưa hoàn tất:{' '}
                    <strong>{draft?.title || draft?.characterName || 'Mục đang soạn'}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleResumeDraft}
                    className="gold-pill-active px-3.5 py-1.5 text-xs font-semibold rounded-full cursor-pointer whitespace-nowrap"
                  >
                    Tiếp tục soạn
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isAccountMode) {
                        void clearAccountDraft().then(() => setDraft(null));
                      } else {
                        void clearPromptDraft(uid);
                      }
                    }}
                    className="gold-pill-idle px-3.5 py-1.5 text-xs font-medium rounded-full cursor-pointer whitespace-nowrap"
                  >
                    Bỏ nháp
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Sparkling Gold Prompt Sub-Categories, Filter & Search Bar */}
          <div className="gold-frame rounded-2xl bg-[#1a130c]/58 backdrop-blur-2xl p-3 sm:p-3.5 space-y-2.5">
            <GoldFrameSparkles density="corners" />

            {/* Dedicated Prompt Lệnh Sub-Category Tabs: Tất cả · NSFW · Game · Chuyển Sinh · Fix · Khác */}
            <div
              role="tablist"
              aria-label="Mục nhỏ Prompt Lệnh"
              className="flex flex-wrap items-center gap-1.5 pb-2.5 border-b border-amber-200/20"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedCategory === 'all'}
                onClick={() => setSelectedCategory('all')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  selectedCategory === 'all' ? 'gold-pill-active font-semibold' : 'gold-pill-idle'
                }`}
              >
                <span>Tất cả</span>
                <span className="tabular-nums opacity-80">({promptSubCategoryCounts.all ?? 0})</span>
              </button>

              {PROMPT_SUBCATEGORIES.map((subCat) => {
                const active = selectedCategory === subCat;
                const count = promptSubCategoryCounts[subCat] ?? 0;
                return (
                  <button
                    key={subCat}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedCategory(subCat)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                      active ? 'gold-pill-active font-semibold' : 'gold-pill-idle'
                    }`}
                  >
                    <span>{subCat}</span>
                    <span className="tabular-nums opacity-80">({count})</span>
                  </button>
                );
              })}

              {(selectedCharacter !== 'all' ||
                selectedCategory !== 'all' ||
                typeFilter !== 'all' ||
                searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCharacter('all');
                    setSelectedCategory('all');
                    setTypeFilter('all');
                    setSearchQuery('');
                  }}
                  className="ml-auto px-3 py-1.5 rounded-full text-xs text-[#fce29f] hover:bg-white/10 cursor-pointer whitespace-nowrap"
                >
                  Xóa bộ lọc
                </button>
              )}
            </div>

            <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#f6d586]/80 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm theo tên Creator, tiêu đề, prompt, link hoặc từ khóa..."
                  className="gold-input w-full rounded-xl bg-white/10 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-white/50 focus:bg-white/14 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex items-center p-1 rounded-full border border-amber-200/35 bg-black/30"
                  role="group"
                  aria-label="Lọc theo loại"
                >
                  {(
                    [
                      { key: 'all', label: 'Tất cả' },
                      { key: 'prompt', label: 'Prompt' },
                      { key: 'link', label: 'Link' },
                      { key: 'both', label: 'Kết hợp' },
                    ] as Array<{ key: TypeFilter; label: string }>
                  ).map((t) => {
                    const active = typeFilter === t.key;
                    const count = promptTypeCounts[t.key] ?? 0;
                    return (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setTypeFilter(t.key)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-full cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                          active
                            ? 'gold-pill-active font-semibold'
                            : 'text-amber-100/80 hover:text-white'
                        }`}
                      >
                        <span>{t.label}</span>
                        <span className="tabular-nums opacity-80">({count})</span>
                      </button>
                    );
                  })}
                </div>

                <select
                  aria-label="Sắp xếp"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="gold-input rounded-full bg-[#1b140d]/85 px-3.5 py-2 text-xs font-medium text-amber-50 cursor-pointer focus:outline-none"
                >
                  <option value="pinned_recent">Ghim &amp; Mới nhất</option>
                  <option value="most_used">Dùng nhiều nhất</option>
                  <option value="alpha">Tên Creator A–Z</option>
                </select>
              </div>
            </div>

            {/* Quick Horizontal Creator Selector Row (Scoped to Active Category) */}
            {characterSummaries.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-amber-200/20">
                <button
                  type="button"
                  onClick={() => setSelectedCharacter('all')}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap ${
                    selectedCharacter === 'all' ? 'gold-pill-active font-semibold' : 'gold-pill-idle'
                  }`}
                >
                  {selectedCategory === 'all'
                    ? `Tất cả Creator (${categoryScopedPromptItems.length})`
                    : `Tất cả · ${selectedCategory} (${categoryScopedPromptItems.length})`}
                </button>
                {characterSummaries.map((char) => {
                  const active =
                    selectedCharacter !== 'all' &&
                    normalizeCreatorKey(selectedCharacter) === normalizeCreatorKey(char.name);
                  return (
                    <button
                      key={char.name}
                      type="button"
                      onClick={() => setSelectedCharacter(char.name)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap ${
                        active ? 'gold-pill-active font-semibold' : 'gold-pill-idle'
                      }`}
                    >
                      {char.name} ({char.total})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Populated / Loading / Empty Prompt Cards Grid */}
          <div className="flex-1">
            {!itemsLoaded ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-48 rounded-2xl gold-frame-soft bg-[#1a130c]/55 backdrop-blur-xl animate-pulse"
                  />
                ))}
              </div>
            ) : filteredPrompts.length === 0 ? (
              <div className="gold-frame rounded-3xl bg-[#1a130c]/62 backdrop-blur-2xl px-6 py-14 text-center space-y-4">
                <GoldFrameSparkles density="full" rounded="3xl" />
                <FolderOpen className="w-9 h-9 mx-auto text-[#f6d586]/80" />
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h2 className="font-calligraphy text-3xl text-white">
                    {promptSectionItems.length === 0
                      ? 'Danh sách prompt Creator đang trống'
                      : selectedCategory !== 'all' && !searchQuery && selectedCharacter === 'all'
                        ? `Chưa có prompt nào trong mục "${selectedCategory}"`
                        : 'Không tìm thấy mục nào phù hợp'}
                  </h2>
                  <p className="text-sm leading-relaxed text-amber-50/78">
                    {promptSectionItems.length === 0
                      ? 'Thêm câu lệnh prompt, đường dẫn tham khảo kèm ảnh và video minh họa đầu tiên. Mọi thao tác đều tự động sao lưu.'
                      : selectedCategory !== 'all' && !searchQuery && selectedCharacter === 'all'
                        ? `Nhấn nút bên dưới để thêm prompt hoặc link mới vào mục ${selectedCategory}.`
                        : 'Thử thay đổi từ khóa tìm kiếm hoặc xóa bộ lọc đang chọn.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <FairytaleButton
                    size="md"
                    variant="primary"
                    onClick={() => openNewEditor('prompt')}
                  >
                    <Plus className="ft-icon w-4 h-4 text-[#fbe4a4]" />
                    <span className="font-semibold">
                      {selectedCategory !== 'all'
                        ? `Thêm vào mục ${selectedCategory}`
                        : 'Thêm prompt / link mới'}
                    </span>
                  </FairytaleButton>
                  {promptSectionItems.length === 0 && (
                    <FairytaleButton
                      size="md"
                      variant="glass"
                      disabled={seedingPrompts}
                      onClick={handleSeedPrompts}
                    >
                      <Sparkles className="ft-icon w-4 h-4 text-[#f8dc92]" />
                      <span>
                        {seedingPrompts ? 'Đang tạo mẫu...' : 'Tạo 3 mẫu Creator gợi ý'}
                      </span>
                    </FairytaleButton>
                  )}
                </div>
              </div>
            ) : (
              <div ref={promptsGridRef} className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                  {visiblePrompts.map((item) => renderVaultCard(item, false))}
                </div>

                {filteredPrompts.length > INITIAL_VISIBLE_ITEMS && (
                  <div className="flex flex-col items-center gap-2 pt-2">
                    <p className="text-xs text-amber-100/75 tabular-nums">
                      {showAllPrompts
                        ? `Đang hiển thị toàn bộ ${filteredPrompts.length} mục`
                        : `Đang hiển thị ${visiblePrompts.length} / ${filteredPrompts.length} mục`}
                    </p>
                    {!showAllPrompts ? (
                      <FairytaleButton
                        size="md"
                        variant="glass"
                        onClick={() => setShowAllPrompts(true)}
                      >
                        <span className="font-semibold">
                          Xem Thêm ({filteredPrompts.length - INITIAL_VISIBLE_ITEMS} mục)
                        </span>
                        <ChevronDown className="ft-icon w-4 h-4 text-[#f8dc92]" />
                      </FairytaleButton>
                    ) : (
                      <FairytaleButton
                        size="md"
                        variant="glass"
                        onClick={handleCollapsePrompts}
                      >
                        <span className="font-semibold">Ẩn bớt</span>
                        <ChevronUp className="ft-icon w-4 h-4 text-[#f8dc92]" />
                      </FairytaleButton>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Smooth Glide Next-Scene Fairytale Button */}
          <div className="flex justify-center pt-4">
            <FairytaleButton
              size="sm"
              variant="glass"
              onClick={(e) => glideToScene('ws-chat-themes', e)}
            >
              <span>Cuộn xuống: Theme Giao Diện Chat</span>
              <ArrowDown className="ft-icon w-3.5 h-3.5 text-[#f8dc92]" />
            </FairytaleButton>
          </div>
        </div>
      </ScrollytellingScene>

      {/* =====================================================================
          TRANG 2 / 3 (100vh): THEME GIAO DIỆN CHAT — BÃI CỎ CHÚ HƯƠU (LÀM NÉT)
          Dedicated archive for Chat UI Themes (CSS/HTML/Prompt + Preview Images & Videos)
          ===================================================================== */}
      <ScrollytellingScene
        id="ws-chat-themes"
        mediaSrc={CONNECTED_REALM_SCENES.glade}
        mediaKind="image"
        gradientBackground="linear-gradient(135deg, #2d2217 0%, #5a4428 55%, #1a1811 100%)"
        overlayOpacity={0.34}
        motionMode={activeMotion}
        lightTint="rgba(255, 224, 152, 0.30)"
        topBlendColor="#1e1a12"
        bottomBlendColor="#1a1811"
        bridgeTop="canopy"
        bridgeBottom="brook-right"
        silhouette="undergrowth"
        silhouetteFill="#1a1811"
        petals={true}
        butterflies={true}
        sunbeams={true}
        showFoliage={true}
      >
        <div className="min-h-screen flex flex-col justify-between max-w-6xl w-full mx-auto px-5 sm:px-8 lg:px-10 pt-24 pb-16 space-y-4">
          {/* Right-Aligned Editorial Balance Header for Page 2 */}
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="flex flex-wrap items-center gap-2.5 order-2 lg:order-1">
              <FairytaleButton
                size="md"
                variant="primary"
                onClick={() => openNewEditor('chat_theme')}
              >
                <Plus className="ft-icon w-4 h-4 text-[#fbe4a4]" />
                <span className="font-semibold">Thêm Theme Chat mới</span>
              </FairytaleButton>
              <FairytaleButton
                size="md"
                variant="glass"
                onClick={(e) => glideToScene('ws-settings', e)}
              >
                <span>Cài đặt &amp; Sao lưu</span>
                <ArrowDown className="ft-icon w-3.5 h-3.5 text-[#f8dc92]" />
              </FairytaleButton>
            </div>

            <motion.div
              initial={{ opacity: 0, x: 20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={NATURAL_SPRING}
              className="space-y-1.5 max-w-2xl lg:text-right lg:ml-auto order-1 lg:order-2"
            >
              <p className="text-xs sm:text-sm font-medium text-[#fce29f]">
                ✦ 02. Bộ sưu tập phong cách trò chuyện &amp; giao diện chat
              </p>
              <h2
                className="font-calligraphy vault-headline"
                style={{ fontSize: 'clamp(2.2rem, 3.8vw, 3.35rem)' }}
              >
                Theme Giao Diện Chat
              </h2>
              <CelestialDivider variant="moon" align="right" />
              <p className="text-xs sm:text-sm leading-relaxed text-amber-50/86">
                Lưu trữ các bộ theme giao diện chat, mã định dạng hội thoại kèm ảnh chụp màn hình và
                video minh họa trực quan. Bấm vào từng thẻ để xem chi tiết.
              </p>
              <div className="flex flex-wrap items-center lg:justify-end gap-2 text-xs text-amber-50/88 tabular-nums pt-0.5">
                <span className="font-semibold text-[#fce29f]">
                  {chatThemeItems.length} theme giao diện chat
                </span>
                <span aria-hidden="true">·</span>
                <span>{themeCreatorSummaries.length} Creator</span>
                <span aria-hidden="true">·</span>
                <span>{pinnedThemeCount} đã ghim</span>
                <span aria-hidden="true">·</span>
                <span>Tổng lưu trữ web: {items.length} mục</span>
              </div>
            </motion.div>
          </div>

          {/* Search Bar & Creator Classification Row for Chat Themes */}
          <div className="gold-frame rounded-2xl bg-[#1a130c]/58 backdrop-blur-2xl p-3 sm:p-3.5 space-y-2.5">
            <GoldFrameSparkles density="corners" />
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#f6d586]/80 pointer-events-none" />
                <input
                  type="search"
                  value={themeSearchQuery}
                  onChange={(e) => setThemeSearchQuery(e.target.value)}
                  placeholder="Tìm theme giao diện chat theo tên Creator, tiêu đề, nội dung hoặc từ khóa..."
                  className="gold-input w-full rounded-xl bg-white/10 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-white/50 focus:bg-white/14 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="gold-pill-active px-3.5 py-2 rounded-full text-xs font-semibold tabular-nums whitespace-nowrap">
                  {selectedThemeCreator === 'all' && !themeSearchQuery
                    ? `Tất cả (${chatThemeItems.length})`
                    : `${filteredChatThemes.length} / ${chatThemeItems.length} Theme`}
                </span>
                {(themeSearchQuery || selectedThemeCreator !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setThemeSearchQuery('');
                      setSelectedThemeCreator('all');
                    }}
                    className="px-3 py-2 rounded-full text-xs text-[#fce29f] hover:bg-white/10 cursor-pointer whitespace-nowrap"
                  >
                    Xóa bộ lọc
                  </button>
                )}
              </div>
            </div>

            {themeCreatorSummaries.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-amber-200/20">
                <button
                  type="button"
                  onClick={() => setSelectedThemeCreator('all')}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap ${
                    selectedThemeCreator === 'all'
                      ? 'gold-pill-active font-semibold'
                      : 'gold-pill-idle'
                  }`}
                >
                  Tất cả Creator ({chatThemeItems.length})
                </button>
                {themeCreatorSummaries.map((char) => {
                  const active =
                    selectedThemeCreator !== 'all' &&
                    normalizeCreatorKey(selectedThemeCreator) === normalizeCreatorKey(char.name);
                  return (
                    <button
                      key={char.name}
                      type="button"
                      onClick={() => setSelectedThemeCreator(char.name)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap ${
                        active ? 'gold-pill-active font-semibold' : 'gold-pill-idle'
                      }`}
                    >
                      {char.name} ({char.total})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Chat Theme Cards Grid */}
          <div className="flex-1">
            {filteredChatThemes.length === 0 ? (
              <div className="gold-frame rounded-3xl bg-[#1a130c]/62 backdrop-blur-2xl px-6 py-14 text-center space-y-4">
                <GoldFrameSparkles density="full" rounded="3xl" />
                <MessageSquareHeart className="w-9 h-9 mx-auto text-[#f6d586]/85" />
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="font-calligraphy text-3xl text-white">
                    {chatThemeItems.length === 0
                      ? 'Chưa có Theme Giao Diện Chat nào'
                      : 'Không tìm thấy Theme phù hợp'}
                  </h3>
                  <p className="text-sm leading-relaxed text-amber-50/78">
                    {chatThemeItems.length === 0
                      ? 'Tạo mục lưu trữ giao diện chat kèm ảnh và video xem trước để dễ tra cứu.'
                      : 'Thử đổi từ khóa tìm kiếm để xem các Theme Chat khác.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <FairytaleButton
                    size="md"
                    variant="primary"
                    onClick={() => openNewEditor('chat_theme')}
                  >
                    <Plus className="ft-icon w-4 h-4 text-[#fbe4a4]" />
                    <span className="font-semibold">Thêm Theme Chat mới</span>
                  </FairytaleButton>
                  {chatThemeItems.length === 0 && (
                    <FairytaleButton
                      size="md"
                      variant="glass"
                      disabled={seedingThemes}
                      onClick={handleSeedThemes}
                    >
                      <Sparkles className="ft-icon w-4 h-4 text-[#f8dc92]" />
                      <span>
                        {seedingThemes ? 'Đang tạo mẫu...' : 'Tạo 2 mẫu Theme Chat gợi ý'}
                      </span>
                    </FairytaleButton>
                  )}
                </div>
              </div>
            ) : (
              <div ref={themesGridRef} className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                  {visibleChatThemes.map((item) => renderVaultCard(item, true))}
                </div>

                {filteredChatThemes.length > INITIAL_VISIBLE_ITEMS && (
                  <div className="flex flex-col items-center gap-2 pt-2">
                    <p className="text-xs text-amber-100/75 tabular-nums">
                      {showAllThemes
                        ? `Đang hiển thị toàn bộ ${filteredChatThemes.length} mục`
                        : `Đang hiển thị ${visibleChatThemes.length} / ${filteredChatThemes.length} mục`}
                    </p>
                    {!showAllThemes ? (
                      <FairytaleButton
                        size="md"
                        variant="glass"
                        onClick={() => setShowAllThemes(true)}
                      >
                        <span className="font-semibold">
                          Xem Thêm ({filteredChatThemes.length - INITIAL_VISIBLE_ITEMS} mục)
                        </span>
                        <ChevronDown className="ft-icon w-4 h-4 text-[#f8dc92]" />
                      </FairytaleButton>
                    ) : (
                      <FairytaleButton
                        size="md"
                        variant="glass"
                        onClick={handleCollapseThemes}
                      >
                        <span className="font-semibold">Ẩn bớt</span>
                        <ChevronUp className="ft-icon w-4 h-4 text-[#f8dc92]" />
                      </FairytaleButton>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-center pt-4">
            <FairytaleButton
              size="sm"
              variant="glass"
              onClick={(e) => glideToScene('ws-settings', e)}
            >
              <span>Cuộn xuống: Cài đặt &amp; Sao lưu</span>
              <ArrowDown className="ft-icon w-3.5 h-3.5 text-[#f8dc92]" />
            </FairytaleButton>
          </div>
        </div>
      </ScrollytellingScene>

      {/* =====================================================================
          TRANG 3 / 3 (100vh): CÀI ĐẶT & SAO LƯU — RỄ CỔ THỤ, BỤI HOA & CỎ XANH
          ===================================================================== */}
      <ScrollytellingScene
        id="ws-settings"
        mediaSrc={CONNECTED_REALM_SCENES.undergrowth}
        mediaKind="image"
        gradientBackground="linear-gradient(135deg, #1d2014 0%, #3d4126 55%, #15130d 100%)"
        overlayOpacity={0.36}
        motionMode={activeMotion}
        lightTint="rgba(255, 224, 158, 0.26)"
        topBlendColor="#1a1811"
        bottomBlendColor="#15130d"
        bridgeTop="brook-right"
        silhouette="none"
        petals={true}
        fireflies={true}
        showFoliage={true}
      >
        <div className="min-h-screen flex flex-col justify-between max-w-6xl w-full mx-auto px-5 sm:px-8 lg:px-10 pt-24 pb-10 space-y-10">
          <div className="my-auto grid grid-cols-1 lg:grid-cols-12 gap-8 xl:gap-10 items-start">
            {/* Left 5 Columns: Left-Aligned Calligraphy Chapter Narrative */}
            <motion.div
              initial={{ opacity: 0, x: -24 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={NATURAL_SPRING}
              className="lg:col-span-5 lg:sticky lg:top-28 space-y-5"
            >
              <p className="text-xs sm:text-sm font-medium text-[#fce29f]">
                ✦ 03. Tùy biến giao diện, Sao lưu &amp; Bảo mật
              </p>
              <h2
                className="font-calligraphy vault-headline"
                style={{ fontSize: 'clamp(2.45rem, 4.1vw, 3.85rem)' }}
              >
                Cài đặt &amp; Sao lưu
              </h2>
              <CelestialDivider variant="sparkle" align="left" />
              <p className="text-sm sm:text-base leading-relaxed text-amber-50/86">
                Tùy chỉnh kiểu chữ tiếng Việt, cỡ chữ, bảng màu thẻ hoặc quản lý lịch sử tự động sao
                lưu, xuất tệp JSON và đổi mật khẩu ngay tại đây.
              </p>

              {/* Unified Fairytale Settings Mode Switcher */}
              <div
                role="tablist"
                aria-label="Chọn mục cài đặt"
                className="flex flex-wrap items-center gap-2.5"
              >
                <FairytaleButton
                  role="tab"
                  aria-selected={settingsSubTab === 'profile'}
                  size="sm"
                  active={settingsSubTab === 'profile'}
                  onClick={() => setSettingsSubTab('profile')}
                >
                  <span>Hồ sơ &amp; Khung Avatar</span>
                </FairytaleButton>
                <FairytaleButton
                  role="tab"
                  aria-selected={settingsSubTab === 'appearance'}
                  size="sm"
                  active={settingsSubTab === 'appearance'}
                  onClick={() => setSettingsSubTab('appearance')}
                >
                  <span>Giao diện &amp; Form chữ</span>
                </FairytaleButton>
                <FairytaleButton
                  role="tab"
                  aria-selected={settingsSubTab === 'backup'}
                  size="sm"
                  active={settingsSubTab === 'backup'}
                  onClick={() => setSettingsSubTab('backup')}
                >
                  <span>Sao lưu &amp; Bảo mật</span>
                </FairytaleButton>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <FairytaleButton
                  size="md"
                  variant="primary"
                  onClick={(e) => glideToScene('ws-vault', e)}
                >
                  <span className="font-semibold">Về đầu trang</span>
                  <ArrowUp className="ft-icon w-4 h-4 text-[#fbe4a4]" />
                </FairytaleButton>
                <FairytaleButton size="md" variant="glass" onClick={onLockVault}>
                  <Lock className="ft-icon w-4 h-4 text-[#f8dc92]" />
                  <span>Khóa lại ngay</span>
                </FairytaleButton>
              </div>
            </motion.div>

            {/* Right 7 Columns: Smoothly Transitioning Glassmorphic Profile / Settings / Backup Panel */}
            <motion.div
              initial={{ opacity: 0, x: 24 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={NATURAL_SPRING}
              className="lg:col-span-7"
            >
              <AnimatePresence mode="wait">
                {settingsSubTab === 'profile' ? (
                  <motion.div
                    key="tab-profile"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
                  >
                    <AvatarProfilePanel
                      profile={profile}
                      onProfileUpdated={onProfileUpdated}
                      onNotify={showToast}
                    />
                  </motion.div>
                ) : settingsSubTab === 'appearance' ? (
                  <motion.div
                    key="tab-appearance"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
                  >
                    <AppearancePanel
                      appearance={appearance}
                      accentTextColor={accentTextColor}
                      onChange={handleAppearanceChange}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="tab-backup"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
                  >
                    <BackupSecurityPanel
                      user={user}
                      profile={profile}
                      items={items}
                      backupLogs={backupLogs}
                      appearance={appearance}
                      accentTextColor={accentTextColor}
                      onProfileUpdated={onProfileUpdated}
                      onItemsImported={(added, log) => {
                        if (added.length > 0) setItems((prev) => [...added, ...prev]);
                        if (log) setBackupLogs((prev) => [log, ...prev]);
                      }}
                      onRestoreLegacy={!isAccountMode ? handleRestoreLegacyData : undefined}
                      onLockNow={onLockVault}
                      onSignOut={handleSignOut}
                      onNotify={showToast}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </div>

          {/* Quiet Minimal 3-Scene Gold Footer with Brisk Smooth Back-to-Top */}
          <footer className="pt-6 border-t border-amber-200/22 flex flex-wrap items-center justify-between gap-4 text-xs text-amber-100/75">
            <span className="inline-flex items-center gap-2 font-semibold text-amber-50">
              <GoldenFoxIcon size={18} />
              <span>Khu Vườn Nắng Hạ</span>
            </span>
            <div className="flex flex-wrap items-center gap-5">
              {WORKSPACE_SCENES.map((scene) => (
                <a
                  key={scene.id}
                  href={`#${scene.id}`}
                  onClick={(e) => glideToScene(scene.id, e)}
                  className="hover:text-[#fce29f] transition-colors whitespace-nowrap"
                >
                  {scene.label}
                </a>
              ))}
            </div>
            <FairytaleButton
              size="xs"
              variant="glass"
              onClick={(e) => glideToScene('ws-vault', e)}
            >
              <span>Lên đầu trang</span>
              <ArrowUp className="ft-icon w-3.5 h-3.5 text-[#f8dc92]" />
            </FairytaleButton>
          </footer>
        </div>
      </ScrollytellingScene>

      {/* Add / Edit Slide-over Modal */}
      <AnimatePresence>
        {editorInitial && (
          <PromptEditorModal
            key={editorInitial.editingItemId || `new-${editorInitial.section}-editor`}
            uid={uid}
            authMode={isAccountMode ? 'account' : 'firebase'}
            initialValues={editorInitial}
            existingCharacters={allUniqueCreatorNames}
            currentItemCount={items.length}
            accentColor={appearance.accentColor}
            accentTextColor={accentTextColor}
            isDark={isDark}
            onClose={() => setEditorInitial(null)}
            onDraftCleared={() => setDraft(null)}
            onSaved={(msg, savedItem, newLog) => {
              if (savedItem) {
                setItems((prev) => {
                  const exists = prev.some((it) => it.id === savedItem.id);
                  return exists
                    ? prev.map((it) => (it.id === savedItem.id ? savedItem : it))
                    : [savedItem, ...prev];
                });
              }
              if (newLog) {
                setBackupLogs((prev) => [newLog, ...prev]);
              }
              setEditorInitial(null);
              stampAutoBackupTime();
              showToast(msg);
            }}
          />
        )}
      </AnimatePresence>

      {/* Avatar & Ornate Frame Profile Modal */}
      <AnimatePresence>
        {avatarModalOpen && (
          <AvatarProfileModal
            profile={profile}
            onProfileUpdated={onProfileUpdated}
            onNotify={showToast}
            onClose={() => setAvatarModalOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Fullscreen Gold-Framed Detail Lightbox Modal with Illustration Images & Video Gallery */}
      <AnimatePresence>
        {viewingItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/68 backdrop-blur-[4px]"
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewingItem(null);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              initial={{ opacity: 0, scale: 0.96, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={NATURAL_SPRING}
              className="gold-frame relative w-full max-w-2xl max-h-[85vh] flex flex-col rounded-3xl bg-[#18120c]/94 backdrop-blur-2xl text-white"
            >
              <GoldFrameSparkles density="full" rounded="3xl" />

              <div className="overflow-y-auto p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="text-xs flex flex-wrap items-center gap-1.5 text-amber-100/76">
                    <span className="font-semibold text-[#fce29f]">
                      {viewingItem.section === 'chat_theme'
                        ? '✦ Theme Giao Diện Chat'
                        : '✦ Prompt Lệnh'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-amber-50">{viewingItem.characterName}</span>
                    {viewingItem.section !== 'chat_theme' ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{viewingItem.category}</span>
                      </>
                    ) : (
                      viewingItem.category &&
                      viewingItem.category !== 'Khác' &&
                      !REMOVED_CHAT_THEME_CATEGORIES.has(viewingItem.category) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{viewingItem.category}</span>
                        </>
                      )
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {itemTypeLabel(viewingItem.itemType, viewingItem.section === 'chat_theme')}
                    </span>
                  </div>
                  <h2 className="font-calligraphy text-3xl sm:text-4xl text-white">
                    {viewingItem.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingItem(null)}
                  aria-label="Đóng chi tiết"
                  className="p-2 rounded-full border border-amber-200/35 bg-white/8 hover:bg-white/16 text-amber-100 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <CelestialDivider variant="star" align="left" />

              {/* Attached Images & Videos Gallery with Captions */}
              {Array.isArray(viewingItem.mediaItems) && viewingItem.mediaItems.length > 0 && (
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-[#fce29f] flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>
                      Ảnh minh họa &amp; Video mô tả ({viewingItem.mediaItems.length} tệp)
                    </span>
                  </div>
                  <div
                    className={`grid gap-3.5 ${
                      viewingItem.mediaItems.length === 1
                        ? 'grid-cols-1'
                        : 'grid-cols-1 sm:grid-cols-2'
                    }`}
                  >
                    {viewingItem.mediaItems.map((media) => (
                      <MediaAttachmentView
                        key={media.id}
                        uid={uid}
                        ownerUid={viewingItem.uid}
                        item={media}
                        mode="gallery"
                        onOpenZoom={(url, m) =>
                          setZoomedMedia({ url, caption: m.caption || viewingItem.title })
                        }
                      />
                    ))}
                  </div>
                </div>
              )}

              {viewingItem.promptText && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-100">
                      {viewingItem.section === 'chat_theme'
                        ? 'Nội dung mã CSS / Prompt Theme Chat'
                        : 'Nội dung Prompt lệnh'}
                    </span>
                    <FairytaleButton
                      size="xs"
                      variant="primary"
                      onClick={() =>
                        void handleCopyText(viewingItem, viewingItem.promptText, 'prompt')
                      }
                    >
                      <Copy className="ft-icon w-3.5 h-3.5 text-[#fbe4a4]" />
                      <span className="font-semibold">Sao chép toàn bộ</span>
                    </FairytaleButton>
                  </div>
                  <pre className="rounded-xl border border-amber-200/30 bg-black/45 p-4 text-xs leading-relaxed font-mono whitespace-pre-wrap break-words text-amber-50/95">
                    {viewingItem.promptText}
                  </pre>
                </div>
              )}

              {viewingItem.negativePrompt && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-amber-100">
                    {viewingItem.section === 'chat_theme'
                      ? 'Lưu ý tương thích / Tránh lỗi'
                      : 'Prompt loại trừ / Lưu ý tránh'}
                  </div>
                  <p className="rounded-xl border border-amber-200/25 bg-black/35 p-3.5 text-xs leading-relaxed whitespace-pre-wrap text-amber-50/86">
                    {viewingItem.negativePrompt}
                  </p>
                </div>
              )}

              {getSafeExternalHref(viewingItem.url) && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-amber-100">Đường dẫn tham khảo</div>
                  <a
                    href={getSafeExternalHref(viewingItem.url) ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-sm text-[#fce29f] break-all hover:underline underline-offset-4"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" />
                    <span>{viewingItem.url}</span>
                  </a>
                </div>
              )}

              {viewingItem.notes && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-amber-100">
                    Mô tả chi tiết &amp; Hướng dẫn
                  </div>
                  <p className="rounded-xl border border-amber-200/20 bg-white/5 p-3.5 text-sm leading-relaxed whitespace-pre-wrap text-amber-50/86">
                    {viewingItem.notes}
                  </p>
                </div>
              )}

              {viewingItem.tags.length > 0 && (
                <div className="text-xs pt-1 text-amber-100/72">
                  Từ khóa: {viewingItem.tags.join(' · ')}
                </div>
              )}

              <div className="pt-4 border-t border-amber-200/22 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs tabular-nums text-amber-100/70">
                  Đã sao chép {viewingItem.copyCount} lần
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {confirmDeleteId === viewingItem.id ? (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-red-400/45 bg-red-500/20">
                      <span className="text-xs text-red-100">Xác nhận xóa vĩnh viễn?</span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteItem(viewingItem)}
                        className="px-2.5 py-1 text-xs font-semibold rounded-full bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                      >
                        Xóa hẳn
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 text-xs rounded-full text-amber-100/80 hover:text-white cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(viewingItem.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-red-300/35 bg-red-500/12 hover:bg-red-500/24 text-xs font-medium text-red-200 cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Xóa mục</span>
                    </button>
                  )}
                  <FairytaleButton
                    size="sm"
                    variant="glass"
                    onClick={() => setMovingItem(viewingItem)}
                  >
                    <ArrowRightLeft className="ft-icon w-3.5 h-3.5 text-[#f8dc92]" />
                    <span>Chuyển mục</span>
                  </FairytaleButton>
                  <FairytaleButton
                    size="sm"
                    variant="glass"
                    onClick={() => openEditEditor(viewingItem)}
                  >
                    <Pencil className="ft-icon w-3.5 h-3.5 text-[#f8dc92]" />
                    <span>Chỉnh sửa / Thêm ảnh video</span>
                  </FairytaleButton>
                  <FairytaleButton
                    size="sm"
                    variant="primary"
                    onClick={() => setViewingItem(null)}
                  >
                    <span className="font-semibold">Đóng</span>
                  </FairytaleButton>
                </div>
              </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick Move / Reassign Section & Sub-Category Modal */}
      <AnimatePresence>
        {movingItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
            className="fixed inset-0 z-[55] flex items-center justify-center p-4 bg-black/70 backdrop-blur-[4px]"
            onClick={(e) => {
              if (e.target === e.currentTarget && !movingBusy) setMovingItem(null);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="move-item-modal-title"
              initial={{ opacity: 0, scale: 0.95, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={NATURAL_SPRING}
              className="gold-frame relative w-full max-w-lg rounded-3xl bg-[#18120c]/96 backdrop-blur-2xl text-white p-6 space-y-5"
            >
              <GoldFrameSparkles density="full" rounded="3xl" />

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h3
                    id="move-item-modal-title"
                    className="font-calligraphy text-3xl text-white"
                  >
                    Chuyển sang mục lớn khác
                  </h3>
                  <p className="text-xs text-amber-100/80 truncate">
                    Mục đang chọn: <strong className="text-[#fce29f]">{movingItem.title}</strong>
                  </p>
                  <p className="text-[11px] text-amber-100/65">
                    Hiện tại:{' '}
                    {(movingItem.section ?? 'prompt') === 'chat_theme'
                      ? 'Trang 2 · Theme Giao Diện Chat'
                      : `Trang 1 · Prompt Lệnh (${
                          NAMED_PROMPT_SUBCATEGORIES.has(movingItem.category)
                            ? movingItem.category
                            : 'Khác'
                        })`}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={movingBusy}
                  onClick={() => setMovingItem(null)}
                  aria-label="Đóng cửa sổ chuyển mục"
                  className="p-2 rounded-full border border-amber-200/35 bg-white/8 hover:bg-white/16 text-amber-100 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <CelestialDivider variant="sparkle" align="center" />

              {/* Destination 1: Trang 1 · Prompt Lệnh + 5 sub-categories */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#fce29f]">
                  ✦ Trang 1 · Tổng hợp Prompt Lệnh (chọn mục nhỏ)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PROMPT_SUBCATEGORIES.map((subCat) => {
                    const isCurrent =
                      (movingItem.section ?? 'prompt') === 'prompt' &&
                      (subCat === 'Khác'
                        ? movingItem.category === 'Khác' ||
                          !NAMED_PROMPT_SUBCATEGORIES.has(movingItem.category)
                        : movingItem.category === subCat);
                    const subCatCount = promptSubCategoryCounts[subCat] ?? 0;
                    return (
                      <button
                        key={subCat}
                        type="button"
                        disabled={movingBusy || isCurrent}
                        onClick={() => void handleMoveItem(movingItem, 'prompt', subCat)}
                        className={`px-3.5 py-2.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-default ${
                          isCurrent
                            ? 'gold-pill-active font-semibold opacity-95'
                            : 'gold-pill-idle'
                        }`}
                      >
                        {isCurrent && <Check className="w-3.5 h-3.5 shrink-0" />}
                        <span>{subCat}</span>
                        <span className="tabular-nums opacity-80">({subCatCount})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Destination 2: Trang 2 · Theme Giao Diện Chat */}
              <div className="space-y-2.5 pt-2 border-t border-amber-200/20">
                <div className="text-xs font-semibold text-[#fce29f]">
                  ✦ Trang 2 · Theme Giao Diện Chat ({chatThemeItems.length} mục)
                </div>
                {(() => {
                  const isCurrentChat = movingItem.section === 'chat_theme';
                  return (
                    <button
                      type="button"
                      disabled={movingBusy || isCurrentChat}
                      onClick={() => void handleMoveItem(movingItem, 'chat_theme', 'Khác')}
                      className={`w-full px-4 py-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-default ${
                        isCurrentChat
                          ? 'gold-pill-active font-semibold opacity-95'
                          : 'gold-pill-idle'
                      }`}
                    >
                      {isCurrentChat ? (
                        <Check className="w-4 h-4 shrink-0" />
                      ) : (
                        <MessageSquareHeart className="w-4 h-4 shrink-0 text-[#f8dc92]" />
                      )}
                      <span>
                        {isCurrentChat
                          ? 'Đang nằm ở Trang 2 · Theme Giao Diện Chat'
                          : 'Chuyển sang Trang 2 · Theme Giao Diện Chat'}
                      </span>
                    </button>
                  );
                })()}
              </div>

              <div className="pt-2 flex justify-end">
                <FairytaleButton
                  size="sm"
                  variant="glass"
                  disabled={movingBusy}
                  onClick={() => setMovingItem(null)}
                >
                  <span>Đóng</span>
                </FairytaleButton>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fullscreen Image Zoom Overlay */}
      <AnimatePresence>
        {zoomedMedia && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[60] flex flex-col items-center justify-center p-4 sm:p-8 bg-black/88 backdrop-blur-md"
            onClick={() => setZoomedMedia(null)}
          >
            <button
              type="button"
              onClick={() => setZoomedMedia(null)}
              aria-label="Đóng ảnh phóng to"
              className="absolute top-5 right-5 p-2.5 rounded-full gold-pill-idle cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={zoomedMedia.url}
              alt={zoomedMedia.caption}
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()}
              className="max-h-[82vh] max-w-[92vw] rounded-2xl gold-frame object-contain"
            />
            {zoomedMedia.caption && (
              <p className="mt-3 text-xs sm:text-sm text-amber-100/90 text-center max-w-2xl">
                {zoomedMedia.caption}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quiet Gold Toast Feedback */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            key={toastMessage}
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={NATURAL_SPRING}
            className="gold-pill-active fixed bottom-5 right-5 z-50 max-w-sm rounded-full px-5 py-3 text-xs font-semibold"
          >
            ✦ {toastMessage}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
