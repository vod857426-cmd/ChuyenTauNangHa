import React, { useRef, useState } from 'react';
import { reauthenticateWithPopup, type User } from 'firebase/auth';
import {
  Download,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  changeAccountPassword,
  createAccountPromptItem,
  recordAccountBackupLog,
} from '../lib/accountApi';
import { googleProvider } from '../lib/firebase';
import {
  generateSaltHex,
  hashVaultPassword,
  verifyVaultPassword,
} from '../lib/crypto';
import {
  createPromptItem,
  recordAutoBackupLog,
  updateVaultPassword,
} from '../lib/firestoreVault';
import {
  loadItemMediaBlobAnyOwner,
  saveItemMediaBlob,
} from '../lib/localBgStore';
import {
  compressImageBlobToSharedDataUrl,
  getSharedMediaDataUrl,
  uploadSharedMediaDataUrl,
} from '../lib/sharedMedia';
import type {
  AppearanceSettings,
  AutoBackupLog,
  MediaAttachment,
  PromptItem,
  UserVaultProfile,
  VaultSection,
} from '../types/vault';
import { GoldFrameSparkles } from './GoldOrnament';
import {
  GoogleDriveSyncBanner,
  type GoogleDriveAutoSyncController,
} from './GoogleDriveSyncPanel';

interface BackupSecurityPanelProps {
  user: User | null;
  profile: UserVaultProfile;
  items: PromptItem[];
  backupLogs: AutoBackupLog[];
  appearance: Omit<AppearanceSettings, 'uid' | 'updatedAt'>;
  accentTextColor: string;
  driveSync?: GoogleDriveAutoSyncController;
  onProfileUpdated: (next: UserVaultProfile) => void;
  onItemsImported?: (added: PromptItem[], log?: AutoBackupLog) => void;
  onRestoreLegacy?: () => Promise<{ migratedItemsCount: number; syncedMediaCount: number }>;
  onLockNow: () => void;
  onSignOut: () => void;
  onNotify: (msg: string) => void;
}

export function BackupSecurityPanel({
  user,
  profile,
  items,
  backupLogs,
  appearance,
  driveSync,
  onProfileUpdated,
  onItemsImported,
  onRestoreLegacy,
  onLockNow,
  onSignOut,
  onNotify,
}: BackupSecurityPanelProps) {
  const isAccountMode = profile.authMode === 'account';
  const [sectionTab, setSectionTab] = useState<'backup' | 'security'>('backup');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [newHint, setNewHint] = useState(profile.passwordHint || '');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');
  const [importing, setImporting] = useState(false);
  const [restoringLegacy, setRestoringLegacy] = useState(false);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleManualLegacyRestore = async () => {
    if (!onRestoreLegacy || restoringLegacy) return;
    setRestoringLegacy(true);
    try {
      const { migratedItemsCount, syncedMediaCount } = await onRestoreLegacy();
      if (migratedItemsCount > 0 || syncedMediaCount > 0) {
        const parts: string[] = [];
        if (migratedItemsCount > 0) parts.push(`${migratedItemsCount} mục prompt/link/lệnh`);
        if (syncedMediaCount > 0) parts.push(`${syncedMediaCount} ảnh đính kèm`);
        onNotify(`Đã khôi phục & đồng bộ ${parts.join(' và ')} vào bộ nhớ công khai chung.`);
      } else {
        onNotify('Tất cả dữ liệu cũ và ảnh đã được đồng bộ đầy đủ vào bộ nhớ công khai chung.');
      }
    } catch {
      onNotify('Chưa thể kiểm tra dữ liệu cũ lúc này. Vui lòng thử lại.');
    } finally {
      setRestoringLegacy(false);
    }
  };

  const handleExportJson = async () => {
    const mediaDataUrls: Record<string, string> = {};
    for (const item of items) {
      for (const media of item.mediaItems ?? []) {
        if (!media.id || mediaDataUrls[media.id]) continue;
        try {
          if (media.url && media.url.startsWith('data:image/')) {
            mediaDataUrls[media.id] = media.url;
            continue;
          }
          const localAsset = await loadItemMediaBlobAnyOwner(profile.uid, media.id);
          if (localAsset && localAsset.mediaKind === 'image') {
            const compressed = await compressImageBlobToSharedDataUrl(localAsset.blob);
            if (compressed?.dataUrl) {
              mediaDataUrls[media.id] = compressed.dataUrl;
              continue;
            }
          }
          const cloudDataUrl = await getSharedMediaDataUrl(media.id);
          if (cloudDataUrl) {
            mediaDataUrls[media.id] = cloudDataUrl;
          }
        } catch {
          // Non-fatal per-media export fallback
        }
      }
    }

    const payload = {
      exportedAt: new Date().toISOString(),
      email: profile.email,
      username: profile.username || '',
      appearance,
      mediaDataUrls,
      items: items.map((item) => ({
        id: item.id,
        section: item.section ?? 'prompt',
        characterName: item.characterName,
        title: item.title,
        itemType: item.itemType,
        category: item.category,
        promptText: item.promptText,
        negativePrompt: item.negativePrompt,
        url: item.url,
        notes: item.notes,
        tags: item.tags,
        mediaItems: item.mediaItems ?? [],
        pinned: item.pinned,
      })),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `khu-vuon-nang-ha-backup-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify('Đã tải xuống bản sao lưu JSON đầy đủ (bao gồm cả ảnh tải lên).');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    setImporting(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        mediaDataUrls?: Record<string, string>;
        items?: Array<{
          id?: string;
          section?: VaultSection;
          characterName?: string;
          title?: string;
          itemType?: 'prompt' | 'link' | 'both';
          category?: string;
          promptText?: string;
          negativePrompt?: string;
          url?: string;
          notes?: string;
          tags?: string[];
          mediaItems?: MediaAttachment[];
          pinned?: boolean;
        }>;
      };

      if (!parsed || !Array.isArray(parsed.items)) {
        setImportError('Tệp JSON không đúng định dạng bản sao lưu của Khu Vườn Nắng Hạ.');
        return;
      }

      const mediaMap =
        parsed.mediaDataUrls && typeof parsed.mediaDataUrls === 'object'
          ? parsed.mediaDataUrls
          : {};

      // Restore any embedded image data URLs into both cloud /shared_media and local IndexedDB
      for (const [mediaId, dataUrl] of Object.entries(mediaMap)) {
        if (!mediaId || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) continue;
        try {
          await uploadSharedMediaDataUrl(profile.uid, mediaId, dataUrl);
          const res = await fetch(dataUrl);
          const blob = await res.blob();
          await saveItemMediaBlob(profile.uid, mediaId, blob);
        } catch {
          // Non-fatal
        }
      }

      const toImport = parsed.items.slice(0, 200);
      const addedItems: PromptItem[] = [];
      let importedCount = 0;

      for (const raw of toImport) {
        if (!raw.characterName || !raw.title) continue;
        const normalizedMedia: MediaAttachment[] = [];
        for (const m of Array.isArray(raw.mediaItems) ? raw.mediaItems : []) {
          if (!m || !m.id) continue;
          if (typeof m.url === 'string' && m.url.startsWith('data:image/')) {
            try {
              await uploadSharedMediaDataUrl(profile.uid, m.id, m.url);
              const res = await fetch(m.url);
              const blob = await res.blob();
              await saveItemMediaBlob(profile.uid, m.id, blob);
            } catch {
              // Non-fatal
            }
            normalizedMedia.push({
              id: m.id,
              url: '',
              kind: 'image',
              caption: m.caption || '',
              isLocal: true,
            });
          } else {
            normalizedMedia.push(m);
          }
        }

        const formPayload = {
          editingItemId: '',
          section: (raw.section === 'chat_theme' ? 'chat_theme' : 'prompt') as VaultSection,
          characterName: String(raw.characterName),
          title: String(raw.title),
          itemType: (raw.itemType === 'link' || raw.itemType === 'both'
            ? raw.itemType
            : 'prompt') as 'prompt' | 'link' | 'both',
          category: String(raw.category || 'Khác'),
          promptText: String(raw.promptText || ''),
          negativePrompt: String(raw.negativePrompt || ''),
          url: String(raw.url || ''),
          notes: String(raw.notes || ''),
          tagsText: Array.isArray(raw.tags) ? raw.tags.join(', ') : '',
          mediaItems: normalizedMedia,
          pinned: Boolean(raw.pinned),
        };

        if (isAccountMode) {
          const created = await createAccountPromptItem(formPayload, raw.id);
          if (created) addedItems.push(created);
        } else if (user) {
          await createPromptItem(user.uid, formPayload, raw.id);
        }
        importedCount += 1;
      }

      if (importedCount > 0) {
        if (isAccountMode) {
          const log = await recordAccountBackupLog(
            `Khôi phục ${importedCount} mục từ tệp JSON`,
            items.length + importedCount
          );
          onItemsImported?.(addedItems, log);
        } else if (user) {
          await recordAutoBackupLog(
            user.uid,
            `Khôi phục ${importedCount} mục từ tệp JSON`,
            items.length + importedCount
          );
        }
        onNotify(`Đã khôi phục thành công ${importedCount} mục và tự động sao lưu.`);
      } else {
        setImportError('Không tìm thấy mục hợp lệ nào trong tệp sao lưu.');
      }
    } catch {
      setImportError('Không thể đọc tệp JSON. Vui lòng kiểm tra lại định dạng tệp.');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const minPwLen = isAccountMode ? 8 : 6;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');

    if (newPassword.length < minPwLen) {
      setPwError(`Mật khẩu mới cần tối thiểu ${minPwLen} ký tự.`);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError('Mật khẩu mới xác nhận chưa trùng khớp.');
      return;
    }

    setPwSaving(true);
    try {
      if (isAccountMode) {
        const updated = await changeAccountPassword({
          currentPassword,
          newPassword,
          passwordHint: newHint.trim(),
        });
        await recordAccountBackupLog('Cập nhật mật khẩu tài khoản an toàn', items.length);
        onProfileUpdated({
          ...profile,
          ...updated,
        });
      } else if (user) {
        const currentValid = await verifyVaultPassword(
          currentPassword,
          profile.passwordSalt,
          profile.passwordHash
        );
        if (!currentValid) {
          setPwError('Mật khẩu hiện tại chưa chính xác.');
          return;
        }

        const salt = generateSaltHex();
        const hash = await hashVaultPassword(newPassword, salt);
        await updateVaultPassword({
          uid: user.uid,
          passwordHash: hash,
          passwordSalt: salt,
          passwordHint: newHint.trim(),
        });
        await recordAutoBackupLog(user.uid, 'Cập nhật mật khẩu truy cập cá nhân', items.length);

        onProfileUpdated({
          ...profile,
          passwordHash: hash,
          passwordSalt: salt,
          passwordHint: newHint.trim(),
        });
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwSuccess('Đã đổi mật khẩu thành công. Lần truy cập tiếp theo sẽ dùng mật khẩu mới.');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Không thể đổi mật khẩu lúc này.');
    } finally {
      setPwSaving(false);
    }
  };

  const handleReauthGmailReset = async () => {
    if (!user) return;
    setPwError('');
    setPwSuccess('');
    if (newPassword.length < 6) {
      setPwError('Nhập mật khẩu mới (tối thiểu 6 ký tự) vào ô bên dưới trước khi xác thực Gmail.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError('Mật khẩu mới xác nhận chưa trùng khớp.');
      return;
    }
    setPwSaving(true);
    try {
      await reauthenticateWithPopup(user, googleProvider);
      const salt = generateSaltHex();
      const hash = await hashVaultPassword(newPassword, salt);
      await updateVaultPassword({
        uid: user.uid,
        passwordHash: hash,
        passwordSalt: salt,
        passwordHint: newHint.trim(),
      });
      await recordAutoBackupLog(user.uid, 'Đặt lại mật khẩu qua xác thực lại Gmail', items.length);

      onProfileUpdated({
        ...profile,
        passwordHash: hash,
        passwordSalt: salt,
        passwordHint: newHint.trim(),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwSuccess('Đã xác thực Gmail và đặt lại mật khẩu thành công.');
    } catch {
      setPwError('Chưa hoàn tất xác thực lại Gmail.');
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="gold-frame rounded-3xl bg-[#1a130d]/72 backdrop-blur-2xl text-white p-6 sm:p-7 space-y-6">
      <GoldFrameSparkles density="full" rounded="3xl" />

      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-amber-200/25">
        <div>
          <h3 className="font-calligraphy text-3xl text-white">
            Sao lưu tự động &amp; Bảo mật
          </h3>
          <p className="text-xs text-amber-100/72 mt-0.5 truncate">
            {profile.username ? (
              <>
                Tài khoản: <span className="text-white font-medium">@{profile.username}</span>
                {' · '}
                {profile.email ? (
                  <>
                    Gmail liên kết: <span className="text-[#fce29f]">{profile.email}</span>
                  </>
                ) : (
                  <span className="text-amber-200/80">Chưa liên kết Gmail khôi phục</span>
                )}
              </>
            ) : (
              <>
                Gmail liên kết: <span className="text-white font-medium">{profile.email}</span>
              </>
            )}
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-full gold-frame-soft bg-black/30">
          <button
            type="button"
            onClick={() => setSectionTab('backup')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap ${
              sectionTab === 'backup'
                ? 'gold-pill-active font-semibold'
                : 'text-amber-100/80 hover:text-white'
            }`}
          >
            Sao lưu JSON &amp; Lịch sử
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('security')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap ${
              sectionTab === 'security'
                ? 'gold-pill-active font-semibold'
                : 'text-amber-100/80 hover:text-white'
            }`}
          >
            Đổi mật khẩu
          </button>
        </div>
      </div>

      {sectionTab === 'backup' ? (
        <div className="space-y-5">
          {driveSync && <GoogleDriveSyncBanner drive={driveSync} />}

          <div className="rounded-2xl gold-frame-soft bg-black/28 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-medium text-amber-50">
                Đồng bộ đám mây tự động &amp; Bản sao lưu ngoại tuyến (.json)
              </div>
              <p className="text-xs text-amber-100/76 leading-relaxed">
                Đang tự động đồng bộ và sao lưu thời gian thực{' '}
                <strong className="text-[#fce5a2]">{items.length.toLocaleString('vi-VN')}</strong>{' '}
                mục prompt, lệnh, link &amp; theme chat công khai trên mọi tài khoản và thiết bị.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onRestoreLegacy && (
                <button
                  type="button"
                  disabled={restoringLegacy}
                  onClick={handleManualLegacyRestore}
                  className="gold-pill-idle inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-[#f6d586] ${restoringLegacy ? 'animate-spin' : ''}`}
                  />
                  <span>{restoringLegacy ? 'Đang khôi phục...' : 'Khôi phục dữ liệu & Ảnh cũ'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleExportJson}
                className="gold-pill-active inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Xuất JSON</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportJson}
                className="hidden"
              />
              <button
                type="button"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
                className="gold-pill-idle inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5 text-[#f6d586]" />
                <span>{importing ? 'Đang nhập...' : 'Khôi phục JSON'}</span>
              </button>
            </div>
          </div>

          {importError && <p className="text-xs text-red-300">{importError}</p>}

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">Nhật ký tự động sao lưu gần nhất</span>
              <span className="tabular-nums text-white/65">{backupLogs.length} bản ghi</span>
            </div>

            {backupLogs.length === 0 ? (
              <p className="text-xs text-white/65 py-4">
                Chưa có bản ghi sao lưu nào. Khi bạn thêm hoặc chỉnh sửa dữ liệu, lịch sử sẽ tự động
                cập nhật tại đây.
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-white/10 rounded-2xl border border-white/15 bg-black/25">
                {backupLogs.slice(0, 12).map((log) => {
                  const dateObj =
                    log.createdAt?.toDate?.() ??
                    (typeof log.createdAtMs === 'number' ? new Date(log.createdAtMs) : null);
                  const formatted = dateObj
                    ? dateObj.toLocaleString('vi-VN', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'Vừa xong';
                  return (
                    <div
                      key={log.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium text-white/92">{log.actionLabel}</span>
                      <span className="tabular-nums text-white/62">
                        {log.itemCount} mục · {formatted}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <form onSubmit={handleChangePassword} className="space-y-3.5">
            {pwError && (
              <div className="text-xs text-red-100 border border-red-300/40 bg-red-500/25 rounded-xl px-3.5 py-2.5">
                {pwError}
              </div>
            )}
            {pwSuccess && (
              <div className="text-xs text-emerald-100 border border-emerald-300/40 bg-emerald-500/25 rounded-xl px-3.5 py-2.5">
                {pwSuccess}
              </div>
            )}

            <div>
              <label htmlFor="sec-cur-pw" className="block text-xs font-medium text-white/85 mb-1">
                Mật khẩu hiện tại
              </label>
              <input
                id="sec-cur-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Nhập mật khẩu hiện tại..."
                className="w-full rounded-xl border border-white/24 bg-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="sec-new-pw" className="block text-xs font-medium text-white/85 mb-1">
                  Mật khẩu mới (tối thiểu {minPwLen} ký tự)
                </label>
                <input
                  id="sec-new-pw"
                  type="password"
                  minLength={minPwLen}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Nhập mật khẩu mới..."
                  className="w-full rounded-xl border border-white/24 bg-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="sec-confirm-pw"
                  className="block text-xs font-medium text-white/85 mb-1"
                >
                  Xác nhận mật khẩu mới
                </label>
                <input
                  id="sec-confirm-pw"
                  type="password"
                  minLength={minPwLen}
                  maxLength={128}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu mới..."
                  className="w-full rounded-xl border border-white/24 bg-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="sec-hint" className="block text-xs font-medium text-white/85 mb-1">
                Gợi ý mật khẩu
              </label>
              <input
                id="sec-hint"
                type="text"
                maxLength={120}
                value={newHint}
                onChange={(e) => setNewHint(e.target.value)}
                placeholder="Gợi ý ngắn giúp bạn nhớ..."
                className="w-full rounded-xl border border-white/24 bg-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={pwSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white text-neutral-950 text-xs font-semibold hover:bg-amber-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{pwSaving ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}</span>
              </button>

              {!isAccountMode && user && (
                <button
                  type="button"
                  disabled={pwSaving}
                  onClick={handleReauthGmailReset}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-white/24 bg-white/8 hover:bg-white/16 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Xác thực lại Gmail để đặt lại</span>
                </button>
              )}
            </div>
          </form>

          <div className="pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={onLockNow}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-white/24 bg-white/8 hover:bg-white/16 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Khóa lại ngay</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-white/24 bg-white/8 hover:bg-white/16 text-xs font-medium text-white/85 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isAccountMode ? 'Đăng xuất tài khoản' : 'Đăng xuất Gmail'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
