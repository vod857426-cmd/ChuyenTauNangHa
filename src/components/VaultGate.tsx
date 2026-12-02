import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Film,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User as UserIcon,
  UserPlus,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  loginAccount,
  registerAccount,
  requestPasswordResetOtp,
  resetPasswordWithOtp,
} from '../lib/accountApi';
import { auth, googleProvider } from '../lib/firebase';
import {
  generateSaltHex,
  hashVaultPassword,
  verifyVaultPassword,
} from '../lib/crypto';
import {
  createUserVaultProfile,
  recordAutoBackupLog,
  updateVaultPassword,
} from '../lib/firestoreVault';
import {
  clearLocalBackgroundBlob,
  loadGateBackgroundPref,
  loadLocalBackgroundMedia,
  saveGateBackgroundPref,
  saveLocalBackgroundBlob,
} from '../lib/localBgStore';
import { DRAWER_SPRING, EASE_OUT_EXPO } from '../lib/motion';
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
import { AVATAR_FRAME_PRESETS, FramedAvatar } from './AvatarFrame';
import {
  DreamcoreTrainPortal,
  IDLE_TRAIN_VIDEO_URL,
  type PortalPhase,
  TRANSITION_DOOR_VIDEO_URL,
} from './DreamcoreTrainPortal';
import { GoldenFoxIcon } from './GoldenFoxLogo';
import {
  CelestialDivider,
  FairytaleButton,
  GoldFrameSparkles,
} from './GoldOrnament';

// Re-export customizable Dreamcore media URL constants for effortless swapping
export { IDLE_TRAIN_VIDEO_URL, TRANSITION_DOOR_VIDEO_URL };

interface VaultGateProps {
  user: User | null;
  authLoading: boolean;
  profile: UserVaultProfile | null;
  profileLoading: boolean;
  onUnlocked: (profile: UserVaultProfile) => void;
  onProfileUpdated: (profile: UserVaultProfile) => void;
}

type ResetStage = 'idle' | 'verifying' | 'form';
type CustomizerTab = 'preset' | 'url' | 'local' | 'gradient';
type GateMode = 'login' | 'register' | 'forgot';

export function VaultGate({
  user,
  authLoading,
  profile,
  profileLoading,
  onUnlocked,
  onProfileUpdated,
}: VaultGateProps) {
  const [gateMode, setGateMode] = useState<GateMode>('login');

  // Account auth fields (Username/Password + Register + Forgot OTP)
  const [accUsername, setAccUsername] = useState('');
  const [accNickname, setAccNickname] = useState('');
  const [accPassword, setAccPassword] = useState('');
  const [accConfirmPassword, setAccConfirmPassword] = useState('');
  const [accLinkedEmail, setAccLinkedEmail] = useState('');
  const [accFrameId, setAccFrameId] = useState('acanthus_crest');
  const [showAccPassword, setShowAccPassword] = useState(false);

  // Forgot password via linked Gmail OTP state
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotStep, setForgotStep] = useState<'request' | 'verify'>('request');
  const [forgotMaskedEmail, setForgotMaskedEmail] = useState('');
  const [forgotOtpCode, setForgotOtpCode] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');

  // Firebase-linked personal password fields
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [hint, setHint] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState<number>(0);
  const [nowTs, setNowTs] = useState<number>(Date.now());
  const [resetStage, setResetStage] = useState<ResetStage>('idle');

  // Stage 1 (idle) -> Stage 2 (cinematic dolly-in + door open + light flood)
  const [portalPhase, setPortalPhase] = useState<PortalPhase>('idle');
  const pendingProfileRef = useRef<UserVaultProfile | null>(null);

  // Live animated background customizer drawer
  const [bgDrawerOpen, setBgDrawerOpen] = useState(false);
  const [gateBg, setGateBg] = useState<GateBackgroundConfig>(() => {
    const loaded = loadGateBackgroundPref(DEFAULT_GATE_BACKGROUND);
    // Upgrade legacy default sunrise preset smoothly to new Dreamcore overgrown train car
    if (loaded.bgType === 'preset' && loaded.bgPresetId === 'sunrise_valley_classic') {
      return { ...loaded, bgPresetId: 'dreamcore_train', bgOverlayOpacity: 0.24 };
    }
    return loaded;
  });
  const [localGateUrl, setLocalGateUrl] = useState<string | null>(null);
  const [localGateKind, setLocalGateKind] = useState<BgMediaKind>('image');
  const [urlDraft, setUrlDraft] = useState<string>(gateBg.bgImageUrl);
  const [mediaError, setMediaError] = useState<string>('');
  const [uploadingMedia, setUploadingMedia] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const isLockedOut = lockoutUntil > nowTs;
  const remainingSec = Math.max(0, Math.ceil((lockoutUntil - nowTs) / 1000));

  useEffect(() => {
    if (!isLockedOut) return;
    const timer = window.setInterval(() => {
      setNowTs(Date.now());
    }, 500);
    return () => window.clearInterval(timer);
  }, [isLockedOut]);

  // Restore user's uploaded animated GIF / WebP / MP4 login backdrop from IndexedDB
  useEffect(() => {
    let activeUrl: string | null = null;
    void loadLocalBackgroundMedia('gate').then((stored) => {
      if (stored) {
        activeUrl = URL.createObjectURL(stored.blob);
        setLocalGateUrl(activeUrl);
        setLocalGateKind(stored.mediaKind);
      }
    });
    return () => {
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, []);

  const updateGateBg = (partial: Partial<GateBackgroundConfig>) => {
    setGateBg((prev) => {
      const next: GateBackgroundConfig = { ...prev, ...partial };
      saveGateBackgroundPref(next);
      return next;
    });
  };

  // Trigger Stage 2 Cinematic Portal Transition before unlocking Workspace
  const launchPortalTransition = (verifiedProfile: UserVaultProfile) => {
    setBgDrawerOpen(false);
    pendingProfileRef.current = verifiedProfile;
    setPortalPhase('transitioning');
  };

  const handlePortalPeak = useCallback(() => {
    if (pendingProfileRef.current) {
      const targetProfile = pendingProfileRef.current;
      pendingProfileRef.current = null;
      onUnlocked(targetProfile);
    }
  }, [onUnlocked]);

  const handleApplyMediaUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setMediaError('');
    const check = validateHttpsImageUrl(urlDraft);
    if (!check.valid || !check.sanitized) {
      setMediaError(
        check.error || 'Vui lòng dán đường dẫn https:// tới ảnh tĩnh, GIF, WebP hoặc video MP4/WebM.'
      );
      return;
    }
    const detectedKind = detectMediaKindFromUrl(check.sanitized);
    updateGateBg({
      bgType: 'url',
      bgImageUrl: check.sanitized,
      bgMediaKind: detectedKind,
      bgBlur: 0,
    });
  };

  const handleUploadAnimatedFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMediaError('');

    const isImage = file.type.startsWith('image/');
    const isVideo = file.type === 'video/mp4' || file.type === 'video/webm';
    if (!isImage && !isVideo) {
      setMediaError('Hỗ trợ ảnh động GIF, WebP, JPG, PNG hoặc video lặp MP4 / WebM.');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setMediaError('Tệp vượt quá giới hạn 25MB. Vui lòng chọn tệp nhẹ hơn.');
      return;
    }

    setUploadingMedia(true);
    try {
      const kind = await saveLocalBackgroundBlob('gate', file);
      if (localGateUrl) URL.revokeObjectURL(localGateUrl);
      const nextObjUrl = URL.createObjectURL(file);
      setLocalGateUrl(nextObjUrl);
      setLocalGateKind(kind);
      updateGateBg({
        bgType: 'local',
        bgMediaKind: kind,
        bgBlur: 0,
        bgMotion: kind === 'video' || file.type === 'image/gif' ? 'none' : gateBg.bgMotion,
      });
    } catch {
      setMediaError('Không thể lưu tệp nền động trên trình duyệt. Vui lòng thử tệp khác.');
    } finally {
      setUploadingMedia(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleClearLocalGateMedia = async () => {
    await clearLocalBackgroundBlob('gate');
    if (localGateUrl) URL.revokeObjectURL(localGateUrl);
    setLocalGateUrl(null);
    setLocalGateKind('image');
    updateGateBg({
      bgType: 'preset',
      bgPresetId: 'dreamcore_train',
      bgMediaKind: 'image',
      bgOverlayOpacity: 0.24,
    });
  };

  const focusPasswordField = () => {
    passwordInputRef.current?.focus();
  };

  const switchGateMode = (nextMode: GateMode) => {
    setGateMode(nextMode);
    setErrorMsg('');
    setInfoMsg('');
    if (nextMode !== 'forgot') {
      setForgotStep('request');
      setForgotOtpCode('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
    }
  };

  const handleAccountLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (!accUsername.trim() || !accPassword) {
      setErrorMsg('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
      return;
    }
    setSubmitting(true);
    try {
      const accountProfile = await loginAccount({
        username: accUsername.trim(),
        password: accPassword,
      });
      setAccPassword('');
      launchPortalTransition(accountProfile);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Đăng nhập thất bại. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAccountRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const cleanUser = accUsername.trim();
    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(cleanUser)) {
      setErrorMsg('Tên đăng nhập dài 3–32 ký tự, chỉ gồm chữ không dấu, số và _ . -');
      return;
    }
    if (accPassword.length < 8) {
      setErrorMsg('Mật khẩu cần tối thiểu 8 ký tự để đảm bảo an toàn tuyệt đối.');
      return;
    }
    if (accPassword !== accConfirmPassword) {
      setErrorMsg('Mật khẩu xác nhận chưa trùng khớp.');
      return;
    }
    if (accLinkedEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(accLinkedEmail.trim())) {
      setErrorMsg('Địa chỉ Gmail liên kết chưa đúng định dạng.');
      return;
    }

    setSubmitting(true);
    try {
      const createdProfile = await registerAccount({
        username: cleanUser,
        nickname: accNickname.trim(),
        password: accPassword,
        linkedEmail: accLinkedEmail.trim(),
        avatarFrameId: accFrameId,
      });
      setAccPassword('');
      setAccConfirmPassword('');
      launchPortalTransition(createdProfile);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể tạo tài khoản lúc này. Vui lòng thử lại.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (!forgotIdentifier.trim()) {
      setErrorMsg('Vui lòng nhập tên đăng nhập hoặc Gmail đã liên kết trước đó.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestPasswordResetOtp(forgotIdentifier.trim());
      setForgotMaskedEmail(res.maskedEmail);
      setForgotStep('verify');
      setInfoMsg(
        `Đã gửi mã xác minh 6 số ngẫu nhiên tới ${res.maskedEmail} (hiệu lực ${res.expiresInMinutes} phút).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể gửi mã xác minh. Vui lòng thử lại.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (!/^\d{6}$/.test(forgotOtpCode.trim())) {
      setErrorMsg('Vui lòng nhập đúng mã xác minh gồm 6 chữ số từ Gmail.');
      return;
    }
    if (forgotNewPassword.length < 8) {
      setErrorMsg('Mật khẩu mới cần tối thiểu 8 ký tự để đảm bảo bảo mật.');
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setErrorMsg('Mật khẩu mới xác nhận chưa trùng khớp.');
      return;
    }

    setSubmitting(true);
    try {
      const accountProfile = await resetPasswordWithOtp({
        identifier: forgotIdentifier.trim(),
        code: forgotOtpCode.trim(),
        newPassword: forgotNewPassword,
      });
      setForgotOtpCode('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setForgotStep('request');
      launchPortalTransition(accountProfile);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể đặt lại mật khẩu. Vui lòng kiểm tra mã.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Bạn đã đóng cửa sổ xác thực Gmail. Vui lòng thử lại.');
      } else {
        setErrorMsg(
          'Không thể xác thực Gmail lúc này. Vui lòng cho phép cửa sổ bật lên và thử lại.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitchAccount = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setPassword('');
    setConfirmPassword('');
    setResetStage('idle');
    await signOut(auth);
  };

  const handleCreatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email) return;
    setErrorMsg('');

    if (password.length < 6) {
      setErrorMsg('Mật khẩu cần tối thiểu 6 ký tự để đảm bảo an toàn.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận chưa trùng khớp.');
      return;
    }

    setSubmitting(true);
    try {
      const salt = generateSaltHex();
      const hash = await hashVaultPassword(password, salt);
      await createUserVaultProfile({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split('@')[0],
        passwordHash: hash,
        passwordSalt: salt,
        passwordHint: hint.trim(),
      });
      await recordAutoBackupLog(user.uid, 'Khởi tạo trang cá nhân & mật khẩu bảo mật', 0);

      const created: UserVaultProfile = {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split('@')[0],
        passwordHash: hash,
        passwordSalt: salt,
        passwordHint: hint.trim(),
      };
      setPassword('');
      setConfirmPassword('');
      onProfileUpdated(created);
      launchPortalTransition(created);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể lưu mật khẩu lúc này. Vui lòng thử lại.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || isLockedOut) return;
    setErrorMsg('');

    if (!password) {
      setErrorMsg('Vui lòng nhập mật khẩu của bạn.');
      return;
    }

    setSubmitting(true);
    try {
      const matched = await verifyVaultPassword(
        password,
        profile.passwordSalt,
        profile.passwordHash
      );
      if (!matched) {
        const nextAttempts = failedAttempts + 1;
        setFailedAttempts(nextAttempts);
        if (nextAttempts >= 5) {
          const until = Date.now() + 15000;
          setLockoutUntil(until);
          setNowTs(Date.now());
          setFailedAttempts(0);
          setErrorMsg('Bạn đã nhập sai nhiều lần. Vui lòng chờ 15 giây trước khi thử lại.');
        } else {
          setErrorMsg(`Mật khẩu chưa chính xác (còn ${5 - nextAttempts} lần thử).`);
        }
        return;
      }

      setPassword('');
      setFailedAttempts(0);
      launchPortalTransition(profile);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartGmailReset = async () => {
    if (!user) return;
    setErrorMsg('');
    setInfoMsg('');
    setResetStage('verifying');
    try {
      await reauthenticateWithPopup(user, googleProvider);
      setPassword('');
      setConfirmPassword('');
      setHint(profile?.passwordHint || '');
      setResetStage('form');
      setInfoMsg('Đã xác thực lại Gmail thành công. Hãy đặt mật khẩu mới cho bạn.');
    } catch {
      setResetStage('idle');
      setErrorMsg('Chưa hoàn tất xác thực lại Gmail. Vui lòng thử lại.');
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;
    setErrorMsg('');

    if (password.length < 6) {
      setErrorMsg('Mật khẩu mới cần tối thiểu 6 ký tự.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận chưa trùng khớp.');
      return;
    }

    setSubmitting(true);
    try {
      const salt = generateSaltHex();
      const hash = await hashVaultPassword(password, salt);
      await updateVaultPassword({
        uid: user.uid,
        passwordHash: hash,
        passwordSalt: salt,
        passwordHint: hint.trim(),
      });
      await recordAutoBackupLog(user.uid, 'Đặt lại mật khẩu qua xác thực Gmail', 0);

      const updated: UserVaultProfile = {
        ...profile,
        passwordHash: hash,
        passwordSalt: salt,
        passwordHint: hint.trim(),
      };
      setPassword('');
      setConfirmPassword('');
      setResetStage('idle');
      onProfileUpdated(updated);
      launchPortalTransition(updated);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể cập nhật mật khẩu. Vui lòng thử lại.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isBusy = authLoading || profileLoading;
  const isTransitioning = portalPhase === 'transitioning';
  const authStepKey = isBusy
    ? 'busy'
    : !user
      ? `account-${gateMode}`
      : !profile
        ? 'create'
        : resetStage === 'form'
          ? 'reset'
          : 'unlock';

  const bgTabs: Array<{ key: CustomizerTab; label: string }> = [
    { key: 'preset', label: 'Cảnh cổ tích' },
    { key: 'local', label: 'Tải GIF / Video' },
    { key: 'url', label: 'Link GIF / MP4' },
    { key: 'gradient', label: 'Dải màu' },
  ];

  return (
    <div className="relative min-h-screen w-full text-white overflow-hidden flex flex-col">
      {/* STAGE 1 & STAGE 2: Dreamcore Overgrown Vintage Train Car + 3D Portal Transition */}
      <DreamcoreTrainPortal
        phase={portalPhase}
        gateBg={gateBg}
        localGateUrl={localGateUrl}
        localGateKind={localGateKind}
        softFocus={!bgDrawerOpen}
        onTransitionPeak={handlePortalPeak}
      />

      {/* Minimalist Top Floating Bar (Fades away smoothly when Stage 2 begins) */}
      <motion.header
        initial={{ opacity: 0, y: -14 }}
        animate={
          isTransitioning
            ? { opacity: 0, y: -24, filter: 'blur(6px)' }
            : { opacity: 1, y: 0, filter: 'blur(0px)' }
        }
        transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
        className={`fixed top-4 sm:top-6 inset-x-0 z-30 px-4 sm:px-6 ${
          isTransitioning ? 'pointer-events-none' : 'pointer-events-none'
        }`}
      >
        <div className="max-w-5xl mx-auto pointer-events-auto">
          <div className="gold-frame flex items-center justify-between gap-4 px-4 sm:px-6 h-14 rounded-2xl bg-[#1a130b]/42 backdrop-blur-md">
            <GoldFrameSparkles density="minimal" />

            <div className="inline-flex items-center gap-2.5 text-amber-50 font-semibold tracking-tight whitespace-nowrap shrink-0">
              <GoldenFoxIcon size={30} />
              <span className="text-sm sm:text-base bg-gradient-to-r from-[#fffdf0] via-[#fce29a] to-[#f2c45e] bg-clip-text text-transparent drop-shadow-[0_1px_6px_rgba(248,214,126,0.32)]">
                Chuyến Tàu Nắng Hạ
              </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <FairytaleButton
                size="sm"
                variant="glass"
                onClick={() => setBgDrawerOpen(true)}
                disabled={isTransitioning}
              >
                <SlidersHorizontal className="ft-icon w-3.5 h-3.5 shrink-0 text-[#f8dc92]" />
                <span>Chỉnh nền động</span>
              </FairytaleButton>

              {!user ? (
                <FairytaleButton
                  size="sm"
                  variant="primary"
                  onClick={() => switchGateMode(gateMode === 'register' ? 'login' : 'register')}
                  disabled={isTransitioning || submitting}
                >
                  <span>{gateMode === 'register' ? 'Đăng nhập' : 'Tạo tài khoản'}</span>
                </FairytaleButton>
              ) : (
                <FairytaleButton
                  size="sm"
                  variant="primary"
                  onClick={focusPasswordField}
                  disabled={isTransitioning || submitting}
                >
                  <span>Nhập mật khẩu</span>
                </FairytaleButton>
              )}
            </div>
          </div>
        </div>
      </motion.header>

      {/* STAGE 1: CENTERED DREAMCORE FROSTED-GLASS LOGIN CARD OVER THE TRAIN AISLE */}
      <main className="relative flex-1 min-h-screen w-full flex items-center justify-center px-4 sm:px-6 pt-24 pb-10">
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.97 }}
          animate={
            isTransitioning
              ? { opacity: 0, scale: 0.91, y: -12, filter: 'blur(8px)' }
              : { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }
          }
          transition={{ duration: 0.44, ease: EASE_OUT_EXPO }}
          className={`w-full max-w-[468px] ${isTransitioning ? 'pointer-events-none' : ''}`}
        >
          <div
            className="gold-frame rounded-3xl backdrop-blur-md p-7 sm:p-9"
            style={{
              background:
                'linear-gradient(180deg, rgba(255, 247, 224, 0.16) 0%, rgba(36, 27, 16, 0.56) 28%, rgba(22, 16, 10, 0.66) 100%)',
            }}
          >
            {/* Victorian Baroque Floral Scrollwork Filigree Frame (Reference Images 1 & 2) */}
            <GoldFrameSparkles density="full" rounded="3xl" />

            {/* Delicate Header Emblem + Subtle Setting Trigger */}
            <div className="flex items-center justify-between gap-3 pb-4 mb-5 border-b border-amber-200/25">
              <div className="text-xs font-medium text-amber-100/90 tracking-wide">
                {!user
                  ? gateMode === 'register'
                    ? '✦ Cổng Toa Tàu · Tạo tài khoản mới'
                    : gateMode === 'forgot'
                      ? '✦ Khôi phục mật khẩu qua Gmail'
                      : '✦ Cổng Toa Tàu · Đăng nhập bảo mật'
                  : !profile
                    ? '✦ Thiết lập mật khẩu lần đầu'
                    : resetStage === 'form'
                      ? '✦ Khôi phục mật khẩu mới'
                      : '✦ Cánh Cửa Không Gian Cá Nhân'}
              </div>
              <FairytaleButton
                size="xs"
                variant="glass"
                onClick={() => setBgDrawerOpen(true)}
                title="Tùy chỉnh hình nền động"
              >
                <Sparkles className="ft-icon w-3 h-3 text-[#f8dc92]" />
                <span>Đổi nền</span>
              </FairytaleButton>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={authStepKey}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
              >
                {isBusy ? (
                  <div className="space-y-4 py-6 text-center">
                    <div className="h-8 w-44 mx-auto rounded-lg bg-amber-100/15 animate-pulse" />
                    <div className="h-4 w-64 mx-auto rounded bg-amber-100/10 animate-pulse" />
                    <div className="h-12 w-full rounded-xl bg-amber-100/15 animate-pulse mt-6" />
                  </div>
                ) : !user ? (
                  <div className="space-y-5">
                    {/* Brand Title & Mode Switcher (Đăng nhập / Tạo tài khoản / Quên mật khẩu) */}
                    <div className="space-y-2 text-center">
                      <div className="flex justify-center pb-0.5">
                        <GoldenFoxIcon size={40} />
                      </div>
                      <h1 className="font-calligraphy text-4xl sm:text-[2.65rem] text-white">
                        Chuyến Tàu Nắng Hạ
                      </h1>
                      <CelestialDivider variant="star" align="center" />
                    </div>

                    {/* Clean 3-Tab Auth Mode Switcher */}
                    <div
                      role="tablist"
                      aria-label="Chế độ truy cập tài khoản"
                      className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl border border-amber-200/28 bg-black/32"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={gateMode === 'login'}
                        onClick={() => switchGateMode('login')}
                        className={`px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-all ${
                          gateMode === 'login'
                            ? 'gold-pill-active font-semibold'
                            : 'text-amber-100/80 hover:text-white'
                        }`}
                      >
                        Đăng nhập
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={gateMode === 'register'}
                        onClick={() => switchGateMode('register')}
                        className={`px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-all ${
                          gateMode === 'register'
                            ? 'gold-pill-active font-semibold'
                            : 'text-amber-100/80 hover:text-white'
                        }`}
                      >
                        Tạo tài khoản
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={gateMode === 'forgot'}
                        onClick={() => switchGateMode('forgot')}
                        className={`px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-all ${
                          gateMode === 'forgot'
                            ? 'gold-pill-active font-semibold'
                            : 'text-amber-100/80 hover:text-white'
                        }`}
                      >
                        Quên mật khẩu
                      </button>
                    </div>

                    {infoMsg && (
                      <div className="text-xs text-left text-emerald-100 bg-emerald-500/25 border border-emerald-300/40 rounded-xl px-4 py-3">
                        {infoMsg}
                      </div>
                    )}

                    {errorMsg && (
                      <div
                        role="alert"
                        className="text-xs text-left text-red-100 bg-red-500/25 border border-red-300/40 rounded-xl px-4 py-3"
                      >
                        {errorMsg}
                      </div>
                    )}

                    {/* TAB 1: LOGIN WITH USERNAME & PASSWORD (+ GOOGLE OPTION) */}
                    {gateMode === 'login' && (
                      <form onSubmit={handleAccountLogin} className="space-y-4">
                        <div className="space-y-3">
                          <div>
                            <label
                              htmlFor="login-username"
                              className="block text-xs font-medium text-amber-50/92 mb-1.5"
                            >
                              Tên đăng nhập
                            </label>
                            <div className="relative">
                              <UserIcon className="w-4 h-4 text-amber-200/65 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                id="login-username"
                                type="text"
                                value={accUsername}
                                onChange={(e) => setAccUsername(e.target.value)}
                                autoComplete="username"
                                required
                                maxLength={32}
                                placeholder="Nhập tên đăng nhập..."
                                className="gold-input w-full rounded-xl bg-black/28 backdrop-blur-sm pl-10 pr-4 py-3 text-sm text-white placeholder:text-amber-100/45 focus:bg-black/38 focus:outline-none"
                              />
                            </div>
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label
                                htmlFor="login-password"
                                className="block text-xs font-medium text-amber-50/92"
                              >
                                Mật khẩu
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  setForgotIdentifier(accUsername.trim());
                                  switchGateMode('forgot');
                                }}
                                className="text-[11px] text-[#fce29f] hover:underline underline-offset-2 cursor-pointer"
                              >
                                Quên mật khẩu?
                              </button>
                            </div>
                            <div className="relative">
                              <input
                                id="login-password"
                                type={showAccPassword ? 'text' : 'password'}
                                value={accPassword}
                                onChange={(e) => setAccPassword(e.target.value)}
                                autoComplete="current-password"
                                required
                                maxLength={128}
                                placeholder="Nhập mật khẩu bảo mật..."
                                className="gold-input w-full rounded-xl bg-black/28 backdrop-blur-sm px-4 py-3 pr-11 text-sm text-white placeholder:text-amber-100/45 focus:bg-black/38 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setShowAccPassword((v) => !v)}
                                aria-label={showAccPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-amber-100/75 hover:text-white cursor-pointer"
                              >
                                {showAccPassword ? (
                                  <EyeOff className="w-4 h-4" />
                                ) : (
                                  <Eye className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>

                        <FairytaleButton
                          type="submit"
                          variant="primary"
                          size="lg"
                          fullWidth
                          disabled={submitting}
                        >
                          <Lock className="ft-icon w-4 h-4 shrink-0 text-[#fbe4a4]" />
                          <span className="font-semibold">
                            {submitting ? 'Đang xác thực...' : 'Đăng nhập & Bước vào'}
                          </span>
                        </FairytaleButton>

                        <div className="relative py-1 flex items-center justify-center">
                          <span className="w-full border-t border-amber-200/20" />
                          <span className="px-3 text-[11px] text-amber-100/65 whitespace-nowrap">
                            hoặc đăng nhập nhanh
                          </span>
                          <span className="w-full border-t border-amber-200/20" />
                        </div>

                        <FairytaleButton
                          variant="glass"
                          size="md"
                          fullWidth
                          disabled={submitting}
                          onClick={handleGoogleSignIn}
                        >
                          <MailCheck className="ft-icon w-4 h-4 shrink-0 text-[#f8dc92]" />
                          <span>Tiếp tục bằng Gmail (Google)</span>
                        </FairytaleButton>
                      </form>
                    )}

                    {/* TAB 2: REGISTER NEW ACCOUNT */}
                    {gateMode === 'register' && (
                      <form onSubmit={handleAccountRegister} className="space-y-3.5">
                        {/* Quick Avatar Frame Preview Strip */}
                        <div className="rounded-2xl border border-amber-200/22 bg-black/26 p-3 flex items-center gap-3.5">
                          <FramedAvatar
                            frameId={accFrameId}
                            displayName={accNickname || accUsername}
                            size="md"
                          />
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <div className="text-xs font-medium text-amber-50">
                              Chọn khung Avatar khởi đầu
                            </div>
                            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                              {AVATAR_FRAME_PRESETS.slice(0, 6).map((f) => (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={() => setAccFrameId(f.id)}
                                  className={`px-2 py-1 rounded-lg text-[10px] whitespace-nowrap cursor-pointer ${
                                    accFrameId === f.id
                                      ? 'gold-pill-active font-semibold'
                                      : 'gold-pill-idle'
                                  }`}
                                >
                                  {f.name}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label
                              htmlFor="reg-username"
                              className="block text-xs font-medium text-amber-50/92 mb-1"
                            >
                              Tên đăng nhập *
                            </label>
                            <input
                              id="reg-username"
                              type="text"
                              value={accUsername}
                              onChange={(e) => setAccUsername(e.target.value)}
                              autoComplete="username"
                              required
                              minLength={3}
                              maxLength={32}
                              placeholder="vd: cameo_sun"
                              className="gold-input w-full rounded-xl bg-black/28 px-3.5 py-2.5 text-sm text-white placeholder:text-amber-100/42 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="reg-nickname"
                              className="block text-xs font-medium text-amber-50/92 mb-1"
                            >
                              Nickname (không bắt buộc)
                            </label>
                            <input
                              id="reg-nickname"
                              type="text"
                              value={accNickname}
                              onChange={(e) => setAccNickname(e.target.value)}
                              maxLength={60}
                              placeholder="vd: Cá Mèo Nắng Hạ"
                              className="gold-input w-full rounded-xl bg-black/28 px-3.5 py-2.5 text-sm text-white placeholder:text-amber-100/42 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label
                              htmlFor="reg-password"
                              className="block text-xs font-medium text-amber-50/92 mb-1"
                            >
                              Mật khẩu * (tối thiểu 8 ký tự)
                            </label>
                            <div className="relative">
                              <input
                                id="reg-password"
                                type={showAccPassword ? 'text' : 'password'}
                                value={accPassword}
                                onChange={(e) => setAccPassword(e.target.value)}
                                autoComplete="new-password"
                                required
                                minLength={8}
                                maxLength={128}
                                placeholder="Tối thiểu 8 ký tự..."
                                className="gold-input w-full rounded-xl bg-black/28 px-3.5 py-2.5 pr-9 text-sm text-white placeholder:text-amber-100/42 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setShowAccPassword((v) => !v)}
                                aria-label={showAccPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-amber-100/75 hover:text-white cursor-pointer"
                              >
                                {showAccPassword ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="reg-confirm-password"
                              className="block text-xs font-medium text-amber-50/92 mb-1"
                            >
                              Nhập lại mật khẩu *
                            </label>
                            <input
                              id="reg-confirm-password"
                              type={showAccPassword ? 'text' : 'password'}
                              value={accConfirmPassword}
                              onChange={(e) => setAccConfirmPassword(e.target.value)}
                              autoComplete="new-password"
                              required
                              minLength={8}
                              maxLength={128}
                              placeholder="Xác nhận mật khẩu..."
                              className="gold-input w-full rounded-xl bg-black/28 px-3.5 py-2.5 text-sm text-white placeholder:text-amber-100/42 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="reg-linked-email"
                            className="flex items-center gap-1.5 text-xs font-medium text-amber-50/92 mb-1"
                          >
                            <Mail className="w-3.5 h-3.5 text-[#f8dc92]" />
                            <span>Liên kết Gmail (để lấy lại mật khẩu nếu quên)</span>
                          </label>
                          <input
                            id="reg-linked-email"
                            type="email"
                            value={accLinkedEmail}
                            onChange={(e) => setAccLinkedEmail(e.target.value)}
                            autoComplete="email"
                            maxLength={254}
                            placeholder="tenban@gmail.com (khuyên dùng để khôi phục)"
                            className="gold-input w-full rounded-xl bg-black/28 px-3.5 py-2.5 text-sm text-white placeholder:text-amber-100/42 focus:outline-none"
                          />
                          <p className="mt-1 text-[11px] leading-relaxed text-amber-100/70">
                            Mật khẩu được băm bảo mật một chiều phía máy chủ. Chỉ tài khoản đã liên
                            kết Gmail mới có thể nhận mã xác minh 6 số khi quên mật khẩu.
                          </p>
                        </div>

                        <FairytaleButton
                          type="submit"
                          variant="primary"
                          size="lg"
                          fullWidth
                          disabled={submitting}
                        >
                          <UserPlus className="ft-icon w-4 h-4 shrink-0 text-[#fbe4a4]" />
                          <span className="font-semibold">
                            {submitting ? 'Đang khởi tạo an toàn...' : 'Tạo tài khoản & Bước vào'}
                          </span>
                        </FairytaleButton>
                      </form>
                    )}

                    {/* TAB 3: FORGOT PASSWORD VIA LINKED GMAIL 6-DIGIT VERIFICATION CODE */}
                    {gateMode === 'forgot' &&
                      (forgotStep === 'request' ? (
                        <form onSubmit={handleRequestForgotOtp} className="space-y-4">
                          <p className="text-xs leading-relaxed text-amber-100/82 text-center">
                            Nhập tên đăng nhập (hoặc Gmail đã liên kết từ trước). Hệ thống sẽ gửi{' '}
                            <strong className="text-[#fce29f]">mã xác minh 6 số ngẫu nhiên</strong>{' '}
                            qua địa chỉ Gmail đã liên kết với tài khoản.
                          </p>

                          <div>
                            <label
                              htmlFor="forgot-identifier"
                              className="block text-xs font-medium text-amber-50/92 mb-1.5"
                            >
                              Tên đăng nhập hoặc Gmail đã liên kết
                            </label>
                            <input
                              id="forgot-identifier"
                              type="text"
                              value={forgotIdentifier}
                              onChange={(e) => setForgotIdentifier(e.target.value)}
                              required
                              maxLength={254}
                              placeholder="Nhập tên đăng nhập hoặc Gmail..."
                              className="gold-input w-full rounded-xl bg-black/28 px-4 py-3 text-sm text-white placeholder:text-amber-100/45 focus:outline-none"
                            />
                          </div>

                          <FairytaleButton
                            type="submit"
                            variant="primary"
                            size="lg"
                            fullWidth
                            disabled={submitting}
                          >
                            <Send className="ft-icon w-4 h-4 shrink-0 text-[#fbe4a4]" />
                            <span className="font-semibold">
                              {submitting ? 'Đang gửi mã qua Gmail...' : 'Gửi mã xác minh qua Gmail'}
                            </span>
                          </FairytaleButton>

                          <div className="flex justify-center pt-1">
                            <button
                              type="button"
                              onClick={() => switchGateMode('login')}
                              className="inline-flex items-center gap-1.5 text-xs text-amber-100/80 hover:text-white cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                              <span>Quay lại đăng nhập</span>
                            </button>
                          </div>
                        </form>
                      ) : (
                        <form onSubmit={handleVerifyResetOtp} className="space-y-3.5">
                          <p className="text-xs text-amber-100/85 text-center">
                            Nhập mã 6 số đã gửi tới{' '}
                            <strong className="text-[#fce29f]">{forgotMaskedEmail}</strong> để tạo
                            lại mật khẩu mới.
                          </p>

                          <div>
                            <label
                              htmlFor="forgot-otp"
                              className="block text-xs font-medium text-amber-50/92 mb-1"
                            >
                              Mã xác minh 6 số
                            </label>
                            <input
                              id="forgot-otp"
                              type="text"
                              inputMode="numeric"
                              pattern="\d{6}"
                              maxLength={6}
                              required
                              value={forgotOtpCode}
                              onChange={(e) =>
                                setForgotOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="000000"
                              className="gold-input w-full rounded-xl bg-black/32 px-4 py-3 text-center text-lg font-mono tracking-[0.45em] text-[#fff4cc] placeholder:text-amber-100/30 focus:outline-none"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label
                                htmlFor="forgot-new-pw"
                                className="block text-xs font-medium text-amber-50/92 mb-1"
                              >
                                Mật khẩu mới (≥ 8 ký tự)
                              </label>
                              <input
                                id="forgot-new-pw"
                                type="password"
                                minLength={8}
                                maxLength={128}
                                required
                                value={forgotNewPassword}
                                onChange={(e) => setForgotNewPassword(e.target.value)}
                                placeholder="Nhập mật khẩu mới..."
                                className="gold-input w-full rounded-xl bg-black/28 px-3.5 py-2.5 text-sm text-white placeholder:text-amber-100/42 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="forgot-confirm-pw"
                                className="block text-xs font-medium text-amber-50/92 mb-1"
                              >
                                Xác nhận mật khẩu mới
                              </label>
                              <input
                                id="forgot-confirm-pw"
                                type="password"
                                minLength={8}
                                maxLength={128}
                                required
                                value={forgotConfirmPassword}
                                onChange={(e) => setForgotConfirmPassword(e.target.value)}
                                placeholder="Nhập lại mật khẩu..."
                                className="gold-input w-full rounded-xl bg-black/28 px-3.5 py-2.5 text-sm text-white placeholder:text-amber-100/42 focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 pt-1">
                            <FairytaleButton
                              type="submit"
                              variant="primary"
                              size="md"
                              fullWidth
                              disabled={submitting}
                              className="flex-1"
                            >
                              <ShieldCheck className="ft-icon w-4 h-4 text-[#fbe4a4]" />
                              <span className="font-semibold">
                                {submitting ? 'Đang xác minh...' : 'Xác minh & Đặt mật khẩu mới'}
                              </span>
                            </FairytaleButton>
                            <FairytaleButton
                              variant="glass"
                              size="md"
                              onClick={() => {
                                setForgotStep('request');
                                setErrorMsg('');
                              }}
                            >
                              <span>Gửi lại</span>
                            </FairytaleButton>
                          </div>
                        </form>
                      ))}
                  </div>
                ) : !profile ? (
                  /* STEP 2: Create Personal Vault Password */
                  <form onSubmit={handleCreatePassword} className="space-y-5">
                    <div className="space-y-1.5 text-center">
                      <h1 className="font-calligraphy text-4xl text-white">Tạo mật khẩu</h1>
                      <CelestialDivider variant="sparkle" align="center" />
                      <p className="text-xs text-amber-100/84 truncate pt-0.5">
                        Gmail xác thực:{' '}
                        <span className="text-white font-medium">{user.email}</span>
                      </p>
                    </div>

                    {errorMsg && (
                      <div
                        role="alert"
                        className="text-xs text-red-100 bg-red-500/25 border border-red-300/40 rounded-xl px-4 py-3"
                      >
                        {errorMsg}
                      </div>
                    )}

                    <div className="space-y-3.5">
                      <div>
                        <label
                          htmlFor="create-password"
                          className="block text-xs font-medium text-amber-50/92 mb-1.5"
                        >
                          Mật khẩu (tối thiểu 6 ký tự)
                        </label>
                        <div className="relative">
                          <input
                            ref={passwordInputRef}
                            id="create-password"
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            autoComplete="new-password"
                            required
                            minLength={6}
                            maxLength={128}
                            placeholder="Nhập mật khẩu bảo vệ..."
                            className="gold-input w-full rounded-xl bg-black/28 backdrop-blur-sm px-4 py-3 pr-11 text-sm text-white placeholder:text-amber-100/45 focus:bg-black/38 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-amber-100/75 hover:text-white cursor-pointer"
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
                          htmlFor="confirm-password"
                          className="block text-xs font-medium text-amber-50/92 mb-1.5"
                        >
                          Nhập lại mật khẩu
                        </label>
                        <input
                          id="confirm-password"
                          type={showPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          maxLength={128}
                          placeholder="Xác nhận lại mật khẩu..."
                          className="gold-input w-full rounded-xl bg-black/28 backdrop-blur-sm px-4 py-3 text-sm text-white placeholder:text-amber-100/45 focus:bg-black/38 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="password-hint"
                          className="block text-xs font-medium text-amber-50/92 mb-1.5"
                        >
                          Gợi ý mật khẩu (không bắt buộc)
                        </label>
                        <input
                          id="password-hint"
                          type="text"
                          value={hint}
                          onChange={(e) => setHint(e.target.value)}
                          maxLength={120}
                          placeholder="Ví dụ: Tên Creator yêu thích đầu tiên..."
                          className="gold-input w-full rounded-xl bg-black/28 backdrop-blur-sm px-4 py-3 text-sm text-white placeholder:text-amber-100/45 focus:bg-black/38 focus:outline-none"
                        />
                      </div>
                    </div>

                    <FairytaleButton
                      type="submit"
                      variant="primary"
                      size="lg"
                      fullWidth
                      disabled={submitting}
                    >
                      <ShieldCheck className="ft-icon w-4 h-4 shrink-0 text-[#fbe4a4]" />
                      <span className="font-semibold">
                        {submitting ? 'Đang mã hóa và mở cổng...' : 'Tạo mật khẩu & Bước vào'}
                      </span>
                    </FairytaleButton>

                    <div className="pt-2 flex items-center justify-between text-xs text-amber-100/75">
                      <span>Tự khóa sau mỗi lượt truy cập</span>
                      <FairytaleButton size="xs" variant="glass" onClick={handleSwitchAccount}>
                        <span>Đổi Gmail</span>
                      </FairytaleButton>
                    </div>
                  </form>
                ) : resetStage === 'form' ? (
                  /* STEP 3B: Verified Gmail Reset Form */
                  <form onSubmit={handleConfirmResetPassword} className="space-y-5">
                    <div className="space-y-1 text-center">
                      <h1 className="font-calligraphy text-4xl text-white">Đặt mật khẩu mới</h1>
                      <CelestialDivider variant="moon" align="center" />
                      <p className="text-xs text-amber-100/80 truncate">{user.email}</p>
                    </div>

                    {infoMsg && (
                      <div className="text-xs text-emerald-100 bg-emerald-500/25 border border-emerald-300/40 rounded-xl px-4 py-3">
                        {infoMsg}
                      </div>
                    )}
                    {errorMsg && (
                      <div
                        role="alert"
                        className="text-xs text-red-100 bg-red-500/25 border border-red-300/40 rounded-xl px-4 py-3"
                      >
                        {errorMsg}
                      </div>
                    )}

                    <div className="space-y-3.5">
                      <div>
                        <label
                          htmlFor="reset-password"
                          className="block text-xs font-medium text-amber-50/92 mb-1.5"
                        >
                          Mật khẩu mới
                        </label>
                        <div className="relative">
                          <input
                            ref={passwordInputRef}
                            id="reset-password"
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            autoComplete="new-password"
                            required
                            minLength={6}
                            maxLength={128}
                            placeholder="Nhập mật khẩu mới..."
                            className="gold-input w-full rounded-xl bg-black/28 backdrop-blur-sm px-4 py-3 pr-11 text-sm text-white placeholder:text-amber-100/45 focus:bg-black/38 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-amber-100/75 hover:text-white cursor-pointer"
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
                          htmlFor="reset-confirm"
                          className="block text-xs font-medium text-amber-50/92 mb-1.5"
                        >
                          Xác nhận mật khẩu mới
                        </label>
                        <input
                          id="reset-confirm"
                          type={showPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          maxLength={128}
                          placeholder="Nhập lại mật khẩu mới..."
                          className="gold-input w-full rounded-xl bg-black/28 backdrop-blur-sm px-4 py-3 text-sm text-white placeholder:text-amber-100/45 focus:bg-black/38 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="reset-hint"
                          className="block text-xs font-medium text-amber-50/92 mb-1.5"
                        >
                          Gợi ý mật khẩu
                        </label>
                        <input
                          id="reset-hint"
                          type="text"
                          value={hint}
                          onChange={(e) => setHint(e.target.value)}
                          maxLength={120}
                          placeholder="Gợi ý ngắn giúp bạn nhớ..."
                          className="gold-input w-full rounded-xl bg-black/28 backdrop-blur-sm px-4 py-3 text-sm text-white placeholder:text-amber-100/45 focus:bg-black/38 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 pt-1">
                      <FairytaleButton
                        type="submit"
                        variant="primary"
                        size="md"
                        fullWidth
                        disabled={submitting}
                        className="flex-1"
                      >
                        <span className="font-semibold">
                          {submitting ? 'Đang cập nhật...' : 'Lưu & Mở cổng'}
                        </span>
                      </FairytaleButton>
                      <FairytaleButton
                        variant="glass"
                        size="md"
                        onClick={() => {
                          setResetStage('idle');
                          setErrorMsg('');
                          setInfoMsg('');
                        }}
                      >
                        <span>Quay lại</span>
                      </FairytaleButton>
                    </div>
                  </form>
                ) : (
                  /* STEP 3A: Returning User — Password Required on Every Visit */
                  <form onSubmit={handleUnlockSubmit} className="space-y-5">
                    <div className="space-y-1.5 text-center">
                      <div className="flex justify-center pb-1">
                        <FramedAvatar
                          uid={profile.uid}
                          avatarSrc={profile.avatarDataUrl}
                          frameId={profile.avatarFrameId || 'acanthus_crest'}
                          customFrames={profile.customFrames}
                          displayName={profile.nickname || profile.displayName || user.email || ''}
                          size="md"
                        />
                      </div>
                      <h1 className="font-calligraphy text-4xl sm:text-[2.7rem] text-white">
                        Nhập mật khẩu
                      </h1>
                      <CelestialDivider variant="star" align="center" />
                      <p className="text-xs leading-relaxed text-amber-100/86 pt-0.5">
                        Xin chào{' '}
                        <span className="font-semibold text-white">
                          {profile.nickname || profile.displayName || user.email}
                        </span>{' '}
                        · <span className="break-all text-amber-100/75">{user.email}</span>
                      </p>
                    </div>

                    {errorMsg && (
                      <div
                        role="alert"
                        className="text-xs text-red-100 bg-red-500/25 border border-red-300/40 rounded-xl px-4 py-3"
                      >
                        {errorMsg}
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="unlock-password"
                        className="block text-xs font-medium text-amber-50/92 mb-1.5"
                      >
                        Mật khẩu cá nhân
                      </label>
                      <div className="relative">
                        <input
                          ref={passwordInputRef}
                          id="unlock-password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          autoFocus
                          autoComplete="current-password"
                          disabled={isLockedOut}
                          placeholder="Nhập mật khẩu để mở cửa toa tàu..."
                          className="gold-input w-full rounded-xl bg-black/28 backdrop-blur-sm px-4 py-3.5 pr-11 text-sm text-white placeholder:text-amber-100/48 focus:bg-black/40 focus:outline-none disabled:opacity-50"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-amber-100/75 hover:text-white cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      {profile.passwordHint && (
                        <p className="mt-2 text-xs text-amber-100/82">
                          Gợi ý: <span className="text-white">{profile.passwordHint}</span>
                        </p>
                      )}
                    </div>

                    <div className="pt-1">
                      <FairytaleButton
                        type="submit"
                        variant="primary"
                        size="lg"
                        fullWidth
                        disabled={submitting || isLockedOut}
                      >
                        <Lock className="ft-icon w-4 h-4 shrink-0 text-[#fbe4a4]" />
                        <span className="font-semibold">
                          {isLockedOut
                            ? `Thử lại sau ${remainingSec} giây`
                            : submitting
                              ? 'Đang mở cánh cửa...'
                              : 'Bước vào'}
                        </span>
                      </FairytaleButton>
                    </div>

                    <div className="pt-4 border-t border-amber-200/22 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                      <FairytaleButton
                        size="xs"
                        variant="glass"
                        disabled={resetStage === 'verifying'}
                        onClick={handleStartGmailReset}
                      >
                        {resetStage === 'verifying' ? (
                          <RefreshCw className="ft-icon w-3 h-3 animate-spin" />
                        ) : (
                          <KeyRound className="ft-icon w-3 h-3 text-[#f8dc92]" />
                        )}
                        <span>Quên mật khẩu</span>
                      </FairytaleButton>

                      <FairytaleButton size="xs" variant="glass" onClick={handleSwitchAccount}>
                        <LogOut className="ft-icon w-3 h-3 text-[#f8dc92]" />
                        <span>Đổi Gmail</span>
                      </FairytaleButton>
                    </div>
                  </form>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>
      </main>

      {/* LIVE ANIMATED BACKGROUND CUSTOMIZER DRAWER */}
      <AnimatePresence>
        {bgDrawerOpen && !isTransitioning && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
            className="fixed inset-0 z-50 flex justify-end bg-black/48 backdrop-blur-[2px]"
            onClick={(e) => {
              if (e.target === e.currentTarget) setBgDrawerOpen(false);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Tùy chỉnh hình nền động màn hình đăng nhập"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={DRAWER_SPRING}
              className="relative w-full max-w-md h-full overflow-y-auto bg-[#17120c]/92 backdrop-blur-2xl border-l border-amber-200/45 text-white p-6 space-y-6 shadow-[0_0_45px_rgba(246,210,122,0.22)]"
            >
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-amber-200/25">
                <div>
                  <h2 className="font-calligraphy text-3xl text-white">Tùy chỉnh nền động</h2>
                  <p className="text-xs text-amber-100/74 mt-0.5">
                    Toa tàu Dreamcore, ảnh thiên nhiên, GIF/WebP động hoặc video MP4 lặp
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBgDrawerOpen(false)}
                  aria-label="Đóng bảng tùy chỉnh nền"
                  className="gold-pill-idle p-2 rounded-full cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Source Type Tabs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {bgTabs.map((tab) => {
                  const active = gateBg.bgType === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => updateGateBg({ bgType: tab.key })}
                      className={`px-2.5 py-2 text-xs font-medium rounded-xl cursor-pointer whitespace-nowrap ${
                        active ? 'gold-pill-active font-semibold' : 'gold-pill-idle'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Tab 1: Dreamcore & Nature Presets */}
              {gateBg.bgType === 'preset' && (
                <div className="grid grid-cols-2 gap-3">
                  {BACKGROUND_PRESETS.map((preset) => {
                    const selected = gateBg.bgPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          updateGateBg({
                            bgType: 'preset',
                            bgPresetId: preset.id,
                            bgMediaKind: 'image',
                            bgOverlayOpacity: preset.suggestedOverlay,
                          })
                        }
                        className={`text-left rounded-xl overflow-hidden border cursor-pointer ${
                          selected
                            ? 'border-[#f8dc92] ring-2 ring-[#f8dc92]/50'
                            : 'border-amber-200/25 hover:border-[#f8dc92]/70'
                        }`}
                      >
                        <div className="relative aspect-[16/10] w-full overflow-hidden">
                          <img
                            src={preset.src}
                            alt={preset.label}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          {selected && (
                            <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#f8dc92] text-[#221404] flex items-center justify-center shadow">
                              <Check className="w-3 h-3" />
                            </div>
                          )}
                        </div>
                        <div className="p-2.5 bg-white/5">
                          <div className="text-xs font-medium truncate text-amber-50">
                            {preset.label}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Tab 2: Upload Animated GIF / WebP / MP4 / WebM from Device */}
              {gateBg.bgType === 'local' && (
                <div className="gold-frame-soft space-y-3 rounded-2xl bg-white/5 p-4">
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
                  {mediaError && <p className="text-xs text-red-300">{mediaError}</p>}
                </div>
              )}

              {/* Tab 3: Paste HTTPS URL */}
              {gateBg.bgType === 'url' && (
                <form
                  onSubmit={handleApplyMediaUrl}
                  className="gold-frame-soft space-y-3 rounded-2xl bg-white/5 p-4"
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
