import React, { useEffect, useState } from 'react';
import { Film, Image as ImageIcon, Play } from 'lucide-react';
import { loadItemMediaBlobAnyOwner } from '../lib/localBgStore';
import { getSharedMediaDataUrl, uploadSharedMediaAsset } from '../lib/sharedMedia';
import type { MediaAttachment } from '../types/vault';

interface MediaAttachmentThumbProps {
  uid: string;
  ownerUid?: string;
  item: MediaAttachment;
  mode?: 'thumb' | 'gallery';
  onOpenZoom?: (resolvedUrl: string, item: MediaAttachment) => void;
}

/**
 * Resolves an HTTPS media URL, a shared Firestore /shared_media image asset,
 * or a locally stored IndexedDB Blob — seamlessly syncing local uploaded images
 * into /shared_media so all accounts and devices see them.
 */
export function MediaAttachmentView({
  uid,
  ownerUid,
  item,
  mode = 'thumb',
  onOpenZoom,
}: MediaAttachmentThumbProps) {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(item.isLocal ? null : item.url);
  const [loading, setLoading] = useState<boolean>(item.isLocal);

  useEffect(() => {
    if (!item.isLocal) {
      setResolvedUrl(item.url || null);
      setLoading(false);
      return;
    }

    let objectUrl: string | null = null;
    let active = true;
    setLoading(true);

    void (async () => {
      // 1. Fast local check (also recovers images across account switches on same device)
      const localStored = await loadItemMediaBlobAnyOwner(ownerUid || uid, item.id);
      if (!active) return;

      if (localStored) {
        objectUrl = URL.createObjectURL(localStored.blob);
        setResolvedUrl(objectUrl);
        setLoading(false);
        // Background sync to shared cloud so other accounts & devices can view this image too
        if (item.kind === 'image' && localStored.mediaKind === 'image' && uid) {
          void uploadSharedMediaAsset(uid, item.id, localStored.blob);
        }
        return;
      }

      // 2. Shared cloud fallback (/shared_media/{mediaId}) for all other devices & accounts
      if (item.kind === 'image') {
        const cloudDataUrl = await getSharedMediaDataUrl(item.id);
        if (!active) return;
        setResolvedUrl(cloudDataUrl);
        setLoading(false);
        return;
      }

      setResolvedUrl(null);
      setLoading(false);
    })();

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [uid, ownerUid, item.id, item.isLocal, item.kind, item.url]);

  if (loading) {
    return (
      <div
        className={`rounded-xl bg-white/10 animate-pulse border border-amber-200/20 ${
          mode === 'thumb' ? 'h-16 w-full' : 'aspect-video w-full'
        }`}
      />
    );
  }

  if (!resolvedUrl) {
    return (
      <div
        className={`rounded-xl bg-black/35 border border-amber-200/25 flex flex-col items-center justify-center gap-1 text-[11px] text-amber-100/70 px-2 text-center ${
          mode === 'thumb' ? 'h-16 w-full' : 'aspect-video w-full'
        }`}
      >
        {item.kind === 'video' ? (
          <Film className="w-4 h-4 opacity-70" />
        ) : (
          <ImageIcon className="w-4 h-4 opacity-70" />
        )}
        <span className="truncate max-w-full">
          {item.isLocal ? 'Tệp lưu trên máy này' : 'Không tải được tệp'}
        </span>
      </div>
    );
  }

  if (mode === 'thumb') {
    return (
      <div className="relative h-16 w-full rounded-xl overflow-hidden border border-amber-200/35 bg-black/35 group">
        {item.kind === 'video' ? (
          <>
            <video
              src={resolvedUrl}
              muted
              playsInline
              preload="metadata"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-black/28 flex items-center justify-center">
              <span className="w-7 h-7 rounded-full bg-black/65 border border-amber-200/70 flex items-center justify-center text-amber-100">
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              </span>
            </div>
          </>
        ) : (
          <img
            src={resolvedUrl}
            alt={item.caption || 'Ảnh minh họa'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        )}
      </div>
    );
  }

  // Full gallery mode (used inside Detail Lightbox Modal)
  return (
    <figure className="rounded-2xl overflow-hidden gold-frame-soft bg-black/45 flex flex-col">
      {item.kind === 'video' ? (
        <div className="relative w-full bg-black">
          <video
            src={resolvedUrl}
            controls
            playsInline
            loop
            className="w-full max-h-[360px] object-contain bg-black"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onOpenZoom?.(resolvedUrl, item)}
          className="relative block w-full overflow-hidden bg-black/40 cursor-zoom-in group text-left"
          title="Bấm để phóng to ảnh"
        >
          <img
            src={resolvedUrl}
            alt={item.caption || 'Ảnh minh họa chi tiết'}
            referrerPolicy="no-referrer"
            className="w-full max-h-[340px] object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
          <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/65 border border-amber-200/50 text-[11px] text-amber-100 opacity-0 group-hover:opacity-100 transition-opacity">
            Phóng to
          </span>
        </button>
      )}
      {item.caption && (
        <figcaption className="px-3.5 py-2.5 text-xs leading-relaxed text-amber-50/88 border-t border-amber-200/20">
          {item.caption}
        </figcaption>
      )}
    </figure>
  );
}
