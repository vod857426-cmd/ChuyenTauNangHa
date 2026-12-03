import { firebaseConfig } from './firebase';
import {
  discoverAllLocalUserIds,
  listAllLocalItemMediaEntries,
  type LocalItemMediaEntry,
} from './localBgStore';
import type { PromptItem } from '../types/vault';

const AI_STUDIO_DEFAULT_DB_ID = 'ai-studio-32183a36-46e6-43ff-9479-8ed6079fbbeb';

export interface DiscoveredFirebaseSession {
  apiKey: string;
  uid: string;
  email: string;
  projectId: string;
  idToken: string;
  refreshToken: string;
}

export interface RecoveredCloudMedia {
  mediaId: string;
  dataUrl: string;
  mimeType: string;
}

export interface CrossProjectRecoveryPayload {
  items: Array<{ id: string; data: Partial<PromptItem> }>;
  mediaAssets: RecoveredCloudMedia[];
  localMediaEntries: LocalItemMediaEntry[];
  candidateUids: string[];
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const jsonStr = atob(padded);
    return JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function readFirebaseLocalStorageDbRecords(): Promise<unknown[]> {
  if (typeof window === 'undefined' || !window.indexedDB) return [];
  return new Promise<unknown[]>((resolve) => {
    let settled = false;
    const finish = (res: unknown[]) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };
    const timer = window.setTimeout(() => finish([]), 2200);

    try {
      const req = window.indexedDB.open('firebaseLocalStorageDb');
      req.onerror = () => {
        window.clearTimeout(timer);
        finish([]);
      };
      req.onsuccess = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains('firebaseLocalStorage')) {
          idb.close();
          window.clearTimeout(timer);
          finish([]);
          return;
        }
        try {
          const tx = idb.transaction(['firebaseLocalStorage'], 'readonly');
          const store = tx.objectStore('firebaseLocalStorage');
          const getAllReq = store.getAll();
          getAllReq.onsuccess = () => {
            window.clearTimeout(timer);
            const result = Array.isArray(getAllReq.result) ? getAllReq.result : [];
            idb.close();
            finish(result);
          };
          getAllReq.onerror = () => {
            window.clearTimeout(timer);
            idb.close();
            finish([]);
          };
        } catch {
          window.clearTimeout(timer);
          idb.close();
          finish([]);
        }
      };
    } catch {
      window.clearTimeout(timer);
      finish([]);
    }
  });
}

function extractRawAuthUserObjects(records: unknown[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];

  for (const rec of records) {
    if (!rec || typeof rec !== 'object') continue;
    const obj = rec as Record<string, unknown>;
    const candidate =
      obj.value && typeof obj.value === 'object'
        ? (obj.value as Record<string, unknown>)
        : obj;
    if (
      typeof candidate.apiKey === 'string' &&
      typeof candidate.uid === 'string' &&
      candidate.stsTokenManager &&
      typeof candidate.stsTokenManager === 'object'
    ) {
      out.push(candidate);
    }
  }

  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith('firebase:authUser:')) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (
        parsed &&
        typeof parsed === 'object' &&
        typeof parsed.apiKey === 'string' &&
        typeof parsed.uid === 'string'
      ) {
        out.push(parsed);
      }
    }
  } catch {
    // ignore storage errors
  }

  return out;
}

async function refreshSessionToken(
  apiKey: string,
  refreshToken: string
): Promise<{ idToken: string; projectId: string; uid: string } | null> {
  if (!apiKey || !refreshToken) return null;
  try {
    const res = await fetch(
      `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      id_token?: string;
      project_id?: string;
      user_id?: string;
    };
    const idToken = typeof data.id_token === 'string' ? data.id_token : '';
    if (!idToken) return null;
    const payload = decodeJwtPayload(idToken);
    const audProjectId = typeof payload?.aud === 'string' ? payload.aud.trim() : '';
    const fallbackProjectId =
      typeof data.project_id === 'string' && !/^\d+$/.test(data.project_id)
        ? data.project_id
        : '';
    const projectId = audProjectId || fallbackProjectId;
    const uid =
      (typeof data.user_id === 'string' && data.user_id) ||
      (typeof payload?.user_id === 'string' ? payload.user_id : '') ||
      (typeof payload?.sub === 'string' ? payload.sub : '');
    if (!projectId) return null;
    return { idToken, projectId, uid };
  } catch {
    return null;
  }
}

export async function discoverStoredFirebaseSessions(): Promise<DiscoveredFirebaseSession[]> {
  const records = await readFirebaseLocalStorageDbRecords();
  const rawUsers = extractRawAuthUserObjects(records);
  const sessions: DiscoveredFirebaseSession[] = [];
  const seenKeyUid = new Set<string>();

  for (const userObj of rawUsers) {
    const apiKey = typeof userObj.apiKey === 'string' ? userObj.apiKey.trim() : '';
    const uid = typeof userObj.uid === 'string' ? userObj.uid.trim() : '';
    const email = typeof userObj.email === 'string' ? userObj.email.trim() : '';
    const sts = (userObj.stsTokenManager || {}) as Record<string, unknown>;
    const refreshToken = typeof sts.refreshToken === 'string' ? sts.refreshToken.trim() : '';
    const accessToken = typeof sts.accessToken === 'string' ? sts.accessToken.trim() : '';

    if (!apiKey || !uid) continue;
    const dedupeKey = `${apiKey}::${uid}`;
    if (seenKeyUid.has(dedupeKey)) continue;
    seenKeyUid.add(dedupeKey);

    let idToken = accessToken;
    let projectId = '';

    if (accessToken) {
      const payload = decodeJwtPayload(accessToken);
      if (typeof payload?.aud === 'string') {
        projectId = payload.aud;
      }
    }

    if (refreshToken) {
      const refreshed = await refreshSessionToken(apiKey, refreshToken);
      if (refreshed) {
        idToken = refreshed.idToken;
        projectId = refreshed.projectId || projectId;
      }
    }

    if (projectId && idToken) {
      sessions.push({
        apiKey,
        uid,
        email,
        projectId,
        idToken,
        refreshToken,
      });
    }
  }

  return sessions;
}

async function dumpIndexedDbStore(
  dbName: string,
  storeName: string
): Promise<Array<{ key: string; value: unknown }>> {
  if (typeof window === 'undefined' || !window.indexedDB) return [];
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: Array<{ key: string; value: unknown }>) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };
    const timer = window.setTimeout(() => finish([]), 1800);
    try {
      const req = window.indexedDB.open(dbName);
      req.onerror = () => {
        window.clearTimeout(timer);
        finish([]);
      };
      req.onsuccess = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(storeName)) {
          idb.close();
          window.clearTimeout(timer);
          finish([]);
          return;
        }
        try {
          const out: Array<{ key: string; value: unknown }> = [];
          const tx = idb.transaction([storeName], 'readonly');
          const store = tx.objectStore(storeName);
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor) {
              window.clearTimeout(timer);
              idb.close();
              finish(out);
              return;
            }
            const rawVal = cursor.value;
            out.push({
              key: String(cursor.key),
              value: rawVal instanceof Blob ? `[Blob ${rawVal.type} ${rawVal.size}B]` : rawVal,
            });
            cursor.continue();
          };
          cursorReq.onerror = () => {
            window.clearTimeout(timer);
            idb.close();
            finish(out);
          };
        } catch {
          window.clearTimeout(timer);
          idb.close();
          finish([]);
        }
      };
    } catch {
      window.clearTimeout(timer);
      finish([]);
    }
  });
}

async function discoverIndexedDbMetadata(): Promise<{
  databaseIds: string[];
  projectIds: string[];
}> {
  const dbIds = new Set<string>([AI_STUDIO_DEFAULT_DB_ID, '(default)']);
  const projectIds = new Set<string>([firebaseConfig.projectId]);
  const dbNames: string[] = [];

  try {
    const idbWithDatabases = window.indexedDB as IDBFactory & {
      databases?: () => Promise<Array<{ name?: string }>>;
    };
    if (typeof idbWithDatabases.databases === 'function') {
      const list = await idbWithDatabases.databases();
      for (const entry of list) {
        const name = typeof entry?.name === 'string' ? entry.name : '';
        if (name) dbNames.push(name);
        // Format: firestore/[DEFAULT]/<projectId>/<databaseId>
        if (name.startsWith('firestore/')) {
          const parts = name.split('/');
          if (parts.length >= 3 && parts[2]) {
            projectIds.add(parts[2]);
          }
          if (parts.length >= 4 && parts[3]) {
            dbIds.add(parts[3]);
          }
        }
      }
    }
  } catch {
    // ignore if indexedDB.databases() is not supported
  }

  const fiiEntries = await dumpIndexedDbStore('firebase-installations-database', 'fii');

  for (const item of fiiEntries) {
    // Key format in firebase-installations-database is "<projectId>#<appId>"
    const hashIdx = item.key.indexOf('#');
    if (hashIdx > 0) {
      const pid = item.key.slice(0, hashIdx).trim();
      if (pid) projectIds.add(pid);
    }
  }

  return {
    databaseIds: Array.from(dbIds),
    projectIds: Array.from(projectIds),
  };
}

function parseFirestoreRestValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const obj = val as Record<string, unknown>;
  if ('stringValue' in obj) return String(obj.stringValue ?? '');
  if ('booleanValue' in obj) return Boolean(obj.booleanValue);
  if ('integerValue' in obj) return Number(obj.integerValue) || 0;
  if ('doubleValue' in obj) return Number(obj.doubleValue) || 0;
  if ('nullValue' in obj) return null;
  if ('timestampValue' in obj) return String(obj.timestampValue ?? '');
  if ('arrayValue' in obj) {
    const arrObj = (obj.arrayValue || {}) as { values?: unknown[] };
    return Array.isArray(arrObj.values) ? arrObj.values.map(parseFirestoreRestValue) : [];
  }
  if ('mapValue' in obj) {
    const mapObj = (obj.mapValue || {}) as { fields?: Record<string, unknown> };
    const fields = mapObj.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = parseFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

function parseFirestoreRestDocument(
  docObj: unknown
): { id: string; data: Record<string, unknown> } | null {
  if (!docObj || typeof docObj !== 'object') return null;
  const raw = docObj as { name?: unknown; fields?: Record<string, unknown> };
  if (typeof raw.name !== 'string' || !raw.fields || typeof raw.fields !== 'object') {
    return null;
  }
  const nameParts = raw.name.split('/');
  const id = nameParts[nameParts.length - 1] || '';
  if (!id) return null;

  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw.fields)) {
    data[k] = parseFirestoreRestValue(v);
  }
  return { id, data };
}

async function queryRestCollection(params: {
  projectId: string;
  databaseId: string;
  idToken: string;
  parentPath?: string;
  collectionId: string;
  whereField?: string;
  whereValue?: string;
}): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const { projectId, databaseId, idToken, parentPath, collectionId, whereField, whereValue } = params;
  const baseDocsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const results: Array<{ id: string; data: Record<string, unknown> }> = [];
  const seenIds = new Set<string>();

  // 1. Structured :runQuery (satisfies security rules that enforce where clauses)
  if (whereField && whereValue !== undefined) {
    try {
      const queryUrl = parentPath
        ? `${baseDocsUrl}/${parentPath}:runQuery`
        : `${baseDocsUrl}:runQuery`;
      const res = await fetch(queryUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId }],
            where: {
              fieldFilter: {
                field: { fieldPath: whereField },
                op: 'EQUAL',
                value: { stringValue: whereValue },
              },
            },
            limit: 300,
          },
        }),
      });
      if (res.ok) {
        const rows = (await res.json()) as Array<{ document?: unknown }>;
        if (Array.isArray(rows)) {
          for (const row of rows) {
            if (!row?.document) continue;
            const parsed = parseFirestoreRestDocument(row.document);
            if (parsed && !seenIds.has(parsed.id)) {
              seenIds.add(parsed.id);
              results.push(parsed);
            }
          }
        }
      }
    } catch {
      // fallback to GET below
    }
  }

  if (results.length > 0) return results;

  // 2. Direct collection GET fallback
  try {
    const listUrl = parentPath
      ? `${baseDocsUrl}/${parentPath}/${collectionId}?pageSize=300`
      : `${baseDocsUrl}/${collectionId}?pageSize=300`;
    const res = await fetch(listUrl, { method: 'GET', headers });
    if (res.ok) {
      const json = (await res.json()) as { documents?: unknown[] };
      if (Array.isArray(json.documents)) {
        for (const docObj of json.documents) {
          const parsed = parseFirestoreRestDocument(docObj);
          if (parsed && !seenIds.has(parsed.id)) {
            seenIds.add(parsed.id);
            results.push(parsed);
          }
        }
      }
    }
  } catch {
    // ignore unreachable database/collection
  }

  return results;
}

async function fetchRestMediaDoc(params: {
  projectId: string;
  databaseId: string;
  idToken: string;
  mediaId: string;
}): Promise<RecoveredCloudMedia | null> {
  const { projectId, databaseId, idToken, mediaId } = params;
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/shared_media/${encodeURIComponent(
    mediaId
  )}`;
  const headers: Record<string, string> = {};
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  try {
    const res = await fetch(docUrl, { method: 'GET', headers });
    if (!res.ok) return null;
    const raw = await res.json();
    const parsed = parseFirestoreRestDocument(raw);
    if (!parsed) return null;
    const dataUrl = typeof parsed.data.dataUrl === 'string' ? parsed.data.dataUrl : '';
    const mimeType = typeof parsed.data.mimeType === 'string' ? parsed.data.mimeType : '';
    if (dataUrl.startsWith('data:image/') && mimeType) {
      return { mediaId, dataUrl, mimeType };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Discovers all legacy prompts, commands, links, chat themes, and uploaded images across:
 * 1. Any previous Firebase project sessions still stored in the browser's `firebaseLocalStorageDb`
 *    (including the original AI Studio database `ai-studio-32183a36-46e6-43ff-9479-8ed6079fbbeb` and `(default)`)
 * 2. The current project's `/users/{anyLocalUid}/items`
 * 3. The backend server SQLite mirror (`/api/shared-vault/bootstrap`)
 * 4. All local image blobs stored in IndexedDB (`atelier_prompt_local_assets`)
 */
export async function gatherAllRecoverableVaultData(
  currentUid: string
): Promise<CrossProjectRecoveryPayload> {
  const [sessions, localUids, localMediaEntries, idbMeta] = await Promise.all([
    discoverStoredFirebaseSessions(),
    discoverAllLocalUserIds(),
    listAllLocalItemMediaEntries(),
    discoverIndexedDbMetadata(),
  ]);

  const databaseIds = idbMeta.databaseIds;
  const candidateUidSet = new Set<string>([currentUid, ...localUids]);
  for (const s of sessions) {
    if (s.uid) candidateUidSet.add(s.uid);
  }
  const candidateUids = Array.from(candidateUidSet).filter(Boolean);

  const itemsById = new Map<string, Partial<PromptItem>>();
  const mediaById = new Map<string, RecoveredCloudMedia>();
  const neededMediaIds = new Set<string>();

  for (const entry of localMediaEntries) {
    if (entry.mediaId) neededMediaIds.add(entry.mediaId);
  }

  // 1. Pull from backend server mirror (/api/shared-vault/bootstrap)
  try {
    const res = await fetch('/api/shared-vault/bootstrap');
    if (res.ok) {
      const boot = (await res.json()) as {
        items?: Array<Partial<PromptItem> & { id?: string }>;
      };
      if (Array.isArray(boot.items)) {
        for (const item of boot.items) {
          if (item && typeof item.id === 'string' && item.id) {
            itemsById.set(item.id, item);
            if (Array.isArray(item.mediaItems)) {
              for (const m of item.mediaItems) {
                if (m?.id && m.isLocal && m.kind === 'image') {
                  neededMediaIds.add(m.id);
                }
              }
            }
          }
        }
      }
    }
  } catch {
    // Non-fatal if server endpoint is initializing
  }

  // Build list of project targets (authenticated sessions + any projectIds discovered in IndexedDB)
  const targetProbes: Array<{ projectId: string; idToken: string; uid: string }> = [];
  const seenProbeKeys = new Set<string>();

  for (const s of sessions) {
    const k = `${s.projectId}::${s.idToken}`;
    if (!seenProbeKeys.has(k)) {
      seenProbeKeys.add(k);
      targetProbes.push({ projectId: s.projectId, idToken: s.idToken, uid: s.uid });
    }
  }
  for (const pid of idbMeta.projectIds) {
    const k = `${pid}::`;
    if (!seenProbeKeys.has(k)) {
      seenProbeKeys.add(k);
      targetProbes.push({ projectId: pid, idToken: '', uid: '' });
    }
  }

  // 2. Pull from all discovered Firebase project targets & databases
  for (const probe of targetProbes) {
    for (const dbId of databaseIds) {
      const isCurrentDefault =
        probe.projectId === firebaseConfig.projectId && dbId === '(default)';

      if (!isCurrentDefault) {
        const oldShared = await queryRestCollection({
          projectId: probe.projectId,
          databaseId: dbId,
          idToken: probe.idToken,
          collectionId: 'shared_items',
          whereField: 'visibility',
          whereValue: 'shared',
        });

        for (const docItem of oldShared) {
          if (!itemsById.has(docItem.id) || docItem.id.startsWith('drive_cs_') === false) {
            itemsById.set(docItem.id, docItem.data as Partial<PromptItem>);
          }
          const mediaList = docItem.data.mediaItems;
          if (Array.isArray(mediaList)) {
            for (const m of mediaList as Array<{ id?: string; isLocal?: boolean; kind?: string }>) {
              if (m?.id && m.isLocal && m.kind === 'image') {
                neededMediaIds.add(m.id);
              }
            }
          }
        }
      }

      // Query legacy /users/{uid}/items for the session's uid and any discovered local uids
      const uidsToCheck = Array.from(new Set([probe.uid, ...candidateUids])).filter(Boolean);
      for (const targetUid of uidsToCheck) {
        const legacyDocs = await queryRestCollection({
          projectId: probe.projectId,
          databaseId: dbId,
          idToken: probe.idToken,
          parentPath: `users/${encodeURIComponent(targetUid)}`,
          collectionId: 'items',
          whereField: 'uid',
          whereValue: targetUid,
        });

        for (const docItem of legacyDocs) {
          itemsById.set(docItem.id, docItem.data as Partial<PromptItem>);
          const mediaList = docItem.data.mediaItems;
          if (Array.isArray(mediaList)) {
            for (const m of mediaList as Array<{ id?: string; isLocal?: boolean; kind?: string }>) {
              if (m?.id && m.isLocal && m.kind === 'image') {
                neededMediaIds.add(m.id);
              }
            }
          }
        }
      }

      // Recover any /shared_media/{mediaId} documents from the old project/database
      if (!isCurrentDefault && neededMediaIds.size > 0) {
        for (const mediaId of neededMediaIds) {
          if (mediaById.has(mediaId)) continue;
          const foundMedia = await fetchRestMediaDoc({
            projectId: probe.projectId,
            databaseId: dbId,
            idToken: probe.idToken,
            mediaId,
          });
          if (foundMedia) {
            mediaById.set(mediaId, foundMedia);
          }
        }
      }
    }
  }

  const recoveredItems = Array.from(itemsById.entries()).map(([id, data]) => ({ id, data }));
  const recoveredMediaAssets = Array.from(mediaById.values());

  // Immediately mirror any recovered items and media to the backend SQLite shared vault
  // so they are permanently backed up for every account and device even before vault unlock
  if (recoveredItems.length > 0) {
    const mirrorList = recoveredItems.map(({ id, data }) => ({
      id,
      uid: typeof data.uid === 'string' && data.uid ? data.uid : currentUid || 'shared',
      section: data.section === 'chat_theme' ? 'chat_theme' : 'prompt',
      characterName: data.characterName || 'Không tên',
      title: data.title || 'Mục đã lưu',
      itemType: data.itemType || 'both',
      category: data.category || 'Khác',
      promptText: data.promptText || '',
      negativePrompt: data.negativePrompt || '',
      url: data.url || '',
      notes: data.notes || '',
      tags: Array.isArray(data.tags) ? data.tags : [],
      mediaItems: Array.isArray(data.mediaItems) ? data.mediaItems : [],
      pinned: Boolean(data.pinned),
      copyCount: Number(data.copyCount) || 0,
    }));
    void syncItemsToServerMirror(mirrorList as unknown as PromptItem[]);
  }

  if (recoveredMediaAssets.length > 0) {
    for (const asset of recoveredMediaAssets) {
      void fetch('/api/shared-vault/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: asset.mediaId,
          mimeType: asset.mimeType,
          dataUrl: asset.dataUrl,
        }),
      }).catch(() => {});
    }
  }

  if (localMediaEntries.length > 0) {
    void (async () => {
      const { compressImageBlobToSharedDataUrl } = await import('./sharedMedia');
      for (const entry of localMediaEntries) {
        if (entry.mediaKind !== 'image') continue;
        try {
          const compressed = await compressImageBlobToSharedDataUrl(entry.blob);
          if (compressed) {
            await fetch('/api/shared-vault/media', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: entry.mediaId,
                mimeType: compressed.mimeType,
                dataUrl: compressed.dataUrl,
              }),
            });
          }
        } catch {
          // ignore
        }
      }
    })();
  }

  return {
    items: recoveredItems,
    mediaAssets: recoveredMediaAssets,
    localMediaEntries,
    candidateUids,
  };
}

/**
 * Mirrors the current list of shared items to the backend server SQLite table
 * so any account or device logging in receives the full backed-up collection.
 */
export async function syncItemsToServerMirror(items: PromptItem[]): Promise<void> {
  if (!Array.isArray(items) || items.length === 0) return;
  try {
    await fetch('/api/shared-vault/items/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
  } catch {
    // Non-fatal server mirror error
  }
}

export async function deleteItemFromServerMirror(itemId: string): Promise<void> {
  if (!itemId) return;
  try {
    await fetch(`/api/shared-vault/items/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    });
  } catch {
    // Non-fatal server mirror error
  }
}
