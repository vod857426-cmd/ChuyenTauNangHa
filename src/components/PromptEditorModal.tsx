import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Film,
  ImagePlus,
  Link2,
  Pin,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearAccountDraft,
  createAccountPromptItem,
  recordAccountBackupLog,
  saveAccountDraft,
  updateAccountPromptItem,
} from '../lib/accountApi';
import {
  clearPromptDraft,
  createPromptItem,
  recordAutoBackupLog,
  savePromptDraft,
  updatePromptItem,
} from '../lib/firestoreVault';
import { deleteItemMediaBlob, saveItemMediaBlob } from '../lib/localBgStore';
import { uploadSharedMediaAsset } from '../lib/sharedMedia';
import { DRAWER_SPRING, EASE_OUT_EXPO } from '../lib/motion';
import { detectMediaKindFromUrl } from '../lib/theme';
import { LIMITS, validateHttpUrl, validateHttpsImageUrl } from '../lib/validation';
import type {
  AutoBackupLog,
  BgMediaKind,
  ItemType,
  MediaAttachment,
  PromptFormValues,
  PromptItem,
  VaultSection,
} from '../types/vault';
import { CelestialDivider, FairytaleButton } from './GoldOrnament';
import { MediaAttachmentView } from './MediaAttachmentPreview';

export const PROMPT_SUBCATEGORIES = [
  'NSFW',
  'Game',
  'Chuyển Sinh',
  'Fix',
  'Khác',
] as const;

export const DEFAULT_CATEGORIES: string[] = [...PROMPT_SUBCATEGORIES];

export const REMOVED_CHAT_THEME_CATEGORIES = new Set<string>([
  'CSS / HTML Theme',
  'Khung bong bóng chat',
  'Giao diện nhập vai',
  'Tùy biến nền chat',
  'Theme tối / sáng',
]);

interface PromptEditorModalProps {
  uid: string;
  authMode?: 'firebase' | 'account';
  initialValues: PromptFormValues;
  existingCharacters: string[];
  currentItemCount: number;
  accentColor: string;
  accentTextColor: string;
  isDark: boolean;
  onClose: () => void;
  onSaved: (message: string, savedItem?: PromptItem | null, newBackupLog?: AutoBackupLog | null) => void;
  onDraftCleared?: () => void;
}

export function PromptEditorModal({
  uid,
  authMode = 'firebase',
  initialValues,
  existingCharacters,
  currentItemCount,
  onClose,
  onSaved,
  onDraftCleared,
}: PromptEditorModalProps) {
  const [form, setForm] = useState<PromptFormValues>({
    ...initialValues,
    section: initialValues.section || 'prompt',
    mediaItems: Array.isArray(initialValues.mediaItems) ? initialValues.mediaItems : [],
  });
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [draftStatus, setDraftStatus] = useState('');

  // Media attachment sub-controls
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [mediaKindPick, setMediaKindPick] = useState<BgMediaKind>('image');
  const [mediaCaptionInput, setMediaCaptionInput] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const mediaFileInputRef = useRef<HTMLInputElement | null>(null);

  const isFirstMount = useRef(true);
  const isEditing = Boolean(form.editingItemId);
  const isChatTheme = form.section === 'chat_theme';

  // Automatic keystroke draft backup to Firestore (debounced 550ms)
  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }

    const hasContent =
      form.characterName.trim() ||
      form.title.trim() ||
      form.promptText.trim() ||
      form.url.trim() ||
      form.notes.trim() ||
      form.mediaItems.length > 0;

    if (!hasContent) return;

    const timer = window.setTimeout(async () => {
      try {
        if (authMode === 'account') {
          await saveAccountDraft(form);
        } else {
          await savePromptDraft(uid, form);
        }
        const timeStr = new Date().toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        setDraftStatus(`Đã tự động lưu nháp lúc ${timeStr}`);
      } catch {
        setDraftStatus('Chưa thể lưu nháp tự động');
      }
    }, 550);

    return () => window.clearTimeout(timer);
  }, [uid, authMode, form]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const updateField = <K extends keyof PromptFormValues>(key: K, value: PromptFormValues[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSectionChange = (nextSection: VaultSection) => {
    setForm((prev) => {
      const nextCat =
        nextSection === 'chat_theme'
          ? 'Khác'
          : DEFAULT_CATEGORIES.includes(prev.category)
            ? prev.category
            : 'Khác';
      return { ...prev, section: nextSection, category: nextCat };
    });
  };

  const handleUploadMediaFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setMediaError('');

    const remainingSlots = LIMITS.mediaMaxCount - form.mediaItems.length;
    if (remainingSlots <= 0) {
      setMediaError(`Mỗi mục hỗ trợ tối đa ${LIMITS.mediaMaxCount} ảnh hoặc video minh họa.`);
      if (mediaFileInputRef.current) mediaFileInputRef.current.value = '';
      return;
    }

    const picked = Array.from(files).slice(0, remainingSlots);
    setUploadingMedia(true);

    try {
      const added: MediaAttachment[] = [];
      for (const file of picked) {
        const isImg = file.type.startsWith('image/');
        const isVid = file.type === 'video/mp4' || file.type === 'video/webm';
        if (!isImg && !isVid) {
          setMediaError('Chỉ hỗ trợ ảnh (PNG, JPG, WebP, GIF) hoặc video (MP4, WebM).');
          continue;
        }
        if (file.size > 25 * 1024 * 1024) {
          setMediaError(`Tệp "${file.name}" vượt quá 25MB. Vui lòng chọn tệp nhẹ hơn.`);
          continue;
        }

        const mediaId = `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const kind = await saveItemMediaBlob(uid, mediaId, file);
        if (kind === 'image' && authMode !== 'account') {
          await uploadSharedMediaAsset(uid, mediaId, file);
        }
        added.push({
          id: mediaId,
          url: '',
          kind,
          caption: file.name.replace(/\.[^.]+$/, '').slice(0, LIMITS.mediaCaptionMaxLength),
          isLocal: true,
        });
      }

      if (added.length > 0) {
        setForm((prev) => ({
          ...prev,
          mediaItems: [...prev.mediaItems, ...added].slice(0, LIMITS.mediaMaxCount),
        }));
      }
    } catch {
      setMediaError('Không thể lưu tệp minh họa trên trình duyệt. Vui lòng thử lại.');
    } finally {
      setUploadingMedia(false);
      if (mediaFileInputRef.current) mediaFileInputRef.current.value = '';
    }
  };

  const handleAddMediaUrl = () => {
    setMediaError('');
    if (form.mediaItems.length >= LIMITS.mediaMaxCount) {
      setMediaError(`Đã đạt giới hạn tối đa ${LIMITS.mediaMaxCount} tệp/link minh họa.`);
      return;
    }
    const check = validateHttpsImageUrl(mediaUrlInput);
    if (!check.valid || !check.sanitized) {
      setMediaError(check.error || 'Vui lòng nhập đường dẫn https:// tới ảnh, GIF hoặc video MP4.');
      return;
    }
    const autoKind = detectMediaKindFromUrl(check.sanitized);
    const chosenKind: BgMediaKind = autoKind === 'video' ? 'video' : mediaKindPick;
    const mediaId = `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    const nextEntry: MediaAttachment = {
      id: mediaId,
      url: check.sanitized,
      kind: chosenKind,
      caption: mediaCaptionInput.trim().slice(0, LIMITS.mediaCaptionMaxLength),
      isLocal: false,
    };

    setForm((prev) => ({
      ...prev,
      mediaItems: [...prev.mediaItems, nextEntry].slice(0, LIMITS.mediaMaxCount),
    }));
    setMediaUrlInput('');
    setMediaCaptionInput('');
  };

  const handleUpdateMediaCaption = (id: string, caption: string) => {
    setForm((prev) => ({
      ...prev,
      mediaItems: prev.mediaItems.map((m) =>
        m.id === id ? { ...m, caption: caption.slice(0, LIMITS.mediaCaptionMaxLength) } : m
      ),
    }));
  };

  const handleRemoveMedia = (entry: MediaAttachment) => {
    setForm((prev) => ({
      ...prev,
      mediaItems: prev.mediaItems.filter((m) => m.id !== entry.id),
    }));
    if (entry.isLocal) {
      void deleteItemMediaBlob(uid, entry.id);
    }
  };

  const handleDiscardDraft = async () => {
    if (authMode === 'account') {
      await clearAccountDraft();
    } else {
      await clearPromptDraft(uid);
    }
    onDraftCleared?.();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!form.characterName.trim()) {
      setErrorMsg(
        isChatTheme
          ? 'Vui lòng nhập tên bộ theme hoặc nền tảng chat (ví dụ: SillyTavern, Character.AI...).'
          : 'Vui lòng nhập tên Creator.'
      );
      return;
    }
    if (!form.title.trim()) {
      setErrorMsg('Vui lòng nhập tiêu đề ngắn gọn.');
      return;
    }
    if (form.itemType === 'prompt' && !form.promptText.trim()) {
      setErrorMsg(
        isChatTheme
          ? 'Vui lòng nhập mã CSS/HTML hoặc câu lệnh theme giao diện chat.'
          : 'Vui lòng nhập nội dung câu lệnh prompt.'
      );
      return;
    }
    if (form.itemType === 'link' && !form.url.trim()) {
      setErrorMsg('Vui lòng nhập đường dẫn link tham khảo.');
      return;
    }
    if (form.itemType === 'both' && !form.promptText.trim() && !form.url.trim()) {
      setErrorMsg('Vui lòng nhập ít nhất nội dung lệnh/mã hoặc đường dẫn link.');
      return;
    }

    const urlCheck = validateHttpUrl(form.url);
    if (!urlCheck.valid) {
      setErrorMsg(urlCheck.error || 'Đường dẫn link chưa đúng định dạng https:// hoặc http://');
      return;
    }

    setSaving(true);
    try {
      if (authMode === 'account') {
        if (isEditing) {
          const updated = await updateAccountPromptItem(form.editingItemId, form);
          await clearAccountDraft();
          onDraftCleared?.();
          const log = await recordAccountBackupLog(
            `Tự động sao lưu: Cập nhật "${form.title.trim().slice(0, 60)}"`,
            currentItemCount
          );
          onSaved('Đã cập nhật và tự động sao lưu.', updated, log);
        } else {
          const created = await createAccountPromptItem(form);
          await clearAccountDraft();
          onDraftCleared?.();
          const log = await recordAccountBackupLog(
            `Tự động sao lưu: Thêm mới "${form.title.trim().slice(0, 60)}"`,
            currentItemCount + 1
          );
          onSaved(
            isChatTheme
              ? 'Đã thêm Theme Giao Diện Chat và tự động sao lưu.'
              : 'Đã thêm Prompt mới và tự động sao lưu.',
            created,
            log
          );
        }
      } else if (isEditing) {
        const updated = await updatePromptItem(uid, form.editingItemId, form);
        await clearPromptDraft(uid);
        onDraftCleared?.();
        await recordAutoBackupLog(
          uid,
          `Tự động sao lưu: Cập nhật "${form.title.trim().slice(0, 60)}"`,
          currentItemCount
        );
        onSaved('Đã cập nhật và tự động sao lưu.', updated);
      } else {
        const created = await createPromptItem(uid, form);
        await clearPromptDraft(uid);
        onDraftCleared?.();
        await recordAutoBackupLog(
          uid,
          `Tự động sao lưu: Thêm mới "${form.title.trim().slice(0, 60)}"`,
          currentItemCount + 1
        );
        onSaved(
          isChatTheme
            ? 'Đã thêm Theme Giao Diện Chat và tự động sao lưu.'
            : 'Đã thêm Prompt mới và tự động sao lưu.',
          created
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu mục này lúc này.');
    } finally {
      setSaving(false);
    }
  };

  const typeTabs: Array<{ key: ItemType; label: string }> = [
    { key: 'prompt', label: isChatTheme ? 'Mã / Prompt Theme' : 'Prompt lệnh' },
    { key: 'link', label: 'Link tham khảo' },
    { key: 'both', label: 'Cả hai' },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
      className="fixed inset-0 z-50 flex items-center justify-end bg-black/62 backdrop-blur-[3px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="editor-modal-title"
        initial={{ x: '100%', opacity: 0.6 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: '100%', opacity: 0.6 }}
        transition={DRAWER_SPRING}
        className="w-full max-w-2xl h-full flex flex-col border-l border-amber-200/45 bg-[#17120c]/95 backdrop-blur-2xl text-amber-50 shadow-[0_0_50px_rgba(246,210,122,0.2)]"
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-amber-200/25 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="editor-modal-title"
              className="font-calligraphy text-3xl sm:text-4xl text-white truncate"
            >
              {isEditing
                ? isChatTheme
                  ? 'Chỉnh sửa Theme Chat'
                  : 'Chỉnh sửa Prompt lệnh'
                : isChatTheme
                  ? 'Thêm Theme Giao Diện Chat'
                  : 'Thêm Prompt hoặc Link mới'}
            </h2>
            <p className="text-xs mt-0.5 tabular-nums text-amber-100/72">
              {draftStatus || '✦ Mọi nội dung bạn nhập sẽ tự động lưu nháp lên đám mây'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ"
            className="p-2 rounded-full border border-amber-200/30 bg-white/6 hover:bg-white/14 text-amber-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="text-xs sm:text-sm text-red-100 bg-red-500/25 border border-red-300/45 rounded-xl px-4 py-3"
            >
              {errorMsg}
            </div>
          )}

          {/* Destination Page Section Selector */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="block text-xs font-semibold text-amber-100/90">
                ✦ {isEditing ? 'Mục lớn (đổi tại đây để chuyển mục)' : 'Lưu vào mục lớn'}
              </span>
              {isEditing && (
                <span className="text-[11px] text-[#fce29f]/80">
                  Có thể dời qua lại giữa Trang 1 &amp; Trang 2
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl gold-frame-soft bg-black/30">
              <button
                type="button"
                onClick={() => handleSectionChange('prompt')}
                className={`px-3.5 py-2.5 text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap ${
                  !isChatTheme ? 'gold-pill-active' : 'text-amber-100/80 hover:text-white'
                }`}
              >
                Trang 1 · Tổng hợp Prompt lệnh
              </button>
              <button
                type="button"
                onClick={() => handleSectionChange('chat_theme')}
                className={`px-3.5 py-2.5 text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap ${
                  isChatTheme ? 'gold-pill-active' : 'text-amber-100/80 hover:text-white'
                }`}
              >
                Trang 2 · Theme Giao Diện Chat
              </button>
            </div>
          </div>

          {/* Type Segmented Control */}
          <div>
            <span className="block text-xs font-semibold text-amber-100/90 mb-2">Loại dữ liệu</span>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl border border-amber-200/30 bg-black/30">
              {typeTabs.map((tab) => {
                const active = form.itemType === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => updateField('itemType', tab.key)}
                    className={`px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                      active ? 'gold-pill-active font-semibold' : 'text-amber-100/75 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Prompt Sub-Category 1-Click Selector (Trang 1: Prompt Lệnh) */}
          {!isChatTheme && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="block text-xs font-semibold text-amber-100/90">
                  ✦ Mục nhỏ Prompt Lệnh
                </span>
                {!DEFAULT_CATEGORIES.includes(form.category) && form.category.trim() && (
                  <span className="text-[11px] text-[#fce29f]/85">
                    Hiện tại: {form.category}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 p-1.5 rounded-2xl gold-frame-soft bg-black/30">
                {PROMPT_SUBCATEGORIES.map((subCat) => {
                  const active = form.category === subCat;
                  return (
                    <button
                      key={subCat}
                      type="button"
                      onClick={() => updateField('category', subCat)}
                      className={`px-2.5 py-2 text-xs font-medium rounded-xl whitespace-nowrap cursor-pointer ${
                        active
                          ? 'gold-pill-active font-semibold'
                          : 'text-amber-100/80 hover:text-white hover:bg-white/8'
                      }`}
                    >
                      {subCat}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Creator / Theme Group */}
          <div>
            <label
              htmlFor="field-character"
              className="block text-xs font-semibold text-amber-100/90 mb-1.5"
            >
              Tên Creator *
            </label>
            <input
              id="field-character"
              list="existing-characters-list"
              type="text"
              required
              maxLength={LIMITS.characterName}
              value={form.characterName}
              onChange={(e) => updateField('characterName', e.target.value)}
              placeholder={
                isChatTheme
                  ? 'Ví dụ: Dearly, nellie., Vườn anh đào của Hana-chan, Chanh...'
                  : 'Ví dụ: Hành tinh nhỏ của Cá Mèo, Ăn Gà Luộc Không, Fr Discord Creator...'
              }
              className="gold-input w-full rounded-xl bg-white/8 px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none"
            />
            <datalist id="existing-characters-list">
              {existingCharacters.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

          {/* Title */}
          <div>
            <label
              htmlFor="field-title"
              className="block text-xs font-semibold text-amber-100/90 mb-1.5"
            >
              Tiêu đề ngắn gọn *
            </label>
            <input
              id="field-title"
              type="text"
              required
              maxLength={LIMITS.title}
              value={form.title}
              onChange={(e) => updateField('title', e.target.value)}
              placeholder={
                isChatTheme
                  ? 'Ví dụ: Theme khung chat kính mờ viền vàng ánh sao'
                  : 'Ví dụ: Prompt chân dung góc nghiêng dưới mưa'
              }
              className="gold-input w-full rounded-xl bg-white/8 px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none"
            />
          </div>

          {/* Link URL */}
          {(form.itemType === 'link' || form.itemType === 'both') && (
            <div>
              <label
                htmlFor="field-url"
                className="block text-xs font-semibold text-amber-100/90 mb-1.5"
              >
                Đường dẫn Link {form.itemType === 'link' ? '*' : '(không bắt buộc)'}
              </label>
              <input
                id="field-url"
                type="url"
                maxLength={LIMITS.url}
                value={form.url}
                onChange={(e) => updateField('url', e.target.value)}
                placeholder="https://..."
                className="gold-input w-full rounded-xl bg-white/8 px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none"
              />
              <p className="text-[11px] mt-1 text-amber-100/65">
                Hỗ trợ link Pinterest, Notion, Google Drive, GitHub Theme, SillyTavern, Character.AI...
              </p>
            </div>
          )}

          {/* Prompt / Theme Code Text */}
          {(form.itemType === 'prompt' || form.itemType === 'both') && (
            <>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="field-prompt" className="text-xs font-semibold text-amber-100/90">
                    {isChatTheme ? 'Nội dung mã CSS / Prompt giao diện chat' : 'Nội dung Prompt lệnh'}{' '}
                    {form.itemType === 'prompt' ? '*' : ''}
                  </label>
                  <span className="text-[11px] tabular-nums text-amber-100/65">
                    {form.promptText.length.toLocaleString('vi-VN')} /{' '}
                    {LIMITS.promptText.toLocaleString('vi-VN')}
                  </span>
                </div>
                <textarea
                  id="field-prompt"
                  rows={6}
                  maxLength={LIMITS.promptText}
                  value={form.promptText}
                  onChange={(e) => updateField('promptText', e.target.value)}
                  placeholder={
                    isChatTheme
                      ? 'Dán đoạn CSS tùy chỉnh giao diện chat, HTML khung trạng thái hoặc prompt định dạng hội thoại...'
                      : 'Nhập toàn bộ câu lệnh tạo ảnh, system prompt tính cách, thông số --ar --cref...'
                  }
                  className="gold-input w-full rounded-xl bg-black/35 px-3.5 py-3 text-sm leading-relaxed font-mono text-amber-50 placeholder:text-white/38 focus:outline-none resize-y"
                />
              </div>

              <div>
                <label
                  htmlFor="field-negative"
                  className="block text-xs font-semibold text-amber-100/90 mb-1.5"
                >
                  {isChatTheme ? 'Lưu ý tương thích / Tránh lỗi' : 'Prompt loại trừ (Negative prompt)'}
                </label>
                <textarea
                  id="field-negative"
                  rows={2}
                  maxLength={LIMITS.negativePrompt}
                  value={form.negativePrompt}
                  onChange={(e) => updateField('negativePrompt', e.target.value)}
                  placeholder="Những chi tiết cần tránh khi áp dụng..."
                  className="gold-input w-full rounded-xl bg-white/8 px-3.5 py-2.5 text-sm leading-relaxed text-white placeholder:text-white/40 focus:outline-none resize-y"
                />
              </div>
            </>
          )}

          <CelestialDivider variant="sparkle" align="center" />

          {/* MEDIA ATTACHMENTS: ILLUSTRATION IMAGES & DEMO VIDEOS */}
          <div className="rounded-2xl gold-frame-soft bg-black/30 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-amber-100 flex items-center gap-1.5">
                  <ImagePlus className="w-4 h-4 text-[#f6d586]" />
                  <span>
                    Ảnh minh họa &amp; Video xem trước ({form.mediaItems.length}/{LIMITS.mediaMaxCount})
                  </span>
                </div>
                <p className="text-[11px] text-amber-100/68 mt-0.5">
                  Hiển thị trực tiếp khi bấm vào mục để xem lệnh chi tiết. Hỗ trợ tải từ máy hoặc dán link HTTPS.
                </p>
              </div>

              <input
                ref={mediaFileInputRef}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
                onChange={handleUploadMediaFiles}
                className="hidden"
              />

              <button
                type="button"
                disabled={uploadingMedia || form.mediaItems.length >= LIMITS.mediaMaxCount}
                onClick={() => mediaFileInputRef.current?.click()}
                className="gold-pill-active inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Film className="w-3.5 h-3.5" />
                <span>{uploadingMedia ? 'Đang tải...' : 'Tải ảnh / Video từ máy'}</span>
              </button>
            </div>

            {/* Paste HTTPS Image / Video URL */}
            <div className="space-y-2 pt-2 border-t border-amber-200/18">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Link2 className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-amber-200/60" />
                  <input
                    type="url"
                    value={mediaUrlInput}
                    onChange={(e) => setMediaUrlInput(e.target.value)}
                    placeholder="Hoặc dán link HTTPS ảnh (.png, .gif, .webp) / video (.mp4)..."
                    className="gold-input w-full rounded-xl bg-white/8 pl-8 pr-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMediaKindPick('image')}
                    className={`px-2.5 py-2 rounded-lg text-[11px] font-medium cursor-pointer ${
                      mediaKindPick === 'image' ? 'gold-pill-active' : 'gold-pill-idle'
                    }`}
                  >
                    Ảnh
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaKindPick('video')}
                    className={`px-2.5 py-2 rounded-lg text-[11px] font-medium cursor-pointer ${
                      mediaKindPick === 'video' ? 'gold-pill-active' : 'gold-pill-idle'
                    }`}
                  >
                    Video
                  </button>
                  <button
                    type="button"
                    disabled={!mediaUrlInput.trim() || form.mediaItems.length >= LIMITS.mediaMaxCount}
                    onClick={handleAddMediaUrl}
                    className="gold-pill-idle inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm</span>
                  </button>
                </div>
              </div>

              <input
                type="text"
                maxLength={LIMITS.mediaCaptionMaxLength}
                value={mediaCaptionInput}
                onChange={(e) => setMediaCaptionInput(e.target.value)}
                placeholder="Mô tả ngắn cho link ảnh/video này (không bắt buộc)..."
                className="gold-input w-full rounded-xl bg-white/6 px-3 py-1.5 text-xs text-white placeholder:text-white/38 focus:outline-none"
              />
            </div>

            {mediaError && <p className="text-xs text-red-300">{mediaError}</p>}

            {/* Attached Media Grid with Editable Descriptions */}
            {form.mediaItems.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {form.mediaItems.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-amber-200/30 bg-white/5 p-2.5 space-y-2 relative"
                  >
                    <div className="relative">
                      <MediaAttachmentView uid={uid} item={entry} mode="thumb" />
                      <button
                        type="button"
                        onClick={() => handleRemoveMedia(entry)}
                        aria-label="Xóa tệp minh họa"
                        className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/75 border border-amber-200/45 text-amber-100 hover:text-red-300 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-black/70 border border-amber-200/35 text-[10px] text-amber-100">
                        {entry.kind === 'video' ? 'Video' : 'Ảnh'} · {entry.isLocal ? 'Từ máy' : 'Link'}
                      </span>
                    </div>

                    <input
                      type="text"
                      maxLength={LIMITS.mediaCaptionMaxLength}
                      value={entry.caption}
                      onChange={(e) => handleUpdateMediaCaption(entry.id, e.target.value)}
                      placeholder="Nhập mô tả chi tiết cho ảnh/video này..."
                      className="gold-input w-full rounded-lg bg-black/35 px-2.5 py-1.5 text-xs text-amber-50 placeholder:text-white/35 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label
              htmlFor="field-notes"
              className="block text-xs font-semibold text-amber-100/90 mb-1.5"
            >
              Mô tả chi tiết &amp; Hướng dẫn sử dụng
            </label>
            <textarea
              id="field-notes"
              rows={3}
              maxLength={LIMITS.notes}
              value={form.notes}
              onChange={(e) => updateField('notes', e.target.value)}
              placeholder="Ghi chú Model, Seed, cách cài đặt theme hoặc mô tả chi tiết khi xem lại..."
              className="gold-input w-full rounded-xl bg-white/8 px-3.5 py-2.5 text-sm leading-relaxed text-white placeholder:text-white/40 focus:outline-none resize-y"
            />
          </div>

          {/* Tags */}
          <div>
            <label
              htmlFor="field-tags"
              className="block text-xs font-semibold text-amber-100/90 mb-1.5"
            >
              Từ khóa tìm kiếm (phân tách bằng dấu phẩy, tối đa 10 từ khóa)
            </label>
            <input
              id="field-tags"
              type="text"
              maxLength={LIMITS.tagsText}
              value={form.tagsText}
              onChange={(e) => updateField('tagsText', e.target.value)}
              placeholder="ví dụ: cổ trang, ánh sáng chiều, v6.1, theme glass"
              className="gold-input w-full rounded-xl bg-white/8 px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none"
            />
          </div>

          {/* Pin toggle */}
          <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm text-amber-100/90 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={form.pinned}
              onChange={(e) => updateField('pinned', e.target.checked)}
              className="w-4 h-4 rounded accent-[#f5d27b] cursor-pointer"
            />
            <Pin className="w-4 h-4 text-[#f6d586]" />
            <span>Ghim mục này lên đầu danh sách</span>
          </label>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-amber-200/25 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleDiscardDraft}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-full text-amber-100/75 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hủy &amp; xóa nháp</span>
          </button>

          <div className="flex items-center gap-2.5">
            <FairytaleButton size="sm" variant="glass" onClick={onClose}>
              <span>Đóng</span>
            </FairytaleButton>
            <FairytaleButton
              size="sm"
              variant="primary"
              disabled={saving}
              onClick={handleSubmit}
            >
              <Save className="ft-icon w-3.5 h-3.5 text-[#fbe4a4]" />
              <span className="font-semibold">
                {saving ? 'Đang lưu...' : isEditing ? 'Lưu thay đổi' : 'Lưu lại'}
              </span>
            </FairytaleButton>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
