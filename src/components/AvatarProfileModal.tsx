import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Camera,
  Check,
  ImagePlus,
  Link2,
  Mail,
  Plus,
  Save,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { updateAccountProfile } from '../lib/accountApi';
import {
  deleteCustomAvatarFrameBlob,
  deleteUserAvatarBlob,
  saveCustomAvatarFrameBlob,
  saveLocalAvatarPrefs,
  saveUserAvatarBlob,
} from '../lib/localBgStore';
import { EASE_OUT_EXPO, NATURAL_SPRING } from '../lib/motion';
import { validateHttpsImageUrl } from '../lib/validation';
import type { CustomAvatarFrame, UserVaultProfile } from '../types/vault';
import { AVATAR_FRAME_PRESETS, FramedAvatar } from './AvatarFrame';
import { CelestialDivider, FairytaleButton, GoldFrameSparkles } from './GoldOrnament';

interface AvatarProfilePanelProps {
  profile: UserVaultProfile;
  onProfileUpdated: (next: UserVaultProfile) => void;
  onNotify: (msg: string) => void;
  onClose?: () => void;
  isModal?: boolean;
}

/**
 * Center-crop & resize uploaded avatar photo cleanly to a crisp 256x256 square WebP/JPEG data URL + Blob.
 */
async function resizeAvatarImage(file: File): Promise<{ dataUrl: string; blob: Blob }> {
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể đọc ảnh đã chọn.'));
      el.src = imgUrl;
    });

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');

    const minSide = Math.min(img.width, img.height);
    const sx = (img.width - minSide) / 2;
    const sy = (img.height - minSide) / 2;
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

    let dataUrl = canvas.toDataURL('image/webp', 0.88);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error('Không thể nén ảnh avatar.'));
        },
        dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg',
        0.88
      );
    });

    return { dataUrl, blob };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

/**
 * Resize transparent PNG/WebP custom avatar frame cleanly to 320x320 PNG preserving alpha transparency.
 */
async function resizeCustomFrameImage(file: File): Promise<{ dataUrl: string; blob: Blob }> {
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể đọc ảnh khung đã chọn.'));
      el.src = imgUrl;
    });

    const size = 320;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh khung.');

    ctx.clearRect(0, 0, size, size);
    const scale = Math.min(size / img.width, size / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);

    const dataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Không thể lưu tệp khung.'))),
        'image/png'
      );
    });

    return { dataUrl, blob };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

export function AvatarProfilePanel({
  profile,
  onProfileUpdated,
  onNotify,
  onClose,
  isModal = false,
}: AvatarProfilePanelProps) {
  const isAccountMode = profile.authMode === 'account';

  const [nickname, setNickname] = useState(profile.nickname ?? profile.displayName ?? '');
  const [linkedEmail, setLinkedEmail] = useState(profile.email ?? '');
  const [selectedFrameId, setSelectedFrameId] = useState(
    profile.avatarFrameId || 'acanthus_crest'
  );
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState(profile.avatarDataUrl || '');
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [customFrames, setCustomFrames] = useState<CustomAvatarFrame[]>(
    profile.customFrames ?? []
  );

  // Add custom frame controls
  const [customFrameName, setCustomFrameName] = useState('');
  const [customFrameUrl, setCustomFrameUrl] = useState('');
  const [addingFrameMode, setAddingFrameMode] = useState<'file' | 'url'>('file');
  const [frameError, setFrameError] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingFrame, setUploadingFrame] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const frameFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');

    if (!file.type.startsWith('image/')) {
      setErrorMsg('Vui lòng chọn tệp hình ảnh (PNG, JPG, WebP, GIF).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('Ảnh đại diện vượt quá 10MB. Vui lòng chọn ảnh nhẹ hơn.');
      return;
    }

    setUploadingAvatar(true);
    try {
      const { dataUrl, blob } = await resizeAvatarImage(file);
      await saveUserAvatarBlob(profile.uid, blob);
      setAvatarPreviewUrl(dataUrl);
      setAvatarRemoved(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xử lý ảnh đại diện.');
    } finally {
      setUploadingAvatar(false);
      if (avatarFileInputRef.current) avatarFileInputRef.current.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    await deleteUserAvatarBlob(profile.uid);
    setAvatarPreviewUrl('');
    setAvatarRemoved(true);
  };

  const handleUploadCustomFrameFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFrameError('');

    if (!file.type.startsWith('image/')) {
      setFrameError('Vui lòng chọn ảnh khung nền trong suốt (PNG, WebP).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setFrameError('Tệp khung vượt quá 8MB. Vui lòng chọn tệp nhẹ hơn.');
      return;
    }
    if (customFrames.length >= 12) {
      setFrameError('Bạn đã đạt tối đa 12 khung tùy chỉnh. Hãy xóa bớt khung cũ trước.');
      return;
    }

    setUploadingFrame(true);
    try {
      const { dataUrl, blob } = await resizeCustomFrameImage(file);
      const frameId = `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await saveCustomAvatarFrameBlob(profile.uid, frameId, blob);

      const cleanName =
        customFrameName.trim().slice(0, 48) ||
        file.name.replace(/\.[^.]+$/, '').slice(0, 36) ||
        `Khung riêng #${customFrames.length + 1}`;

      // Keep lightweight data URL if under 240KB so server-auth accounts sync seamlessly across sessions
      const canEmbedDataUrl = dataUrl.length <= 240_000;
      const nextFrame: CustomAvatarFrame = {
        id: frameId,
        name: cleanName,
        imageUrl: canEmbedDataUrl ? dataUrl : '',
        isLocal: !canEmbedDataUrl,
      };

      setCustomFrames((prev) => [...prev, nextFrame]);
      setSelectedFrameId(frameId);
      setCustomFrameName('');
    } catch (err) {
      setFrameError(err instanceof Error ? err.message : 'Không thể thêm khung tùy chỉnh.');
    } finally {
      setUploadingFrame(false);
      if (frameFileInputRef.current) frameFileInputRef.current.value = '';
    }
  };

  const handleAddCustomFrameUrl = () => {
    setFrameError('');
    if (customFrames.length >= 12) {
      setFrameError('Bạn đã đạt tối đa 12 khung tùy chỉnh.');
      return;
    }
    const check = validateHttpsImageUrl(customFrameUrl);
    if (!check.valid || !check.sanitized) {
      setFrameError(check.error || 'Vui lòng dán đường dẫn https:// tới ảnh khung PNG/WebP.');
      return;
    }
    const frameId = `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const cleanName =
      customFrameName.trim().slice(0, 48) || `Khung riêng #${customFrames.length + 1}`;

    const nextFrame: CustomAvatarFrame = {
      id: frameId,
      name: cleanName,
      imageUrl: check.sanitized,
      isLocal: false,
    };

    setCustomFrames((prev) => [...prev, nextFrame]);
    setSelectedFrameId(frameId);
    setCustomFrameName('');
    setCustomFrameUrl('');
  };

  const handleDeleteCustomFrame = async (frame: CustomAvatarFrame) => {
    await deleteCustomAvatarFrameBlob(profile.uid, frame.id);
    setCustomFrames((prev) => prev.filter((f) => f.id !== frame.id));
    if (selectedFrameId === frame.id) {
      setSelectedFrameId('acanthus_crest');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSaving(true);

    try {
      const cleanNick = nickname.trim().slice(0, 60);
      const cleanMail = linkedEmail.trim();

      saveLocalAvatarPrefs(profile.uid, {
        avatarFrameId: selectedFrameId,
        nickname: cleanNick,
        customFrames,
      });

      if (isAccountMode) {
        const updated = await updateAccountProfile({
          nickname: cleanNick,
          linkedEmail: cleanMail,
          avatarFrameId: selectedFrameId,
          avatarDataUrl: avatarRemoved ? '' : avatarPreviewUrl || undefined,
          customFrames,
        });
        onProfileUpdated({
          ...updated,
          avatarDataUrl: avatarRemoved ? '' : updated.avatarDataUrl || avatarPreviewUrl,
          customFrames,
        });
      } else {
        onProfileUpdated({
          ...profile,
          nickname: cleanNick,
          displayName: cleanNick || profile.displayName,
          avatarFrameId: selectedFrameId,
          avatarDataUrl: avatarRemoved ? '' : avatarPreviewUrl || profile.avatarDataUrl,
          customFrames,
        });
      }

      onNotify('Đã lưu Avatar, khung hoa văn và thông tin hồ sơ của bạn.');
      if (onClose) onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu thay đổi hồ sơ.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className={`gold-frame relative rounded-3xl bg-[#1a130d]/88 backdrop-blur-2xl text-white ${
        isModal ? 'w-full max-w-2xl max-h-[90vh] flex flex-col' : 'p-6 sm:p-7 space-y-6'
      }`}
    >
      <GoldFrameSparkles density="full" rounded="3xl" />

      <div className={isModal ? 'overflow-y-auto p-6 sm:p-7 space-y-6' : 'space-y-6'}>
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-amber-200/25">
          <div>
            <h3 className="font-calligraphy text-3xl sm:text-4xl text-white">
              Hồ sơ &amp; Khung Avatar
            </h3>
            <p className="text-xs text-amber-100/75 mt-0.5">
              Tải ảnh đại diện, chọn 9 khung hoa văn vàng cổ điển hoặc tự thêm khung của riêng bạn
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng chỉnh sửa hồ sơ"
              className="p-2 rounded-full border border-amber-200/35 bg-white/8 hover:bg-white/16 text-amber-100 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="text-xs text-red-100 bg-red-500/25 border border-red-300/40 rounded-xl px-4 py-3"
          >
            {errorMsg}
          </div>
        )}

        {/* Live Framed Avatar Hero + Upload Controls */}
        <div className="rounded-2xl gold-frame-soft bg-black/32 p-5 flex flex-col sm:flex-row items-center gap-6">
          <div className="shrink-0">
            <FramedAvatar
              uid={profile.uid}
              avatarSrc={avatarRemoved ? '' : avatarPreviewUrl || undefined}
              frameId={selectedFrameId}
              customFrames={customFrames}
              displayName={nickname || profile.username || profile.displayName}
              size="xl"
            />
          </div>

          <div className="flex-1 text-center sm:text-left space-y-3 min-w-0">
            <div>
              <div className="text-lg font-semibold text-amber-50 truncate">
                {nickname.trim() || profile.username || profile.displayName || 'Người dùng'}
              </div>
              <div className="text-xs text-amber-100/72 truncate">
                {profile.username ? `@${profile.username}` : profile.email}
                {profile.username && linkedEmail ? ` · ${linkedEmail}` : ''}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <input
                ref={avatarFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleAvatarUpload}
                className="hidden"
              />
              <FairytaleButton
                size="sm"
                variant="primary"
                disabled={uploadingAvatar}
                onClick={() => avatarFileInputRef.current?.click()}
              >
                <Camera className="ft-icon w-3.5 h-3.5 text-[#fbe4a4]" />
                <span className="font-semibold">
                  {uploadingAvatar ? 'Đang xử lý ảnh...' : 'Tải ảnh Avatar lên'}
                </span>
              </FairytaleButton>

              {(avatarPreviewUrl || !avatarRemoved) && (
                <FairytaleButton
                  size="sm"
                  variant="glass"
                  onClick={() => void handleRemoveAvatar()}
                >
                  <Trash2 className="ft-icon w-3.5 h-3.5 text-amber-200" />
                  <span>Gỡ ảnh</span>
                </FairytaleButton>
              )}
            </div>
            <p className="text-[11px] text-amber-100/65">
              Ảnh sẽ tự động căn giữa hình tròn sắc nét (PNG, JPG, WebP, GIF tối đa 10MB).
            </p>
          </div>
        </div>

        {/* Profile Fields: Nickname & Linked Gmail */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="profile-nickname"
              className="flex items-center gap-1.5 text-xs font-medium text-amber-50/92 mb-1.5"
            >
              <UserIcon className="w-3.5 h-3.5 text-[#f8dc92]" />
              <span>Nickname hiển thị (không bắt buộc)</span>
            </label>
            <input
              id="profile-nickname"
              type="text"
              maxLength={60}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Ví dụ: Cá Mèo Nắng Hạ..."
              className="gold-input w-full rounded-xl bg-black/30 px-3.5 py-2.5 text-sm text-white placeholder:text-amber-100/42 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="profile-linked-email"
              className="flex items-center gap-1.5 text-xs font-medium text-amber-50/92 mb-1.5"
            >
              <Mail className="w-3.5 h-3.5 text-[#f8dc92]" />
              <span>
                {isAccountMode
                  ? 'Gmail liên kết (để lấy lại mật khẩu)'
                  : 'Gmail đã xác thực'}
              </span>
            </label>
            <input
              id="profile-linked-email"
              type="email"
              maxLength={254}
              value={linkedEmail}
              disabled={!isAccountMode}
              onChange={(e) => setLinkedEmail(e.target.value)}
              placeholder="ban@gmail.com"
              className="gold-input w-full rounded-xl bg-black/30 px-3.5 py-2.5 text-sm text-white placeholder:text-amber-100/42 focus:outline-none disabled:opacity-65"
            />
            {isAccountMode && (
              <p className="mt-1 text-[11px] text-amber-100/65">
                {linkedEmail.trim()
                  ? '✦ Đã liên kết: có thể nhận mã xác minh 6 số khi quên mật khẩu.'
                  : 'Chưa liên kết Gmail — hãy thêm Gmail để có thể khôi phục mật khẩu nếu quên.'}
              </p>
            )}
          </div>
        </div>

        <CelestialDivider variant="sparkle" align="center" />

        {/* Built-in 9 Ornate Gold Avatar Frames + None */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#fce29f] inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Chọn Khung Avatar Hoa Văn Vàng ({AVATAR_FRAME_PRESETS.length} mẫu)</span>
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {AVATAR_FRAME_PRESETS.map((preset) => {
              const active = selectedFrameId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSelectedFrameId(preset.id)}
                  className={`relative rounded-2xl p-2.5 flex flex-col items-center gap-2 text-center border transition-all cursor-pointer ${
                    active
                      ? 'border-[#f8dc92] bg-amber-300/18 shadow-[0_0_18px_rgba(248,220,146,0.28)]'
                      : 'border-amber-200/20 bg-black/28 hover:border-amber-200/55 hover:bg-black/40'
                  }`}
                >
                  {active && (
                    <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#f8dc92] text-[#221404] flex items-center justify-center">
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                  <FramedAvatar
                    uid={profile.uid}
                    avatarSrc={avatarRemoved ? '' : avatarPreviewUrl || undefined}
                    frameId={preset.id}
                    displayName={nickname || profile.username || profile.displayName}
                    size="md"
                  />
                  <span className="text-[11px] font-medium leading-tight text-amber-50 line-clamp-2">
                    {preset.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* User Custom Avatar Frames Gallery + Add New Custom Frame */}
        <div className="space-y-3 pt-2 border-t border-amber-200/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#fce29f] inline-flex items-center gap-1.5">
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Khung tùy chỉnh của bạn ({customFrames.length}/12)</span>
            </span>
            <div className="inline-flex items-center gap-1 p-0.5 rounded-full border border-amber-200/25 bg-black/30 text-[11px]">
              <button
                type="button"
                onClick={() => setAddingFrameMode('file')}
                className={`px-2.5 py-1 rounded-full cursor-pointer ${
                  addingFrameMode === 'file'
                    ? 'gold-pill-active font-semibold'
                    : 'text-amber-100/75 hover:text-white'
                }`}
              >
                Tải ảnh PNG/WebP
              </button>
              <button
                type="button"
                onClick={() => setAddingFrameMode('url')}
                className={`px-2.5 py-1 rounded-full cursor-pointer ${
                  addingFrameMode === 'url'
                    ? 'gold-pill-active font-semibold'
                    : 'text-amber-100/75 hover:text-white'
                }`}
              >
                Dán link HTTPS
              </button>
            </div>
          </div>

          {customFrames.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {customFrames.map((frame) => {
                const active = selectedFrameId === frame.id;
                return (
                  <div
                    key={frame.id}
                    className={`relative rounded-2xl p-2.5 flex flex-col items-center gap-2 text-center border transition-all ${
                      active
                        ? 'border-[#f8dc92] bg-amber-300/18 shadow-[0_0_16px_rgba(248,220,146,0.28)]'
                        : 'border-amber-200/20 bg-black/28 hover:border-amber-200/55'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleDeleteCustomFrame(frame)}
                      aria-label={`Xóa khung ${frame.name}`}
                      title="Xóa khung này"
                      className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/55 text-amber-100/75 hover:text-red-300 cursor-pointer z-10"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedFrameId(frame.id)}
                      className="flex flex-col items-center gap-1.5 w-full cursor-pointer"
                    >
                      <FramedAvatar
                        uid={profile.uid}
                        avatarSrc={avatarRemoved ? '' : avatarPreviewUrl || undefined}
                        frameId={frame.id}
                        customFrames={customFrames}
                        displayName={nickname || profile.username || profile.displayName}
                        size="md"
                      />
                      <span className="text-[11px] font-medium text-amber-50 truncate max-w-full">
                        {frame.name}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Add Custom Frame Controls */}
          <div className="rounded-2xl border border-amber-200/22 bg-black/28 p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                maxLength={48}
                value={customFrameName}
                onChange={(e) => setCustomFrameName(e.target.value)}
                placeholder="Đặt tên cho khung mới (ví dụ: Khung Hoa Sen)..."
                className="gold-input rounded-xl bg-black/32 px-3 py-2 text-xs text-white placeholder:text-amber-100/42 focus:outline-none"
              />

              {addingFrameMode === 'file' ? (
                <div className="flex items-center">
                  <input
                    ref={frameFileInputRef}
                    type="file"
                    accept="image/png,image/webp,image/gif"
                    onChange={handleUploadCustomFrameFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingFrame}
                    onClick={() => frameFileInputRef.current?.click()}
                    className="gold-pill-idle w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#f8dc92]" />
                    <span>
                      {uploadingFrame ? 'Đang thêm khung...' : 'Chọn tệp khung PNG/WebP từ máy'}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={customFrameUrl}
                    onChange={(e) => setCustomFrameUrl(e.target.value)}
                    placeholder="https://.../frame.png"
                    className="gold-input flex-1 rounded-xl bg-black/32 px-3 py-2 text-xs text-white placeholder:text-amber-100/42 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomFrameUrl}
                    className="gold-pill-active px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Thêm</span>
                  </button>
                </div>
              )}
            </div>
            {frameError && <p className="text-[11px] text-red-300">{frameError}</p>}
          </div>
        </div>

        {/* Footer Save Bar */}
        <div className="pt-4 border-t border-amber-200/22 flex flex-wrap items-center justify-end gap-2.5">
          {onClose && (
            <FairytaleButton size="sm" variant="glass" onClick={onClose}>
              <span>Đóng</span>
            </FairytaleButton>
          )}
          <FairytaleButton type="submit" size="md" variant="primary" disabled={saving}>
            <Save className="ft-icon w-4 h-4 text-[#fbe4a4]" />
            <span className="font-semibold">
              {saving ? 'Đang lưu...' : 'Lưu Avatar & Hồ sơ'}
            </span>
          </FairytaleButton>
        </div>
      </div>
    </form>
  );
}

export function AvatarProfileModal({
  profile,
  onProfileUpdated,
  onNotify,
  onClose,
}: Omit<AvatarProfilePanelProps, 'isModal'> & { onClose: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
      className="fixed inset-0 z-[58] flex items-center justify-center p-4 sm:p-6 bg-black/72 backdrop-blur-[4px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Tùy chỉnh Avatar, Khung và Hồ sơ"
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 12 }}
        transition={NATURAL_SPRING}
        className="w-full max-w-2xl"
      >
        <AvatarProfilePanel
          profile={profile}
          onProfileUpdated={onProfileUpdated}
          onNotify={onNotify}
          onClose={onClose}
          isModal={true}
        />
      </motion.div>
    </motion.div>
  );
}
