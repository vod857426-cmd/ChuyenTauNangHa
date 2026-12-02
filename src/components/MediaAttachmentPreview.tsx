import React, { useEffect, useState } from 'react';
import { Film, Image as ImageIcon, Play } from 'lucide-react';
import { loadItemMediaBlob } from '../lib/localBgStore';
import type { MediaAttachment } from '../types/vault';

interface MediaAttachmentThumbProps {
  uid: string;
  item: MediaAttachment;
  mode?: 'thumb' | 'gallery';
  onOpenZoom?: (resolvedUrl: string, item: MediaAttachment) => void;
}

/**
 * Resolves either an HTTPS media URL or a locally uploaded IndexedDB Blob
 * and displays an image or video cleanly with automatic ObjectURL cleanup.
 */
export function MediaAttachmentView({
  uid,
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

    void loadItemMediaBlob(uid, item.id).then((stored) => {
      if (!active) return;
      if (stored) {
        objectUrl = URL.createObjectURL(stored.blob);
        setResolvedUrl(objectUrl);
      } else {
        setResolvedUrl(null);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [uid, item.id, item.isLocal, item.url]);

  if (loading) {
    return (
      <div
        className={`rounded-xl bg-white/10 animate-pulse border border-amber-200/20 ${
          mode === 'thumb' ? 'h-20 w-full' : 'aspect-video w-full'
        }`}
      />
    );
  }

  if (!resolvedUrl) {
    return (
      <div
        className={`rounded-xl bg-black/35 border border-amber-200/25 flex flex-col items-center justify-center gap-1 text-[11px] text-amber-100/70 px-2 text-center ${
          mode === 'thumb' ? 'h-20 w-full' : 'aspect-video w-full'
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
      <div className="relative h-20 w-full rounded-xl overflow-hidden border border-amber-200/35 bg-black/35 group">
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
