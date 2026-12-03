import React, { useEffect, useState } from 'react';
import { getRedirectResult, onAuthStateChanged, type User } from 'firebase/auth';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { ButterflyCursor } from './components/ButterflyCursor';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MusicPlayerWidget } from './components/MusicPlayerWidget';
import { VaultGate } from './components/VaultGate';
import { Workspace } from './components/Workspace';
import { logoutAccount } from './lib/accountApi';
import { auth } from './lib/firebase';
import {
  getUserVaultProfile,
  migrateLegacyUserItemsToShared,
  subscribeAppearanceSettings,
} from './lib/firestoreVault';
import { gatherAllRecoverableVaultData } from './lib/legacyCloudRecovery';
import {
  clearRememberedVaultUnlock,
  loadLocalAvatarPrefs,
} from './lib/localBgStore';
import {
  DEFAULT_APPEARANCE_LIGHT,
  FONT_OPTIONS,
  getFontCss,
  getHeadingFontOption,
} from './lib/theme';
import type {
  AppearanceSettings,
  FontFamilyKey,
  FontScaleKey,
  HeadingFontKey,
  UserVaultProfile,
} from './types/vault';

const HEADING_FONT_STORAGE_KEY = 'atelier_heading_font_v1';
const TYPOGRAPHY_STORAGE_KEY = 'atelier_typography_prefs_v1';

interface CachedTypography {
  fontFamily: FontFamilyKey;
  headingFont: HeadingFontKey;
  fontScale: FontScaleKey;
}

const VALID_FONT_FAMILIES = new Set<string>([
  ...FONT_OPTIONS.map((f) => f.key),
  'manrope',
]);

function readCachedTypography(): CachedTypography {
  const fallback: CachedTypography = {
    fontFamily: DEFAULT_APPEARANCE_LIGHT.fontFamily,
    headingFont: 'greatvibes',
    fontScale: DEFAULT_APPEARANCE_LIGHT.fontScale,
  };

  try {
    const raw = window.localStorage.getItem(TYPOGRAPHY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CachedTypography>;
      const fontFamily =
        typeof parsed.fontFamily === 'string' && VALID_FONT_FAMILIES.has(parsed.fontFamily)
          ? (parsed.fontFamily as FontFamilyKey)
          : fallback.fontFamily;
      const headingFont = parsed.headingFont
        ? getHeadingFontOption(parsed.headingFont as HeadingFontKey).key
        : fallback.headingFont;
      const fontScale: FontScaleKey =
        parsed.fontScale === 'sm' || parsed.fontScale === 'md' || parsed.fontScale === 'lg'
          ? parsed.fontScale
          : fallback.fontScale;
      return { fontFamily, headingFont, fontScale };
    }
    const legacyHeading = window.localStorage.getItem(HEADING_FONT_STORAGE_KEY);
    if (legacyHeading) {
      return {
        ...fallback,
        headingFont: getHeadingFontOption(legacyHeading as HeadingFontKey).key,
      };
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authRedirectError, setAuthRedirectError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserVaultProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  // Active unlocked session (Gmail + verified personal vault password)
  const [unlockedProfile, setUnlockedProfile] = useState<UserVaultProfile | null>(null);
  // Stage 3 blinding white-gold veil that smoothly dissolves to reveal Workspace after train doors open
  const [portalRevealVeil, setPortalRevealVeil] = useState(false);

  const [appearance, setAppearance] = useState<Omit<AppearanceSettings, 'uid' | 'updatedAt'>>(() => {
    const typo = readCachedTypography();
    return {
      ...DEFAULT_APPEARANCE_LIGHT,
      fontFamily: typo.fontFamily,
      headingFont: typo.headingFont,
      fontScale: typo.fontScale,
    };
  });

  // Normalize legacy "/chuyen-tau-nang-ha" path back to root "/" while preserving OAuth query/hash params
  useEffect(() => {
    try {
      const { pathname, search, hash } = window.location;
      const isReserved = pathname.startsWith('/__/') || pathname.startsWith('/api/');
      const isOAuthCallback =
        search.includes('code=') ||
        search.includes('state=') ||
        search.includes('apiKey=') ||
        hash.includes('access_token=');
      if (
        !isReserved &&
        !isOAuthCallback &&
        (pathname === '/chuyen-tau-nang-ha' || pathname.startsWith('/chuyen-tau-nang-ha/'))
      ) {
        window.history.replaceState(null, '', `/${search}${hash}`);
      }
    } catch {
      // ignore restricted history environments
    }
  }, []);

  // Complete any redirect-based Gmail sign-in only when a redirect sign-in was actually initiated
  useEffect(() => {
    let pendingRedirect = false;
    try {
      pendingRedirect = window.sessionStorage.getItem('atelier_oauth_redirect_pending') === '1';
      if (pendingRedirect) {
        window.sessionStorage.removeItem('atelier_oauth_redirect_pending');
      }
    } catch {
      pendingRedirect = false;
    }
    if (!pendingRedirect) return;

    let active = true;
    void getRedirectResult(auth).catch((err: unknown) => {
      if (!active) return;
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/unauthorized-domain') {
        const host = window.location.hostname || 'tên miền hiện tại';
        setAuthRedirectError(
          `Tên miền "${host}" chưa được thêm vào Authorized Domains trong Firebase Authentication.`
        );
      } else if (code && code !== 'auth/no-auth-event') {
        setAuthRedirectError(`Không thể hoàn tất đăng nhập Gmail (${code}). Vui lòng thử lại.`);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Pre-scan browser IndexedDB (firebaseLocalStorageDb & atelier_prompt_local_assets) on startup
  // so all legacy prompts, commands, links, chat themes & uploaded images are backed up immediately
  useEffect(() => {
    void gatherAllRecoverableVaultData('shared').catch(() => {});
  }, []);

  // Observe Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);

      if (!nextUser) {
        setProfile(null);
        setProfileLoading(false);
        setUnlockedProfile(null);
        return;
      }

      // Immediately sync any recovered items & uploaded images into shared cloud storage
      void migrateLegacyUserItemsToShared(nextUser.uid, []).catch(() => {});

      setProfileLoading(true);
      try {
        const fetched = await getUserVaultProfile(nextUser.uid);
        if (fetched) {
          const localPrefs = loadLocalAvatarPrefs(nextUser.uid);
          setProfile({
            ...fetched,
            authMode: 'firebase',
            nickname: localPrefs.nickname || fetched.displayName,
            avatarFrameId: localPrefs.avatarFrameId || 'acanthus_crest',
            customFrames: localPrefs.customFrames || [],
          });
        } else {
          setProfile(null);
        }
      } catch {
        setProfile(null);
      } finally {
        setProfileLoading(false);
      }
    });

    return () => unsub();
  }, []);

  // Subscribe to Firestore appearance only after the Gmail user's vault profile exists
  // (avoids PERMISSION_DENIED on /users/{uid}/appearance/current for brand-new Gmail accounts)
  useEffect(() => {
    if (!user || !profile || unlockedProfile?.authMode === 'account') return;

    const unsub = subscribeAppearanceSettings(
      user.uid,
      (saved) => {
        if (saved) {
          const { uid: _uid, updatedAt: _updatedAt, ...rest } = saved;
          setAppearance({
            ...DEFAULT_APPEARANCE_LIGHT,
            ...rest,
          });
        }
      },
      () => {
        // Silently ignore if appearance document does not exist yet
      }
    );

    return () => unsub();
  }, [user, profile?.uid, unlockedProfile?.authMode]);

  // Apply selected body font, large display heading font & typography scale cleanly to root
  // and cache them so even signed-out login views inherit the customized typography
  useEffect(() => {
    const fontCss = getFontCss(appearance.fontFamily);
    const headingOpt = getHeadingFontOption(appearance.headingFont);
    const scalePx =
      appearance.fontScale === 'sm' ? '14px' : appearance.fontScale === 'lg' ? '18px' : '16px';
    document.documentElement.style.setProperty('--vault-font-family', fontCss);
    document.documentElement.style.setProperty('--vault-font', fontCss);
    document.documentElement.style.setProperty('--vault-heading-font', headingOpt.cssFamily);
    document.documentElement.style.setProperty('--vault-heading-weight', String(headingOpt.fontWeight));
    document.documentElement.style.setProperty('--vault-heading-tracking', headingOpt.letterSpacing);
    document.documentElement.style.fontFamily = fontCss;
    document.documentElement.style.fontSize = scalePx;
    try {
      window.localStorage.setItem(HEADING_FONT_STORAGE_KEY, headingOpt.key);
      window.localStorage.setItem(
        TYPOGRAPHY_STORAGE_KEY,
        JSON.stringify({
          fontFamily: appearance.fontFamily,
          headingFont: headingOpt.key,
          fontScale: appearance.fontScale,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [appearance.fontFamily, appearance.headingFont, appearance.fontScale]);

  // Automatically clear Stage 3 radiant veil after smooth dissolve into Workspace
  useEffect(() => {
    if (!portalRevealVeil) return;
    const t = window.setTimeout(() => setPortalRevealVeil(false), 1250);
    return () => window.clearTimeout(t);
  }, [portalRevealVeil]);

  const handleLockVault = () => {
    if (unlockedProfile?.authMode === 'account') {
      void logoutAccount();
    }
    if (user?.uid) {
      clearRememberedVaultUnlock(user.uid);
    }
    setUnlockedProfile(null);
    setPortalRevealVeil(false);
    const typo = readCachedTypography();
    setAppearance({
      ...DEFAULT_APPEARANCE_LIGHT,
      fontFamily: typo.fontFamily,
      headingFont: typo.headingFont,
      fontScale: typo.fontScale,
    });
  };

  const handleProfileUpdated = (next: UserVaultProfile) => {
    if (next.authMode === 'account') {
      setUnlockedProfile(next);
    } else {
      setProfile(next);
      setUnlockedProfile((prev) => (prev ? next : prev));
    }
  };

  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <ButterflyCursor />
        <MusicPlayerWidget />
        {unlockedProfile ? (
          <motion.div
            key="workspace-portal-reveal"
            initial={portalRevealVeil ? { opacity: 0.9, scale: 1.014 } : false}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1.05, ease: [0.22, 1, 0.36, 1] }}
          >
            <Workspace
              user={unlockedProfile.authMode === 'account' ? null : user}
              profile={unlockedProfile}
              appearance={appearance}
              onAppearanceLocalUpdate={setAppearance}
              onProfileUpdated={handleProfileUpdated}
              onLockVault={handleLockVault}
            />
          </motion.div>
        ) : (
          <VaultGate
            user={user}
            authLoading={authLoading}
            initialAuthError={authRedirectError}
            profile={profile}
            profileLoading={profileLoading}
            onUnlocked={(verifiedProfile) => {
              const localPrefs = loadLocalAvatarPrefs(verifiedProfile.uid);
              const enriched: UserVaultProfile = {
                ...verifiedProfile,
                authMode: 'firebase',
                nickname: localPrefs.nickname || verifiedProfile.displayName,
                avatarFrameId: localPrefs.avatarFrameId || 'acanthus_crest',
                customFrames: localPrefs.customFrames || [],
              };
              setPortalRevealVeil(true);
              setProfile(enriched);
              setUnlockedProfile(enriched);
            }}
            onProfileUpdated={(nextProfile) => {
              setProfile(nextProfile);
            }}
          />
        )}

        {/* Stage 3 Blinding White-Gold Light Veil dissolving gently to reveal the Main Workspace */}
        <AnimatePresence>
          {portalRevealVeil && (
            <motion.div
              key="portal-white-gold-veil"
              aria-hidden="true"
              className="fixed inset-0 z-[95] pointer-events-none"
              initial={{ opacity: 1 }}
              animate={{ opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.15, ease: [0.22, 1, 0.36, 1] }}
              style={{
                background:
                  'radial-gradient(circle at 50% 48%, #ffffff 0%, #fffef7 42%, #fff2cf 78%, #fde3a4 100%)',
              }}
            />
          )}
        </AnimatePresence>
      </MotionConfig>
    </ErrorBoundary>
  );
}
