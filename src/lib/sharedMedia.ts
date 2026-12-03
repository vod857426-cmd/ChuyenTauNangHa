import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { VALID_ID_REGEX } from './validation';

const MAX_SHARED_DATA_URL_LENGTH = 720000; // safely below 750KB Firestore rule & 1MB doc limit
const ALLOWED_IMAGE_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png', 'image/gif']);

const mediaUrlCache = new Map<string, string | null>();
const inflightReads = new Map<string, Promise<string | null>>();
const uploadedMediaIds = new Set<string>();

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Failed to read image blob'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = src;
  });
}

function detectMimeFromDataUrl(dataUrl: string): string {
  if (dataUrl.startsWith('data:image/webp;base64,')) return 'image/webp';
  if (dataUrl.startsWith('data:image/jpeg;base64,')) return 'image/jpeg';
  if (dataUrl.startsWith('data:image/png;base64,')) return 'image/png';
  if (dataUrl.startsWith('data:image/gif;base64,')) return 'image/gif';
  return '';
}

/**
 * Compresses an uploaded image Blob into a crisp base64 data URL guaranteed
 * to fit within Firestore's shared media payload cap (<= 720KB).
 * Animated GIFs under the cap are preserved untouched.
 */
export async function compressImageBlobToSharedDataUrl(
  blob: Blob
): Promise<{ dataUrl: string; mimeType: string } | null> {
  if (!blob.type.startsWith('image/')) return null;

  // Preserve original PNG/GIF/WebP/JPEG untouched if already small & allowed
  if (ALLOWED_IMAGE_MIMES.has(blob.type) && blob.size <= 510 * 1024) {
    const direct = await readBlobAsDataUrl(blob);
    const mimeType = detectMimeFromDataUrl(direct);
    if (mimeType && direct.length >= 30 && direct.length <= MAX_SHARED_DATA_URL_LENGTH) {
      return { dataUrl: direct, mimeType };
    }
  }

  // Re-encode via offscreen canvas at progressive dimensions/quality until under 720KB
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalW = img.naturalWidth || img.width || 1024;
    const naturalH = img.naturalHeight || img.height || 1024;

    const attempts: Array<{ maxDim: number; quality: number; mime: 'image/webp' | 'image/jpeg' }> = [
      { maxDim: 1600, quality: 0.86, mime: 'image/webp' },
      { maxDim: 1400, quality: 0.8, mime: 'image/webp' },
      { maxDim: 1200, quality: 0.78, mime: 'image/jpeg' },
      { maxDim: 1000, quality: 0.72, mime: 'image/jpeg' },
      { maxDim: 800, quality: 0.65, mime: 'image/jpeg' },
      { maxDim: 640, quality: 0.58, mime: 'image/jpeg' },
    ];

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    for (const attempt of attempts) {
      const scale = Math.min(1, attempt.maxDim / Math.max(naturalW, naturalH));
      const targetW = Math.max(1, Math.round(naturalW * scale));
      const targetH = Math.max(1, Math.round(naturalH * scale));
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const candidate = canvas.toDataURL(attempt.mime, attempt.quality);
      const mimeType = detectMimeFromDataUrl(candidate);
      if (mimeType && candidate.length >= 30 && candidate.length <= MAX_SHARED_DATA_URL_LENGTH) {
        return { dataUrl: candidate, mimeType };
      }
    }

    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function mirrorMediaToServer(mediaId: string, mimeType: string, dataUrl: string): Promise<void> {
  try {
    await fetch('/api/shared-vault/media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: mediaId, mimeType, dataUrl }),
    });
  } catch {
    // Non-fatal server mirror error
  }
}

async function fetchMediaFromServerMirror(mediaId: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/shared-vault/media/${encodeURIComponent(mediaId)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { dataUrl?: unknown };
    if (typeof data.dataUrl === 'string' && detectMimeFromDataUrl(data.dataUrl)) {
      return data.dataUrl;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Directly saves an already-validated base64 image dataUrl into /shared_media/{mediaId}
 * and mirrors it to the backend server backup so any account/device can load it.
 */
export async function uploadSharedMediaDataUrl(
  uid: string,
  mediaId: string,
  dataUrl: string
): Promise<boolean> {
  if (!uid || !VALID_ID_REGEX.test(mediaId)) return false;
  const mimeType = detectMimeFromDataUrl(dataUrl);
  if (!mimeType || dataUrl.length < 30 || dataUrl.length > MAX_SHARED_DATA_URL_LENGTH) {
    return false;
  }

  void mirrorMediaToServer(mediaId, mimeType, dataUrl);

  if (uploadedMediaIds.has(mediaId)) {
    mediaUrlCache.set(mediaId, dataUrl);
    return true;
  }

  try {
    const docRef = doc(db, 'shared_media', mediaId);
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const existingUrl = existingSnap.data()?.dataUrl;
      if (typeof existingUrl === 'string' && existingUrl.startsWith('data:image/')) {
        mediaUrlCache.set(mediaId, existingUrl);
      }
      uploadedMediaIds.add(mediaId);
      return true;
    }

    await setDoc(docRef, {
      uid,
      visibility: 'shared',
      kind: 'image',
      mimeType,
      dataUrl,
      createdAt: serverTimestamp(),
    });

    mediaUrlCache.set(mediaId, dataUrl);
    uploadedMediaIds.add(mediaId);
    return true;
  } catch {
    mediaUrlCache.set(mediaId, dataUrl);
    return false;
  }
}

/**
 * Uploads an image Blob into /shared_media/{mediaId} so all verified accounts
 * and devices can immediately see uploaded images attached to shared items.
 */
export async function uploadSharedMediaAsset(
  uid: string,
  mediaId: string,
  blob: Blob
): Promise<boolean> {
  if (!uid || !VALID_ID_REGEX.test(mediaId)) return false;

  try {
    const compressed = await compressImageBlobToSharedDataUrl(blob);
    if (!compressed) return false;
    return await uploadSharedMediaDataUrl(uid, mediaId, compressed.dataUrl);
  } catch {
    return false;
  }
}

let driveArchiveMediaPromise: Promise<Record<string, string>> | null = null;

async function fetchMediaFromDriveArchiveBundle(mediaId: string): Promise<string | null> {
  if (!mediaId.startsWith('gd2m_')) return null;
  try {
    if (!driveArchiveMediaPromise) {
      driveArchiveMediaPromise = fetch('/data/drive-archive-media-v1.json')
        .then((res) => (res.ok ? (res.json() as Promise<Record<string, string>>) : {}))
        .catch(() => ({}));
    }
    const map = await driveArchiveMediaPromise;
    const candidate = map?.[mediaId];
    if (typeof candidate === 'string' && detectMimeFromDataUrl(candidate)) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Loads a shared uploaded image data URL from /shared_media/{mediaId} (or backend server mirror
 * or static Drive archive bundle) with in-memory caching and in-flight request deduplication.
 */
export async function getSharedMediaDataUrl(mediaId: string): Promise<string | null> {
  if (!mediaId || !VALID_ID_REGEX.test(mediaId)) return null;

  if (mediaUrlCache.has(mediaId)) {
    const cached = mediaUrlCache.get(mediaId) ?? null;
    if (cached) return cached;
  }

  const inflight = inflightReads.get(mediaId);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const snap = await getDoc(doc(db, 'shared_media', mediaId));
      if (snap.exists()) {
        const dataUrl = snap.data()?.dataUrl;
        const mimeType = typeof dataUrl === 'string' ? detectMimeFromDataUrl(dataUrl) : '';
        if (typeof dataUrl === 'string' && mimeType) {
          mediaUrlCache.set(mediaId, dataUrl);
          uploadedMediaIds.add(mediaId);
          void mirrorMediaToServer(mediaId, mimeType, dataUrl);
          return dataUrl;
        }
      }
    } catch {
      // Fallback to server mirror below
    }

    try {
      const serverDataUrl = await fetchMediaFromServerMirror(mediaId);
      if (serverDataUrl) {
        mediaUrlCache.set(mediaId, serverDataUrl);
        return serverDataUrl;
      }
      const bundleDataUrl = await fetchMediaFromDriveArchiveBundle(mediaId);
      if (bundleDataUrl) {
        mediaUrlCache.set(mediaId, bundleDataUrl);
        return bundleDataUrl;
      }
      mediaUrlCache.set(mediaId, null);
      return null;
    } finally {
      inflightReads.delete(mediaId);
    }
  })();

  inflightReads.set(mediaId, task);
  return task;
}

export async function deleteSharedMediaAsset(mediaId: string): Promise<void> {
  if (!mediaId || !VALID_ID_REGEX.test(mediaId)) return;
  mediaUrlCache.delete(mediaId);
  uploadedMediaIds.delete(mediaId);
  try {
    await deleteDoc(doc(db, 'shared_media', mediaId));
  } catch {
    // Ignore if media was never uploaded or already deleted
  }
  try {
    await fetch(`/api/shared-vault/media/${encodeURIComponent(mediaId)}`, {
      method: 'DELETE',
    });
  } catch {
    // Ignore server mirror cleanup errors
  }
}
