import type {
  AppearanceSettings,
  BgMediaKind,
  BgMotionMode,
  FontFamilyKey,
  FontScaleKey,
  GateBackgroundConfig,
  HeadingFontKey,
} from '../types/vault';

/**
 * ============================================================================
 * EASY BACKGROUND REPLACEMENT CONSTANT
 * Swap DEFAULT_HERO_BACKGROUND_URL with your own static image, animated GIF,
 * animated WebP, or looping MP4/WebM URL — or customize directly in the UI.
 * ============================================================================
 */
export const DREAMCORE_TRAIN_BACKGROUND_URL =
  '/src/assets/images/dreamcore_vintage_train_1796194590401.jpg';

export const DEFAULT_LOGIN_TRAIN_VIDEO_URL =
  '/assets/aistudio/Video_Project_2_16a634cb.mp4';

export const DEFAULT_HERO_BACKGROUND_URL = DREAMCORE_TRAIN_BACKGROUND_URL;

export interface BackgroundPreset {
  id: string;
  label: string;
  description: string;
  src: string;
  suggestedMode: 'light' | 'dark';
  suggestedOverlay: number;
  fallbackGradient: string;
}

export interface GradientPreset {
  id: string;
  label: string;
  css: string;
  suggestedMode: 'light' | 'dark';
}

export type FontGroupKey = 'artistic' | 'classic' | 'modern';
export type HeadingFontGroupKey = 'whimsical_serif' | 'ethereal_serif' | 'flourished_script';

export interface FontOption {
  key: FontFamilyKey;
  label: string;
  category: string;
  group: FontGroupKey;
  cssFamily: string;
  sample: string;
  previewSizeClass?: string;
}

export interface HeadingFontOption {
  key: HeadingFontKey;
  label: string;
  styleBadge: string;
  description: string;
  group: HeadingFontGroupKey;
  cssFamily: string;
  fontWeight: number;
  letterSpacing: string;
  previewSizeClass: string;
}

export const HEADING_FONT_OPTIONS: HeadingFontOption[] = [
  // Ảnh 1 — Phong cách Black Mogan: Serif hiện đại uốn lượn cổ tích, nét cong mềm mại
  {
    key: 'srisakdi',
    label: 'Srisakdi',
    styleBadge: 'Ảnh 1 · Serif Uốn Lượn (Black Mogan)',
    description: 'Chữ serif cổ tích có đuôi uốn cong điệu đà, lãng mạn và nổi bật dấu tiếng Việt',
    group: 'whimsical_serif',
    cssFamily: '"Srisakdi", "Cormorant Upright", serif',
    fontWeight: 700,
    letterSpacing: '0.015em',
    previewSizeClass: 'text-[26px]',
  },
  {
    key: 'philosopher',
    label: 'Philosopher',
    styleBadge: 'Ảnh 1 · Serif Hiện Đại (Black Mogan)',
    description: 'Đường cong mềm duyên dáng, chân chữ uốn nhẹ thanh lịch theo phong cách cổ tích',
    group: 'whimsical_serif',
    cssFamily: '"Philosopher", "Playfair Display", serif',
    fontWeight: 700,
    letterSpacing: '0.01em',
    previewSizeClass: 'text-[25px]',
  },
  {
    key: 'yeseva',
    label: 'Yeseva One',
    styleBadge: 'Ảnh 1 · Serif Nghệ Thuật (Black Mogan)',
    description: 'Nét chữ đậm mềm giàu tương phản, tạo điểm nhấn ấm áp cho tiêu đề chính',
    group: 'whimsical_serif',
    cssFamily: '"Yeseva One", "Playfair Display", serif',
    fontWeight: 400,
    letterSpacing: '0.01em',
    previewSizeClass: 'text-[23px]',
  },
  {
    key: 'fraunces',
    label: 'Fraunces',
    styleBadge: 'Ảnh 1 · Serif Mềm Cổ Điển (Black Mogan)',
    description: 'Độ cong mềm mại như bìa sách cổ tích châu Âu, tròn nét và chuẩn dấu Việt',
    group: 'whimsical_serif',
    cssFamily: '"Fraunces", "Playfair Display", serif',
    fontWeight: 600,
    letterSpacing: '0.005em',
    previewSizeClass: 'text-[24px]',
  },

  // Ảnh 2 — Phong cách Angelic Bright: Serif mảnh cao ráo, tinh tế & ánh sao thanh thoát
  {
    key: 'viaoda',
    label: 'Viaoda Libre',
    styleBadge: 'Ảnh 2 · Serif Ánh Sao (Angelic Bright)',
    description: 'Thiết kế chuẩn Việt cao ráo, tương phản mảnh sắc đầy khí chất thanh thoát',
    group: 'ethereal_serif',
    cssFamily: '"Viaoda Libre", "Cormorant Garamond", serif',
    fontWeight: 400,
    letterSpacing: '0.025em',
    previewSizeClass: 'text-[28px]',
  },
  {
    key: 'cormorant_upright',
    label: 'Cormorant Upright',
    styleBadge: 'Ảnh 2 · Serif Đứng Thanh Mảnh (Angelic Bright)',
    description: 'Dáng chữ đứng thanh tao, nét mảnh bay nhẹ mang cảm giác tiên cảnh sang trọng',
    group: 'ethereal_serif',
    cssFamily: '"Cormorant Upright", "Cormorant Garamond", serif',
    fontWeight: 600,
    letterSpacing: '0.02em',
    previewSizeClass: 'text-[28px]',
  },
  {
    key: 'cormorant_serif',
    label: 'Cormorant Garamond',
    styleBadge: 'Ảnh 2 · Serif Quý Tộc (Angelic Bright)',
    description: 'Nét thanh mảnh tinh xảo, thoáng mắt và rực rỡ dưới ánh nắng vàng',
    group: 'ethereal_serif',
    cssFamily: '"Cormorant Garamond", Georgia, serif',
    fontWeight: 600,
    letterSpacing: '0.02em',
    previewSizeClass: 'text-[27px]',
  },
  {
    key: 'prata',
    label: 'Prata',
    styleBadge: 'Ảnh 2 · Serif Sang Trọng (Angelic Bright)',
    description: 'Đường cắt sắc gọn, mảnh mai hiện đại theo phong cách tạp chí cao cấp',
    group: 'ethereal_serif',
    cssFamily: '"Prata", Georgia, serif',
    fontWeight: 400,
    letterSpacing: '0.02em',
    previewSizeClass: 'text-[24px]',
  },

  // Ảnh 3 — Phong cách Wonderful Writing: Thư pháp viết tay bay bổng, chữ hoa uốn xoắn
  {
    key: 'corinthia',
    label: 'Corinthia',
    styleBadge: 'Ảnh 3 · Thư Pháp Đậm Mượt (Wonderful Writing)',
    description: 'Nét mực thư pháp bay bổng, uốn lượn rõ nét và đầy cảm xúc lãng mạn',
    group: 'flourished_script',
    cssFamily: '"Corinthia", "Great Vibes", cursive',
    fontWeight: 700,
    letterSpacing: '0.01em',
    previewSizeClass: 'text-[34px]',
  },
  {
    key: 'fleur',
    label: 'Fleur De Leah',
    styleBadge: 'Ảnh 3 · Chữ Hoa Uốn Xoắn (Wonderful Writing)',
    description: 'Chữ cái đầu uốn hoa văn cầu kỳ như thiệp cổ tích, nổi bật và tinh tế',
    group: 'flourished_script',
    cssFamily: '"Fleur De Leah", "Great Vibes", cursive',
    fontWeight: 400,
    letterSpacing: '0.015em',
    previewSizeClass: 'text-[34px]',
  },
  {
    key: 'imperial',
    label: 'Imperial Script',
    styleBadge: 'Ảnh 3 · Thư Pháp Thiệp Cưới (Wonderful Writing)',
    description: 'Nét bút nối liền thanh lịch với vòng xoắn quý phái, chuẩn dấu tiếng Việt',
    group: 'flourished_script',
    cssFamily: '"Imperial Script", "Great Vibes", cursive',
    fontWeight: 400,
    letterSpacing: '0.012em',
    previewSizeClass: 'text-[34px]',
  },
  {
    key: 'greatvibes',
    label: 'Great Vibes',
    styleBadge: 'Ảnh 3 · Thư Pháp Cổ Tích (Mặc định)',
    description: 'Thư pháp cổ tích sáng rõ mặc định của Khu Vườn Nắng Hạ',
    group: 'flourished_script',
    cssFamily: '"Great Vibes", "Style Script", "Playfair Display", cursive',
    fontWeight: 400,
    letterSpacing: '0.015em',
    previewSizeClass: 'text-[31px]',
  },
  {
    key: 'montecarlo',
    label: 'MonteCarlo',
    styleBadge: 'Ảnh 3 · Thư Pháp Mềm Mại (Wonderful Writing)',
    description: 'Nét viết tay tròn trịa bay nhẹ, đọc tiếng Việt có dấu vô cùng mượt mà',
    group: 'flourished_script',
    cssFamily: '"MonteCarlo", "Great Vibes", cursive',
    fontWeight: 400,
    letterSpacing: '0.012em',
    previewSizeClass: 'text-[33px]',
  },
  {
    key: 'stylescript',
    label: 'Style Script',
    styleBadge: 'Ảnh 3 · Nét Cọ Bay Bổng (Wonderful Writing)',
    description: 'Chữ viết tay mềm mại giàu sức sống, tự nhiên và ấm áp',
    group: 'flourished_script',
    cssFamily: '"Style Script", "Great Vibes", cursive',
    fontWeight: 400,
    letterSpacing: '0.012em',
    previewSizeClass: 'text-[30px]',
  },
];

export const MOTION_OPTIONS: Array<{
  key: BgMotionMode;
  label: string;
  description: string;
}> = [
  {
    key: 'both',
    label: 'Chuyển động đầy đủ',
    description: 'Zoom chậm Ken Burns + sóng nắng + hạt sáng trôi',
  },
  {
    key: 'kenburns',
    label: 'Zoom chậm (Ken Burns)',
    description: 'Khung cảnh trôi và phóng chậm mượt mà',
  },
  {
    key: 'particles',
    label: 'Hạt sáng & Sóng nắng',
    description: 'Giữ khung hình tĩnh, thêm ánh nắng trôi nhẹ',
  },
  {
    key: 'none',
    label: 'Tĩnh hoàn toàn',
    description: 'Phù hợp khi dùng ảnh GIF động hoặc video MP4 sẵn có',
  },
];

export const CONNECTED_REALM_SCENES = {
  canopy: '/src/assets/images/forest_top_canopy_pure_1796191461268.jpg',
  glade: '/src/assets/images/forest_slice_2_glade_hd_1796191357355.jpg',
  undergrowth: '/src/assets/images/forest_bottom_bushes_pure_1796191461276.jpg',
} as const;

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'dreamcore_train',
    label: 'Toa Tàu Nắng Hạ (Video 1 · Mặc định)',
    description: 'Video toa tàu cổ phủ rêu xanh, bướm bay và tia nắng vàng xuyên cửa sổ',
    src: DREAMCORE_TRAIN_BACKGROUND_URL,
    suggestedMode: 'dark',
    suggestedOverlay: 0.22,
    fallbackGradient: 'linear-gradient(135deg, #252015 0%, #5c4928 52%, #191811 100%)',
  },
  {
    id: 'woodland_canopy',
    label: 'Khu Rừng Nắng Vàng (3 cảnh liên hoàn)',
    description: 'Mở rộng liền mạch từ tán cổ thụ → chú hươu bên hồ → bụi hoa cỏ ven suối',
    src: CONNECTED_REALM_SCENES.canopy,
    suggestedMode: 'dark',
    suggestedOverlay: 0.34,
    fallbackGradient: 'linear-gradient(135deg, #272215 0%, #5c4b27 52%, #1d1a12 100%)',
  },
  {
    id: 'woodland_deer',
    label: 'Bãi Cỏ Chú Hươu (Bản sắc nét)',
    description: 'Ánh nắng mật ong xuyên tán cây cổ thụ, hoa hồng rừng và bướm bay',
    src: CONNECTED_REALM_SCENES.glade,
    suggestedMode: 'dark',
    suggestedOverlay: 0.34,
    fallbackGradient: 'linear-gradient(135deg, #2d2217 0%, #6b5231 52%, #1d1713 100%)',
  },
  {
    id: 'woodland_undergrowth',
    label: 'Bụi Hoa & Suối Rừng',
    description: 'Rễ cổ thụ rêu xanh, bụi hoa đỗ quyên hồng và dòng suối nhỏ lấp lánh',
    src: CONNECTED_REALM_SCENES.undergrowth,
    suggestedMode: 'dark',
    suggestedOverlay: 0.36,
    fallbackGradient: 'linear-gradient(135deg, #1d2115 0%, #444729 55%, #161811 100%)',
  },
  {
    id: 'sunrise_valley_classic',
    label: 'Bình minh Thung lũng',
    description: 'Núi non sương sớm và ánh nắng mai ấm áp',
    src: '/src/assets/images/bg_sunrise_valley_1796185639383.jpg',
    suggestedMode: 'light',
    suggestedOverlay: 0.32,
    fallbackGradient: 'linear-gradient(135deg, #f3d6c4 0%, #c8d9e6 55%, #6a8068 100%)',
  },
  {
    id: 'golden_meadow',
    label: 'Đồng cỏ Sớm mai',
    description: 'Thảo nguyên nắng vàng và mây trời pastel dịu nhẹ',
    src: '/src/assets/images/bg_golden_meadow_1796185640437.jpg',
    suggestedMode: 'light',
    suggestedOverlay: 0.34,
    fallbackGradient: 'linear-gradient(135deg, #e7d8cc 0%, #c6d4df 55%, #7c8c62 100%)',
  },
  {
    id: 'misty_pine',
    label: 'Rừng thông Sương',
    description: 'Đỉnh núi lam mờ và lớp sương bình minh',
    src: '/src/assets/images/bg_misty_pine_1796183858397.jpg',
    suggestedMode: 'dark',
    suggestedOverlay: 0.48,
    fallbackGradient: 'linear-gradient(135deg, #273545 0%, #151e28 100%)',
  },
  {
    id: 'midnight_library',
    label: 'Phòng đọc Đêm',
    description: 'Gỗ óc chó và ánh đèn hắt trầm tĩnh',
    src: '/src/assets/images/bg_midnight_library_1796183858093.jpg',
    suggestedMode: 'dark',
    suggestedOverlay: 0.56,
    fallbackGradient: 'linear-gradient(135deg, #12141a 0%, #1f1b18 100%)',
  },
];

export const GRADIENT_PRESETS: GradientPreset[] = [
  {
    id: 'blossom_twilight',
    label: 'Hoàng hôn Anh đào',
    css: 'linear-gradient(135deg, #2b1d20 0%, #613d48 48%, #c98f88 100%)',
    suggestedMode: 'dark',
  },
  {
    id: 'sunrise_mist',
    label: 'Bình minh Sương hồng',
    css: 'linear-gradient(135deg, #243447 0%, #567189 45%, #e5b89b 100%)',
    suggestedMode: 'dark',
  },
  {
    id: 'alabaster_mist',
    label: 'Sương Bạch Ngọc',
    css: 'linear-gradient(135deg, #f7f6f2 0%, #e7ecef 55%, #dde3ea 100%)',
    suggestedMode: 'light',
  },
  {
    id: 'nordic_slate',
    label: 'Xám Đá Bắc Âu',
    css: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #111827 100%)',
    suggestedMode: 'dark',
  },
  {
    id: 'warm_parchment',
    label: 'Giấy Cũ Phác Thảo',
    css: 'linear-gradient(135deg, #f5f0e6 0%, #e8dfd1 50%, #ded3c1 100%)',
    suggestedMode: 'light',
  },
  {
    id: 'deep_forest',
    label: 'Rừng Trầm Đêm',
    css: 'linear-gradient(135deg, #0d1b18 0%, #172e28 50%, #0f1d21 100%)',
    suggestedMode: 'dark',
  },
];

export const FONT_OPTIONS: FontOption[] = [
  // Ảnh 1 — Nét bút mềm bay bổng (Script viết tay ấm áp)
  {
    key: 'dancing',
    label: 'Dancing Script',
    category: 'Nét bút mềm · Bay bổng (Ảnh 1)',
    group: 'artistic',
    cssFamily: '"Dancing Script", "Style Script", cursive',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[17px]',
  },
  {
    key: 'pacifico',
    label: 'Pacifico',
    category: 'Cọ đậm mượt · Cổ điển (Ảnh 1)',
    group: 'artistic',
    cssFamily: '"Pacifico", "Dancing Script", cursive',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[15px]',
  },

  // Ảnh 2 — Thư pháp cổ tích, Fantasy & Gothic có dấu tiếng Việt chuẩn
  {
    key: 'greatvibes',
    label: 'Great Vibes',
    category: 'Thư pháp cổ tích · Chopin (Ảnh 2)',
    group: 'artistic',
    cssFamily: '"Great Vibes", "Style Script", cursive',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[19px]',
  },
  {
    key: 'charm',
    label: 'Charm',
    category: 'Lãng mạn · Truyện tiên (Ảnh 2)',
    group: 'artistic',
    cssFamily: '"Charm", "Playfair Display", cursive',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[15px]',
  },
  {
    key: 'cormorant',
    label: 'Cormorant Garamond',
    category: 'Thanh mảnh · Quý tộc (Ảnh 2)',
    group: 'artistic',
    cssFamily: '"Cormorant Garamond", Georgia, serif',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[16px]',
  },
  {
    key: 'grenze',
    label: 'Grenze Gotisch',
    category: 'Huyền bí · Gothic cổ tích (Ảnh 2)',
    group: 'artistic',
    cssFamily: '"Grenze Gotisch", "Cormorant Garamond", serif',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[16px]',
  },

  // Ảnh 3 — Viết tay thư viện đáng yêu, ấm cúng
  {
    key: 'mali',
    label: 'Mali',
    category: 'Viết tay thư viện · Dễ thương (Ảnh 3)',
    group: 'artistic',
    cssFamily: '"Mali", "Patrick Hand", cursive',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[14px]',
  },
  {
    key: 'patrick',
    label: 'Patrick Hand',
    category: 'Chữ viết tay · Sổ tay gọn gàng (Ảnh 3)',
    group: 'artistic',
    cssFamily: '"Patrick Hand", "Mali", cursive',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[15px]',
  },

  // Kiểu chữ cơ bản quen thuộc
  {
    key: 'arial',
    label: 'Arial',
    category: 'Cơ bản · Không chân chuẩn hệ thống',
    group: 'classic',
    cssFamily: 'Arial, Helvetica, sans-serif',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[13px]',
  },
  {
    key: 'times',
    label: 'Times New Roman',
    category: 'Cơ bản · Có chân trang trọng',
    group: 'classic',
    cssFamily: '"Times New Roman", Times, Georgia, serif',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[14px]',
  },

  // Hiện đại · Đọc sách · Mã lệnh
  {
    key: 'jakarta',
    label: 'Plus Jakarta Sans',
    category: 'Hiện đại · Gọn gàng mặc định',
    group: 'modern',
    cssFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[13px]',
  },
  {
    key: 'bevietnam',
    label: 'Be Vietnam Pro',
    category: 'Chuẩn Việt · Sắc nét',
    group: 'modern',
    cssFamily: '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, sans-serif',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[13px]',
  },
  {
    key: 'playfair',
    label: 'Playfair Display',
    category: 'Nghệ thuật · Cổ điển sang trọng',
    group: 'modern',
    cssFamily: '"Playfair Display", Georgia, serif',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[14px]',
  },
  {
    key: 'lora',
    label: 'Lora',
    category: 'Văn chương · Ấm áp dễ đọc',
    group: 'modern',
    cssFamily: '"Lora", Georgia, serif',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[13.5px]',
  },
  {
    key: 'jetbrains',
    label: 'JetBrains Mono',
    category: 'Kỹ thuật · Lệnh Prompt & CSS',
    group: 'modern',
    cssFamily: '"JetBrains Mono", ui-monospace, monospace',
    sample: 'Ánh nắng sớm mai dịu dàng — Ă, Â, Đ, Ê, Ô, Ơ, Ư',
    previewSizeClass: 'text-[12px]',
  },
];

export const FONT_SCALE_VALUES: Record<FontScaleKey, { label: string; factor: number }> = {
  sm: { label: 'Nhỏ', factor: 0.92 },
  md: { label: 'Vừa', factor: 1 },
  lg: { label: 'Lớn', factor: 1.09 },
};

export const SOLID_SWATCHES_LIGHT = [
  '#f6f5f0',
  '#f1f5f9',
  '#eef2ef',
  '#f8f1eb',
  '#eceff4',
  '#ffffff',
];

export const SOLID_SWATCHES_DARK = [
  '#1a1414',
  '#0f172a',
  '#111816',
  '#18151c',
  '#1a1614',
  '#09090b',
];

export const ACCENT_SWATCHES = [
  '#d97757',
  '#be185d',
  '#b45309',
  '#0f766e',
  '#1d4ed8',
  '#4338ca',
  '#15803d',
  '#334155',
];

export const DEFAULT_GATE_BACKGROUND: GateBackgroundConfig = {
  bgType: 'preset',
  bgPresetId: 'dreamcore_train',
  bgGradient: GRADIENT_PRESETS[0].css,
  bgImageUrl: '',
  bgMediaKind: 'video',
  bgMotion: 'both',
  bgOverlayOpacity: 0.22,
  bgBlur: 0,
};

export const DEFAULT_APPEARANCE_LIGHT: Omit<AppearanceSettings, 'uid' | 'updatedAt'> = {
  mode: 'light',
  bgType: 'preset',
  bgColor: '#f7f4ec',
  bgGradient: GRADIENT_PRESETS[0].css,
  bgPresetId: 'woodland_canopy',
  bgImageUrl: '',
  bgOverlayOpacity: 0.34,
  bgBlur: 0,
  accentColor: '#b45309',
  surfaceColor: '#fffdf8',
  textColor: '#1f1b14',
  fontFamily: 'jakarta',
  headingFont: 'greatvibes',
  fontScale: 'md',
  bgMotion: 'both',
  bgMediaKind: 'image',
};

export const DEFAULT_APPEARANCE_DARK: Omit<AppearanceSettings, 'uid' | 'updatedAt'> = {
  mode: 'dark',
  bgType: 'preset',
  bgColor: '#191610',
  bgGradient: GRADIENT_PRESETS[0].css,
  bgPresetId: 'woodland_canopy',
  bgImageUrl: '',
  bgOverlayOpacity: 0.34,
  bgBlur: 0,
  accentColor: '#e5989b',
  surfaceColor: '#1d1912',
  textColor: '#f9f3e9',
  fontFamily: 'jakarta',
  headingFont: 'greatvibes',
  fontScale: 'md',
  bgMotion: 'both',
  bgMediaKind: 'image',
};

export const QUICK_THEME_BUNDLES: Array<{
  id: string;
  label: string;
  subtitle: string;
  settings: Omit<AppearanceSettings, 'uid' | 'updatedAt'>;
}> = [
  {
    id: 'woodland_realm_dark',
    label: 'Rừng Nắng Liên Hoàn (Tối ấm)',
    subtitle: '3 cảnh nối liền · Thẻ kính trầm',
    settings: DEFAULT_APPEARANCE_DARK,
  },
  {
    id: 'woodland_realm_light',
    label: 'Rừng Nắng Liên Hoàn (Sáng)',
    subtitle: '3 cảnh nối liền · Thẻ kem nắng',
    settings: DEFAULT_APPEARANCE_LIGHT,
  },
  {
    id: 'woodland_golden',
    label: 'Bãi Cỏ Chú Hươu (Sắc nét)',
    subtitle: 'Ánh nắng mật · Lora cổ điển',
    settings: {
      mode: 'dark',
      bgType: 'preset',
      bgColor: '#1a1510',
      bgGradient: GRADIENT_PRESETS[0].css,
      bgPresetId: 'woodland_deer',
      bgImageUrl: '',
      bgOverlayOpacity: 0.34,
      bgBlur: 0,
      accentColor: '#d97706',
      surfaceColor: '#1e1811',
      textColor: '#faf3e8',
      fontFamily: 'lora',
      fontScale: 'md',
      bgMotion: 'both',
      bgMediaKind: 'image',
    },
  },
  {
    id: 'woodland_brook',
    label: 'Bụi Hoa & Suối Rừng',
    subtitle: 'Rễ cổ thụ rêu xanh · Be Vietnam',
    settings: {
      mode: 'dark',
      bgType: 'preset',
      bgColor: '#171912',
      bgGradient: GRADIENT_PRESETS[0].css,
      bgPresetId: 'woodland_undergrowth',
      bgImageUrl: '',
      bgOverlayOpacity: 0.36,
      bgBlur: 0,
      accentColor: '#15803d',
      surfaceColor: '#191b14',
      textColor: '#f4f5ef',
      fontFamily: 'bevietnam',
      fontScale: 'md',
      bgMotion: 'both',
      bgMediaKind: 'image',
    },
  },
];

export function detectMediaKindFromUrl(url: string): BgMediaKind {
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.mp4') || clean.endsWith('.webm') || clean.endsWith('.mov')) {
    return 'video';
  }
  return 'image';
}

export function getFontCss(key: FontFamilyKey): string {
  if (key === 'manrope') {
    return '"Manrope", -apple-system, BlinkMacSystemFont, sans-serif';
  }
  return (
    FONT_OPTIONS.find((f) => f.key === key)?.cssFamily ??
    '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif'
  );
}

export function getHeadingFontOption(key?: HeadingFontKey): HeadingFontOption {
  return (
    HEADING_FONT_OPTIONS.find((f) => f.key === key) ??
    HEADING_FONT_OPTIONS.find((f) => f.key === 'greatvibes')!
  );
}

export function getPresetById(id: string): BackgroundPreset {
  return BACKGROUND_PRESETS.find((p) => p.id === id) ?? BACKGROUND_PRESETS[0];
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getContrastTextForHex(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#111827' : '#ffffff';
}
