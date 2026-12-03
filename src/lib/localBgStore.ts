import type { BgMediaKind, CustomAvatarFrame, GateBackgroundConfig } from '../types/vault';

const DB_NAME = 'atelier_prompt_local_assets';
const STORE_NAME = 'backgrounds';
const DB_VERSION = 1;
const GATE_BG_PREF_KEY = 'atelier_gate_bg_v1';

export interface StoredLocalMedia {
  blob: Blob;
  mediaKind: BgMediaKind;
}

export interface LocalAvatarPrefs {
  avatarFrameId: string;
  nickname: string;
  customFrames: CustomAvatarFrame[];
}

function openAssetDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function detectKindFromBlob(blob: Blob): BgMediaKind {
  return blob.type.startsWith('video/') ? 'video' : 'image';
}

export async function saveLocalBackgroundBlob(
  keyId: string,
  file: Blob
): Promise<BgMediaKind> {
  const mediaKind = detectKindFromBlob(file);
  const db = await openAssetDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(file, `bg_${keyId}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return mediaKind;
}

export async function loadLocalBackgroundMedia(
  keyId: string
): Promise<StoredLocalMedia | null> {
  try {
    const db = await openAssetDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(`bg_${keyId}`);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!result) return null;
    return {
      blob: result,
      mediaKind: detectKindFromBlob(result),
    };
  } catch {
    return null;
  }
}

export async function loadLocalBackgroundBlob(keyId: string): Promise<Blob | null> {
  const loaded = await loadLocalBackgroundMedia(keyId);
  return loaded?.blob ?? null;
}

export async function clearLocalBackgroundBlob(keyId: string): Promise<void> {
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(`bg_${keyId}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore local cleanup errors
  }
}

export async function saveItemMediaBlob(
  uid: string,
  mediaId: string,
  file: Blob
): Promise<BgMediaKind> {
  const mediaKind = detectKindFromBlob(file);
  const db = await openAssetDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(file, `item_media_${uid}_${mediaId}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return mediaKind;
}

export async function loadItemMediaBlob(
  uid: string,
  mediaId: string
): Promise<StoredLocalMedia | null> {
  try {
    const db = await openAssetDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(`item_media_${uid}_${mediaId}`);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!result) return null;
    return {
      blob: result,
      mediaKind: detectKindFromBlob(result),
    };
  } catch {
    return null;
  }
}

/**
 * Looks up a locally stored item media blob under the preferred UID first,
 * then falls back to scanning any `item_media_*_${mediaId}` key in IndexedDB
 * so previously uploaded images are always recovered even across account switches.
 */
export async function loadItemMediaBlobAnyOwner(
  preferredUid: string,
  mediaId: string
): Promise<StoredLocalMedia | null> {
  if (preferredUid) {
    const direct = await loadItemMediaBlob(preferredUid, mediaId);
    if (direct) return direct;
  }
  try {
    const db = await openAssetDb();
    const matched = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const suffix = `_${mediaId}`;
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) {
          resolve(null);
          return;
        }
        const key = String(cursor.key);
        if (key.startsWith('item_media_') && key.endsWith(suffix)) {
          resolve((cursor.value as Blob | undefined) ?? null);
          return;
        }
        cursor.continue();
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
    db.close();
    if (!matched) return null;
    return {
      blob: matched,
      mediaKind: detectKindFromBlob(matched),
    };
  } catch {
    return null;
  }
}

export interface LocalItemMediaEntry {
  key: string;
  ownerUid: string;
  mediaId: string;
  blob: Blob;
  mediaKind: BgMediaKind;
}

/**
 * Scans all `item_media_*` entries in IndexedDB so every previously uploaded
 * image or video can be restored and backed up to shared cloud storage.
 */
export async function listAllLocalItemMediaEntries(): Promise<LocalItemMediaEntry[]> {
  try {
    const db = await openAssetDb();
    const entries = await new Promise<LocalItemMediaEntry[]>((resolve, reject) => {
      const out: LocalItemMediaEntry[] = [];
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) {
          resolve(out);
          return;
        }
        const key = String(cursor.key);
        if (key.startsWith('item_media_')) {
          const blob = cursor.value as Blob | undefined;
          if (blob instanceof Blob) {
            const rest = key.slice('item_media_'.length);
            const medIdx = rest.indexOf('_med_');
            let ownerUid = '';
            let mediaId = '';
            if (medIdx > 0) {
              ownerUid = rest.slice(0, medIdx);
              mediaId = rest.slice(medIdx + 1);
            } else {
              const firstUnderscore = rest.indexOf('_');
              if (firstUnderscore > 0) {
                ownerUid = rest.slice(0, firstUnderscore);
                mediaId = rest.slice(firstUnderscore + 1);
              }
            }
            if (mediaId) {
              out.push({
                key,
                ownerUid,
                mediaId,
                blob,
                mediaKind: detectKindFromBlob(blob),
              });
            }
          }
        }
        cursor.continue();
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
    db.close();
    return entries;
  } catch {
    return [];
  }
}

/**
 * Discovers all historical user UIDs referenced in IndexedDB or localStorage
 * on this browser so legacy items from previous sessions can be recovered.
 */
export async function discoverAllLocalUserIds(): Promise<string[]> {
  const uids = new Set<string>();
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (k.startsWith('atelier_avatar_prefs_v1_')) {
        const u = k.slice('atelier_avatar_prefs_v1_'.length).trim();
        if (u) uids.add(u);
      } else if (k.startsWith('atelier_remembered_vault_v1_')) {
        const u = k.slice('atelier_remembered_vault_v1_'.length).trim();
        if (u) uids.add(u);
      }
    }
  } catch {
    // ignore localStorage errors
  }

  try {
    const mediaEntries = await listAllLocalItemMediaEntries();
    for (const entry of mediaEntries) {
      if (entry.ownerUid) uids.add(entry.ownerUid);
    }
  } catch {
    // ignore IndexedDB errors
  }

  return Array.from(uids);
}

export async function deleteItemMediaBlob(uid: string, mediaId: string): Promise<void> {
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(`item_media_${uid}_${mediaId}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore local cleanup errors
  }
}

// =========================================================================
// USER AVATAR & CUSTOM AVATAR FRAME STORAGE (IndexedDB)
// =========================================================================

export async function saveUserAvatarBlob(uid: string, blob: Blob): Promise<void> {
  const db = await openAssetDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, `user_avatar_${uid}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadUserAvatarBlob(uid: string): Promise<Blob | null> {
  try {
    const db = await openAssetDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(`user_avatar_${uid}`);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function deleteUserAvatarBlob(uid: string): Promise<void> {
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(`user_avatar_${uid}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore local cleanup errors
  }
}

export async function saveCustomAvatarFrameBlob(
  uid: string,
  frameId: string,
  blob: Blob
): Promise<void> {
  const db = await openAssetDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, `avatar_frame_${uid}_${frameId}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadCustomAvatarFrameBlob(
  uid: string,
  frameId: string
): Promise<Blob | null> {
  try {
    const db = await openAssetDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(`avatar_frame_${uid}_${frameId}`);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function deleteCustomAvatarFrameBlob(uid: string, frameId: string): Promise<void> {
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(`avatar_frame_${uid}_${frameId}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore local cleanup errors
  }
}

export function loadLocalAvatarPrefs(uid: string): LocalAvatarPrefs {
  try {
    const raw = window.localStorage.getItem(`atelier_avatar_prefs_v1_${uid}`);
    if (!raw) {
      return { avatarFrameId: 'acanthus_crest', nickname: '', customFrames: [] };
    }
    const parsed = JSON.parse(raw) as Partial<LocalAvatarPrefs>;
    const safeFrames: CustomAvatarFrame[] = Array.isArray(parsed.customFrames)
      ? parsed.customFrames
          .filter(
            (f): f is CustomAvatarFrame =>
              Boolean(f && typeof f.id === 'string' && typeof f.name === 'string')
          )
          .slice(0, 12)
      : [];
    return {
      avatarFrameId:
        typeof parsed.avatarFrameId === 'string' && parsed.avatarFrameId.trim()
          ? parsed.avatarFrameId
          : 'acanthus_crest',
      nickname: typeof parsed.nickname === 'string' ? parsed.nickname.slice(0, 60) : '',
      customFrames: safeFrames,
    };
  } catch {
    return { avatarFrameId: 'acanthus_crest', nickname: '', customFrames: [] };
  }
}

export function saveLocalAvatarPrefs(uid: string, prefs: LocalAvatarPrefs): void {
  try {
    window.localStorage.setItem(`atelier_avatar_prefs_v1_${uid}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadGateBackgroundPref(fallback: GateBackgroundConfig): GateBackgroundConfig {
  try {
    const raw = window.localStorage.getItem(GATE_BG_PREF_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<GateBackgroundConfig>;
    return {
      bgType:
        parsed.bgType === 'preset' ||
        parsed.bgType === 'url' ||
        parsed.bgType === 'local' ||
        parsed.bgType === 'gradient'
          ? parsed.bgType
          : fallback.bgType,
      bgPresetId: typeof parsed.bgPresetId === 'string' ? parsed.bgPresetId : fallback.bgPresetId,
      bgGradient: typeof parsed.bgGradient === 'string' ? parsed.bgGradient : fallback.bgGradient,
      bgImageUrl: typeof parsed.bgImageUrl === 'string' ? parsed.bgImageUrl : fallback.bgImageUrl,
      bgMediaKind: parsed.bgMediaKind === 'video' ? 'video' : 'image',
      bgMotion:
        parsed.bgMotion === 'none' ||
        parsed.bgMotion === 'kenburns' ||
        parsed.bgMotion === 'particles' ||
        parsed.bgMotion === 'both'
          ? parsed.bgMotion
          : fallback.bgMotion,
      bgOverlayOpacity:
        typeof parsed.bgOverlayOpacity === 'number'
          ? Math.min(0.85, Math.max(0, parsed.bgOverlayOpacity))
          : fallback.bgOverlayOpacity,
      bgBlur:
        typeof parsed.bgBlur === 'number'
          ? Math.min(20, Math.max(0, Math.round(parsed.bgBlur)))
          : fallback.bgBlur,
    };
  } catch {
    return fallback;
  }
}

export function saveGateBackgroundPref(config: GateBackgroundConfig): void {
  try {
    window.localStorage.setItem(GATE_BG_PREF_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

// =========================================================================
// REMEMBERED VAULT PASSWORD SIGNATURE (NON-PLAINTEXT, HASH-BOUND PER UID)
// =========================================================================

const REMEMBERED_VAULT_PREFIX = 'atelier_remembered_vault_v1_';

async function computeRememberToken(uid: string, passwordHash: string): Promise<string> {
  const data = new TextEncoder().encode(`chuyen-tau-nang-ha::${uid}::${passwordHash}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function rememberVaultUnlock(uid: string, passwordHash: string): Promise<void> {
  if (!uid || !passwordHash) return;
  try {
    const token = await computeRememberToken(uid, passwordHash);
    window.localStorage.setItem(
      `${REMEMBERED_VAULT_PREFIX}${uid}`,
      JSON.stringify({ token, savedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function isVaultUnlockRemembered(
  uid: string,
  passwordHash: string
): Promise<boolean> {
  if (!uid || !passwordHash) return false;
  try {
    const raw = window.localStorage.getItem(`${REMEMBERED_VAULT_PREFIX}${uid}`);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { token?: unknown };
    if (typeof parsed.token !== 'string' || parsed.token.length !== 64) return false;
    const expected = await computeRememberToken(uid, passwordHash);
    return constantTimeEqualStr(parsed.token, expected);
  } catch {
    return false;
  }
}

export function clearRememberedVaultUnlock(uid: string): void {
  if (!uid) return;
  try {
    window.localStorage.removeItem(`${REMEMBERED_VAULT_PREFIX}${uid}`);
  } catch {
    // Ignore storage errors
  }
}

