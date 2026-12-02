import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { MotionConfig } from 'motion/react';
import { ButterflyCursor } from './components/ButterflyCursor';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MusicPlayerWidget } from './components/MusicPlayerWidget';
import { VaultGate } from './components/VaultGate';
import { Workspace } from './components/Workspace';
import { logoutAccount } from './lib/accountApi';
import { auth } from './lib/firebase';
import {
  getUserVaultProfile,
  subscribeAppearanceSettings,
} from './lib/firestoreVault';
import { loadLocalAvatarPrefs } from './lib/localBgStore';
import { DEFAULT_APPEARANCE_LIGHT, getFontCss, getHeadingFontOption } from './lib/theme';
import type { AppearanceSettings, HeadingFontKey, UserVaultProfile } from './types/vault';

const HEADING_FONT_STORAGE_KEY = 'atelier_heading_font_v1';

function readCachedHeadingFont(): HeadingFontKey {
  try {
    const raw = window.localStorage.getItem(HEADING_FONT_STORAGE_KEY);
    if (raw) {
      return getHeadingFontOption(raw as HeadingFontKey).key;
    }
  } catch {
    // ignore storage errors
  }
  return 'greatvibes';
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<UserVaultProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  // Active unlocked session (either server-auth Username/Password OR Google/Firebase)
  const [unlockedProfile, setUnlockedProfile] = useState<UserVaultProfile | null>(null);

  const [appearance, setAppearance] = useState<Omit<AppearanceSettings, 'uid' | 'updatedAt'>>(() => ({
    ...DEFAULT_APPEARANCE_LIGHT,
    headingFont: readCachedHeadingFont(),
  }));

  // Keep canonical readable URL path "/chuyen-tau-nang-ha" in the browser address bar
  useEffect(() => {
    try {
      const { pathname, search, hash } = window.location;
      const isReserved = pathname.startsWith('/__/') || pathname.startsWith('/api/');
      if (!isReserved && !pathname.startsWith('/chuyen-tau-nang-ha')) {
        window.history.replaceState(null, '', `/chuyen-tau-nang-ha${search}${hash}`);
      }
    } catch {
      // ignore restricted history environments
    }
  }, []);

  // Observe Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);

      if (!nextUser) {
        setProfile(null);
        setProfileLoading(false);
        setUnlockedProfile((prev) => (prev?.authMode === 'account' ? prev : null));
        return;
      }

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

  // Subscribe to Firestore appearance only after Firebase session is unlocked
  useEffect(() => {
    if (!user || !unlockedProfile || unlockedProfile.authMode === 'account') return;

    const unsub = subscribeAppearanceSettings(user.uid, (saved) => {
      if (saved) {
        const { uid: _uid, updatedAt: _updatedAt, ...rest } = saved;
        setAppearance({
          ...DEFAULT_APPEARANCE_LIGHT,
          ...rest,
        });
      }
    });

    return () => unsub();
  }, [user, unlockedProfile]);

  // Apply selected body font, large display heading font & typography scale cleanly to root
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
    } catch {
      // ignore storage errors
    }
  }, [appearance.fontFamily, appearance.headingFont, appearance.fontScale]);

  const handleLockVault = () => {
    if (unlockedProfile?.authMode === 'account') {
      void logoutAccount();
    }
    setUnlockedProfile(null);
    setAppearance({
      ...DEFAULT_APPEARANCE_LIGHT,
      headingFont: readCachedHeadingFont(),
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
          <Workspace
            user={unlockedProfile.authMode === 'account' ? null : user}
            profile={unlockedProfile}
            appearance={appearance}
            onAppearanceLocalUpdate={setAppearance}
            onProfileUpdated={handleProfileUpdated}
            onLockVault={handleLockVault}
          />
        ) : (
          <VaultGate
            user={user}
            authLoading={authLoading}
            profile={profile}
            profileLoading={profileLoading}
            onUnlocked={(verifiedProfile) => {
              if (verifiedProfile.authMode !== 'account') {
                const localPrefs = loadLocalAvatarPrefs(verifiedProfile.uid);
                const enriched: UserVaultProfile = {
                  ...verifiedProfile,
                  authMode: 'firebase',
                  nickname: localPrefs.nickname || verifiedProfile.displayName,
                  avatarFrameId: localPrefs.avatarFrameId || 'acanthus_crest',
                  customFrames: localPrefs.customFrames || [],
                };
                setProfile(enriched);
                setUnlockedProfile(enriched);
              } else {
                setUnlockedProfile(verifiedProfile);
              }
            }}
            onProfileUpdated={(nextProfile) => {
              setProfile(nextProfile);
            }}
          />
        )}
      </MotionConfig>
    </ErrorBoundary>
  );
}
