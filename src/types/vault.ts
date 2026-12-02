import type { Timestamp } from 'firebase/firestore';

export type ItemType = 'prompt' | 'link' | 'both';
export type VaultSection = 'prompt' | 'chat_theme';
export type ThemeMode = 'light' | 'dark';
export type BgType = 'solid' | 'gradient' | 'preset' | 'url' | 'local';
export type BgMotionMode = 'none' | 'kenburns' | 'particles' | 'both';
export type BgMediaKind = 'image' | 'video';
export type FontFamilyKey =
  | 'jakarta'
  | 'bevietnam'
  | 'arial'
  | 'times'
  | 'dancing'
  | 'pacifico'
  | 'greatvibes'
  | 'charm'
  | 'cormorant'
  | 'grenze'
  | 'mali'
  | 'patrick'
  | 'playfair'
  | 'lora'
  | 'manrope'
  | 'jetbrains';
export type FontScaleKey = 'sm' | 'md' | 'lg';
export type HeadingFontKey =
  | 'greatvibes'
  | 'srisakdi'
  | 'philosopher'
  | 'yeseva'
  | 'fraunces'
  | 'viaoda'
  | 'cormorant_upright'
  | 'cormorant_serif'
  | 'prata'
  | 'corinthia'
  | 'fleur'
  | 'imperial'
  | 'montecarlo'
  | 'stylescript';

export interface CustomAvatarFrame {
  id: string;
  name: string;
  imageUrl: string;
  isLocal: boolean;
}

export interface MediaAttachment {
  id: string;
  url: string;
  kind: BgMediaKind;
  caption: string;
  isLocal: boolean;
}

export interface GateBackgroundConfig {
  bgType: 'preset' | 'url' | 'local' | 'gradient';
  bgPresetId: string;
  bgGradient: string;
  bgImageUrl: string;
  bgMediaKind: BgMediaKind;
  bgMotion: BgMotionMode;
  bgOverlayOpacity: number;
  bgBlur: number;
}

export interface UserVaultProfile {
  uid: string;
  email: string;
  displayName: string;
  username?: string;
  nickname?: string;
  avatarFrameId?: string;
  avatarDataUrl?: string;
  customFrames?: CustomAvatarFrame[];
  passwordHash: string;
  passwordSalt: string;
  passwordHint: string;
  authMode?: 'firebase' | 'account';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AppearanceSettings {
  uid: string;
  mode: ThemeMode;
  bgType: BgType;
  bgColor: string;
  bgGradient: string;
  bgPresetId: string;
  bgImageUrl: string;
  bgOverlayOpacity: number;
  bgBlur: number;
  accentColor: string;
  surfaceColor: string;
  textColor: string;
  fontFamily: FontFamilyKey;
  headingFont?: HeadingFontKey;
  fontScale: FontScaleKey;
  bgMotion?: BgMotionMode;
  bgMediaKind?: BgMediaKind;
  updatedAt?: Timestamp | null;
}

export interface PromptItem {
  id: string;
  uid: string;
  visibility?: 'shared';
  lastEditedBy?: string;
  section?: VaultSection;
  characterName: string;
  title: string;
  itemType: ItemType;
  category: string;
  promptText: string;
  negativePrompt: string;
  url: string;
  notes: string;
  tags: string[];
  mediaItems?: MediaAttachment[];
  pinned: boolean;
  copyCount: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface PromptDraft {
  uid: string;
  editingItemId: string;
  section?: VaultSection;
  characterName: string;
  title: string;
  itemType: ItemType;
  category: string;
  promptText: string;
  negativePrompt: string;
  url: string;
  notes: string;
  tagsText: string;
  mediaItems?: MediaAttachment[];
  updatedAt?: Timestamp | null;
}

export interface AutoBackupLog {
  id: string;
  uid: string;
  visibility?: 'shared';
  actionLabel: string;
  itemCount: number;
  createdAt?: Timestamp | null;
  createdAtMs?: number;
}

export interface PromptFormValues {
  editingItemId: string;
  section: VaultSection;
  characterName: string;
  title: string;
  itemType: ItemType;
  category: string;
  promptText: string;
  negativePrompt: string;
  url: string;
  notes: string;
  tagsText: string;
  mediaItems: MediaAttachment[];
  pinned: boolean;
}
