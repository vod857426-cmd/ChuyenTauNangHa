import React, { useEffect, useRef, useState } from 'react';
import {
  reauthenticateWithPopup,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import {
  generateSaltHex,
  hashVaultPassword,
  verifyVaultPassword,
} from '../lib/crypto';
import {
  createUserVaultProfile,
  getUserVaultProfile,
  recordAutoBackupLog,
  updateVaultPassword,
} from '../lib/firestoreVault';
import {
  clearLocalBackgroundBlob,
  clearRememberedVaultUnlock,
  isVaultUnlockRemembered,
  loadGateBackgroundPref,
  loadLocalBackgroundMedia,
  rememberVaultUnlock,
  saveGateBackgroundPref,
  saveLocalBackgroundBlob,
} from '../lib/localBgStore';
import {
  BACKGROUND_PRESETS,
  DEFAULT_GATE_BACKGROUND,
  detectMediaKindFromUrl,
  GRADIENT_PRESETS,
  MOTION_OPTIONS,
} from '../lib/theme';
import { validateHttpsImageUrl } from '../lib/validation';
import type {
  BgMediaKind,
  GateBackgroundConfig,
  UserVaultProfile,
} from '../types/vault';
import { DreamcoreTrainPortal, type PortalPhase } from './DreamcoreTrainPortal';
import { FairytaleButton, GoldFrameSparkles } from './GoldOrnament';
import { GoldenFoxIcon } from './GoldenFoxLogo';

interface VaultGateProps {
  user: User | null;
  authLoading: boolean;
  initialAuthError?: string | null;
  profile: UserVaultProfile | null;
  profileLoading: boolean;
  onUnlocked: (profile: UserVaultProfile) => void;
  onProfileUpdated: (profile: UserVaultProfile) => void;
}

type ResetStage = 'idle' | 'otp' | 'new_password';

const GATE_BG_PRIMARY_KEY = 'gate';
const GATE_BG_LEGACY_KEYS = ['gate', 'gate_login', 'gate_login_backdrop', 'login_gate'] as const;
const MAX_LOCAL_MEDIA_BYTES = 25 * 1024 * 1024; // 25MB
const ALLOWED_MEDIA_MIME = new Set([
  'image/gif',
  'image/webp',
  'image/png',
  'image/jpeg',
  'video/mp4',
  'video/webm',
]);

export function VaultGate({
  user,
  authLoading,
  initialAuthError = null,
  profile,
  profileLoading,
  onUnlocked,
  onProfileUpdated,
}: VaultGateProps) {
  // Personal vault password states
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordHint, setPasswordHint] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Remembered password state on this browser (non-plaintext hash-bound check)
  const [isRemembered, setIsRemembered] = useState(false);
  const [manualUnlockMode, setManualUnlockMode] = useState(false);

  // Forgot-password via 6-digit verification code sent to linked Gmail
  const [resetStage, setResetStage] = useState<ResetStage>('idle');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [smtpNotConfigured, setSmtpNotConfigured] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [newPasswordHint, setNewPasswordHint] = useState('');

  // Feedback & busy state
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialAuthError);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [unauthorizedHost, setUnauthorizedHost] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);

  useEffect(() => {
    if (initialAuthError) {
      setErrorMsg(initialAuthError);
      if (initialAuthError.includes('Authorized Domains')) {
        setUnauthorizedHost(window.location.hostname || null);
      }
    }
  }, [initialAuthError]);

  // Dreamcore train parting-door & white-gold light flood transition
  const [portalPhase, setPortalPhase] = useState<PortalPhase>('idle');
  const pendingProfileRef = useRef<UserVaultProfile | null>(null);

  // Customizable animated login background (presets, uploaded GIF/WebP/MP4/WebM, HTTPS URL, gradients, motion)
  const [gateBg, setGateBg] = useState<GateBackgroundConfig>(() =>
    loadGateBackgroundPref(DEFAULT_GATE_BACKGROUND)
  );
  const [localGateUrl, setLocalGateUrl] = useState<string | null>(null);
  const [localGateKind, setLocalGateKind] = useState<BgMediaKind>('image');
  const [bgDrawerOpen, setBgDrawerOpen] = useState(false);
  const [urlDraft, setUrlDraft] = useState(() =>
    loadGateBackgroundPref(DEFAULT_GATE_BACKGROUND).bgImageUrl
  );
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const localGateUrlRef = useRef<string | null>(null);

  // Restore any previously uploaded local animated video/GIF from IndexedDB
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (const key of GATE_BG_LEGACY_KEYS) {
        const stored = await loadLocalBackgroundMedia(key);
        if (stored && !cancelled) {
          const objUrl = URL.createObjectURL(stored.blob);
          if (localGateUrlRef.current) {
            URL.revokeObjectURL(localGateUrlRef.current);
          }
          localGateUrlRef.current = objUrl;
          setLocalGateUrl(objUrl);
          setLocalGateKind(stored.mediaKind);
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
      if (localGateUrlRef.current) {
        URL.revokeObjectURL(localGateUrlRef.current);
        localGateUrlRef.current = null;
      }
    };
  }, []);

  const updateGateBg = (patch: Partial<GateBackgroundConfig>) => {
    setGateBg((prev) => {
      const next = { ...prev, ...patch };
      saveGateBackgroundPref(next);
      return next;
    });
  };

  const handleUploadAnimatedFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMediaError(null);

    if (!ALLOWED_MEDIA_MIME.has(file.type)) {
      setMediaError('Chỉ hỗ trợ ảnh GIF, WebP, PNG, JPG hoặc video MP4, WebM.');
      return;
    }
    if (file.size > MAX_LOCAL_MEDIA_BYTES) {
      setMediaError('Tệp vượt quá giới hạn 25MB. Vui lòng chọn tệp nhẹ hơn.');
      return;
    }

    setUploadingMedia(true);
    try {
      const mediaKind = await saveLocalBackgroundBlob(GATE_BG_PRIMARY_KEY, file);
      const objUrl = URL.createObjectURL(file);
      if (localGateUrlRef.current) {
        URL.revokeObjectURL(localGateUrlRef.current);
      }
      localGateUrlRef.current = objUrl;
      setLocalGateUrl(objUrl);
      setLocalGateKind(mediaKind);
      updateGateBg({
        bgType: 'local',
        bgMediaKind: mediaKind,
      });
    } catch {
      setMediaError('Không thể lưu tệp nền vào bộ nhớ trình duyệt. Vui lòng thử lại.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleClearLocalGateMedia = async () => {
    setMediaError(null);
    await Promise.all(GATE_BG_LEGACY_KEYS.map((k) => clearLocalBackgroundBlob(k)));
    if (localGateUrlRef.current) {
      URL.revokeObjectURL(localGateUrlRef.current);
      localGateUrlRef.current = null;
    }
    setLocalGateUrl(null);
    setLocalGateKind('image');
    updateGateBg({
      bgType: 'preset',
      bgPresetId: 'dreamcore_train',
      bgMediaKind: 'image',
    });
  };

  const handleApplyMediaUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setMediaError(null);
    const trimmed = urlDraft.trim();
    if (!trimmed) {
      setMediaError('Vui lòng dán đường dẫn https:// tới ảnh động hoặc video.');
      return;
    }
    const check = validateHttpsImageUrl(trimmed);
    if (!check.valid || !check.sanitized) {
      setMediaError(check.error || 'Đường dẫn phải bắt đầu bằng https://');
      return;
    }
    const inferredKind = detectMediaKindFromUrl(check.sanitized);
    updateGateBg({
      bgType: 'url',
      bgImageUrl: check.sanitized,
      bgMediaKind: inferredKind === 'video' ? 'video' : gateBg.bgMediaKind,
    });
  };

  // Countdown timer for OTP resend
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  // Check if this signed-in Gmail already has a remembered password token on this device
  useEffect(() => {
    let cancelled = false;
    if (!user || !profile?.passwordHash) {
      setIsRemembered(false);
      return;
    }
    void isVaultUnlockRemembered(user.uid, profile.passwordHash).then((matched) => {
      if (!cancelled) {
        setIsRemembered(matched);
        setManualUnlockMode(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user, profile?.passwordHash]);

  // Reset form messages when user switches account
  useEffect(() => {
    setErrorMsg(null);
    setInfoMsg(null);
    setResetStage('idle');
    setOtpSent(false);
    setOtpCode('');
    setPassword('');
    setConfirmPassword('');
    setSmtpNotConfigured(false);
  }, [user?.uid]);

  const launchTrainTransition = (verifiedProfile: UserVaultProfile) => {
    if (portalPhase === 'transitioning') return;
    pendingProfileRef.current = verifiedProfile;
    setErrorMsg(null);
    setPortalPhase('transitioning');
  };

  const handlePortalPeak = () => {
    const next = pendingProfileRef.current;
    if (next) {
      pendingProfileRef.current = null;
      onUnlocked(next);
    }
  };

  // =========================================================================
  // 1. GMAIL SIGN-IN (POPUP PRIMARY + AUTOMATIC REDIRECT FALLBACK OUTSIDE IFRAME)
  // =========================================================================

  const isTopLevelWindow = (() => {
    try {
      return window.self === window.top;
    } catch {
      return false;
    }
  })();

  const formatGoogleAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'Bạn đã đóng cửa sổ đăng nhập Gmail. Vui lòng bấm lại để chọn tài khoản Gmail.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Trình duyệt đang chặn cửa sổ bật lên (popup). Hãy cho phép popup cho trang web này hoặc bấm nút đăng nhập trực tiếp bên dưới.';
    }
    if (code === 'auth/unauthorized-domain') {
      const host = window.location.hostname || 'tên miền hiện tại';
      setUnauthorizedHost(host);
      return `Tên miền "${host}" chưa nằm trong danh sách Authorized Domains của dự án Firebase (chuyentaunangha). Hãy sao chép tên miền bên dưới và thêm vào Firebase Console → Authentication → Settings → Authorized domains.`;
    }
    if (code === 'auth/network-request-failed') {
      return 'Kết nối mạng không ổn định khi liên kết Gmail. Vui lòng kiểm tra mạng và thử lại.';
    }
    if (code === 'auth/web-storage-unsupported' || code === 'auth/operation-not-supported-in-this-environment') {
      return 'Trình duyệt đang bật chế độ chặn cookie/bộ nhớ cục bộ. Hãy mở bằng trình duyệt Chrome hoặc Safari thông thường rồi thử lại.';
    }
    if (code === 'auth/account-exists-with-different-credential') {
      return 'Email này đã tồn tại với phương thức đăng nhập khác. Vui lòng dùng đúng tài khoản Gmail của bạn.';
    }
    return code
      ? `Không thể đăng nhập bằng Gmail lúc này (${code}). Vui lòng thử lại.`
      : 'Không thể đăng nhập bằng Gmail lúc này. Vui lòng thử lại.';
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setUnauthorizedHost(null);
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      // On standalone published web pages (non-iframe), auto-fallback to redirect if popup is blocked/unsupported
      if (
        isTopLevelWindow &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/internal-error')
      ) {
        try {
          setInfoMsg('Đang chuyển hướng sang trang đăng nhập Google an toàn...');
          try {
            window.sessionStorage.setItem('atelier_oauth_redirect_pending', '1');
          } catch {
            // ignore storage errors
          }
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr: unknown) {
          setErrorMsg(formatGoogleAuthError(redirectErr));
          return;
        }
      }
      setErrorMsg(formatGoogleAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    setErrorMsg(null);
    setUnauthorizedHost(null);
    setInfoMsg('Đang chuyển hướng sang trang đăng nhập Google...');
    setBusy(true);
    try {
      try {
        window.sessionStorage.setItem('atelier_oauth_redirect_pending', '1');
      } catch {
        // ignore storage errors
      }
      await signInWithRedirect(auth, googleProvider);
    } catch (err: unknown) {
      setInfoMsg(null);
      setErrorMsg(formatGoogleAuthError(err));
      setBusy(false);
    }
  };

  const handleSwitchGmail = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (user?.uid) {
      clearRememberedVaultUnlock(user.uid);
    }
    setPassword('');
    setConfirmPassword('');
    setResetStage('idle');
    setOtpSent(false);
    setOtpCode('');
    setIsRemembered(false);
    await signOut(auth);
  };

  // =========================================================================
  // 2. FIRST-TIME PASSWORD SETUP (AUTO BACKUP + AUTO REMEMBER)
  // =========================================================================

  const handleCreatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg(null);
    setInfoMsg(null);

    if (password.length < 6) {
      setErrorMsg('Mật khẩu cần tối thiểu 6 ký tự.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận chưa trùng khớp.');
      return;
    }

    setBusy(true);
    try {
      // Refresh ID token and use the exact verified email claim so Firestore rules always match
      const tokenResult = await user.getIdTokenResult(true);
      const tokenEmail =
        typeof tokenResult.claims.email === 'string' && tokenResult.claims.email.trim()
          ? tokenResult.claims.email.trim()
          : user.email || '';

      if (!tokenEmail) {
        setErrorMsg('Tài khoản Google này không trả về địa chỉ email hợp lệ. Vui lòng thử tài khoản Gmail khác.');
        return;
      }

      const salt = generateSaltHex();
      const hash = await hashVaultPassword(password, salt);
      await createUserVaultProfile({
        uid: user.uid,
        email: tokenEmail,
        displayName: user.displayName || tokenEmail.split('@')[0] || 'Bạn',
        passwordHash: hash,
        passwordSalt: salt,
        passwordHint: passwordHint.trim(),
      });

      try {
        await recordAutoBackupLog(
          user.uid,
          'Khởi tạo & tự động sao lưu mật khẩu liên kết Gmail',
          0
        );
      } catch {
        // Non-fatal: do not block new Gmail users from entering the workspace
      }

      await rememberVaultUnlock(user.uid, hash);

      const createdProfile = (await getUserVaultProfile(user.uid)) ?? {
        uid: user.uid,
        email: tokenEmail,
        displayName: user.displayName || tokenEmail.split('@')[0] || 'Bạn',
        passwordHash: hash,
        passwordSalt: salt,
        passwordHint: passwordHint.trim(),
      };

      setPassword('');
      setConfirmPassword('');
      setPasswordHint('');
      onProfileUpdated(createdProfile);
      launchTrainTransition(createdProfile);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
        setErrorMsg(
          'Tài khoản Gmail này chưa được xác minh email hoặc chưa đủ quyền lưu hồ sơ. Hãy thử đăng xuất rồi đăng nhập lại bằng Gmail.'
        );
      } else {
        setErrorMsg('Không thể lưu mật khẩu lúc này. Vui lòng kiểm tra kết nối mạng và thử lại.');
      }
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 3. RETURNING USER UNLOCK (REMEMBERED INSTANT ENTRY OR PASSWORD ENTRY)
  // =========================================================================

  const handleQuickRememberedEnter = () => {
    if (!profile) return;
    launchTrainTransition(profile);
  };

  const handleUnlockWithPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;
    setErrorMsg(null);
    setInfoMsg(null);

    if (!password) {
      setErrorMsg('Vui lòng nhập mật khẩu vào web.');
      return;
    }

    setBusy(true);
    try {
      const ok = await verifyVaultPassword(password, profile.passwordSalt, profile.passwordHash);
      if (!ok) {
        setErrorMsg('Mật khẩu chưa chính xác. Vui lòng thử lại hoặc bấm Quên mật khẩu.');
        return;
      }
      await rememberVaultUnlock(user.uid, profile.passwordHash);
      setPassword('');
      launchTrainTransition(profile);
    } catch {
      setErrorMsg('Có lỗi xảy ra khi xác thực mật khẩu. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 4. FORGOT PASSWORD VIA 6-DIGIT VERIFICATION CODE SENT TO LINKED GMAIL
  // =========================================================================

  const sendOtpToLinkedGmail = async () => {
    if (!user) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setSmtpNotConfigured(false);
    setBusy(true);

    try {
      const idToken = await user.getIdToken(true);
      const res = await fetch('/api/gmail-reset/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        sent?: boolean;
        maskedEmail?: string;
        expiresInMinutes?: number;
        smtpNotConfigured?: boolean;
        error?: string;
      };

      if (!res.ok) {
        if (data.smtpNotConfigured) {
          setSmtpNotConfigured(true);
        }
        setErrorMsg(data.error || 'Không thể gửi mã xác nhận qua Gmail lúc này.');
        return;
      }

      setOtpSent(true);
      setMaskedEmail(data.maskedEmail || user.email || '');
      setResendCooldown(45);
      setInfoMsg(
        `Đã gửi mã xác nhận 6 số tới Gmail ${data.maskedEmail || user.email}. Mã có hiệu lực trong ${data.expiresInMinutes ?? 10} phút.`
      );
    } catch {
      setErrorMsg('Không thể kết nối máy chủ để gửi mã xác nhận. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenForgotPassword = () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setOtpCode('');
    setOtpSent(false);
    setSmtpNotConfigured(false);
    setResetStage('otp');
  };

  const handleVerifyOtpCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const cleaned = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      setErrorMsg('Vui lòng nhập đủ 6 chữ số của mã xác nhận.');
      return;
    }

    setBusy(true);
    try {
      const idToken = await user.getIdToken(true);
      const res = await fetch('/api/gmail-reset/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code: cleaned }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        verified?: boolean;
        error?: string;
      };

      if (!res.ok || !data.verified) {
        setErrorMsg(data.error || 'Mã xác nhận chưa chính xác hoặc đã hết hạn.');
        return;
      }

      setOtpCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setNewPasswordHint(profile?.passwordHint ?? '');
      setResetStage('new_password');
      setInfoMsg('Đã xác minh mã Gmail thành công! Hãy đặt mật khẩu mới bên dưới.');
    } catch {
      setErrorMsg('Không thể xác minh mã lúc này. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const handleFallbackGoogleReauth = async () => {
    if (!user) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      await reauthenticateWithPopup(user, googleProvider);
      setNewPassword('');
      setConfirmNewPassword('');
      setNewPasswordHint(profile?.passwordHint ?? '');
      setResetStage('new_password');
      setInfoMsg('Đã xác thực Gmail trực tiếp thành công! Hãy đặt mật khẩu mới bên dưới.');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('Bạn đã đóng cửa sổ xác thực Gmail.');
      } else {
        setErrorMsg('Xác thực Gmail chưa thành công. Vui lòng thử lại.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;
    setErrorMsg(null);
    setInfoMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg('Mật khẩu mới cần tối thiểu 6 ký tự.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg('Mật khẩu xác nhận chưa trùng khớp.');
      return;
    }

    setBusy(true);
    try {
      const salt = generateSaltHex();
      const hash = await hashVaultPassword(newPassword, salt);
      await updateVaultPassword({
        uid: user.uid,
        passwordHash: hash,
        passwordSalt: salt,
        passwordHint: newPasswordHint.trim(),
      });
      await recordAutoBackupLog(
        user.uid,
        'Đặt lại & tự động sao lưu mật khẩu mới qua Gmail',
        0
      );
      await rememberVaultUnlock(user.uid, hash);

      const updated: UserVaultProfile = {
        ...profile,
        passwordHash: hash,
        passwordSalt: salt,
        passwordHint: newPasswordHint.trim(),
      };
      setNewPassword('');
      setConfirmNewPassword('');
      setResetStage('idle');
      setOtpSent(false);
      onProfileUpdated(updated);
      launchTrainTransition(updated);
    } catch {
      setErrorMsg('Không thể cập nhật mật khẩu mới lúc này. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const isLoading = authLoading || profileLoading;

  return (
    <div className="relative min-h-screen w-full overflow-hidden flex flex-col justify-between bg-transparent text-white">
      {/* Customizable Animated Dreamcore Train / Video 1 / GIF Backdrop + Parting Doors Portal */}
      <DreamcoreTrainPortal
        phase={portalPhase}
        gateBg={gateBg}
        localGateUrl={localGateUrl}
        localGateKind={localGateKind}
        softFocus={false}
        onTransitionPeak={handlePortalPeak}
      />

      {/* Classic Top Bar — Brand Badge & Background / Video Customizer Settings */}
      <header className="relative z-20 flex items-center justify-between px-5 sm:px-8 pt-4 sm:pt-5">
        <div className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 bg-[#16120c]/48 backdrop-blur-md border border-[#f5d585]/30 text-[11px] font-medium text-[#fdf0c9] shadow-sm pointer-events-none">
          <Sparkles className="w-3.5 h-3.5 text-[#f6d379]" />
          <span>Chuyến Tàu Nắng Hạ</span>
        </div>

        {portalPhase === 'idle' && (
          <FairytaleButton
            type="button"
            size="sm"
            variant="glass"
            onClick={() => setBgDrawerOpen(true)}
            aria-label="Cài đặt giao diện nền và hoạt ảnh động"
          >
            <SlidersHorizontal className="ft-icon w-3.5 h-3.5 text-[#f6d379]" />
            <span>Chỉnh nền động</span>
          </FairytaleButton>
        )}
      </header>

      {/* Centered Dreamcore Glass Login Card */}
      <main className="relative z-20 flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <AnimatePresence mode="wait">
          {portalPhase === 'idle' && (
            <motion.div
              key="vault-gate-card"
              initial={{ opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 1.04, filter: 'blur(8px)' }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="gold-frame relative w-full max-w-[420px] rounded-3xl bg-[#14110b]/54 backdrop-blur-xl px-6 py-7 sm:px-8 sm:py-8 shadow-[0_24px_70px_rgba(0,0,0,0.52)]"
            >
              <GoldFrameSparkles density="full" rounded="3xl" />

              {/* Golden Fox Crest & Title (synced with Main Workspace Display Heading Font) */}
              <div className="text-center mb-6">
                <div className="flex justify-center mb-3">
                  <GoldenFoxIcon
                    size={54}
                    className="drop-shadow-[0_0_18px_rgba(246,211,121,0.45)]"
                  />
                </div>
                <h1 className="font-calligraphy-gold text-4xl sm:text-[42px] leading-tight">
                  Chuyến Tàu Nắng Hạ
                </h1>
                <p className="mt-1.5 text-xs sm:text-[13px] text-amber-50/78 leading-relaxed">
                  {!user
                    ? 'Đăng nhập bằng Gmail để mở không gian cá nhân và tự động sao lưu.'
                    : !profile
                      ? 'Cài mật khẩu cá nhân một lần — bộ nhớ sẽ tự động sao lưu và ghi nhớ.'
                      : resetStage !== 'idle'
                        ? 'Khôi phục mật khẩu bằng mã xác nhận gửi về Gmail đã liên kết.'
                        : 'Chào mừng bạn trở lại toa tàu nắng hạ.'}
                </p>
              </div>

              {/* Error & Info Banners */}
              {errorMsg && (
                <div className="mb-4 space-y-2 rounded-xl border border-red-400/40 bg-red-950/55 px-3.5 py-2.5 text-xs text-red-100 leading-relaxed">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                  {unauthorizedHost && (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-black/40 border border-amber-300/30 px-2.5 py-1.5 text-[11px] text-amber-100">
                      <code className="truncate font-mono select-all">{unauthorizedHost}</code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(unauthorizedHost).then(() => {
                            setCopiedDomain(true);
                            window.setTimeout(() => setCopiedDomain(false), 2000);
                          });
                        }}
                        className="shrink-0 rounded-md bg-amber-400/20 hover:bg-amber-400/35 border border-amber-300/40 px-2 py-0.5 text-[11px] font-medium text-amber-100 cursor-pointer"
                      >
                        {copiedDomain ? 'Đã chép' : 'Sao chép miền'}
                      </button>
                    </div>
                  )}
                </div>
              )}
              {infoMsg && (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-300/40 bg-emerald-950/50 px-3.5 py-2.5 text-xs text-emerald-100 leading-relaxed">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {/* Loading State */}
              {isLoading ? (
                <div className="py-10 flex flex-col items-center justify-center gap-3 text-amber-100/85">
                  <Loader2 className="w-7 h-7 animate-spin text-[#f6d379]" />
                  <span className="text-xs tracking-wide">Đang kết nối toa tàu...</span>
                </div>
              ) : !user ? (
                /* =========================================================
                 * STAGE 1: PURE GMAIL SIGN-IN (NO ACCOUNT REGISTRATION)
                 * ========================================================= */
                <div className="space-y-4">
                  <FairytaleButton
                    type="button"
                    size="lg"
                    variant="primary"
                    disabled={busy}
                    onClick={() => void handleGoogleSignIn()}
                    className="w-full justify-center"
                  >
                    {busy ? (
                      <Loader2 className="ft-icon w-4 h-4 animate-spin" />
                    ) : (
                      <Mail className="ft-icon w-4 h-4 text-[#fff4cc]" />
                    )}
                    <span className="font-semibold">
                      {busy ? 'Đang mở cửa sổ Gmail...' : 'Đăng nhập bằng Gmail'}
                    </span>
                  </FairytaleButton>

                  {isTopLevelWindow && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGoogleRedirectSignIn()}
                      className="w-full text-center text-[11.5px] text-[#f8dc92]/90 hover:text-white underline underline-offset-4 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Không mở được cửa sổ bật lên? Đăng nhập Gmail trực tiếp trên trang này
                    </button>
                  )}

                  <div className="rounded-xl border border-[#f5d585]/22 bg-[#1c160d]/55 px-3.5 py-3 flex items-start gap-2.5 text-[11.5px] text-amber-50/76 leading-relaxed">
                    <ShieldCheck className="w-4 h-4 text-[#f6d379] shrink-0 mt-0.5" />
                    <span>
                      Sau khi đăng nhập Gmail và cài mật khẩu vào web, hệ thống sẽ{' '}
                      <strong className="text-[#fce5a2]">tự động sao lưu &amp; ghi nhớ</strong> mật
                      khẩu gắn với Gmail của bạn.
                    </span>
                  </div>
                </div>
              ) : (
                /* Signed-in Gmail Identity Bar + Password/Recovery Views */
                <div className="space-y-4">
                  {/* Linked Gmail Identity Pill */}
                  <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#f5d585]/28 bg-black/30 px-3.5 py-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={user.displayName || 'Gmail'}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover border border-[#f6d379]/55 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#f6d379] to-[#b88428] text-[#1c1408] font-bold text-sm flex items-center justify-center shrink-0">
                          {(user.displayName || user.email || 'G').slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#fff5d6] truncate">
                          {user.displayName || 'Tài khoản Gmail'}
                        </div>
                        <div className="text-[11px] text-amber-100/72 truncate">
                          {user.email}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSwitchGmail()}
                      disabled={busy}
                      title="Đổi Gmail khác"
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-amber-100/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Đổi mail</span>
                    </button>
                  </div>

                  {/* =========================================================
                   * STAGE 2: FIRST-TIME PASSWORD SETUP FOR THIS GMAIL
                   * ========================================================= */}
                  {!profile ? (
                    <form onSubmit={handleCreatePassword} className="space-y-3.5">
                      <div className="rounded-xl border border-emerald-300/28 bg-emerald-950/35 px-3.5 py-2.5 flex items-center gap-2 text-[11.5px] text-emerald-100/92">
                        <Database className="w-4 h-4 text-emerald-300 shrink-0" />
                        <span>
                          Mật khẩu sẽ tự động sao lưu &amp; ghi nhớ theo Gmail đã liên kết này.
                        </span>
                      </div>

                      <div>
                        <label
                          htmlFor="setup-password"
                          className="block text-xs font-medium text-amber-50/90 mb-1.5"
                        >
                          Cài mật khẩu vào web (tối thiểu 6 ký tự)
                        </label>
                        <div className="relative">
                          <input
                            id="setup-password"
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            autoComplete="new-password"
                            required
                            minLength={6}
                            placeholder="Nhập mật khẩu bảo vệ..."
                            className="gold-input w-full rounded-xl bg-black/38 pl-3.5 pr-10 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-amber-100/65 hover:text-amber-100 cursor-pointer"
                            aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          >
                            {showPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="setup-password-confirm"
                          className="block text-xs font-medium text-amber-50/90 mb-1.5"
                        >
                          Xác nhận lại mật khẩu
                        </label>
                        <input
                          id="setup-password-confirm"
                          type={showPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          placeholder="Nhập lại mật khẩu..."
                          className="gold-input w-full rounded-xl bg-black/38 px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="setup-password-hint"
                          className="block text-xs font-medium text-amber-50/80 mb-1.5"
                        >
                          Gợi ý mật khẩu (không bắt buộc)
                        </label>
                        <input
                          id="setup-password-hint"
                          type="text"
                          value={passwordHint}
                          onChange={(e) => setPasswordHint(e.target.value)}
                          maxLength={120}
                          placeholder="Ví dụ: Ngày sinh bé cáo..."
                          className="gold-input w-full rounded-xl bg-black/38 px-3.5 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none"
                        />
                      </div>

                      <FairytaleButton
                        type="submit"
                        size="lg"
                        variant="primary"
                        disabled={busy}
                        className="w-full justify-center mt-1"
                      >
                        {busy ? (
                          <Loader2 className="ft-icon w-4 h-4 animate-spin" />
                        ) : (
                          <KeyRound className="ft-icon w-4 h-4 text-[#fff4cc]" />
                        )}
                        <span className="font-semibold">
                          {busy ? 'Đang lưu & sao lưu...' : 'Lưu mật khẩu & Lên tàu'}
                        </span>
                      </FairytaleButton>
                    </form>
                  ) : resetStage === 'idle' ? (
                    /* =========================================================
                     * STAGE 3: RETURNING USER — REMEMBERED QUICK ENTRY OR LOGIN
                     * ========================================================= */
                    isRemembered && !manualUnlockMode ? (
                      <div className="space-y-3.5">
                        <div className="rounded-xl border border-emerald-300/35 bg-emerald-950/40 px-3.5 py-3 flex items-start gap-2.5 text-xs text-emerald-100 leading-relaxed">
                          <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                          <span>
                            Bộ nhớ đã <strong className="text-white">tự động ghi nhớ mật khẩu</strong>{' '}
                            của bạn trên thiết bị này và sao lưu an toàn theo Gmail.
                          </span>
                        </div>

                        <FairytaleButton
                          type="button"
                          size="lg"
                          variant="primary"
                          disabled={busy}
                          onClick={handleQuickRememberedEnter}
                          className="w-full justify-center"
                        >
                          <span className="font-semibold">Lên tàu ngay</span>
                          <ArrowRight className="ft-icon w-4 h-4 text-[#fff4cc]" />
                        </FairytaleButton>

                        <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                          <button
                            type="button"
                            onClick={() => setManualUnlockMode(true)}
                            className="text-amber-100/75 hover:text-[#fce5a2] transition-colors cursor-pointer"
                          >
                            Nhập mật khẩu thủ công
                          </button>
                          <button
                            type="button"
                            onClick={handleOpenForgotPassword}
                            className="text-[#f8dc92] hover:text-white font-medium transition-colors cursor-pointer"
                          >
                            Quên mật khẩu?
                          </button>
                        </div>
                      </div>
                    ) : (
                      <form onSubmit={handleUnlockWithPassword} className="space-y-3.5">
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label
                              htmlFor="unlock-password"
                              className="text-xs font-medium text-amber-50/90"
                            >
                              Mật khẩu vào web
                            </label>
                            {profile.passwordHint && (
                              <span className="text-[11px] text-[#f8dc92]/85 truncate max-w-[200px]">
                                Gợi ý: {profile.passwordHint}
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <input
                              id="unlock-password"
                              type={showPassword ? 'text' : 'password'}
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              autoComplete="current-password"
                              autoFocus
                              required
                              placeholder="Nhập mật khẩu cá nhân..."
                              className="gold-input w-full rounded-xl bg-black/38 pl-3.5 pr-10 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((v) => !v)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-amber-100/65 hover:text-amber-100 cursor-pointer"
                              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                            >
                              {showPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="text-[11px] text-amber-100/70 flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5 text-[#f6d379] shrink-0" />
                          <span>Tự động sao lưu &amp; ghi nhớ mật khẩu sau khi mở cửa.</span>
                        </div>

                        <FairytaleButton
                          type="submit"
                          size="lg"
                          variant="primary"
                          disabled={busy}
                          className="w-full justify-center"
                        >
                          {busy ? (
                            <Loader2 className="ft-icon w-4 h-4 animate-spin" />
                          ) : (
                            <Lock className="ft-icon w-4 h-4 text-[#fff4cc]" />
                          )}
                          <span className="font-semibold">
                            {busy ? 'Đang kiểm tra...' : 'Mở cửa & Lên tàu'}
                          </span>
                        </FairytaleButton>

                        <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                          {isRemembered ? (
                            <button
                              type="button"
                              onClick={() => setManualUnlockMode(false)}
                              className="text-amber-100/75 hover:text-white transition-colors cursor-pointer"
                            >
                              Quay lại vào nhanh
                            </button>
                          ) : (
                            <span className="text-[11px] text-amber-100/55">
                              Bảo vệ theo Gmail đã liên kết
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={handleOpenForgotPassword}
                            className="text-[#f8dc92] hover:text-white font-medium transition-colors cursor-pointer"
                          >
                            Quên mật khẩu?
                          </button>
                        </div>
                      </form>
                    )
                  ) : resetStage === 'otp' ? (
                    /* =========================================================
                     * STAGE 4A: SEND & VERIFY 6-DIGIT CODE VIA LINKED GMAIL
                     * ========================================================= */
                    <div className="space-y-3.5">
                      <div className="rounded-xl border border-[#f5d585]/28 bg-[#1d160c]/60 px-3.5 py-3 text-xs text-amber-50/88 leading-relaxed">
                        Hệ thống sẽ gửi một <strong className="text-[#fce5a2]">mã xác nhận 6 số</strong>{' '}
                        đến địa chỉ Gmail đã liên kết trước đó:{' '}
                        <strong className="text-white break-all">{maskedEmail || user.email}</strong>.
                      </div>

                      {!otpSent ? (
                        <FairytaleButton
                          type="button"
                          size="lg"
                          variant="primary"
                          disabled={busy}
                          onClick={() => void sendOtpToLinkedGmail()}
                          className="w-full justify-center"
                        >
                          {busy ? (
                            <Loader2 className="ft-icon w-4 h-4 animate-spin" />
                          ) : (
                            <Mail className="ft-icon w-4 h-4 text-[#fff4cc]" />
                          )}
                          <span className="font-semibold">
                            {busy ? 'Đang gửi mã về Gmail...' : 'Gửi mã xác nhận qua Gmail'}
                          </span>
                        </FairytaleButton>
                      ) : (
                        <form onSubmit={handleVerifyOtpCode} className="space-y-3">
                          <div>
                            <label
                              htmlFor="gmail-otp-code"
                              className="block text-xs font-medium text-amber-50/90 mb-1.5"
                            >
                              Nhập mã xác nhận 6 số từ hộp thư Gmail
                            </label>
                            <input
                              id="gmail-otp-code"
                              type="text"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={6}
                              value={otpCode}
                              onChange={(e) =>
                                setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="••••••"
                              className="gold-input w-full rounded-xl bg-black/40 px-4 py-3 text-center font-mono text-xl tracking-[0.45em] text-[#fff6d6] placeholder:text-white/30 focus:outline-none"
                            />
                          </div>

                          <FairytaleButton
                            type="submit"
                            size="lg"
                            variant="primary"
                            disabled={busy || otpCode.length !== 6}
                            className="w-full justify-center"
                          >
                            {busy ? (
                              <Loader2 className="ft-icon w-4 h-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="ft-icon w-4 h-4 text-[#fff4cc]" />
                            )}
                            <span className="font-semibold">
                              {busy ? 'Đang xác minh mã...' : 'Xác nhận mã'}
                            </span>
                          </FairytaleButton>

                          <div className="flex items-center justify-between text-xs pt-0.5">
                            <button
                              type="button"
                              disabled={busy || resendCooldown > 0}
                              onClick={() => void sendOtpToLinkedGmail()}
                              className="inline-flex items-center gap-1.5 text-[#f8dc92] hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>
                                {resendCooldown > 0
                                  ? `Gửi lại sau ${resendCooldown}s`
                                  : 'Gửi lại mã mới'}
                              </span>
                            </button>
                          </div>
                        </form>
                      )}

                      {/* Direct Gmail Popup Fallback (especially helpful when SMTP isn't configured) */}
                      <div className="pt-2 border-t border-amber-200/18 space-y-2.5">
                        <FairytaleButton
                          type="button"
                          size="sm"
                          variant={smtpNotConfigured ? 'primary' : 'glass'}
                          disabled={busy}
                          onClick={() => void handleFallbackGoogleReauth()}
                          className="w-full justify-center"
                        >
                          <ShieldCheck className="ft-icon w-3.5 h-3.5" />
                          <span>Xác thực nhanh bằng cửa sổ Gmail</span>
                        </FairytaleButton>

                        <button
                          type="button"
                          onClick={() => {
                            setResetStage('idle');
                            setErrorMsg(null);
                            setInfoMsg(null);
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 py-1 text-xs text-amber-100/75 hover:text-white transition-colors cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Quay lại nhập mật khẩu</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* =========================================================
                     * STAGE 4B: SET NEW PASSWORD AFTER GMAIL VERIFICATION
                     * ========================================================= */
                    <form onSubmit={handleSaveNewPassword} className="space-y-3.5">
                      <div>
                        <label
                          htmlFor="reset-new-password"
                          className="block text-xs font-medium text-amber-50/90 mb-1.5"
                        >
                          Mật khẩu mới (tối thiểu 6 ký tự)
                        </label>
                        <div className="relative">
                          <input
                            id="reset-new-password"
                            type={showPassword ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            autoComplete="new-password"
                            required
                            minLength={6}
                            placeholder="Nhập mật khẩu mới..."
                            className="gold-input w-full rounded-xl bg-black/38 pl-3.5 pr-10 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-amber-100/65 hover:text-amber-100 cursor-pointer"
                            aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          >
                            {showPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="reset-confirm-password"
                          className="block text-xs font-medium text-amber-50/90 mb-1.5"
                        >
                          Nhập lại mật khẩu mới
                        </label>
                        <input
                          id="reset-confirm-password"
                          type={showPassword ? 'text' : 'password'}
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          placeholder="Xác nhận mật khẩu mới..."
                          className="gold-input w-full rounded-xl bg-black/38 px-3.5 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="reset-hint"
                          className="block text-xs font-medium text-amber-50/80 mb-1.5"
                        >
                          Gợi ý mật khẩu mới (không bắt buộc)
                        </label>
                        <input
                          id="reset-hint"
                          type="text"
                          value={newPasswordHint}
                          onChange={(e) => setNewPasswordHint(e.target.value)}
                          maxLength={120}
                          placeholder="Gợi ý dễ nhớ cho lần sau..."
                          className="gold-input w-full rounded-xl bg-black/38 px-3.5 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none"
                        />
                      </div>

                      <FairytaleButton
                        type="submit"
                        size="lg"
                        variant="primary"
                        disabled={busy}
                        className="w-full justify-center"
                      >
                        {busy ? (
                          <Loader2 className="ft-icon w-4 h-4 animate-spin" />
                        ) : (
                          <KeyRound className="ft-icon w-4 h-4 text-[#fff4cc]" />
                        )}
                        <span className="font-semibold">
                          {busy ? 'Đang lưu mật khẩu mới...' : 'Cập nhật & Tự động ghi nhớ'}
                        </span>
                      </FairytaleButton>

                      <button
                        type="button"
                        onClick={() => {
                          setResetStage('idle');
                          setErrorMsg(null);
                          setInfoMsg(null);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-1 text-xs text-amber-100/75 hover:text-white transition-colors cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Hủy đặt lại mật khẩu</span>
                      </button>
                    </form>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Subtle Bottom Spacer */}
      <div className="relative z-20 pb-4 text-center pointer-events-none">
        <span className="text-[11px] tracking-wider text-amber-50/55 drop-shadow">
          Khu Vườn Nắng Hạ · Sao lưu tự động gắn liền Gmail
        </span>
      </div>

      {/* Restored Slide-Over Background & Animated Video / GIF Customizer Drawer */}
      <AnimatePresence>
        {bgDrawerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
            onClick={() => setBgDrawerOpen(false)}
          >
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 280 }}
              onClick={(e) => e.stopPropagation()}
              className="gold-frame relative h-full w-full max-w-md overflow-y-auto bg-[#15120c]/92 backdrop-blur-2xl px-5 py-6 sm:px-6 text-white shadow-2xl space-y-5"
            >
              <div className="flex items-center justify-between pb-3 border-b border-amber-200/20">
                <div>
                  <h2 className="text-base font-semibold text-[#fce5a2] flex items-center gap-2">
                    <Palette className="w-4 h-4 text-[#f6d379]" />
                    <span>Tùy chỉnh nền &amp; hoạt ảnh đăng nhập</span>
                  </h2>
                  <p className="text-[11px] text-amber-100/70 mt-0.5">
                    Chọn khung cảnh có sẵn, tải GIF / Video MP4 chuyển động hoặc chỉnh ánh sáng.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBgDrawerOpen(false)}
                  className="p-2 rounded-xl hover:bg-white/10 text-amber-100/80 hover:text-white cursor-pointer"
                  aria-label="Đóng bảng chỉnh nền"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Background Source Tabs */}
              <div className="grid grid-cols-4 gap-1.5 rounded-2xl bg-black/35 p-1.5 border border-amber-200/20 text-[11px]">
                {(
                  [
                    { key: 'preset', label: 'Ảnh mẫu', icon: ImageIcon },
                    { key: 'local', label: 'GIF / Video', icon: Film },
                    { key: 'url', label: 'Link HTTPS', icon: Link2 },
                    { key: 'gradient', label: 'Gradient', icon: Palette },
                  ] as Array<{
                    key: GateBackgroundConfig['bgType'];
                    label: string;
                    icon: React.ComponentType<{ className?: string }>;
                  }>
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = gateBg.bgType === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        setMediaError(null);
                        updateGateBg({ bgType: tab.key });
                      }}
                      className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2 px-1 font-medium transition-all cursor-pointer ${
                        active ? 'gold-pill-active' : 'gold-pill-idle'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Tab 1: Built-in Presets */}
              {gateBg.bgType === 'preset' && (
                <div className="grid grid-cols-2 gap-3">
                  {BACKGROUND_PRESETS.map((p) => {
                    const selected = gateBg.bgPresetId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          updateGateBg({
                            bgType: 'preset',
                            bgPresetId: p.id,
                            bgMediaKind: p.id === 'dreamcore_train' ? 'video' : 'image',
                            bgOverlayOpacity: p.suggestedOverlay,
                          })
                        }
                        className={`group rounded-xl overflow-hidden border text-left transition-all cursor-pointer ${
                          selected
                            ? 'border-[#f8dc92] ring-2 ring-[#f8dc92]/50'
                            : 'border-amber-200/25 hover:border-amber-200/55'
                        }`}
                      >
                        <div
                          className="relative h-20 w-full bg-cover bg-center"
                          style={{
                            backgroundImage: `url(${p.src}), ${p.fallbackGradient}`,
                          }}
                        >
                          {selected && (
                            <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#f6d379] text-[#1c1408] flex items-center justify-center shadow">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <div className="px-2.5 py-2 bg-white/5">
                          <div className="text-xs font-medium text-amber-50 truncate">
                            {p.label}
                          </div>
                          <div className="text-[10px] text-amber-100/65 line-clamp-1 mt-0.5">
                            {p.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Tab 2: Upload Animated GIF / WebP / MP4 / WebM from Device */}
              {gateBg.bgType === 'local' && (
                <div className="gold-frame-soft relative space-y-3 rounded-2xl bg-white/5 p-4">
                  <GoldFrameSparkles density="minimal" />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/gif,image/webp,image/png,image/jpeg,video/mp4,video/webm"
                    onChange={handleUploadAnimatedFile}
                    className="hidden"
                  />
                  <p className="text-xs leading-relaxed text-amber-50/84">
                    Tải trực tiếp ảnh động <strong>.GIF</strong>, <strong>.WebP</strong>, ảnh độ
                    phân giải cao hoặc video lặp <strong>.MP4 / .WebM</strong> (tối đa 25MB) làm
                    hình nền đăng nhập.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <FairytaleButton
                      size="sm"
                      variant="primary"
                      disabled={uploadingMedia}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Film className="ft-icon w-3.5 h-3.5 text-[#fbe4a4]" />
                      <span>
                        {uploadingMedia ? 'Đang tải tệp...' : 'Chọn tệp GIF / Video / Ảnh'}
                      </span>
                    </FairytaleButton>
                    {localGateUrl && (
                      <FairytaleButton
                        size="sm"
                        variant="glass"
                        onClick={() => void handleClearLocalGateMedia()}
                      >
                        <Trash2 className="ft-icon w-3.5 h-3.5" />
                        <span>Gỡ tệp</span>
                      </FairytaleButton>
                    )}
                  </div>
                  {localGateUrl && (
                    <p className="text-[11px] text-emerald-200/85">
                      Đã kích hoạt tệp nền cục bộ ({localGateKind === 'video' ? 'Video chuyển động' : 'Ảnh / GIF'}).
                    </p>
                  )}
                  {mediaError && <p className="text-xs text-red-300">{mediaError}</p>}
                </div>
              )}

              {/* Tab 3: Paste HTTPS URL */}
              {gateBg.bgType === 'url' && (
                <form
                  onSubmit={handleApplyMediaUrl}
                  className="gold-frame-soft relative space-y-3 rounded-2xl bg-white/5 p-4"
                >
                  <GoldFrameSparkles density="minimal" />
                  <label htmlFor="gate-media-url" className="block text-xs font-medium text-amber-50/90">
                    Link HTTPS ảnh động (.gif, .webp) hoặc video (.mp4, .webm)
                  </label>
                  <input
                    id="gate-media-url"
                    type="url"
                    value={urlDraft}
                    onChange={(e) => setUrlDraft(e.target.value)}
                    placeholder="https://example.com/dreamcore-train.mp4"
                    className="gold-input w-full rounded-lg bg-black/35 px-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => updateGateBg({ bgMediaKind: 'image' })}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                          gateBg.bgMediaKind === 'image' ? 'gold-pill-active' : 'gold-pill-idle'
                        }`}
                      >
                        Ảnh / GIF
                      </button>
                      <button
                        type="button"
                        onClick={() => updateGateBg({ bgMediaKind: 'video' })}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                          gateBg.bgMediaKind === 'video' ? 'gold-pill-active' : 'gold-pill-idle'
                        }`}
                      >
                        Video MP4
                      </button>
                    </div>
                    <FairytaleButton type="submit" size="xs" variant="primary">
                      <span>Áp dụng</span>
                    </FairytaleButton>
                  </div>
                  {mediaError && <p className="text-xs text-red-300">{mediaError}</p>}
                </form>
              )}

              {/* Tab 4: Gradients */}
              {gateBg.bgType === 'gradient' && (
                <div className="grid grid-cols-2 gap-3">
                  {GRADIENT_PRESETS.map((g) => {
                    const selected = gateBg.bgGradient === g.css;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => updateGateBg({ bgType: 'gradient', bgGradient: g.css })}
                        className={`rounded-xl overflow-hidden border text-left cursor-pointer ${
                          selected
                            ? 'border-[#f8dc92] ring-2 ring-[#f8dc92]/50'
                            : 'border-amber-200/25'
                        }`}
                      >
                        <div className="h-14 w-full" style={{ backgroundImage: g.css }} />
                        <div className="px-2.5 py-2 text-xs font-medium bg-white/5 truncate">
                          {g.label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Ambient Motion Selector */}
              <div className="space-y-2.5 pt-2 border-t border-amber-200/20">
                <div className="text-xs font-semibold text-amber-50">
                  Hiệu ứng chuyển động nền (Ambient Motion)
                </div>
                <div className="space-y-2">
                  {MOTION_OPTIONS.map((opt) => {
                    const active = gateBg.bgMotion === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => updateGateBg({ bgMotion: opt.key })}
                        className={`w-full text-left rounded-xl px-3.5 py-2.5 cursor-pointer ${
                          active ? 'gold-pill-active' : 'gold-pill-idle'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-medium">
                          <span>{opt.label}</span>
                          {active && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <p className="text-[11px] opacity-80 mt-0.5">{opt.description}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Overlay Darkness & Blur Controls */}
              <div className="space-y-4 pt-2 border-t border-amber-200/20">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-amber-50/90">Độ phủ tối bảo vệ chữ</span>
                    <span className="font-mono tabular-nums text-amber-100/75">
                      {Math.round(gateBg.bgOverlayOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={0.8}
                    step={0.03}
                    value={gateBg.bgOverlayOpacity}
                    onChange={(e) =>
                      updateGateBg({ bgOverlayOpacity: parseFloat(e.target.value) })
                    }
                    className="gold-range w-full cursor-pointer"
                    style={{
                      background: `linear-gradient(to right, #f6d379 0%, #f6d379 ${
                        ((gateBg.bgOverlayOpacity - 0.05) / (0.8 - 0.05)) * 100
                      }%, rgba(255,244,210,0.18) ${
                        ((gateBg.bgOverlayOpacity - 0.05) / (0.8 - 0.05)) * 100
                      }%, rgba(255,244,210,0.18) 100%)`,
                    }}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-amber-50/90">Độ làm mờ nền</span>
                    <span className="font-mono tabular-nums text-amber-100/75">
                      {gateBg.bgBlur === 0 ? '0px · Tự động làm nét' : `${gateBg.bgBlur}px`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={16}
                    step={1}
                    value={gateBg.bgBlur}
                    onChange={(e) => updateGateBg({ bgBlur: parseInt(e.target.value, 10) })}
                    className="gold-range w-full cursor-pointer"
                    style={{
                      background: `linear-gradient(to right, #f6d379 0%, #f6d379 ${
                        (gateBg.bgBlur / 16) * 100
                      }%, rgba(255,244,210,0.18) ${(gateBg.bgBlur / 16) * 100}%, rgba(255,244,210,0.18) 100%)`,
                    }}
                  />
                  <p className="text-[11px] text-amber-100/65 mt-1.5">
                    Bộ lọc tăng nét tự động luôn hoạt động cho ảnh và GIF tải lên khi độ mờ ở 0px.
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-amber-200/20 flex items-center justify-between gap-2">
                <FairytaleButton
                  size="xs"
                  variant="glass"
                  onClick={() => updateGateBg(DEFAULT_GATE_BACKGROUND)}
                >
                  <RotateCcw className="ft-icon w-3 h-3" />
                  <span>Về mặc định Toa Tàu</span>
                </FairytaleButton>
                <FairytaleButton
                  size="sm"
                  variant="primary"
                  onClick={() => setBgDrawerOpen(false)}
                >
                  <span className="font-semibold">Hoàn tất</span>
                </FairytaleButton>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
