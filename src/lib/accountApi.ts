import type {
  AppearanceSettings,
  AutoBackupLog,
  CustomAvatarFrame,
  PromptDraft,
  PromptFormValues,
  PromptItem,
  UserVaultProfile,
  VaultSection,
} from '../types/vault';
import { parseTagsText } from './validation';

/**
 * Session Bearer token is held strictly in JS memory (never localStorage or sessionStorage).
 */
let activeBearerToken: string | null = null;

export function setAccountSessionToken(token: string | null): void {
  activeBearerToken = token;
}

export function getAccountSessionToken(): string | null {
  return activeBearerToken;
}

async function apiRequest<T>(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    requireAuth?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.requireAuth && activeBearerToken) {
    headers.Authorization = `Bearer ${activeBearerToken}`;
  }

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!res.ok) {
    const msg =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Yêu cầu thất bại (mã ${res.status}).`;
    throw new Error(msg);
  }

  return data as T;
}

export interface AccountProfileResponse {
  uid: string;
  username: string;
  nickname: string;
  displayName: string;
  email: string;
  avatarFrameId: string;
  avatarDataUrl: string;
  customFrames: CustomAvatarFrame[];
  passwordHint: string;
  authMode: 'account';
}

export function toVaultProfile(acc: AccountProfileResponse): UserVaultProfile {
  return {
    uid: acc.uid,
    username: acc.username,
    nickname: acc.nickname,
    displayName: acc.nickname || acc.username,
    email: acc.email,
    avatarFrameId: acc.avatarFrameId || 'acanthus_crest',
    avatarDataUrl: acc.avatarDataUrl || '',
    customFrames: acc.customFrames || [],
    passwordHash: '',
    passwordSalt: '',
    passwordHint: acc.passwordHint || '',
    authMode: 'account',
  };
}

export async function registerAccount(params: {
  username: string;
  nickname?: string;
  password: string;
  linkedEmail?: string;
  passwordHint?: string;
  avatarFrameId?: string;
}): Promise<UserVaultProfile> {
  const res = await apiRequest<{ token: string; account: AccountProfileResponse }>(
    '/api/auth/register',
    {
      method: 'POST',
      body: params,
    }
  );
  setAccountSessionToken(res.token);
  return toVaultProfile(res.account);
}

export async function loginAccount(params: {
  username: string;
  password: string;
}): Promise<UserVaultProfile> {
  const res = await apiRequest<{ token: string; account: AccountProfileResponse }>(
    '/api/auth/login',
    {
      method: 'POST',
      body: params,
    }
  );
  setAccountSessionToken(res.token);
  return toVaultProfile(res.account);
}

export async function requestPasswordResetOtp(identifier: string): Promise<{
  sent: boolean;
  maskedEmail: string;
  expiresInMinutes: number;
}> {
  return apiRequest('/api/auth/forgot-password', {
    method: 'POST',
    body: { identifier },
  });
}

export async function resetPasswordWithOtp(params: {
  identifier: string;
  code: string;
  newPassword: string;
}): Promise<UserVaultProfile> {
  const res = await apiRequest<{ token: string; account: AccountProfileResponse }>(
    '/api/auth/reset-password',
    {
      method: 'POST',
      body: params,
    }
  );
  setAccountSessionToken(res.token);
  return toVaultProfile(res.account);
}

export async function logoutAccount(): Promise<void> {
  try {
    if (activeBearerToken) {
      await apiRequest('/api/auth/logout', { method: 'POST', requireAuth: true });
    }
  } catch {
    // Ignore logout network failures
  } finally {
    setAccountSessionToken(null);
  }
}

export async function updateAccountProfile(params: {
  nickname?: string;
  linkedEmail?: string;
  avatarFrameId?: string;
  avatarDataUrl?: string;
  customFrames?: CustomAvatarFrame[];
  passwordHint?: string;
}): Promise<UserVaultProfile> {
  const res = await apiRequest<{ account: AccountProfileResponse }>('/api/auth/profile', {
    method: 'PATCH',
    requireAuth: true,
    body: params,
  });
  return toVaultProfile(res.account);
}

export async function changeAccountPassword(params: {
  currentPassword: string;
  newPassword: string;
  passwordHint?: string;
}): Promise<UserVaultProfile> {
  const res = await apiRequest<{ token: string; account: AccountProfileResponse }>(
    '/api/auth/change-password',
    {
      method: 'POST',
      requireAuth: true,
      body: params,
    }
  );
  setAccountSessionToken(res.token);
  return toVaultProfile(res.account);
}

export async function fetchAccountVaultBootstrap(): Promise<{
  items: PromptItem[];
  appearance: Omit<AppearanceSettings, 'uid' | 'updatedAt'> | null;
  draft: PromptDraft | null;
  backups: AutoBackupLog[];
}> {
  return apiRequest('/api/vault/bootstrap', { requireAuth: true });
}

export async function createAccountPromptItem(
  values: PromptFormValues,
  fixedId?: string
): Promise<PromptItem | null> {
  const res = await apiRequest<{ item: PromptItem | null }>('/api/vault/items', {
    method: 'POST',
    requireAuth: true,
    body: {
      id: fixedId,
      section: values.section,
      characterName: values.characterName,
      title: values.title,
      itemType: values.itemType,
      category: values.category,
      promptText: values.promptText,
      negativePrompt: values.negativePrompt,
      url: values.url,
      notes: values.notes,
      tags: parseTagsText(values.tagsText),
      mediaItems: values.mediaItems,
      pinned: values.pinned,
    },
  });
  return res.item;
}

export async function updateAccountPromptItem(
  itemId: string,
  values: PromptFormValues
): Promise<PromptItem> {
  const res = await apiRequest<{ item: PromptItem }>(`/api/vault/items/${encodeURIComponent(itemId)}`, {
    method: 'PUT',
    requireAuth: true,
    body: {
      section: values.section,
      characterName: values.characterName,
      title: values.title,
      itemType: values.itemType,
      category: values.category,
      promptText: values.promptText,
      negativePrompt: values.negativePrompt,
      url: values.url,
      notes: values.notes,
      tags: parseTagsText(values.tagsText),
      mediaItems: values.mediaItems,
      pinned: values.pinned,
    },
  });
  return res.item;
}

export async function moveAccountPromptItem(
  itemId: string,
  section: VaultSection,
  category: string
): Promise<void> {
  await apiRequest(`/api/vault/items/${encodeURIComponent(itemId)}/move`, {
    method: 'PATCH',
    requireAuth: true,
    body: { section, category },
  });
}

export async function toggleAccountPromptPin(itemId: string, pinned: boolean): Promise<void> {
  await apiRequest(`/api/vault/items/${encodeURIComponent(itemId)}/pin`, {
    method: 'PATCH',
    requireAuth: true,
    body: { pinned },
  });
}

export async function incrementAccountPromptCopy(itemId: string): Promise<void> {
  await apiRequest(`/api/vault/items/${encodeURIComponent(itemId)}/copy`, {
    method: 'POST',
    requireAuth: true,
  });
}

export async function deleteAccountPromptItem(itemId: string): Promise<void> {
  await apiRequest(`/api/vault/items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
}

export async function saveAccountAppearance(
  settings: Omit<AppearanceSettings, 'uid' | 'updatedAt'>
): Promise<void> {
  await apiRequest('/api/vault/appearance', {
    method: 'PUT',
    requireAuth: true,
    body: settings,
  });
}

export async function saveAccountDraft(values: PromptFormValues): Promise<void> {
  await apiRequest('/api/vault/draft', {
    method: 'PUT',
    requireAuth: true,
    body: values,
  });
}

export async function clearAccountDraft(): Promise<void> {
  await apiRequest('/api/vault/draft', {
    method: 'DELETE',
    requireAuth: true,
  });
}

export async function recordAccountBackupLog(
  actionLabel: string,
  itemCount: number
): Promise<AutoBackupLog> {
  const res = await apiRequest<{ log: AutoBackupLog }>('/api/vault/backups', {
    method: 'POST',
    requireAuth: true,
    body: { actionLabel, itemCount },
  });
  return res.log;
}
