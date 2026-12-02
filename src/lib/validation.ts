import type {
  AppearanceSettings,
  BgMediaKind,
  BgMotionMode,
  BgType,
  FontFamilyKey,
  FontScaleKey,
  HeadingFontKey,
  ItemType,
  MediaAttachment,
  ThemeMode,
  VaultSection,
} from '../types/vault';

export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
export const HTTP_URL_REGEX = /^https?:\/\/.+/;
export const HTTPS_URL_REGEX = /^https:\/\/.+/;
export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export const LIMITS = {
  displayName: 120,
  passwordHint: 120,
  characterName: 120,
  title: 160,
  category: 60,
  promptText: 500000,
  negativePrompt: 3000,
  url: 1000,
  notes: 3000,
  tagsMaxCount: 10,
  tagMaxLength: 40,
  tagsText: 450,
  mediaMaxCount: 6,
  mediaCaptionMaxLength: 180,
  actionLabel: 140,
  bgGradient: 160,
  bgPresetId: 64,
} as const;

export function clampString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function clampRawString(value: string, maxLength: number): string {
  return value.slice(0, maxLength);
}

export function normalizeHexColor(value: string, fallback: string): string {
  const trimmed = value.trim();
  return HEX_COLOR_REGEX.test(trimmed) ? trimmed : fallback;
}

export function validateHttpUrl(value: string): { valid: boolean; sanitized: string; error?: string } {
  const trimmed = value.trim().slice(0, LIMITS.url);
  if (!trimmed) {
    return { valid: true, sanitized: '' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        sanitized: '',
        error: 'Đường dẫn chỉ chấp nhận giao thức http:// hoặc https://',
      };
    }
    if (!HTTP_URL_REGEX.test(trimmed)) {
      return {
        valid: false,
        sanitized: '',
        error: 'Đường dẫn chưa hợp lệ.',
      };
    }
    return { valid: true, sanitized: trimmed };
  } catch {
    return {
      valid: false,
      sanitized: '',
      error: 'Đường dẫn phải bắt đầu bằng https:// hoặc http://',
    };
  }
}

export function validateHttpsImageUrl(value: string): { valid: boolean; sanitized: string; error?: string } {
  const trimmed = value.trim().slice(0, LIMITS.url);
  if (!trimmed) {
    return { valid: true, sanitized: '' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        sanitized: '',
        error: 'Link ảnh hoặc video phải sử dụng giao thức bảo mật https://',
      };
    }
    if (!HTTPS_URL_REGEX.test(trimmed)) {
      return {
        valid: false,
        sanitized: '',
        error: 'Link ảnh hoặc video chưa hợp lệ.',
      };
    }
    return { valid: true, sanitized: trimmed };
  } catch {
    return {
      valid: false,
      sanitized: '',
      error: 'Link ảnh hoặc video chưa đúng định dạng https://',
    };
  }
}

export function getSafeExternalHref(url: string): string | null {
  const check = validateHttpUrl(url);
  return check.valid && check.sanitized ? check.sanitized : null;
}

export function parseTagsText(tagsText: string): string[] {
  const raw = tagsText
    .split(/[,;\n]/)
    .map((t) => t.trim().slice(0, LIMITS.tagMaxLength))
    .filter((t) => t.length > 0);
  const unique: string[] = [];
  for (const tag of raw) {
    if (!unique.includes(tag) && unique.length < LIMITS.tagsMaxCount) {
      unique.push(tag);
    }
  }
  return unique;
}

export function sanitizeItemType(value: string): ItemType {
  if (value === 'prompt' || value === 'link' || value === 'both') return value;
  return 'prompt';
}

export function sanitizeVaultSection(value?: string): VaultSection {
  return value === 'chat_theme' ? 'chat_theme' : 'prompt';
}

export function sanitizeMediaItems(items?: MediaAttachment[]): MediaAttachment[] {
  if (!Array.isArray(items)) return [];
  const result: MediaAttachment[] = [];
  const seenIds = new Set<string>();

  for (const raw of items) {
    if (result.length >= LIMITS.mediaMaxCount) break;
    if (!raw || typeof raw !== 'object') continue;
    const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
    const safeId = VALID_ID_REGEX.test(rawId)
      ? rawId
      : `med_${Date.now().toString(36)}_${result.length}`;
    if (seenIds.has(safeId)) continue;

    const isLocal = Boolean(raw.isLocal);
    let url = '';
    if (!isLocal) {
      const check = validateHttpsImageUrl(typeof raw.url === 'string' ? raw.url : '');
      if (!check.valid || !check.sanitized) continue;
      url = check.sanitized;
    }

    const kind: BgMediaKind = raw.kind === 'video' ? 'video' : 'image';
    const caption = clampString(typeof raw.caption === 'string' ? raw.caption : '', LIMITS.mediaCaptionMaxLength);

    seenIds.add(safeId);
    result.push({ id: safeId, url, kind, caption, isLocal });
  }

  return result;
}

export function sanitizeAppearanceForWrite(
  uid: string,
  settings: Omit<AppearanceSettings, 'uid' | 'updatedAt'>
): Omit<AppearanceSettings, 'updatedAt'> {
  const mode: ThemeMode = settings.mode === 'dark' ? 'dark' : 'light';
  const validBgTypes: BgType[] = ['solid', 'gradient', 'preset', 'url', 'local'];
  const bgType: BgType = validBgTypes.includes(settings.bgType) ? settings.bgType : 'preset';
  const validFonts: FontFamilyKey[] = [
    'jakarta',
    'bevietnam',
    'arial',
    'times',
    'dancing',
    'pacifico',
    'greatvibes',
    'charm',
    'cormorant',
    'grenze',
    'mali',
    'patrick',
    'playfair',
    'lora',
    'manrope',
    'jetbrains',
  ];
  const fontFamily: FontFamilyKey = validFonts.includes(settings.fontFamily)
    ? settings.fontFamily
    : 'jakarta';
  const validHeadingFonts: HeadingFontKey[] = [
    'greatvibes',
    'srisakdi',
    'philosopher',
    'yeseva',
    'fraunces',
    'viaoda',
    'cormorant_upright',
    'cormorant_serif',
    'prata',
    'corinthia',
    'fleur',
    'imperial',
    'montecarlo',
    'stylescript',
  ];
  const headingFont: HeadingFontKey =
    settings.headingFont && validHeadingFonts.includes(settings.headingFont)
      ? settings.headingFont
      : 'greatvibes';
  const validScales: FontScaleKey[] = ['sm', 'md', 'lg'];
  const fontScale: FontScaleKey = validScales.includes(settings.fontScale)
    ? settings.fontScale
    : 'md';
  const validMotions: BgMotionMode[] = ['none', 'kenburns', 'particles', 'both'];
  const bgMotion: BgMotionMode =
    settings.bgMotion && validMotions.includes(settings.bgMotion) ? settings.bgMotion : 'both';
  const bgMediaKind: BgMediaKind = settings.bgMediaKind === 'video' ? 'video' : 'image';

  const imgCheck = validateHttpsImageUrl(settings.bgImageUrl);
  const clampedOpacity = Math.min(0.95, Math.max(0, Number(settings.bgOverlayOpacity) || 0));
  const clampedBlur = Math.min(24, Math.max(0, Math.round(Number(settings.bgBlur) || 0)));

  return {
    uid,
    mode,
    bgType,
    bgColor: normalizeHexColor(settings.bgColor, mode === 'dark' ? '#0f172a' : '#f4f3ef'),
    bgGradient: clampRawString(settings.bgGradient || '', LIMITS.bgGradient),
    bgPresetId: clampRawString(settings.bgPresetId || 'sunrise_valley', LIMITS.bgPresetId),
    bgImageUrl: imgCheck.valid ? imgCheck.sanitized : '',
    bgOverlayOpacity: Number(clampedOpacity.toFixed(2)),
    bgBlur: clampedBlur,
    accentColor: normalizeHexColor(settings.accentColor, mode === 'dark' ? '#e5a93c' : '#0f766e'),
    surfaceColor: normalizeHexColor(settings.surfaceColor, mode === 'dark' ? '#14171f' : '#ffffff'),
    textColor: normalizeHexColor(settings.textColor, mode === 'dark' ? '#f3f4f6' : '#111827'),
    fontFamily,
    headingFont,
    fontScale,
    bgMotion,
    bgMediaKind,
  };
}
