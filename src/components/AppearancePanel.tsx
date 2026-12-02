import { useMemo, useState } from 'react';
import { Check, Palette, RotateCcw, Sparkles, Type } from 'lucide-react';
import {
  ACCENT_SWATCHES,
  DEFAULT_APPEARANCE_LIGHT,
  FONT_OPTIONS,
  FONT_SCALE_VALUES,
  getHeadingFontOption,
  HEADING_FONT_OPTIONS,
  type FontGroupKey,
  type HeadingFontGroupKey,
} from '../lib/theme';
import type { AppearanceSettings, FontScaleKey } from '../types/vault';
import { GoldFrameSparkles } from './GoldOrnament';

interface AppearancePanelProps {
  appearance: Omit<AppearanceSettings, 'uid' | 'updatedAt'>;
  accentTextColor: string;
  onChange: (next: Omit<AppearanceSettings, 'uid' | 'updatedAt'>, label?: string) => void;
}

type FontFilterTab = 'all' | FontGroupKey;
type HeadingFilterTab = 'all' | HeadingFontGroupKey;

const FONT_FILTER_TABS: Array<{ key: FontFilterTab; label: string }> = [
  { key: 'all', label: 'Tất cả' },
  { key: 'artistic', label: 'Nghệ thuật & Cổ tích' },
  { key: 'classic', label: 'Cơ bản (Arial · Times)' },
  { key: 'modern', label: 'Hiện đại & Đọc sách' },
];

const HEADING_FILTER_TABS: Array<{ key: HeadingFilterTab; label: string }> = [
  { key: 'all', label: 'Tất cả (14)' },
  { key: 'whimsical_serif', label: 'Ảnh 1 · Serif Uốn Lượn' },
  { key: 'ethereal_serif', label: 'Ảnh 2 · Serif Thanh Thoát' },
  { key: 'flourished_script', label: 'Ảnh 3 · Thư Pháp Bay Bổng' },
];

export function AppearancePanel({ appearance, onChange }: AppearancePanelProps) {
  const [sectionTab, setSectionTab] = useState<'heading' | 'typography' | 'colors'>('heading');
  const [headingFilter, setHeadingFilter] = useState<HeadingFilterTab>('all');
  const [headingPreviewText, setHeadingPreviewText] = useState('Khu Vườn Nắng Hạ');
  const [fontFilter, setFontFilter] = useState<FontFilterTab>('all');

  const patch = (
    partial: Partial<Omit<AppearanceSettings, 'uid' | 'updatedAt'>>,
    label?: string
  ) => {
    onChange(
      {
        ...appearance,
        ...partial,
        // Keep the default connected 3-scene woodland backdrop permanently locked
        bgType: 'preset',
        bgPresetId: 'woodland_canopy',
        bgMediaKind: 'image',
        bgBlur: 0,
      },
      label
    );
  };

  const activeHeadingOption = useMemo(
    () => getHeadingFontOption(appearance.headingFont),
    [appearance.headingFont]
  );

  const visibleHeadingFonts = useMemo(() => {
    if (headingFilter === 'all') return HEADING_FONT_OPTIONS;
    return HEADING_FONT_OPTIONS.filter((f) => f.group === headingFilter);
  }, [headingFilter]);

  const visibleFonts = useMemo(() => {
    if (fontFilter === 'all') return FONT_OPTIONS;
    return FONT_OPTIONS.filter((f) => f.group === fontFilter);
  }, [fontFilter]);

  const previewHeadingDisplay = headingPreviewText.trim() || 'Khu Vườn Nắng Hạ';

  return (
    <div className="gold-frame rounded-3xl bg-[#1a130d]/72 backdrop-blur-2xl text-white p-6 sm:p-7 space-y-6">
      <GoldFrameSparkles density="full" rounded="3xl" />

      {/* Top Glass Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-amber-200/25">
        <div>
          <h3 className="font-calligraphy text-3xl text-white">Tùy chỉnh giao diện &amp; chữ</h3>
          <p className="text-xs text-amber-100/76 mt-0.5">
            Đổi kiểu chữ Tiêu đề lớn, chữ nội dung hỗ trợ đầy đủ dấu tiếng Việt và phối màu thẻ
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            onChange(
              {
                ...DEFAULT_APPEARANCE_LIGHT,
                bgType: 'preset',
                bgPresetId: 'woodland_canopy',
                bgMediaKind: 'image',
                bgBlur: 0,
              },
              'Khôi phục kiểu chữ và màu sắc mặc định'
            )
          }
          className="gold-pill-idle inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#f6d586]" />
          <span>Về mặc định</span>
        </button>
      </div>

      {/* 3-Tab Switcher: Tiêu đề lớn · Chữ nội dung · Màu sắc thẻ */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full gold-frame-soft bg-black/30">
          {(
            [
              { key: 'heading', label: 'Tiêu đề lớn', icon: Sparkles },
              { key: 'typography', label: 'Chữ nội dung', icon: Type },
              { key: 'colors', label: 'Màu sắc thẻ', icon: Palette },
            ] as const
          ).map((t) => {
            const active = sectionTab === t.key;
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setSectionTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap ${
                  active ? 'gold-pill-active font-semibold' : 'text-amber-100/80 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Font Scale Quick Switcher */}
        {sectionTab === 'typography' && (
          <div className="inline-flex items-center gap-1 p-1 rounded-full gold-frame-soft bg-black/30">
            {(['sm', 'md', 'lg'] as FontScaleKey[]).map((scaleKey) => {
              const active = appearance.fontScale === scaleKey;
              return (
                <button
                  key={scaleKey}
                  type="button"
                  onClick={() =>
                    patch(
                      { fontScale: scaleKey },
                      `Đổi cỡ chữ sang ${FONT_SCALE_VALUES[scaleKey].label}`
                    )
                  }
                  className={`px-3 py-1 text-xs font-medium rounded-full cursor-pointer whitespace-nowrap ${
                    active ? 'gold-pill-active font-semibold' : 'text-amber-100/75 hover:text-white'
                  }`}
                >
                  Cỡ {FONT_SCALE_VALUES[scaleKey].label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* PANEL 1: LARGE DISPLAY HEADING FONT CUSTOMIZER (100% VIETNAMESE DIACRITICS) */}
      {sectionTab === 'heading' && (
        <div className="space-y-4">
          {/* Interactive Live Vietnamese Title Preview */}
          <div className="rounded-2xl border border-amber-200/30 bg-gradient-to-br from-amber-300/10 via-black/35 to-amber-500/5 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-100/78">
              <span>
                Đang dùng cho toàn bộ tiêu đề lớn:{' '}
                <strong className="text-[#fce29f]">{activeHeadingOption.label}</strong>
              </span>
              <span className="text-amber-200/75">{activeHeadingOption.styleBadge}</span>
            </div>

            <div className="py-1.5 text-center overflow-hidden">
              <div
                className="font-calligraphy-gold text-4xl sm:text-5xl leading-tight break-words"
                style={{
                  fontFamily: activeHeadingOption.cssFamily,
                  fontWeight: activeHeadingOption.fontWeight,
                  letterSpacing: activeHeadingOption.letterSpacing,
                }}
              >
                {previewHeadingDisplay}
              </div>
              <p
                className="text-sm sm:text-base text-amber-100/85 mt-1.5"
                style={{
                  fontFamily: activeHeadingOption.cssFamily,
                  fontWeight: activeHeadingOption.fontWeight,
                  letterSpacing: activeHeadingOption.letterSpacing,
                }}
              >
                Chuyến Tàu Nắng Hạ · Tổng hợp Prompt Lệnh · Ă Â Đ Ê Ô Ơ Ư
              </p>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={headingPreviewText}
                onChange={(e) => setHeadingPreviewText(e.target.value)}
                maxLength={60}
                placeholder="Gõ thử tiếng Việt có dấu để xem trước tiêu đề lớn..."
                className="gold-input w-full rounded-xl bg-black/35 px-3.5 py-2 text-xs text-white placeholder:text-amber-100/45 focus:bg-black/45 focus:outline-none"
              />
              {headingPreviewText !== 'Khu Vườn Nắng Hạ' && (
                <button
                  type="button"
                  onClick={() => setHeadingPreviewText('Khu Vườn Nắng Hạ')}
                  className="gold-pill-idle px-3 py-2 rounded-xl text-[11px] cursor-pointer whitespace-nowrap"
                >
                  Mẫu gốc
                </button>
              )}
            </div>
          </div>

          {/* Reference Style Filter Pills (Ảnh 1 · Ảnh 2 · Ảnh 3) */}
          <div className="flex flex-wrap items-center gap-1.5">
            {HEADING_FILTER_TABS.map((tab) => {
              const active = headingFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setHeadingFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    active ? 'gold-pill-active font-semibold' : 'gold-pill-idle'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Vietnamese Display Heading Font Gallery */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[440px] overflow-y-auto pr-1">
            {visibleHeadingFonts.map((font) => {
              const active = activeHeadingOption.key === font.key;
              return (
                <button
                  key={font.key}
                  type="button"
                  onClick={() =>
                    patch(
                      { headingFont: font.key },
                      `Đổi chữ tiêu đề lớn sang ${font.label}`
                    )
                  }
                  className={`text-left rounded-xl border p-3.5 cursor-pointer transition-colors ${
                    active
                      ? 'border-[#f8dc92] bg-amber-200/16 shadow-[0_0_20px_-6px_rgba(248,214,126,0.6)]'
                      : 'border-amber-100/18 bg-white/5 hover:bg-white/10 hover:border-amber-200/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-50">{font.label}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[#f8dc92] shrink-0" />}
                  </div>
                  <p className="text-[11px] text-[#f6d586]/85 mt-0.5">{font.styleBadge}</p>

                  <p
                    className={`${font.previewSizeClass} text-[#fffdf6] mt-2.5 leading-snug break-words`}
                    style={{
                      fontFamily: font.cssFamily,
                      fontWeight: font.fontWeight,
                      letterSpacing: font.letterSpacing,
                      textShadow: '0 0 12px rgba(246, 208, 122, 0.35)',
                    }}
                  >
                    {previewHeadingDisplay}
                  </p>
                  <p
                    className="text-xs text-amber-100/75 mt-1"
                    style={{
                      fontFamily: font.cssFamily,
                      fontWeight: font.fontWeight,
                    }}
                  >
                    Ánh nắng sớm mai — Ă, Â, Đ, Ê, Ô, Ơ, Ư
                  </p>
                  <p className="text-[11px] text-amber-100/58 mt-1.5 leading-relaxed">
                    {font.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* PANEL 2: VIETNAMESE-COMPATIBLE BODY TYPOGRAPHY GALLERY */}
      {sectionTab === 'typography' && (
        <div className="space-y-4">
          {/* Font Group Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {FONT_FILTER_TABS.map((tab) => {
              const active = fontFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFontFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    active ? 'gold-pill-active font-semibold' : 'gold-pill-idle'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[470px] overflow-y-auto pr-1">
            {visibleFonts.map((font) => {
              const active = appearance.fontFamily === font.key;
              return (
                <button
                  key={font.key}
                  type="button"
                  onClick={() =>
                    patch({ fontFamily: font.key }, `Đổi phông chữ sang ${font.label}`)
                  }
                  className={`text-left rounded-xl border p-3.5 cursor-pointer transition-colors ${
                    active
                      ? 'border-[#f8dc92] bg-amber-200/16 shadow-[0_0_18px_-6px_rgba(248,214,126,0.55)]'
                      : 'border-amber-100/18 bg-white/5 hover:bg-white/10 hover:border-amber-200/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-50">{font.label}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[#f8dc92] shrink-0" />}
                  </div>
                  <p className="text-[11px] text-amber-100/62 mt-0.5">{font.category}</p>
                  <p
                    className={`${font.previewSizeClass || 'text-sm'} text-white/95 mt-2 leading-relaxed`}
                    style={{ fontFamily: font.cssFamily }}
                  >
                    {font.sample}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* PANEL 3: CARD & ACCENT COLOR CUSTOMIZATION */}
      {sectionTab === 'colors' && (
        <div className="space-y-4">
          <p className="text-xs text-amber-100/76">
            Tùy chỉnh tông màu nhấn, nền thẻ nội dung và màu chữ để dễ đọc nhất trên khung cảnh rừng
            nắng mặc định.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-xl border border-amber-100/18 bg-white/5 p-3.5 space-y-2.5">
              <div className="text-xs font-medium text-white">Màu điểm nhấn</div>
              <div className="flex flex-wrap gap-1.5">
                {ACCENT_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Chọn màu nhấn ${hex}`}
                    onClick={() => patch({ accentColor: hex }, `Đổi màu nhấn ${hex}`)}
                    className={`w-6 h-6 rounded-md cursor-pointer ${
                      appearance.accentColor.toLowerCase() === hex.toLowerCase()
                        ? 'ring-2 ring-[#f8dc92]'
                        : ''
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-white/80 cursor-pointer">
                <input
                  type="color"
                  value={appearance.accentColor}
                  onChange={(e) => patch({ accentColor: e.target.value })}
                  className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                />
                <span className="font-mono tabular-nums uppercase">{appearance.accentColor}</span>
              </label>
            </div>

            <div className="rounded-xl border border-amber-100/18 bg-white/5 p-3.5 space-y-2">
              <div className="text-xs font-medium text-white">Màu bề mặt thẻ</div>
              <p className="text-[11px] text-white/62">Bề mặt của các thẻ prompt &amp; theme.</p>
              <label className="inline-flex items-center gap-2 text-xs text-white/80 cursor-pointer pt-1">
                <input
                  type="color"
                  value={appearance.surfaceColor}
                  onChange={(e) => patch({ surfaceColor: e.target.value })}
                  className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                />
                <span className="font-mono tabular-nums uppercase">{appearance.surfaceColor}</span>
              </label>
            </div>

            <div className="rounded-xl border border-amber-100/18 bg-white/5 p-3.5 space-y-2">
              <div className="text-xs font-medium text-white">Màu chữ trên thẻ</div>
              <p className="text-[11px] text-white/62">Giữ độ tương phản cao để dễ đọc.</p>
              <label className="inline-flex items-center gap-2 text-xs text-white/80 cursor-pointer pt-1">
                <input
                  type="color"
                  value={appearance.textColor}
                  onChange={(e) => patch({ textColor: e.target.value })}
                  className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                />
                <span className="font-mono tabular-nums uppercase">{appearance.textColor}</span>
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
