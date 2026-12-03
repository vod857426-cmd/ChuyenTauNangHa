import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  ExternalLink,
  FolderSync,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import {
  DEFAULT_GOOGLE_DRIVE_FOLDER_ID,
  DEFAULT_GOOGLE_DRIVE_FOLDER_URL,
  DriveAuthExpiredError,
  getLastDriveSyncTimestamp,
  syncGoogleDriveFolder,
  type DriveSyncProgress,
  type DriveSyncSummary,
} from '../lib/googleDriveSync';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  getDriveAccessToken,
  getDriveAuthSnapshot,
  initWorkspaceDriveAuth,
} from '../lib/googleWorkspaceAuth';
import type { AutoBackupLog, PromptItem } from '../types/vault';

const AUTO_SYNC_INTERVAL_MS = 90_000; // Check Google Drive every 90s for external edits
const FOCUS_THROTTLE_MS = 25_000; // Auto-check on tab focus if > 25s since last check

export interface GoogleDriveAutoSyncController {
  connected: boolean;
  connectedEmail: string;
  connecting: boolean;
  syncing: boolean;
  progress: DriveSyncProgress | null;
  lastSummary: DriveSyncSummary | null;
  lastSyncedAt: number;
  errorMessage: string;
  folderUrl: string;
  connectAndSync: () => Promise<void>;
  syncNow: (forceFullRescan?: boolean) => Promise<void>;
  disconnect: () => Promise<void>;
}

interface UseGoogleDriveAutoSyncParams {
  uid: string;
  isAccountMode: boolean;
  items: PromptItem[];
  itemsLoaded: boolean;
  onSyncApplied: (summary: DriveSyncSummary) => void;
  onNotify: (message: string) => void;
}

export function useGoogleDriveAutoSync({
  uid,
  isAccountMode,
  items,
  itemsLoaded,
  onSyncApplied,
  onNotify,
}: UseGoogleDriveAutoSyncParams): GoogleDriveAutoSyncController {
  const initialSnap = getDriveAuthSnapshot();
  const [connected, setConnected] = useState(initialSnap.connected);
  const [connectedEmail, setConnectedEmail] = useState(initialSnap.email);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState<DriveSyncProgress | null>(null);
  const [lastSummary, setLastSummary] = useState<DriveSyncSummary | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number>(() =>
    getLastDriveSyncTimestamp(DEFAULT_GOOGLE_DRIVE_FOLDER_ID)
  );
  const [errorMessage, setErrorMessage] = useState('');

  const itemsRef = useRef<PromptItem[]>(items);
  itemsRef.current = items;
  const syncingRef = useRef(false);
  const lastCheckAttemptRef = useRef(0);
  const onSyncAppliedRef = useRef(onSyncApplied);
  onSyncAppliedRef.current = onSyncApplied;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  // Observe Google Workspace auth state so token invalidation/sign-out clears connected state cleanly
  useEffect(() => {
    const unsub = initWorkspaceDriveAuth(
      (workspaceUser) => {
        setConnected(true);
        setConnectedEmail(workspaceUser.email ?? '');
      },
      () => {
        setConnected(false);
      }
    );
    return () => unsub();
  }, []);

  const runSync = useCallback(
    async (opts: { forceFullRescan?: boolean; silent?: boolean; explicitToken?: string } = {}) => {
      if (syncingRef.current) return;
      const token = opts.explicitToken || getDriveAccessToken();
      if (!token) {
        setConnected(false);
        if (!opts.silent) {
          setErrorMessage('Vui lòng kết nối tài khoản Google để đọc thư mục Google Drive.');
        }
        return;
      }

      syncingRef.current = true;
      lastCheckAttemptRef.current = Date.now();
      setSyncing(true);
      setErrorMessage('');

      try {
        const summary = await syncGoogleDriveFolder({
          uid,
          isAccountMode,
          accessToken: token,
          folderId: DEFAULT_GOOGLE_DRIVE_FOLDER_ID,
          existingItems: itemsRef.current,
          forceFullRescan: Boolean(opts.forceFullRescan),
          onProgress: (p) => setProgress(p),
        });

        setLastSummary(summary);
        setLastSyncedAt(summary.syncedAt);
        onSyncAppliedRef.current(summary);

        const changedTotal = summary.createdCount + summary.updatedCount;
        if (changedTotal > 0 || summary.uploadedImagesCount > 0) {
          const parts: string[] = [];
          if (summary.createdCount > 0) parts.push(`thêm ${summary.createdCount} mục mới`);
          if (summary.updatedCount > 0) parts.push(`cập nhật ${summary.updatedCount} mục`);
          if (summary.uploadedImagesCount > 0) parts.push(`tải ${summary.uploadedImagesCount} ảnh`);
          onNotifyRef.current(`Google Drive: Đã ${parts.join(', ')} và đồng bộ cho mọi thiết bị.`);
        } else if (!opts.silent) {
          onNotifyRef.current(
            `Google Drive đã đồng bộ đầy đủ (${summary.scannedFiles} tệp, không có thay đổi mới).`
          );
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setConnected(false);
          setErrorMessage(err.message);
          if (!opts.silent) onNotifyRef.current(err.message);
        } else {
          const msg =
            err instanceof Error
              ? err.message
              : 'Không thể đồng bộ Google Drive lúc này. Vui lòng thử lại.';
          setErrorMessage(msg);
          if (!opts.silent) onNotifyRef.current(msg);
        }
      } finally {
        syncingRef.current = false;
        setSyncing(false);
        setProgress(null);
      }
    },
    [uid, isAccountMode]
  );

  const connectAndSync = useCallback(async () => {
    if (connecting) return;
    setConnecting(true);
    setErrorMessage('');
    try {
      const { user, accessToken } = await connectGoogleDrive();
      setConnected(true);
      setConnectedEmail(user.email ?? '');
      // Immediately perform a full sync right after user grants Google Drive access
      await runSync({ forceFullRescan: true, silent: false, explicitToken: accessToken });
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMessage('Bạn đã đóng cửa sổ kết nối Google Drive.');
      } else {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Chưa thể kết nối Google Drive. Vui lòng thử lại.'
        );
      }
    } finally {
      setConnecting(false);
    }
  }, [connecting, runSync]);

  const syncNow = useCallback(
    async (forceFullRescan = false) => {
      await runSync({ forceFullRescan, silent: false });
    },
    [runSync]
  );

  const disconnect = useCallback(async () => {
    await disconnectGoogleDrive();
    setConnected(false);
    setConnectedEmail('');
    setErrorMessage('');
    onNotifyRef.current('Đã ngắt kết nối Google Drive.');
  }, []);

  // Automatic background live polling & tab-focus sync whenever Drive is connected
  useEffect(() => {
    if (!connected || !itemsLoaded) return;

    const triggerSilentCheck = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheckAttemptRef.current < FOCUS_THROTTLE_MS) return;
      void runSync({ forceFullRescan: false, silent: true });
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runSync({ forceFullRescan: false, silent: true });
      }
    }, AUTO_SYNC_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerSilentCheck();
      }
    };
    const onFocus = () => triggerSilentCheck();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [connected, itemsLoaded, runSync]);

  return {
    connected,
    connectedEmail,
    connecting,
    syncing,
    progress,
    lastSummary,
    lastSyncedAt,
    errorMessage,
    folderUrl: DEFAULT_GOOGLE_DRIVE_FOLDER_URL,
    connectAndSync,
    syncNow,
    disconnect,
  };
}

function GoogleLogoSvg() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="w-4 h-4 shrink-0 block"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

function formatSyncTime(ts: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

interface GoogleDriveSyncBannerProps {
  drive: GoogleDriveAutoSyncController;
  compact?: boolean;
}

export function GoogleDriveSyncBanner({ drive, compact = false }: GoogleDriveSyncBannerProps) {
  const lastTimeLabel = formatSyncTime(drive.lastSyncedAt);

  return (
    <div
      className={`gold-frame-soft rounded-2xl bg-[#1a130c]/66 backdrop-blur-2xl ${
        compact ? 'px-4 py-3' : 'p-4'
      } space-y-2.5`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-xl bg-amber-300/12 border border-amber-200/30 flex items-center justify-center shrink-0 mt-0.5">
            {drive.syncing ? (
              <RefreshCw className="w-4 h-4 text-[#fce29f] animate-spin" />
            ) : drive.connected ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-300" />
            ) : (
              <FolderSync className="w-4 h-4 text-[#fce29f]" />
            )}
          </div>

          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-semibold text-amber-50">
              <span>Đồng bộ tự động Google Drive</span>
              <a
                href={drive.folderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#fce29f] hover:underline underline-offset-2"
                title="Mở thư mục Google Drive gốc"
              >
                <span>Mở thư mục Drive</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <p className="text-xs text-amber-100/78 leading-relaxed">
              {drive.syncing && drive.progress ? (
                <span className="text-[#fce29f]">{drive.progress.message}</span>
              ) : drive.connected ? (
                <>
                  Đang tự động cập nhật prompt, link, ảnh và lấy Creator từ thẻ 1 trong Word/Docs
                  {drive.connectedEmail ? ` (${drive.connectedEmail})` : ''}.
                  {lastTimeLabel ? ` Lần đồng bộ gần nhất: ${lastTimeLabel}.` : ''}
                </>
              ) : (
                <>
                  Kết nối tài khoản Google để tự động nhập toàn bộ prompt lệnh, link, ảnh và lấy tên
                  Creator từ thẻ 1 trong Word/Docs, tự động cập nhật khi bạn sửa trên Drive.
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!drive.connected ? (
            <button
              type="button"
              disabled={drive.connecting}
              onClick={() => void drive.connectAndSync()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-[#1f1f1f] hover:bg-amber-50 border border-[#747775]/40 shadow-sm text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60 transition-colors"
            >
              <GoogleLogoSvg />
              <span>
                {drive.connecting
                  ? 'Đang kết nối Google Drive...'
                  : 'Đăng nhập Google để đồng bộ Drive'}
              </span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={drive.syncing}
                onClick={() => void drive.syncNow(false)}
                className="gold-pill-active inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${drive.syncing ? 'animate-spin' : ''}`} />
                <span>{drive.syncing ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}</span>
              </button>

              <button
                type="button"
                disabled={drive.syncing}
                onClick={() => void drive.syncNow(true)}
                className="gold-pill-idle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap disabled:opacity-60"
                title="Đọc lại toàn bộ tệp Word, Google Docs và hình ảnh trong thư mục Drive"
              >
                <Cloud className="w-3.5 h-3.5 text-[#f6d586]" />
                <span>Quét lại toàn bộ</span>
              </button>

              <button
                type="button"
                disabled={drive.syncing}
                onClick={() => void drive.disconnect()}
                className="p-1.5 rounded-full border border-amber-200/25 bg-white/5 hover:bg-white/15 text-amber-100/80 hover:text-white cursor-pointer disabled:opacity-50"
                title="Ngắt kết nối Google Drive"
                aria-label="Ngắt kết nối Google Drive"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {drive.errorMessage && (
        <p className="text-xs text-red-200 bg-red-500/20 border border-red-300/35 rounded-xl px-3 py-2">
          {drive.errorMessage}
        </p>
      )}
    </div>
  );
}

export type { AutoBackupLog };
