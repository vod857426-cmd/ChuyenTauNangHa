import React, { useEffect, useId, useState } from 'react';
import { loadCustomAvatarFrameBlob, loadUserAvatarBlob } from '../lib/localBgStore';
import type { CustomAvatarFrame } from '../types/vault';
import { GoldenFoxIcon } from './GoldenFoxLogo';

export interface AvatarFramePreset {
  id: string;
  name: string;
  subtitle: string;
}

/**
 * 9 bespoke circular botanical / Baroque scrollwork gold avatar frames modeled directly
 * on the 9 ornamental wreath frames in the user's reference image + "Không khung".
 */
export const AVATAR_FRAME_PRESETS: AvatarFramePreset[] = [
  { id: 'none', name: 'Không khung', subtitle: 'Viền tròn vàng mảnh tối giản' },
  { id: 'acanthus_crest', name: 'Nguyệt Quế Acanthus', subtitle: 'Vòng hoa lá uốn mở đỉnh' },
  { id: 'botanical_laurel', name: 'Dây Leo Lá Vàng', subtitle: 'Đôi nhành lá đan chéo đáy' },
  { id: 'baroque_split_arch', name: 'Vòm Baroque Song Đôi', subtitle: 'Cung hoa văn đỉnh & đáy' },
  { id: 'wildflower_twig', name: 'Cành Hoa Rừng Mảnh', subtitle: 'Cành hoa gai mềm cổ tích' },
  { id: 'floral_brackets', name: 'Vòng Cung Hoa Cổ Điển', subtitle: 'Đôi cung hoa đối xứng' },
  { id: 'crescent_filigree', name: 'Trăng Khuyết Chạm Ngọc', subtitle: 'Chạm trổ sâu đính châu đáy' },
  { id: 'heart_vine', name: 'Tâm Hoa Dây Uốn', subtitle: 'Trái tim dây leo thanh thoát' },
  { id: 'victorian_wreath', name: 'Vòng Hoa Hoàng Kim', subtitle: 'Chấm ngọc uốn lượn cổ điển' },
  { id: 'royal_medallion', name: 'Huy Chương Vương Miện', subtitle: 'Vòng tròn hoàng gia chạm nổi' },
];

export type FramedAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CONFIG: Record<
  FramedAvatarSize,
  { outer: number; innerRatio: number; textClass: string; foxSize: number }
> = {
  xs: { outer: 38, innerRatio: 0.72, textClass: 'text-xs', foxSize: 16 },
  sm: { outer: 48, innerRatio: 0.72, textClass: 'text-sm', foxSize: 20 },
  md: { outer: 72, innerRatio: 0.71, textClass: 'text-lg', foxSize: 28 },
  lg: { outer: 108, innerRatio: 0.71, textClass: 'text-2xl', foxSize: 40 },
  xl: { outer: 148, innerRatio: 0.71, textClass: 'text-3xl', foxSize: 52 },
};

function OrnateGoldFrameSvg({ frameId }: { frameId: string }) {
  const uid = useId().replace(/:/g, '');
  const gradId = `av-gold-${uid}`;
  const glowId = `av-glow-${uid}`;

  if (frameId === 'none') {
    return null;
  }

  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full select-none"
    >
      <defs>
        <linearGradient id={gradId} x1="12" y1="8" x2="108" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff6d1" />
          <stop offset="28%" stopColor="#f8dc92" />
          <stop offset="62%" stopColor="#e2b453" />
          <stop offset="100%" stopColor="#fff1bf" />
        </linearGradient>
        <filter id={glowId} x="-15%" y="-15%" width="130%" height="130%">
          <feDropShadow dx="0" dy="0" stdDeviation="1.4" floodColor="#f8d882" floodOpacity="0.55" />
        </filter>
      </defs>

      <g
        stroke={`url(#${gradId})`}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter={`url(#${glowId})`}
      >
        {/* 1. Acanthus Crest — Row 1 Col 1 */}
        {frameId === 'acanthus_crest' && (
          <>
            {/* Left sweeping acanthus scroll */}
            <path
              d="M36 16 C22 25 14 42 15 60 C16 83 34 103 60 105 C86 103 104 83 105 60 C106 42 98 25 84 16"
              strokeWidth="1.9"
            />
            <path
              d="M36 16 C31 12 24 15 26 21 C28 26 35 24 34 19"
              strokeWidth="1.7"
            />
            <path
              d="M84 16 C89 12 96 15 94 21 C92 26 85 24 86 19"
              strokeWidth="1.7"
            />
            {/* Top shoulder leaf plumes */}
            <path
              d="M27 24 C20 32 18 44 19 52 C14 50 11 55 15 60 C11 63 13 69 18 67"
              strokeWidth="1.5"
            />
            <path
              d="M93 24 C100 32 102 44 101 52 C106 50 109 55 105 60 C109 63 107 69 102 67"
              strokeWidth="1.5"
            />
            <path d="M23 36 C26 31 32 28 38 30" strokeWidth="1.35" />
            <path d="M97 36 C94 31 88 28 82 30" strokeWidth="1.35" />
            {/* Bottom center fleur-de-lis flourish */}
            <path
              d="M44 102 C50 108 56 106 60 101 C64 106 70 108 76 102"
              strokeWidth="1.7"
            />
            <path d="M51 107 C56 110 64 110 69 107" strokeWidth="1.4" />
            <path d="M60 101 L60 95 M57 98 L60 95 L63 98" strokeWidth="1.5" />
            <circle cx="60" cy="109" r="1.5" fill={`url(#${gradId})`} stroke="none" />
          </>
        )}

        {/* 2. Botanical Laurel — Row 1 Col 2 */}
        {frameId === 'botanical_laurel' && (
          <>
            {/* Twin intertwined main vines */}
            <path
              d="M36 14 C19 25 14 48 19 69 C24 89 41 104 60 108 C73 110 85 104 94 94"
              strokeWidth="1.9"
            />
            <path
              d="M84 14 C101 25 106 48 101 69 C96 89 79 104 60 108 C47 110 35 104 26 94"
              strokeWidth="1.9"
            />
            {/* Secondary inner curl */}
            <path
              d="M24 72 C32 92 48 103 60 101 C72 103 88 92 96 72"
              strokeWidth="1.35"
            />
            {/* Delicate curly tendrils */}
            <path d="M36 14 C39 10 44 12 41 16" strokeWidth="1.5" />
            <path d="M84 14 C81 10 76 12 79 16" strokeWidth="1.5" />
            <path d="M16 54 C11 58 12 65 17 65" strokeWidth="1.35" />
            <path d="M104 54 C109 58 108 65 103 65" strokeWidth="1.35" />
            <path d="M22 80 C16 84 18 92 24 89" strokeWidth="1.4" />
            <path d="M98 80 C104 84 102 92 96 89" strokeWidth="1.4" />
            {/* Botanical leaves along left & right */}
            <path d="M27 25 L21 21 M22 36 L14 35 M18 48 L11 49 M22 66 L15 71 M31 87 L27 94" strokeWidth="1.4" />
            <path d="M93 25 L99 21 M98 36 L106 35 M102 48 L109 49 M98 66 L105 71 M89 87 L93 94" strokeWidth="1.4" />
            {/* Interlaced ribbon knot at bottom */}
            <path d="M51 105 C55 113 65 113 69 105" strokeWidth="1.6" />
          </>
        )}

        {/* 3. Baroque Split Arch — Row 1 Col 3 */}
        {frameId === 'baroque_split_arch' && (
          <>
            {/* Upper crown arch */}
            <path
              d="M20 35 C30 17 44 11 60 11 C76 11 90 17 100 35"
              strokeWidth="2"
            />
            <path
              d="M25 36 C34 21 46 15 60 15 C74 15 86 21 95 36"
              strokeWidth="1.35"
            />
            {/* Upper spiral curls */}
            <path d="M20 35 C17 38 22 41 25 37" strokeWidth="1.5" />
            <path d="M100 35 C103 38 98 41 95 37" strokeWidth="1.5" />
            <path d="M51 14 C55 21 60 18 60 13 C60 18 65 21 69 14" strokeWidth="1.5" />
            <path d="M35 22 C37 27 43 26 42 20" strokeWidth="1.35" />
            <path d="M85 22 C83 27 77 26 78 20" strokeWidth="1.35" />
            {/* Lower ornate Baroque cradle */}
            <path
              d="M19 82 C30 100 44 108 60 108 C76 108 90 100 101 82"
              strokeWidth="2"
            />
            <path
              d="M25 83 C36 96 47 103 60 103 C73 103 84 96 95 83"
              strokeWidth="1.4"
            />
            <path d="M46 104 C51 96 57 98 60 106 C63 98 69 96 74 104" strokeWidth="1.6" />
            <path d="M31 94 C36 89 42 93 40 99" strokeWidth="1.35" />
            <path d="M89 94 C84 89 78 93 80 99" strokeWidth="1.35" />
            <circle cx="60" cy="111" r="1.8" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="53" cy="109" r="1.1" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="67" cy="109" r="1.1" fill={`url(#${gradId})`} stroke="none" />
          </>
        )}

        {/* 4. Wildflower Twig — Row 2 Col 1 */}
        {frameId === 'wildflower_twig' && (
          <>
            {/* Organic open circular twig wreath */}
            <path
              d="M35 16 C18 28 13 48 16 68 C20 89 38 104 60 105 C82 104 100 89 104 68 C107 48 102 28 85 16"
              strokeWidth="1.75"
            />
            <path
              d="M32 21 C20 34 17 53 21 71 C25 89 41 101 60 102 C79 101 95 89 99 71 C103 53 100 34 88 21"
              strokeWidth="1.1"
              opacity="0.82"
            />
            {/* Delicate thorns & buds all around */}
            <path d="M35 16 L31 10 M35 16 L40 12 M26 26 L20 23 M19 39 L12 37 M15 53 L9 54 M16 67 L10 70 M22 81 L17 86 M34 94 L30 100 M48 102 L45 107" strokeWidth="1.35" />
            <path d="M85 16 L89 10 M85 16 L80 12 M94 26 L100 23 M101 39 L108 37 M105 53 L111 54 M104 67 L110 70 M98 81 L103 86 M86 94 L90 100 M72 102 L75 107" strokeWidth="1.35" />
            {/* Tiny twin spiral blossom at bottom */}
            <path d="M53 103 C51 98 58 97 59 103" strokeWidth="1.5" />
            <path d="M67 103 C69 98 62 97 61 103" strokeWidth="1.5" />
          </>
        )}

        {/* 5. Floral Brackets — Row 2 Col 2 */}
        {frameId === 'floral_brackets' && (
          <>
            {/* Top ornate bracket arch */}
            <path d="M22 36 C32 16 45 11 60 11 C75 11 88 16 98 36" strokeWidth="2.1" />
            <path d="M29 36 C37 21 48 16 60 16 C72 16 83 21 91 36" strokeWidth="1.35" />
            <path d="M47 16 C51 22 57 20 57 14" strokeWidth="1.5" />
            <path d="M73 16 C69 22 63 20 63 14" strokeWidth="1.5" />
            <path d="M32 28 C37 32 42 28 39 23" strokeWidth="1.4" />
            <path d="M88 28 C83 32 78 28 81 23" strokeWidth="1.4" />
            <circle cx="24" cy="37" r="1.4" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="96" cy="37" r="1.4" fill={`url(#${gradId})`} stroke="none" />
            {/* Bottom ornate bracket arch */}
            <path d="M22 84 C32 104 45 109 60 109 C75 109 88 104 98 84" strokeWidth="2.1" />
            <path d="M29 84 C37 99 48 104 60 104 C72 104 83 99 91 84" strokeWidth="1.35" />
            <path d="M47 104 C51 98 57 100 57 106" strokeWidth="1.5" />
            <path d="M73 104 C69 98 63 100 63 106" strokeWidth="1.5" />
            <path d="M33 93 C38 89 43 93 40 98" strokeWidth="1.4" />
            <path d="M87 93 C82 89 77 93 80 98" strokeWidth="1.4" />
            <circle cx="22" cy="83" r="1.5" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="98" cy="83" r="1.5" fill={`url(#${gradId})`} stroke="none" />
          </>
        )}

        {/* 6. Crescent Filigree — Row 2 Col 3 */}
        {frameId === 'crescent_filigree' && (
          <>
            {/* Deep sweeping U-crescent outer & inner lines */}
            <path
              d="M27 29 C14 45 14 71 27 89 C38 102 49 107 60 108 C71 107 82 102 93 89 C106 71 106 45 93 29"
              strokeWidth="2.1"
            />
            <path
              d="M27 29 C23 36 22 44 24 51 C21 67 27 84 42 96 C49 101 55 103 60 103 C65 103 71 101 78 96 C93 84 99 67 96 51 C98 44 97 36 93 29"
              strokeWidth="1.35"
            />
            {/* Interior curled floral volutes */}
            <path d="M24 62 C31 64 33 74 26 77" strokeWidth="1.45" />
            <path d="M96 62 C89 64 87 74 94 77" strokeWidth="1.45" />
            <path d="M34 86 C42 83 48 90 45 97" strokeWidth="1.5" />
            <path d="M86 86 C78 83 72 90 75 97" strokeWidth="1.5" />
            <path d="M51 101 C53 94 58 95 60 101 C62 95 67 94 69 101" strokeWidth="1.5" />
            {/* Bottom teardrop gem */}
            <circle cx="60" cy="109" r="3" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="60" cy="95" r="1.4" fill={`url(#${gradId})`} stroke="none" />
          </>
        )}

        {/* 7. Heart Vine — Row 3 Col 1 */}
        {frameId === 'heart_vine' && (
          <>
            {/* Graceful open swirling side vines */}
            <path
              d="M36 17 C20 26 14 44 17 65 C20 85 33 102 48 106 L72 106 C87 102 100 85 103 65 C106 44 100 26 84 17"
              strokeWidth="1.9"
            />
            {/* Top spiral hook tips */}
            <path d="M36 17 C31 13 25 17 28 23 C30 26 35 24 34 20" strokeWidth="1.7" />
            <path d="M84 17 C89 13 95 17 92 23 C90 26 85 24 86 20" strokeWidth="1.7" />
            {/* Side vine crossings */}
            <path d="M18 46 C14 55 21 68 19 79 C26 91 37 102 52 106" strokeWidth="1.35" />
            <path d="M102 46 C106 55 99 68 101 79 C94 91 83 102 68 106" strokeWidth="1.35" />
            {/* Delicate heart emblem seated at base */}
            <path
              d="M60 104 C52 99 48 92 53 88 C56 85 60 88 60 92 C60 88 64 85 67 88 C72 92 68 99 60 104 Z"
              strokeWidth="1.8"
            />
            <path d="M40 97 C36 92 31 94 34 99" strokeWidth="1.35" />
            <path d="M80 97 C84 92 89 94 86 99" strokeWidth="1.35" />
          </>
        )}

        {/* 8. Victorian Wreath — Row 3 Col 2 */}
        {frameId === 'victorian_wreath' && (
          <>
            {/* Classic Victorian U-arch */}
            <path
              d="M31 20 C19 32 15 48 16 66 C18 90 36 106 60 106 C84 106 102 90 104 66 C105 48 101 32 89 20"
              strokeWidth="1.95"
            />
            <path
              d="M36 22 C24 35 20 50 21 66 C23 87 39 101 60 101 C81 101 97 87 99 66 C100 50 96 35 84 22"
              strokeWidth="1.2"
              opacity="0.85"
            />
            {/* Top feathered curls */}
            <path d="M31 20 C26 14 19 16 21 22 C16 25 14 31 18 35" strokeWidth="1.5" />
            <path d="M89 20 C94 14 101 16 99 22 C104 25 106 31 102 35" strokeWidth="1.5" />
            {/* Bottom symmetrical scrolls */}
            <path d="M47 104 C49 111 57 112 59 106" strokeWidth="1.65" />
            <path d="M73 104 C71 111 63 112 61 106" strokeWidth="1.65" />
            <path d="M27 92 C23 98 29 104 35 99" strokeWidth="1.45" />
            <path d="M93 92 C97 98 91 104 85 99" strokeWidth="1.45" />
            {/* Dotted gold pearl accents */}
            <circle cx="13" cy="52" r="1.2" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="13" cy="60" r="1.2" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="14" cy="76" r="1.3" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="107" cy="52" r="1.2" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="107" cy="60" r="1.2" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="106" cy="76" r="1.3" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="60" cy="111" r="1.6" fill={`url(#${gradId})`} stroke="none" />
          </>
        )}

        {/* 9. Royal Medallion — Row 3 Col 3 */}
        {frameId === 'royal_medallion' && (
          <>
            {/* Crisp full royal circle */}
            <circle cx="60" cy="57" r="41.5" strokeWidth="2.1" />
            {/* Crown-top filigree crest */}
            <path
              d="M41 18 C46 10 54 11 58 15 C60 11 60 11 62 15 C66 11 74 10 79 18"
              strokeWidth="1.7"
            />
            <path d="M47 14 C50 9 56 10 56 15" strokeWidth="1.3" />
            <path d="M73 14 C70 9 64 10 64 15" strokeWidth="1.3" />
            <circle cx="60" cy="10" r="1.6" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="38" cy="20" r="1.1" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="82" cy="20" r="1.1" fill={`url(#${gradId})`} stroke="none" />
            {/* Grand Baroque floral base wings */}
            <path
              d="M12 72 C9 81 19 91 31 95 C41 99 51 103 60 108 C69 103 79 99 89 95 C101 91 111 81 108 72"
              strokeWidth="1.8"
            />
            <path d="M12 72 C15 68 20 71 17 76" strokeWidth="1.5" />
            <path d="M108 72 C105 68 100 71 103 76" strokeWidth="1.5" />
            <path d="M23 93 C28 103 42 106 49 101" strokeWidth="1.6" />
            <path d="M97 93 C92 103 78 106 71 101" strokeWidth="1.6" />
            <path d="M45 104 C50 112 58 109 60 102 C62 109 70 112 75 104" strokeWidth="1.75" />
            <circle cx="60" cy="112" r="2" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="34" cy="103" r="1.3" fill={`url(#${gradId})`} stroke="none" />
            <circle cx="86" cy="103" r="1.3" fill={`url(#${gradId})`} stroke="none" />
          </>
        )}
      </g>
    </svg>
  );
}

interface FramedAvatarProps {
  uid?: string;
  avatarSrc?: string | null;
  frameId?: string;
  customFrames?: CustomAvatarFrame[];
  displayName?: string;
  size?: FramedAvatarSize;
  className?: string;
  onClick?: () => void;
  title?: string;
}

export function FramedAvatar({
  uid,
  avatarSrc,
  frameId = 'acanthus_crest',
  customFrames = [],
  displayName = '',
  size = 'sm',
  className = '',
  onClick,
  title,
}: FramedAvatarProps) {
  const [localAvatarUrl, setLocalAvatarUrl] = useState<string | null>(null);
  const [customFrameUrl, setCustomFrameUrl] = useState<string | null>(null);

  // Fallback to IndexedDB avatar if no direct data/https URL provided
  useEffect(() => {
    if (avatarSrc || !uid) {
      setLocalAvatarUrl(null);
      return;
    }
    let activeObjUrl: string | null = null;
    let cancelled = false;
    void loadUserAvatarBlob(uid).then((blob) => {
      if (cancelled || !blob) return;
      activeObjUrl = URL.createObjectURL(blob);
      setLocalAvatarUrl(activeObjUrl);
    });
    return () => {
      cancelled = true;
      if (activeObjUrl) URL.revokeObjectURL(activeObjUrl);
    };
  }, [uid, avatarSrc]);

  // Resolve custom frame overlay URL (either https/data URL or IndexedDB blob)
  const matchedCustomFrame = customFrames.find((f) => f.id === frameId);
  useEffect(() => {
    if (!matchedCustomFrame) {
      setCustomFrameUrl(null);
      return;
    }
    if (!matchedCustomFrame.isLocal && matchedCustomFrame.imageUrl) {
      setCustomFrameUrl(matchedCustomFrame.imageUrl);
      return;
    }
    if (!uid) {
      setCustomFrameUrl(null);
      return;
    }
    let activeObjUrl: string | null = null;
    let cancelled = false;
    void loadCustomAvatarFrameBlob(uid, matchedCustomFrame.id).then((blob) => {
      if (cancelled || !blob) return;
      activeObjUrl = URL.createObjectURL(blob);
      setCustomFrameUrl(activeObjUrl);
    });
    return () => {
      cancelled = true;
      if (activeObjUrl) URL.revokeObjectURL(activeObjUrl);
    };
  }, [uid, matchedCustomFrame]);

  const cfg = SIZE_CONFIG[size];
  const resolvedAvatar = avatarSrc || localAvatarUrl;
  const innerSize = Math.round(cfg.outer * cfg.innerRatio);
  const initialLetter = displayName.trim().slice(0, 1).toUpperCase();

  const innerContent = (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={{ width: cfg.outer, height: cfg.outer }}
    >
      {/* Circular Avatar Photo / Fallback */}
      <span
        className="relative rounded-full overflow-hidden flex items-center justify-center bg-gradient-to-br from-[#2d2111] via-[#1c140a] to-[#0f0b06] border border-[#f6d586]/50 shadow-[0_0_16px_rgba(246,213,134,0.22)]"
        style={{ width: innerSize, height: innerSize }}
      >
        {resolvedAvatar ? (
          <img
            src={resolvedAvatar}
            alt={displayName || 'Avatar người dùng'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : initialLetter ? (
          <span
            className={`font-semibold text-[#fce29f] drop-shadow-[0_1px_4px_rgba(246,213,134,0.45)] ${cfg.textClass}`}
          >
            {initialLetter}
          </span>
        ) : (
          <GoldenFoxIcon size={cfg.foxSize} />
        )}
      </span>

      {/* Ornate Gold SVG Frame OR Custom Uploaded Transparent Frame */}
      {customFrameUrl ? (
        <img
          src={customFrameUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 w-full h-full object-contain drop-shadow-[0_0_6px_rgba(248,216,130,0.45)]"
        />
      ) : (
        <OrnateGoldFrameSvg frameId={frameId} />
      )}
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title || 'Tùy chỉnh Avatar & Khung'}
        aria-label={title || 'Tùy chỉnh Avatar & Khung'}
        className="group relative inline-flex items-center justify-center rounded-full cursor-pointer transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f8dc92]"
      >
        {innerContent}
      </button>
    );
  }

  return innerContent;
}
