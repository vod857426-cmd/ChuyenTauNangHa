import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import workspaceConfig from '../../firebase-applet-config.json';

/**
 * Provisioned Google Workspace read-only scopes for Google Drive & Google Docs sync.
 */
export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/documents.readonly',
] as const;

const WORKSPACE_APP_NAME = 'google-workspace-drive-oauth';

function getWorkspaceFirebaseApp(): FirebaseApp {
  const existing = getApps().find((candidate) => candidate.name === WORKSPACE_APP_NAME);
  if (existing) return existing;
  return initializeApp(
    {
      apiKey: workspaceConfig.apiKey,
      authDomain: workspaceConfig.authDomain,
      projectId: workspaceConfig.projectId,
      storageBucket: workspaceConfig.storageBucket,
      messagingSenderId: workspaceConfig.messagingSenderId,
      appId: workspaceConfig.appId,
    },
    WORKSPACE_APP_NAME
  );
}

const workspaceApp = getWorkspaceFirebaseApp();
const workspaceAuth: Auth = getAuth(workspaceApp);

function buildWorkspaceProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  return provider;
}

// Strictly in-memory OAuth access token cache (never stored in localStorage or sessionStorage)
let isSigningInWorkspace = false;
let cachedDriveAccessToken: string | null = null;
let cachedDriveTokenExpiresAt = 0;
let cachedDriveUser: User | null = null;

export interface WorkspaceAuthSnapshot {
  connected: boolean;
  email: string;
  displayName: string;
}

export function getDriveAuthSnapshot(): WorkspaceAuthSnapshot {
  const hasValidToken =
    Boolean(cachedDriveAccessToken) &&
    (cachedDriveTokenExpiresAt === 0 || Date.now() < cachedDriveTokenExpiresAt);
  return {
    connected: hasValidToken,
    email: cachedDriveUser?.email ?? workspaceAuth.currentUser?.email ?? '',
    displayName: cachedDriveUser?.displayName ?? workspaceAuth.currentUser?.displayName ?? '',
  };
}

export function initWorkspaceDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
): () => void {
  return onAuthStateChanged(workspaceAuth, (user: User | null) => {
    cachedDriveUser = user;
    if (user) {
      if (cachedDriveAccessToken && Date.now() < cachedDriveTokenExpiresAt) {
        onAuthSuccess?.(user, cachedDriveAccessToken);
      } else if (!isSigningInWorkspace) {
        cachedDriveAccessToken = null;
        cachedDriveTokenExpiresAt = 0;
        onAuthFailure?.();
      }
    } else {
      cachedDriveAccessToken = null;
      cachedDriveTokenExpiresAt = 0;
      onAuthFailure?.();
    }
  });
}

/**
 * Triggers Google Sign-In popup requesting read-only Google Drive & Google Docs access.
 * Must be invoked directly from a user button click.
 */
export async function connectGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  try {
    isSigningInWorkspace = true;
    const provider = buildWorkspaceProvider();
    const result = await signInWithPopup(workspaceAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Không nhận được mã truy cập Google Drive. Vui lòng thử lại.');
    }
    cachedDriveUser = result.user;
    cachedDriveAccessToken = credential.accessToken;
    // Google OAuth access tokens typically last 60 minutes; refresh/prompt after 55 minutes
    cachedDriveTokenExpiresAt = Date.now() + 55 * 60 * 1000;
    return {
      user: result.user,
      accessToken: cachedDriveAccessToken,
    };
  } finally {
    isSigningInWorkspace = false;
  }
}

export function getDriveAccessToken(): string | null {
  if (!cachedDriveAccessToken) return null;
  if (cachedDriveTokenExpiresAt > 0 && Date.now() >= cachedDriveTokenExpiresAt) {
    cachedDriveAccessToken = null;
    cachedDriveTokenExpiresAt = 0;
    return null;
  }
  return cachedDriveAccessToken;
}

export function invalidateDriveAccessToken(): void {
  cachedDriveAccessToken = null;
  cachedDriveTokenExpiresAt = 0;
}

export async function disconnectGoogleDrive(): Promise<void> {
  cachedDriveAccessToken = null;
  cachedDriveTokenExpiresAt = 0;
  cachedDriveUser = null;
  try {
    await signOut(workspaceAuth);
  } catch {
    // Non-fatal
  }
}
