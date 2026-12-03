import JSZip from 'jszip';
import { createAccountPromptItem, recordAccountBackupLog, updateAccountPromptItem } from './accountApi';
import { createPromptItem, recordAutoBackupLog, updatePromptItem } from './firestoreVault';
import { invalidateDriveAccessToken } from './googleWorkspaceAuth';
import { saveItemMediaBlob } from './localBgStore';
import { uploadSharedMediaAsset } from './sharedMedia';
import { clampRawString, clampString, LIMITS, validateHttpUrl } from './validation';
import type {
  AutoBackupLog,
  ItemType,
  MediaAttachment,
  PromptFormValues,
  PromptItem,
  VaultSection,
} from '../types/vault';

export const DEFAULT_GOOGLE_DRIVE_FOLDER_ID = '1ok2FHzopl2GqRWbx8Wn-RavlFHiU78SL';
export const DEFAULT_GOOGLE_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1ok2FHzopl2GqRWbx8Wn-RavlFHiU78SL?usp=drive_link';

const SYNC_CACHE_STORAGE_KEY = 'atelier_gdrive_live_sync_cache_v1';

const MIME_FOLDER = 'application/vnd.google-apps.folder';
const MIME_GOOGLE_DOC = 'application/vnd.google-apps.document';
const MIME_GOOGLE_SHEET = 'application/vnd.google-apps.spreadsheet';
const MIME_SHORTCUT = 'application/vnd.google-apps.shortcut';
const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Phiên kết nối Google Drive đã hết hạn. Vui lòng kết nối lại.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  description?: string;
  parents?: string[];
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
  folderPath: string[];
  parentFolderId: string;
}

interface ParsedParagraphBlock {
  kind: 'h1' | 'h2' | 'title' | 'body';
  text: string;
  links: string[];
  imageKeys: string[];
}

interface ParsedDocumentSection {
  sectionIndex: number;
  creatorFromHeading1: string;
  titleCandidate: string;
  bodyText: string;
  urls: string[];
  images: Array<{ key: string; blob: Blob; caption: string }>;
}

export interface DriveSyncProgress {
  phase: 'listing' | 'parsing' | 'saving' | 'done';
  message: string;
  processed: number;
  total: number;
}

export interface DriveSyncSummary {
  folderId: string;
  scannedFiles: number;
  createdCount: number;
  updatedCount: number;
  uploadedImagesCount: number;
  unchangedCount: number;
  syncedAt: number;
  createdItems: PromptItem[];
  updatedItems: PromptItem[];
  backupLog?: AutoBackupLog | null;
}

interface StoredSyncCache {
  folderId: string;
  lastSyncedAt: number;
  fileSignatures: Record<string, string>;
}

export function extractDriveFolderId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return DEFAULT_GOOGLE_DRIVE_FOLDER_ID;
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch?.[1]) return folderMatch[1];
  const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idMatch?.[1]) return idMatch[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return DEFAULT_GOOGLE_DRIVE_FOLDER_ID;
}

function readSyncCache(folderId: string): StoredSyncCache {
  try {
    const raw = window.localStorage.getItem(SYNC_CACHE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSyncCache>;
      if (parsed.folderId === folderId && parsed.fileSignatures && typeof parsed.fileSignatures === 'object') {
        return {
          folderId,
          lastSyncedAt: Number(parsed.lastSyncedAt) || 0,
          fileSignatures: parsed.fileSignatures,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { folderId, lastSyncedAt: 0, fileSignatures: {} };
}

function writeSyncCache(cache: StoredSyncCache): void {
  try {
    window.localStorage.setItem(SYNC_CACHE_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // ignore storage quota errors
  }
}

export function getLastDriveSyncTimestamp(folderId = DEFAULT_GOOGLE_DRIVE_FOLDER_ID): number {
  return readSyncCache(folderId).lastSyncedAt;
}

export function clearDriveSyncCache(): void {
  try {
    window.localStorage.removeItem(SYNC_CACHE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function sanitizeIdPart(raw: string, maxLen = 64): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  return (clean || 'item').slice(0, maxLen);
}

function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 8);
}

function makeDriveItemId(fileId: string, partIndex: number): string {
  const safeFile = sanitizeIdPart(fileId, 80);
  if (partIndex <= 0) {
    return `gdrive_${safeFile}`;
  }
  return `gdrive_${safeFile}_p${partIndex}`;
}

function makeDriveMediaId(fileId: string, slotKey: string, versionStamp: string): string {
  const safeFile = sanitizeIdPart(fileId, 44);
  const hash = shortHash(`${slotKey}_${versionStamp}`);
  return `gdimg_${safeFile}_${hash}`;
}

function stripFileExtension(fileName: string): string {
  return fileName
    .replace(/\.(docx|doc|txt|md|css|html|htm|json|pdf|png|jpe?g|webp|gif|bmp|url|webloc)$/i, '')
    .trim();
}

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanCreatorText(raw: string): string {
  const trimmed = raw
    .replace(/^[\s★☆✦✧•\-–—*#\[\]()【】「」『』]+/, '')
    .replace(/^(creator|cre|credit|tác giả|tac gia|nguồn|nguon|by|author|thẻ\s*1|the\s*1)\s*[:\-–—]\s*/i, '')
    .replace(/[\s★☆✦✧•\-–—*]+$/, '')
    .trim();
  return clampString(trimmed, LIMITS.characterName);
}

function isGenericHeadingLabel(text: string): boolean {
  const norm = normalizeForMatch(text);
  if (!norm || norm.length < 2) return true;
  const genericSet = new Set([
    'luu y',
    'huong dan',
    'cach dung',
    'cach su dung',
    'mo ta',
    'ghi chu',
    'note',
    'notes',
    'link',
    'links',
    'prompt',
    'lenh',
    'noi dung',
    'tong hop',
    'muc luc',
    'the 1',
    'tab 1',
    'hinh anh',
    'anh minh hoa',
    'preview',
    'demo',
    'negative prompt',
  ]);
  return genericSet.has(norm);
}

function isCategoryFolderName(name: string): boolean {
  const norm = normalizeForMatch(name);
  const categoryLabels = new Set([
    'nsfw',
    '18',
    'r18',
    'game',
    'rpg',
    'chuyen sinh',
    'xuyen khong',
    'fix',
    'sua loi',
    'khac',
    'other',
    'others',
    'theme',
    'themes',
    'theme chat',
    'giao dien',
    'giao dien chat',
    'chat theme',
    'prompt',
    'prompts',
    'prompt lenh',
    'lenh',
    'link',
    'links',
    'anh',
    'images',
    'media',
  ]);
  return categoryLabels.has(norm);
}

function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"'`)\]}]+/gi) ?? [];
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?]+$/, '');
    const check = validateHttpUrl(cleaned);
    if (check.valid && check.sanitized && !seen.has(check.sanitized)) {
      seen.add(check.sanitized);
      unique.push(check.sanitized);
    }
  }
  return unique;
}

function extractCreatorFromBodyLines(text: string): string {
  const lines = text.split(/\r?\n/).slice(0, 20);
  for (const line of lines) {
    const m = line.match(
      /^\s*(?:creator|cre|credit|tác giả|tac gia|nguồn|nguon|author)\s*[:\-–—]\s*(.{2,100})$/i
    );
    if (m?.[1]) {
      const cleaned = cleanCreatorText(m[1]);
      if (cleaned && !cleaned.startsWith('http')) return cleaned;
    }
  }
  return '';
}

function extractNegativePromptFromBody(text: string): string {
  const m = text.match(/(?:negative\s*prompt|tránh|không dùng)\s*[:\-]\s*(.+)/i);
  if (m?.[1]) {
    return clampRawString(m[1].trim(), LIMITS.negativePrompt);
  }
  return '';
}

export function classifyDriveEntry(params: {
  folderPath: string[];
  title: string;
  creator: string;
  bodyText: string;
  url: string;
  fileName: string;
}): { section: VaultSection; category: string } {
  const folderNorm = normalizeForMatch(params.folderPath.join(' '));
  const titleNorm = normalizeForMatch(`${params.title} ${params.fileName}`);
  const headerContext = `${folderNorm} ${titleNorm}`.trim();
  const bodySnippetNorm = normalizeForMatch(params.bodyText.slice(0, 2000));
  const fullContext = `${headerContext} ${bodySnippetNorm}`;

  const looksLikeCss =
    /\.css$/i.test(params.fileName) ||
    /(:root\s*\{|backdrop-filter\s*:|@import\s+url|@-moz-document|\.mes_text|\.chat_wrapper|--chat-bg|custom\s+css)/i.test(
      params.bodyText
    );

  const isChatThemeFolderOrTitle =
    /\b(theme|giao dien|chat theme|theme chat|stylus|usercss|custom css|khung chat|bong bong chat|bubble|css chat)\b/.test(
      headerContext
    ) ||
    looksLikeCss ||
    /\b(theme giao dien|giao dien chat|theme chat)\b/.test(bodySnippetNorm);

  if (isChatThemeFolderOrTitle) {
    return { section: 'chat_theme', category: 'Theme' };
  }

  // Classify Prompt Lệnh subcategory: prioritize folder path & title before body keywords
  const pickCategoryFrom = (text: string): string | null => {
    if (
      /\b(nsfw|18\+|r18|smut|erotic|adult|nang do|nhay cam|h van|cao h|explicit|sex|hentai|lewd)\b/.test(
        text
      )
    ) {
      return 'NSFW';
    }
    if (
      /\b(chuyen sinh|xuyen khong|trung sinh|isekai|reincarnat|nang cap|he thong chuyen sinh)\b/.test(
        text
      )
    ) {
      return 'Chuyển Sinh';
    }
    if (
      /\b(fix|sua loi|chong lap|ooc|anti repeat|khac phuc|sua van|jailbreak|bypass|break|chong ooc)\b/.test(
        text
      )
    ) {
      return 'Fix';
    }
    if (
      /\b(game|rpg|tro choi|bang trang thai|status panel|quest|nhiem vu|gacha|dungeon|dnd|he thong game|mo phong)\b/.test(
        text
      )
    ) {
      return 'Game';
    }
    return null;
  };

  const byFolder = pickCategoryFrom(folderNorm);
  if (byFolder) return { section: 'prompt', category: byFolder };

  const byTitle = pickCategoryFrom(titleNorm);
  if (byTitle) return { section: 'prompt', category: byTitle };

  const byFull = pickCategoryFrom(fullContext);
  if (byFull) return { section: 'prompt', category: byFull };

  return { section: 'prompt', category: 'Khác' };
}

async function driveFetch(url: string, accessToken: string): Promise<Response> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (res.status === 401) {
    invalidateDriveAccessToken();
    throw new DriveAuthExpiredError();
  }
  return res;
}

/**
 * Recursively lists every non-trashed file & subfolder inside a Google Drive folder,
 * resolving Google Drive shortcuts along the way.
 */
async function listDriveFolderRecursive(
  rootFolderId: string,
  accessToken: string,
  onProgress?: (p: DriveSyncProgress) => void
): Promise<DriveFileMeta[]> {
  const collected: DriveFileMeta[] = [];
  const visitedFolders = new Set<string>();
  const queue: Array<{ folderId: string; path: string[] }> = [{ folderId: rootFolderId, path: [] }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visitedFolders.has(current.folderId)) continue;
    visitedFolders.add(current.folderId);

    onProgress?.({
      phase: 'listing',
      message:
        current.path.length > 0
          ? `Đang quét thư mục "${current.path.join(' / ')}"...`
          : 'Đang kết nối & quét thư mục Google Drive...',
      processed: collected.length,
      total: collected.length,
    });

    let pageToken = '';
    do {
      const q = `'${current.folderId}' in parents and trashed = false`;
      const params = new URLSearchParams({
        q,
        pageSize: '200',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
        fields:
          'nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink,description,parents,shortcutDetails)',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const res = await driveFetch(
        `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
        accessToken
      );

      if (!res.ok) {
        if (res.status === 403 || res.status === 404) {
          throw new Error(
            'Không thể truy cập thư mục Google Drive này. Vui lòng kiểm tra tài khoản Google có quyền xem thư mục.'
          );
        }
        throw new Error(`Lỗi khi đọc danh sách tệp Google Drive (mã ${res.status}).`);
      }

      const data = (await res.json()) as {
        nextPageToken?: string;
        files?: Array<{
          id: string;
          name: string;
          mimeType: string;
          modifiedTime?: string;
          webViewLink?: string;
          description?: string;
          parents?: string[];
          shortcutDetails?: { targetId?: string; targetMimeType?: string };
        }>;
      };

      for (const rawFile of data.files ?? []) {
        if (!rawFile?.id) continue;

        let effectiveId = rawFile.id;
        let effectiveMime = rawFile.mimeType;

        if (rawFile.mimeType === MIME_SHORTCUT && rawFile.shortcutDetails?.targetId) {
          effectiveId = rawFile.shortcutDetails.targetId;
          effectiveMime = rawFile.shortcutDetails.targetMimeType || rawFile.mimeType;
        }

        if (effectiveMime === MIME_FOLDER) {
          queue.push({
            folderId: effectiveId,
            path: [...current.path, rawFile.name],
          });
        } else {
          collected.push({
            id: effectiveId,
            name: rawFile.name,
            mimeType: effectiveMime,
            modifiedTime: rawFile.modifiedTime,
            webViewLink: rawFile.webViewLink,
            description: rawFile.description,
            parents: rawFile.parents,
            shortcutDetails: rawFile.shortcutDetails,
            folderPath: current.path,
            parentFolderId: current.folderId,
          });
        }
      }

      pageToken = data.nextPageToken || '';
    } while (pageToken);
  }

  return collected;
}

function guessMimeFromPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/png';
}

function localName(el: Element): string {
  return el.localName || el.nodeName.split(':').pop() || '';
}

function getAttr(el: Element, targetLocalName: string): string {
  for (let i = 0; i < el.attributes.length; i += 1) {
    const attr = el.attributes[i];
    const name = attr.localName || attr.name.split(':').pop() || '';
    if (name === targetLocalName) return attr.value;
  }
  return '';
}

/**
 * Parses a Word (.docx) ArrayBuffer with JSZip, detecting Heading 1 ("thẻ 1")
 * across all Word languages (via styles.xml heading 1 name / outlineLvl=0 / Heading1 id),
 * preserving paragraphs, tables, external hyperlinks, and extracting embedded word/media/* images.
 */
async function parseDocxArrayBuffer(
  buffer: ArrayBuffer
): Promise<{
  blocks: ParsedParagraphBlock[];
  mediaMap: Map<string, { blob: Blob; name: string }>;
}> {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();

  // 1. Parse word/styles.xml to accurately identify Heading 1 / Heading 2 / Title in any locale
  const h1StyleIds = new Set<string>(['Heading1', 'heading1', '1', 'Heading 1', 'Tiêuđề1', 'Tiu1']);
  const h2StyleIds = new Set<string>(['Heading2', 'heading2', '2', 'Heading 2', 'Tiêuđề2', 'Tiu2']);
  const titleStyleIds = new Set<string>(['Title', 'title']);

  const stylesFile = zip.file('word/styles.xml');
  if (stylesFile) {
    try {
      const stylesXml = await stylesFile.async('string');
      const stylesDoc = parser.parseFromString(stylesXml, 'application/xml');
      const styleNodes = Array.from(stylesDoc.getElementsByTagName('*')).filter(
        (el) => localName(el) === 'style'
      );
      for (const st of styleNodes) {
        const styleId = getAttr(st, 'styleId');
        if (!styleId) continue;
        let styleName = '';
        let outlineLvl = '';
        for (const child of Array.from(st.getElementsByTagName('*'))) {
          const ln = localName(child);
          if (ln === 'name') styleName = getAttr(child, 'val').toLowerCase();
          if (ln === 'outlineLvl') outlineLvl = getAttr(child, 'val');
        }
        if (
          styleName === 'heading 1' ||
          styleName === 'tiêu đề 1' ||
          styleName === 'tieu de 1' ||
          outlineLvl === '0'
        ) {
          h1StyleIds.add(styleId);
        } else if (
          styleName === 'heading 2' ||
          styleName === 'tiêu đề 2' ||
          styleName === 'tieu de 2' ||
          outlineLvl === '1'
        ) {
          h2StyleIds.add(styleId);
        } else if (styleName === 'title') {
          titleStyleIds.add(styleId);
        }
      }
    } catch {
      // Non-fatal: fallback to default Heading1/Heading2 IDs
    }
  }

  // 2. Parse word/_rels/document.xml.rels to resolve hyperlinks & embedded images
  const relTargets = new Map<string, { target: string; type: string }>();
  const relsFile = zip.file('word/_rels/document.xml.rels');
  if (relsFile) {
    try {
      const relsXml = await relsFile.async('string');
      const relsDoc = parser.parseFromString(relsXml, 'application/xml');
      const relNodes = Array.from(relsDoc.getElementsByTagName('*')).filter(
        (el) => localName(el) === 'Relationship'
      );
      for (const rel of relNodes) {
        const id = getAttr(rel, 'Id');
        const target = getAttr(rel, 'Target');
        const type = getAttr(rel, 'Type');
        if (id && target) {
          relTargets.set(id, { target, type });
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // 3. Extract all embedded images in word/media/*
  const mediaMap = new Map<string, { blob: Blob; name: string }>();
  const zipPaths = Object.keys(zip.files);
  for (const path of zipPaths) {
    if (!path.startsWith('word/media/') || zip.files[path].dir) continue;
    const lower = path.toLowerCase();
    if (!/\.(png|jpe?g|webp|gif)$/i.test(lower)) continue;
    try {
      const arrayBuf = await zip.files[path].async('arraybuffer');
      const mime = guessMimeFromPath(path);
      const blob = new Blob([arrayBuf], { type: mime });
      const relativeKey = path.replace(/^word\//, '');
      const baseName = path.split('/').pop() || 'image.png';
      mediaMap.set(relativeKey, { blob, name: baseName });
      mediaMap.set(path, { blob, name: baseName });
    } catch {
      // Skip corrupt media entry
    }
  }

  // 4. Parse word/document.xml paragraphs in exact document order (including inside tables)
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    return { blocks: [], mediaMap };
  }

  const docXml = await docFile.async('string');
  const xmlDoc = parser.parseFromString(docXml, 'application/xml');
  const allParagraphs = Array.from(xmlDoc.getElementsByTagName('*')).filter(
    (el) => localName(el) === 'p'
  );

  const blocks: ParsedParagraphBlock[] = [];

  for (const p of allParagraphs) {
    let kind: ParsedParagraphBlock['kind'] = 'body';
    const links: string[] = [];
    const imageKeys: string[] = [];
    const parts: string[] = [];

    // Inspect paragraph style (pPr -> pStyle / outlineLvl)
    for (const child of Array.from(p.children)) {
      if (localName(child) === 'pPr') {
        for (const prChild of Array.from(child.getElementsByTagName('*'))) {
          const ln = localName(prChild);
          if (ln === 'pStyle') {
            const val = getAttr(prChild, 'val');
            if (h1StyleIds.has(val)) kind = 'h1';
            else if (h2StyleIds.has(val)) kind = 'h2';
            else if (titleStyleIds.has(val)) kind = 'title';
          } else if (ln === 'outlineLvl') {
            const val = getAttr(prChild, 'val');
            if (val === '0' && kind === 'body') kind = 'h1';
            else if (val === '1' && kind === 'body') kind = 'h2';
          }
        }
      }
    }

    // Walk descendants for text, line breaks, hyperlinks, and embedded drawings
    const walk = (node: Element) => {
      const ln = localName(node);
      if (ln === 'pPr') return;
      if (ln === 't') {
        parts.push(node.textContent ?? '');
        return;
      }
      if (ln === 'br' || ln === 'cr') {
        parts.push('\n');
        return;
      }
      if (ln === 'tab') {
        parts.push('\t');
        return;
      }
      if (ln === 'hyperlink') {
        const rid = getAttr(node, 'id');
        if (rid && relTargets.has(rid)) {
          const target = relTargets.get(rid)!.target;
          const check = validateHttpUrl(target);
          if (check.valid && check.sanitized) links.push(check.sanitized);
        }
      }
      if (ln === 'blip' || ln === 'imagedata') {
        const rid = getAttr(node, 'embed') || getAttr(node, 'id');
        if (rid && relTargets.has(rid)) {
          const target = relTargets.get(rid)!.target.replace(/^\/+/, '');
          const normalized = target.startsWith('media/')
            ? target
            : target.startsWith('word/')
              ? target.replace(/^word\//, '')
              : target;
          if (mediaMap.has(normalized) && !imageKeys.includes(normalized)) {
            imageKeys.push(normalized);
          }
        }
      }
      for (const child of Array.from(node.children)) {
        walk(child);
      }
    };

    walk(p);

    const text = parts.join('').replace(/\u00a0/g, ' ').trim();
    for (const url of extractUrlsFromText(text)) {
      if (!links.includes(url)) links.push(url);
    }

    if (text || links.length > 0 || imageKeys.length > 0) {
      blocks.push({ kind, text, links, imageKeys });
    }
  }

  return { blocks, mediaMap };
}

interface DocsParagraphElement {
  textRun?: {
    content?: string;
    textStyle?: { link?: { url?: string } };
  };
  inlineObjectElement?: {
    inlineObjectId?: string;
  };
}

interface DocsStructuralElement {
  paragraph?: {
    paragraphStyle?: { namedStyleType?: string };
    elements?: DocsParagraphElement[];
  };
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        content?: DocsStructuralElement[];
      }>;
    }>;
  };
}

interface DocsTabNode {
  tabProperties?: {
    tabId?: string;
    title?: string;
  };
  documentTab?: {
    body?: { content?: DocsStructuralElement[] };
    inlineObjects?: Record<string, unknown>;
  };
  childTabs?: DocsTabNode[];
}

function extractBlocksFromDocsElements(
  elements: DocsStructuralElement[] | undefined,
  blocksOut: ParsedParagraphBlock[]
): void {
  if (!Array.isArray(elements)) return;
  for (const el of elements) {
    if (el.paragraph) {
      const style = el.paragraph.paragraphStyle?.namedStyleType || '';
      let kind: ParsedParagraphBlock['kind'] = 'body';
      if (style === 'HEADING_1') kind = 'h1';
      else if (style === 'HEADING_2') kind = 'h2';
      else if (style === 'TITLE') kind = 'title';

      const parts: string[] = [];
      const links: string[] = [];
      const imageKeys: string[] = [];

      for (const pe of el.paragraph.elements ?? []) {
        if (pe.textRun?.content) {
          parts.push(pe.textRun.content);
        }
        const linkUrl = pe.textRun?.textStyle?.link?.url;
        if (linkUrl) {
          const check = validateHttpUrl(linkUrl);
          if (check.valid && check.sanitized && !links.includes(check.sanitized)) {
            links.push(check.sanitized);
          }
        }
        if (pe.inlineObjectElement?.inlineObjectId) {
          imageKeys.push(pe.inlineObjectElement.inlineObjectId);
        }
      }

      const text = parts.join('').replace(/\u00a0/g, ' ').trim();
      for (const url of extractUrlsFromText(text)) {
        if (!links.includes(url)) links.push(url);
      }
      if (text || links.length > 0 || imageKeys.length > 0) {
        blocksOut.push({ kind, text, links, imageKeys });
      }
    } else if (el.table?.tableRows) {
      for (const row of el.table.tableRows) {
        for (const cell of row.tableCells ?? []) {
          extractBlocksFromDocsElements(cell.content, blocksOut);
        }
      }
    }
  }
}

function flattenDocsTabs(tabs: DocsTabNode[] | undefined): DocsTabNode[] {
  const out: DocsTabNode[] = [];
  if (!Array.isArray(tabs)) return out;
  for (const t of tabs) {
    out.push(t);
    if (Array.isArray(t.childTabs) && t.childTabs.length > 0) {
      out.push(...flattenDocsTabs(t.childTabs));
    }
  }
  return out;
}

/**
 * Splits parsed paragraph blocks into one or more clean items:
 * - Always extracts Creator from Heading 1 ("thẻ 1 trong Word").
 * - If a single Word/Docs file has multiple substantive Heading 1 sections
 *   (e.g., multiple Creators/prompts inside one document), splits cleanly per Heading 1!
 * - If a file has 1 Heading 1 (Creator header at top), keeps the whole file as 1 complete item
 *   with `creatorFromHeading1 = that Heading 1`.
 */
function buildSectionsFromBlocks(
  blocks: ParsedParagraphBlock[],
  mediaMap: Map<string, { blob: Blob; name: string }>,
  defaultTitle: string,
  fallbackTabCreator = ''
): ParsedDocumentSection[] {
  const h1Indices: number[] = [];
  blocks.forEach((b, idx) => {
    if (b.kind === 'h1' && b.text && !isGenericHeadingLabel(b.text)) {
      h1Indices.push(idx);
    }
  });

  const collectRange = (
    startIdx: number,
    endIdx: number,
    h1Text: string,
    sectionIndex: number,
    fallbackTitle: string
  ): ParsedDocumentSection => {
    const bodyLines: string[] = [];
    const urls: string[] = [];
    const images: Array<{ key: string; blob: Blob; caption: string }> = [];
    const seenImg = new Set<string>();
    let titleCandidate = '';

    for (let i = startIdx; i < endIdx; i += 1) {
      const b = blocks[i];
      for (const u of b.links) {
        if (!urls.includes(u)) urls.push(u);
      }
      for (const imgKey of b.imageKeys) {
        if (!seenImg.has(imgKey) && mediaMap.has(imgKey)) {
          const entry = mediaMap.get(imgKey)!;
          seenImg.add(imgKey);
          images.push({
            key: imgKey,
            blob: entry.blob,
            caption: stripFileExtension(entry.name) || fallbackTitle,
          });
        }
      }

      if (b.kind === 'h1' && i === startIdx) {
        continue;
      }
      if ((b.kind === 'title' || b.kind === 'h2') && !titleCandidate && b.text && !isGenericHeadingLabel(b.text)) {
        titleCandidate = b.text;
        bodyLines.push(b.text);
        continue;
      }
      if (b.text) {
        bodyLines.push(b.text);
      }
    }

    const bodyText = bodyLines.join('\n').trim();
    const creator =
      cleanCreatorText(h1Text) ||
      extractCreatorFromBodyLines(bodyText) ||
      cleanCreatorText(fallbackTabCreator);

    return {
      sectionIndex,
      creatorFromHeading1: creator,
      titleCandidate: titleCandidate || fallbackTitle,
      bodyText,
      urls,
      images,
    };
  };

  // Check if the document has multiple substantive Heading 1 blocks (each representing a Creator/entry)
  if (h1Indices.length >= 2) {
    const candidateSections: ParsedDocumentSection[] = [];
    for (let i = 0; i < h1Indices.length; i += 1) {
      const start = h1Indices[i];
      const end = i + 1 < h1Indices.length ? h1Indices[i + 1] : blocks.length;
      const h1Raw = blocks[start].text;
      const sec = collectRange(start, end, h1Raw, i + 1, defaultTitle);
      if (sec.bodyText.length >= 25 || sec.urls.length > 0 || sec.images.length > 0) {
        candidateSections.push(sec);
      }
    }

    // If at least 2 Heading 1 sections carry real content, split into distinct items
    if (candidateSections.length >= 2) {
      // Attach any unreferenced images from the document to the first section if none were mapped
      const totalMappedImages = candidateSections.reduce((sum, s) => sum + s.images.length, 0);
      if (totalMappedImages === 0 && mediaMap.size > 0) {
        const added = new Set<string>();
        for (const [k, v] of mediaMap.entries()) {
          if (k.startsWith('word/') || added.has(v.name)) continue;
          added.add(v.name);
          candidateSections[0].images.push({
            key: k,
            blob: v.blob,
            caption: stripFileExtension(v.name) || defaultTitle,
          });
        }
      }
      return candidateSections;
    }
  }

  // Single-item document: take the first non-generic Heading 1 as Creator ("thẻ 1 trong Word")
  const firstH1Idx = h1Indices.length > 0 ? h1Indices[0] : -1;
  const firstH1Text = firstH1Idx >= 0 ? blocks[firstH1Idx].text : '';

  const bodyLines: string[] = [];
  const urls: string[] = [];
  const images: Array<{ key: string; blob: Blob; caption: string }> = [];
  const seenImg = new Set<string>();
  let titleCandidate = '';

  blocks.forEach((b, idx) => {
    for (const u of b.links) {
      if (!urls.includes(u)) urls.push(u);
    }
    for (const imgKey of b.imageKeys) {
      if (!seenImg.has(imgKey) && mediaMap.has(imgKey)) {
        const entry = mediaMap.get(imgKey)!;
        seenImg.add(imgKey);
        images.push({
          key: imgKey,
          blob: entry.blob,
          caption: stripFileExtension(entry.name) || defaultTitle,
        });
      }
    }
    if (idx === firstH1Idx) {
      // Heading 1 is stored in Creator (characterName), omit duplicating bare creator line at very top
      return;
    }
    if ((b.kind === 'title' || b.kind === 'h2') && !titleCandidate && b.text && !isGenericHeadingLabel(b.text)) {
      titleCandidate = b.text;
    }
    if (b.text) {
      bodyLines.push(b.text);
    }
  });

  // Also include any embedded images inside word/media/* that weren't explicitly linked via r:embed
  if (mediaMap.size > 0) {
    const usedNames = new Set(images.map((im) => im.caption));
    for (const [k, v] of mediaMap.entries()) {
      if (k.startsWith('word/') || seenImg.has(k)) continue;
      seenImg.add(k);
      const cap = stripFileExtension(v.name) || defaultTitle;
      if (images.length < 6 && !usedNames.has(v.name)) {
        usedNames.add(v.name);
        images.push({ key: k, blob: v.blob, caption: cap });
      }
    }
  }

  const bodyText = bodyLines.join('\n').trim();
  const creator =
    cleanCreatorText(firstH1Text) ||
    extractCreatorFromBodyLines(bodyText) ||
    cleanCreatorText(fallbackTabCreator);

  return [
    {
      sectionIndex: 0,
      creatorFromHeading1: creator,
      titleCandidate: defaultTitle || titleCandidate,
      bodyText,
      urls,
      images,
    },
  ];
}

/**
 * Parses a Google Doc via Docs API v1 (with Document Tabs support for "Thẻ 1")
 * and exports as .docx whenever embedded images exist (or Docs API is unavailable)
 * so images load reliably with zero CORS failures.
 */
async function parseGoogleDocFile(
  file: DriveFileMeta,
  accessToken: string
): Promise<ParsedDocumentSection[]> {
  const defaultTitle = stripFileExtension(file.name) || file.name;

  let docxFallback: {
    blocks: ParsedParagraphBlock[];
    mediaMap: Map<string, { blob: Blob; name: string }>;
  } | null = null;

  const loadDocxExport = async () => {
    if (docxFallback) return docxFallback;
    const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      file.id
    )}/export?mimeType=${encodeURIComponent(MIME_DOCX)}`;
    const exportRes = await driveFetch(exportUrl, accessToken);
    if (!exportRes.ok) return null;
    const buf = await exportRes.arrayBuffer();
    docxFallback = await parseDocxArrayBuffer(buf);
    return docxFallback;
  };

  // Try Google Docs API v1 first (supports Document Tabs like "Thẻ 1", "Thẻ 2" + HEADING_1)
  try {
    const docsRes = await driveFetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(file.id)}?includeTabsContent=true`,
      accessToken
    );

    if (docsRes.ok) {
      const docJson = (await docsRes.json()) as {
        title?: string;
        body?: { content?: DocsStructuralElement[] };
        inlineObjects?: Record<string, unknown>;
        tabs?: DocsTabNode[];
      };

      const flatTabs = flattenDocsTabs(docJson.tabs);
      if (flatTabs.length > 0) {
        const hasAnyInlineImages = flatTabs.some(
          (t) =>
            t.documentTab?.inlineObjects &&
            Object.keys(t.documentTab.inlineObjects).length > 0
        );

        // If the Google Doc contains inline images, export as .docx so every image blob is extracted cleanly
        const exported = hasAnyInlineImages ? await loadDocxExport() : null;

        // Inspect Tab 1 ("Thẻ 1") — if it only holds a short Creator name while Tab 2+ hold prompts
        let sharedCreatorFromTab1 = '';
        const nonEmptyTabs: Array<{ tabTitle: string; blocks: ParsedParagraphBlock[] }> = [];
        for (const tab of flatTabs) {
          const blocks: ParsedParagraphBlock[] = [];
          extractBlocksFromDocsElements(tab.documentTab?.body?.content, blocks);
          if (blocks.length > 0) {
            nonEmptyTabs.push({
              tabTitle: tab.tabProperties?.title || '',
              blocks,
            });
          }
        }

        if (nonEmptyTabs.length >= 2) {
          const firstTabText = nonEmptyTabs[0].blocks.map((b) => b.text).join(' ').trim();
          const firstTabIsOnlyShortCreator =
            firstTabText.length > 0 &&
            firstTabText.length <= 90 &&
            nonEmptyTabs[0].blocks.every((b) => b.links.length === 0 && b.imageKeys.length === 0);
          if (firstTabIsOnlyShortCreator) {
            sharedCreatorFromTab1 = cleanCreatorText(firstTabText);
            nonEmptyTabs.shift();
          }
        }

        // If single tab and we have the lossless .docx export with images, use .docx blocks+images directly
        if (nonEmptyTabs.length === 1 && exported && exported.mediaMap.size > 0) {
          const tabTitle = nonEmptyTabs[0].tabTitle;
          const fallbackCreator =
            sharedCreatorFromTab1 ||
            (tabTitle && !isGenericHeadingLabel(tabTitle) ? tabTitle : '');
          return buildSectionsFromBlocks(
            exported.blocks,
            exported.mediaMap,
            defaultTitle,
            fallbackCreator
          );
        }

        const allSections: ParsedDocumentSection[] = [];
        let partCounter = 0;
        for (const tabEntry of nonEmptyTabs) {
          const fallbackTabCreator =
            sharedCreatorFromTab1 ||
            (tabEntry.tabTitle && !isGenericHeadingLabel(tabEntry.tabTitle)
              ? tabEntry.tabTitle
              : '');
          const tabTitle =
            nonEmptyTabs.length > 1 && tabEntry.tabTitle && !isGenericHeadingLabel(tabEntry.tabTitle)
              ? `${defaultTitle} — ${tabEntry.tabTitle}`
              : defaultTitle;
          const sections = buildSectionsFromBlocks(
            tabEntry.blocks,
            exported?.mediaMap ?? new Map(),
            tabTitle,
            fallbackTabCreator
          );
          for (const sec of sections) {
            partCounter += 1;
            allSections.push({
              ...sec,
              sectionIndex: nonEmptyTabs.length > 1 || sections.length > 1 ? partCounter : 0,
            });
          }
        }

        // If images were exported via .docx and none got mapped by Docs inlineObjectId, distribute to first section
        if (
          exported &&
          exported.mediaMap.size > 0 &&
          allSections.length > 0 &&
          allSections.every((s) => s.images.length === 0)
        ) {
          const seenNames = new Set<string>();
          for (const [k, v] of exported.mediaMap.entries()) {
            if (k.startsWith('word/') || seenNames.has(v.name)) continue;
            seenNames.add(v.name);
            if (allSections[0].images.length < 6) {
              allSections[0].images.push({
                key: k,
                blob: v.blob,
                caption: stripFileExtension(v.name) || defaultTitle,
              });
            }
          }
        }

        if (allSections.length > 0) return allSections;
      } else if (docJson.body?.content) {
        const blocks: ParsedParagraphBlock[] = [];
        extractBlocksFromDocsElements(docJson.body.content, blocks);
        const hasImages =
          docJson.inlineObjects && Object.keys(docJson.inlineObjects).length > 0;
        const exported = hasImages ? await loadDocxExport() : null;
        if (exported && exported.mediaMap.size > 0) {
          return buildSectionsFromBlocks(exported.blocks, exported.mediaMap, defaultTitle);
        }
        return buildSectionsFromBlocks(blocks, new Map(), defaultTitle);
      }
    }
  } catch (err) {
    if (err instanceof DriveAuthExpiredError) throw err;
    // Fallback to .docx export below
  }

  // Fallback: export Google Doc directly as .docx via Drive API
  const exported = await loadDocxExport();
  if (exported) {
    return buildSectionsFromBlocks(exported.blocks, exported.mediaMap, defaultTitle);
  }

  // Last resort: plain text export
  const txtRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      file.id
    )}/export?mimeType=text/plain`,
    accessToken
  );
  const text = txtRes.ok ? (await txtRes.text()).trim() : '';
  return [
    {
      sectionIndex: 0,
      creatorFromHeading1: extractCreatorFromBodyLines(text),
      titleCandidate: defaultTitle,
      bodyText: text,
      urls: extractUrlsFromText(text),
      images: [],
    },
  ];
}

async function parseDocxDriveFile(
  file: DriveFileMeta,
  accessToken: string
): Promise<ParsedDocumentSection[]> {
  const defaultTitle = stripFileExtension(file.name) || file.name;
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
    accessToken
  );
  if (!res.ok) return [];
  const buffer = await res.arrayBuffer();
  const parsed = await parseDocxArrayBuffer(buffer);
  return buildSectionsFromBlocks(parsed.blocks, parsed.mediaMap, defaultTitle);
}

async function parseTextLikeDriveFile(
  file: DriveFileMeta,
  accessToken: string
): Promise<ParsedDocumentSection[]> {
  const defaultTitle = stripFileExtension(file.name) || file.name;
  let text = '';

  if (file.mimeType === MIME_GOOGLE_SHEET) {
    const res = await driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        file.id
      )}/export?mimeType=text/csv`,
      accessToken
    );
    if (res.ok) text = (await res.text()).trim();
  } else {
    const res = await driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
      accessToken
    );
    if (res.ok) text = (await res.text()).trim();
  }

  // Support Markdown "# Heading 1" as Creator if present
  let heading1Creator = '';
  const mdH1 = text.match(/^#\s+(.+)$/m);
  if (mdH1?.[1] && !isGenericHeadingLabel(mdH1[1])) {
    heading1Creator = cleanCreatorText(mdH1[1]);
  }
  if (!heading1Creator) {
    heading1Creator = extractCreatorFromBodyLines(text);
  }

  return [
    {
      sectionIndex: 0,
      creatorFromHeading1: heading1Creator,
      titleCandidate: defaultTitle,
      bodyText: text,
      urls: extractUrlsFromText(text),
      images: [],
    },
  ];
}

async function downloadDriveImageBlob(
  file: DriveFileMeta,
  accessToken: string
): Promise<Blob | null> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
    accessToken
  );
  if (!res.ok) return null;
  const blob = await res.blob();
  if (!blob.type.startsWith('image/')) {
    const guessed = guessMimeFromPath(file.name);
    return new Blob([blob], { type: guessed });
  }
  return blob;
}

function isImageFile(file: DriveFileMeta): boolean {
  return (
    file.mimeType.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif)$/i.test(file.name)
  );
}

function isDocumentFile(file: DriveFileMeta): boolean {
  if (file.mimeType === MIME_GOOGLE_DOC) return true;
  if (file.mimeType === MIME_DOCX || /\.docx$/i.test(file.name)) return true;
  if (file.mimeType === MIME_GOOGLE_SHEET) return true;
  if (
    file.mimeType.startsWith('text/') ||
    file.mimeType === 'application/json' ||
    /\.(txt|md|css|html|htm|json|url|webloc)$/i.test(file.name)
  ) {
    return true;
  }
  return false;
}

function resolveFallbackCreatorFromPath(folderPath: string[]): string {
  for (let i = folderPath.length - 1; i >= 0; i -= 1) {
    const segment = folderPath[i]?.trim() || '';
    if (segment && !isCategoryFolderName(segment)) {
      return cleanCreatorText(segment);
    }
  }
  return 'Google Drive';
}

function matchStemScore(docName: string, imageName: string): number {
  const docNorm = normalizeForMatch(stripFileExtension(docName));
  const imgNorm = normalizeForMatch(stripFileExtension(imageName));
  if (!docNorm || !imgNorm) return 0;
  if (docNorm === imgNorm) return 100;
  if (imgNorm.startsWith(docNorm) || docNorm.startsWith(imgNorm)) return 80;
  const docTokens = new Set(docNorm.split(' ').filter((t) => t.length >= 2));
  const imgTokens = imgNorm.split(' ').filter((t) => t.length >= 2);
  let overlap = 0;
  for (const tok of imgTokens) {
    if (docTokens.has(tok)) overlap += 1;
  }
  return overlap > 0 ? Math.min(70, overlap * 20) : 0;
}

function buildTagsForDriveItem(
  folderPath: string[],
  category: string,
  section: VaultSection
): string {
  const tags: string[] = [];
  const seen = new Set<string>();
  const pushTag = (raw: string) => {
    const clean = clampString(raw.replace(/,/g, ' ').trim(), LIMITS.tagMaxLength);
    const key = clean.toLowerCase();
    if (clean && !seen.has(key) && tags.length < LIMITS.tagsMaxCount) {
      seen.add(key);
      tags.push(clean);
    }
  };

  pushTag('Google Drive');
  if (section === 'chat_theme') pushTag('Theme Chat');
  else if (category) pushTag(category);

  for (const seg of folderPath) {
    pushTag(seg);
  }
  return tags.join(', ');
}

function hasItemContentChanged(existing: PromptItem, next: PromptFormValues): boolean {
  if ((existing.section ?? 'prompt') !== next.section) return true;
  if (existing.characterName !== clampString(next.characterName, LIMITS.characterName)) return true;
  if (existing.title !== clampString(next.title, LIMITS.title)) return true;
  if (existing.itemType !== next.itemType) return true;
  if (existing.category !== clampString(next.category || 'Khác', LIMITS.category)) return true;
  if (existing.promptText.trim() !== next.promptText.trim()) return true;
  if (existing.url.trim() !== next.url.trim()) return true;
  if (existing.notes.trim() !== next.notes.trim()) return true;

  const existingMediaIds = (existing.mediaItems ?? []).map((m) => m.id).join('|');
  const nextMediaIds = (next.mediaItems ?? []).map((m) => m.id).join('|');
  if (existingMediaIds !== nextMediaIds) return true;

  return false;
}

export interface SyncGoogleDriveOptions {
  uid: string;
  isAccountMode: boolean;
  accessToken: string;
  folderId?: string;
  existingItems: PromptItem[];
  forceFullRescan?: boolean;
  onProgress?: (progress: DriveSyncProgress) => void;
}

/**
 * Full recursive Google Drive synchronization:
 * - Reads all subfolders, Word (.docx), Google Docs (with Heading 1 / "thẻ 1" -> Creator),
 *   text/CSS/link files, and standalone images inside the target Drive folder.
 * - Classifies every entry into the exact section (Prompt Lệnh / Theme Giao Diện Chat)
 *   and subcategory (NSFW, Game, Chuyển Sinh, Fix, Khác, Theme).
 * - Uploads every embedded & standalone image into shared cloud media (/shared_media)
 *   + local IndexedDB + backend mirror so all accounts & devices display full images.
 * - Automatically creates new items and updates changed items in place without duplicating!
 */
export async function syncGoogleDriveFolder(
  options: SyncGoogleDriveOptions
): Promise<DriveSyncSummary> {
  const folderId = extractDriveFolderId(options.folderId || DEFAULT_GOOGLE_DRIVE_FOLDER_ID);
  const { uid, isAccountMode, accessToken, existingItems, forceFullRescan = false, onProgress } =
    options;

  const allFiles = await listDriveFolderRecursive(folderId, accessToken, onProgress);

  const existingById = new Map<string, PromptItem>();
  for (const it of existingItems) {
    existingById.set(it.id, it);
  }

  const prevCache = readSyncCache(folderId);
  const nextSignatures: Record<string, string> = {};

  // Group files by parentFolderId so standalone images can pair smartly with docs in the same folder
  const docsByFolder = new Map<string, DriveFileMeta[]>();
  const imagesByFolder = new Map<string, DriveFileMeta[]>();
  const otherFiles: DriveFileMeta[] = [];

  for (const f of allFiles) {
    if (isImageFile(f)) {
      const list = imagesByFolder.get(f.parentFolderId) ?? [];
      list.push(f);
      imagesByFolder.set(f.parentFolderId, list);
    } else if (isDocumentFile(f)) {
      const list = docsByFolder.get(f.parentFolderId) ?? [];
      list.push(f);
      docsByFolder.set(f.parentFolderId, list);
    } else {
      otherFiles.push(f);
    }
  }

  // Pair standalone images to docs within each folder
  const pairedImagesByDocId = new Map<string, DriveFileMeta[]>();
  const orphanImagesByFolder = new Map<string, DriveFileMeta[]>();

  for (const [parentId, folderImages] of imagesByFolder.entries()) {
    const folderDocs = docsByFolder.get(parentId) ?? [];
    if (folderDocs.length === 0) {
      orphanImagesByFolder.set(parentId, folderImages);
      continue;
    }
    if (folderDocs.length === 1) {
      // Single document + images in the same folder -> attach all images directly to that document!
      pairedImagesByDocId.set(folderDocs[0].id, folderImages.slice(0, 6));
      continue;
    }

    const unmatched: DriveFileMeta[] = [];
    for (const img of folderImages) {
      let bestDoc: DriveFileMeta | null = null;
      let bestScore = 0;
      for (const docFile of folderDocs) {
        const score = matchStemScore(docFile.name, img.name);
        if (score > bestScore) {
          bestScore = score;
          bestDoc = docFile;
        }
      }
      if (bestDoc && bestScore >= 20) {
        const list = pairedImagesByDocId.get(bestDoc.id) ?? [];
        if (list.length < 6) {
          list.push(img);
          pairedImagesByDocId.set(bestDoc.id, list);
        }
      } else {
        unmatched.push(img);
      }
    }
    if (unmatched.length > 0) {
      orphanImagesByFolder.set(parentId, unmatched);
    }
  }

  const allDocFiles = Array.from(docsByFolder.values()).flat();
  const totalWork = allDocFiles.length + orphanImagesByFolder.size + otherFiles.length;
  let processed = 0;

  let createdCount = 0;
  let updatedCount = 0;
  let uploadedImagesCount = 0;
  let unchangedCount = 0;
  const createdItems: PromptItem[] = [];
  const updatedItems: PromptItem[] = [];

  const uploadBlobAttachment = async (
    fileId: string,
    slotKey: string,
    versionStamp: string,
    blob: Blob,
    caption: string
  ): Promise<MediaAttachment | null> => {
    const mediaId = makeDriveMediaId(fileId, slotKey, versionStamp);
    try {
      await saveItemMediaBlob(uid, mediaId, blob);
    } catch {
      // IndexedDB save optional
    }
    try {
      const ok = await uploadSharedMediaAsset(uid, mediaId, blob);
      if (ok) {
        uploadedImagesCount += 1;
        return {
          id: mediaId,
          url: '',
          kind: 'image',
          caption: clampString(caption || 'Ảnh từ Google Drive', 180),
          isLocal: true,
        };
      }
    } catch {
      // Non-fatal per-image error
    }
    return null;
  };

  const upsertDriveItem = async (
    itemId: string,
    values: PromptFormValues
  ): Promise<void> => {
    const existing = existingById.get(itemId);
    if (existing) {
      // Preserve user pin status if already pinned
      const mergedValues: PromptFormValues = {
        ...values,
        pinned: existing.pinned,
      };
      if (!hasItemContentChanged(existing, mergedValues)) {
        unchangedCount += 1;
        return;
      }

      if (isAccountMode) {
        const updated = await updateAccountPromptItem(itemId, mergedValues);
        existingById.set(itemId, updated);
        updatedItems.push(updated);
      } else {
        await updatePromptItem(uid, itemId, mergedValues);
        const optimistic: PromptItem = {
          ...existing,
          section: mergedValues.section,
          characterName: clampString(mergedValues.characterName, LIMITS.characterName),
          title: clampString(mergedValues.title, LIMITS.title),
          itemType: mergedValues.itemType,
          category: clampString(mergedValues.category, LIMITS.category),
          promptText: mergedValues.promptText,
          negativePrompt: mergedValues.negativePrompt,
          url: mergedValues.url,
          notes: mergedValues.notes,
          mediaItems: mergedValues.mediaItems,
          updatedAtMs: Date.now(),
        };
        existingById.set(itemId, optimistic);
        updatedItems.push(optimistic);
      }
      updatedCount += 1;
      return;
    }

    if (isAccountMode) {
      const created = await createAccountPromptItem(values, itemId);
      if (created) {
        existingById.set(itemId, created);
        createdItems.push(created);
        createdCount += 1;
      }
    } else {
      await createPromptItem(uid, values, itemId);
      const optimistic: PromptItem = {
        id: itemId,
        uid,
        visibility: 'shared',
        section: values.section,
        characterName: clampString(values.characterName, LIMITS.characterName),
        title: clampString(values.title, LIMITS.title),
        itemType: values.itemType,
        category: clampString(values.category, LIMITS.category),
        promptText: values.promptText,
        negativePrompt: values.negativePrompt,
        url: values.url,
        notes: values.notes,
        tags: values.tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        mediaItems: values.mediaItems,
        pinned: values.pinned,
        copyCount: 0,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
      existingById.set(itemId, optimistic);
      createdItems.push(optimistic);
      createdCount += 1;
    }
  };

  // 1. Process all Word (.docx), Google Docs, Text, CSS, and Sheet files
  for (const docFile of allDocFiles) {
    processed += 1;
    const pairedImgs = pairedImagesByDocId.get(docFile.id) ?? [];
    const signature = [
      docFile.modifiedTime || '',
      docFile.name,
      docFile.folderPath.join('/'),
      pairedImgs.map((im) => `${im.id}:${im.modifiedTime || ''}`).join(','),
    ].join('|');
    nextSignatures[docFile.id] = signature;

    const baseItemId = makeDriveItemId(docFile.id, 0);
    const firstPartItemId = makeDriveItemId(docFile.id, 1);
    const alreadyExistsInVault = existingById.has(baseItemId) || existingById.has(firstPartItemId);

    if (!forceFullRescan && alreadyExistsInVault && prevCache.fileSignatures[docFile.id] === signature) {
      unchangedCount += 1;
      continue;
    }

    onProgress?.({
      phase: 'parsing',
      message: `Đang đọc "${docFile.name}" (${processed}/${totalWork})...`,
      processed,
      total: totalWork,
    });

    let sections: ParsedDocumentSection[] = [];
    try {
      if (docFile.mimeType === MIME_GOOGLE_DOC) {
        sections = await parseGoogleDocFile(docFile, accessToken);
      } else if (docFile.mimeType === MIME_DOCX || /\.docx$/i.test(docFile.name)) {
        sections = await parseDocxDriveFile(docFile, accessToken);
      } else {
        sections = await parseTextLikeDriveFile(docFile, accessToken);
      }
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) throw err;
      continue;
    }

    if (sections.length === 0) continue;

    // Download paired standalone images in the same folder once
    const pairedAttachments: MediaAttachment[] = [];
    for (const imgFile of pairedImgs) {
      try {
        const blob = await downloadDriveImageBlob(imgFile, accessToken);
        if (!blob) continue;
        const att = await uploadBlobAttachment(
          imgFile.id,
          'standalone',
          imgFile.modifiedTime || '1',
          blob,
          stripFileExtension(imgFile.name)
        );
        if (att) pairedAttachments.push(att);
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) throw err;
      }
    }

    const fallbackCreator = resolveFallbackCreatorFromPath(docFile.folderPath);

    for (const sec of sections) {
      const itemId = makeDriveItemId(docFile.id, sec.sectionIndex);

      // Upload embedded Word/Docs images (up to 6 total including paired standalone images)
      const mediaItems: MediaAttachment[] = [];
      for (let idx = 0; idx < sec.images.length && mediaItems.length < 6; idx += 1) {
        const emb = sec.images[idx];
        const att = await uploadBlobAttachment(
          docFile.id,
          `s${sec.sectionIndex}_img${idx}_${emb.key}`,
          docFile.modifiedTime || '1',
          emb.blob,
          emb.caption
        );
        if (att) mediaItems.push(att);
      }
      for (const att of pairedAttachments) {
        if (mediaItems.length >= 6) break;
        if (!mediaItems.some((m) => m.id === att.id)) {
          mediaItems.push(att);
        }
      }

      const descriptionUrls = docFile.description ? extractUrlsFromText(docFile.description) : [];
      const allUrls = [...sec.urls, ...descriptionUrls];
      const primaryUrl = allUrls[0] || docFile.webViewLink || '';
      const validPrimaryUrl = validateHttpUrl(primaryUrl).valid
        ? validateHttpUrl(primaryUrl).sanitized
        : '';

      const creator =
        clampString(sec.creatorFromHeading1 || fallbackCreator || 'Google Drive', LIMITS.characterName) ||
        'Google Drive';

      const rawTitle =
        sections.length > 1 && sec.titleCandidate && sec.titleCandidate !== stripFileExtension(docFile.name)
          ? sec.titleCandidate
          : sec.titleCandidate || stripFileExtension(docFile.name) || creator;
      const title = clampString(rawTitle, LIMITS.title) || 'Mục từ Google Drive';

      const { section, category } = classifyDriveEntry({
        folderPath: docFile.folderPath,
        title,
        creator,
        bodyText: sec.bodyText,
        url: validPrimaryUrl,
        fileName: docFile.name,
      });

      const promptText = clampRawString(sec.bodyText, LIMITS.promptText);
      const negativePrompt = extractNegativePromptFromBody(sec.bodyText);
      const itemType: ItemType =
        promptText.length > 0 && validPrimaryUrl
          ? 'both'
          : validPrimaryUrl && promptText.length === 0
            ? 'link'
            : 'prompt';

      const extraUrls = allUrls.slice(1, 5);
      const noteParts: string[] = [];
      if (docFile.folderPath.length > 0) {
        noteParts.push(`Thư mục Drive: ${docFile.folderPath.join(' / ')}`);
      } else {
        noteParts.push(`Nguồn Google Drive: ${docFile.name}`);
      }
      if (docFile.description?.trim()) {
        noteParts.push(docFile.description.trim());
      }
      if (extraUrls.length > 0) {
        noteParts.push(`Link kèm thêm:\n${extraUrls.join('\n')}`);
      }
      const notes = clampRawString(noteParts.join('\n'), LIMITS.notes);
      const tagsText = buildTagsForDriveItem(docFile.folderPath, category, section);

      onProgress?.({
        phase: 'saving',
        message: `Đang lưu "${title.slice(0, 42)}" vào ${
          section === 'chat_theme' ? 'Theme Chat' : category
        }...`,
        processed,
        total: totalWork,
      });

      await upsertDriveItem(itemId, {
        editingItemId: '',
        section,
        characterName: creator,
        title,
        itemType,
        category,
        promptText,
        negativePrompt,
        url: validPrimaryUrl,
        notes,
        tagsText,
        mediaItems,
        pinned: false,
      });
    }
  }

  // 2. Process standalone image folders that had no matching Word/Docs file (so EVERY Drive image appears!)
  for (const [parentId, imgs] of orphanImagesByFolder.entries()) {
    processed += 1;
    if (imgs.length === 0) continue;

    // Group in chunks of up to 6 images (respecting Firestore mediaItems max 6)
    const chunks: DriveFileMeta[][] = [];
    for (let i = 0; i < imgs.length; i += 6) {
      chunks.push(imgs.slice(i, i + 6));
    }

    for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx += 1) {
      const chunk = chunks[chunkIdx];
      const firstImg = chunk[0];
      const groupKey = `imgfolder_${parentId}_${chunkIdx}`;
      const signature = [
        firstImg.folderPath.join('/'),
        chunk.map((im) => `${im.id}:${im.name}:${im.modifiedTime || ''}`).join(','),
      ].join('|');
      nextSignatures[groupKey] = signature;

      const itemId = makeDriveItemId(`imgs_${parentId}`, chunkIdx);
      if (!forceFullRescan && existingById.has(itemId) && prevCache.fileSignatures[groupKey] === signature) {
        unchangedCount += 1;
        continue;
      }

      onProgress?.({
        phase: 'parsing',
        message: `Đang tải ${chunk.length} ảnh trong "${
          firstImg.folderPath[firstImg.folderPath.length - 1] || 'Google Drive'
        }"...`,
        processed,
        total: totalWork,
      });

      const mediaItems: MediaAttachment[] = [];
      for (const imgFile of chunk) {
        try {
          const blob = await downloadDriveImageBlob(imgFile, accessToken);
          if (!blob) continue;
          const att = await uploadBlobAttachment(
            imgFile.id,
            'gallery',
            imgFile.modifiedTime || '1',
            blob,
            stripFileExtension(imgFile.name)
          );
          if (att) mediaItems.push(att);
        } catch (err) {
          if (err instanceof DriveAuthExpiredError) throw err;
        }
      }

      if (mediaItems.length === 0) continue;

      const folderName =
        firstImg.folderPath[firstImg.folderPath.length - 1] || stripFileExtension(firstImg.name);
      const creator = resolveFallbackCreatorFromPath(firstImg.folderPath);
      const title = clampString(
        chunks.length > 1 ? `${folderName} (Bộ ảnh ${chunkIdx + 1})` : folderName,
        LIMITS.title
      );
      const { section, category } = classifyDriveEntry({
        folderPath: firstImg.folderPath,
        title,
        creator,
        bodyText: chunk.map((c) => `${c.name} ${c.description || ''}`).join(' '),
        url: firstImg.webViewLink || '',
        fileName: firstImg.name,
      });

      const validUrl =
        firstImg.webViewLink && validateHttpUrl(firstImg.webViewLink).valid
          ? validateHttpUrl(firstImg.webViewLink).sanitized
          : '';

      await upsertDriveItem(itemId, {
        editingItemId: '',
        section,
        characterName: creator,
        title,
        itemType: validUrl ? 'link' : 'prompt',
        category,
        promptText: '',
        negativePrompt: '',
        url: validUrl,
        notes: clampRawString(
          `Bộ ảnh đồng bộ từ Google Drive (${chunk.map((c) => c.name).join(', ')})`,
          LIMITS.notes
        ),
        tagsText: buildTagsForDriveItem(firstImg.folderPath, category, section),
        mediaItems,
        pinned: false,
      });
    }
  }

  // 3. Process other Drive files (e.g. PDFs or shared links) as clean link entries
  for (const file of otherFiles) {
    processed += 1;
    const signature = `${file.modifiedTime || ''}|${file.name}|${file.folderPath.join('/')}`;
    nextSignatures[file.id] = signature;

    const itemId = makeDriveItemId(file.id, 0);
    if (!forceFullRescan && existingById.has(itemId) && prevCache.fileSignatures[file.id] === signature) {
      unchangedCount += 1;
      continue;
    }

    const validUrl =
      file.webViewLink && validateHttpUrl(file.webViewLink).valid
        ? validateHttpUrl(file.webViewLink).sanitized
        : '';
    if (!validUrl) continue;

    const title = clampString(stripFileExtension(file.name) || file.name, LIMITS.title);
    const creator = resolveFallbackCreatorFromPath(file.folderPath);
    const { section, category } = classifyDriveEntry({
      folderPath: file.folderPath,
      title,
      creator,
      bodyText: file.description || '',
      url: validUrl,
      fileName: file.name,
    });

    await upsertDriveItem(itemId, {
      editingItemId: '',
      section,
      characterName: creator,
      title,
      itemType: 'link',
      category,
      promptText: '',
      negativePrompt: '',
      url: validUrl,
      notes: clampRawString(
        [
          file.folderPath.length > 0 ? `Thư mục Drive: ${file.folderPath.join(' / ')}` : '',
          file.description || '',
        ]
          .filter(Boolean)
          .join('\n'),
        LIMITS.notes
      ),
      tagsText: buildTagsForDriveItem(file.folderPath, category, section),
      mediaItems: [],
      pinned: false,
    });
  }

  const syncedAt = Date.now();
  writeSyncCache({
    folderId,
    lastSyncedAt: syncedAt,
    fileSignatures: nextSignatures,
  });

  // Record shared cloud backup log when anything changed
  let backupLog: AutoBackupLog | null = null;
  if (createdCount > 0 || updatedCount > 0 || uploadedImagesCount > 0) {
    const parts: string[] = [];
    if (createdCount > 0) parts.push(`thêm ${createdCount} mục`);
    if (updatedCount > 0) parts.push(`cập nhật ${updatedCount} mục`);
    if (uploadedImagesCount > 0) parts.push(`${uploadedImagesCount} ảnh`);
    const label = `Đồng bộ Google Drive: ${parts.join(', ')}`;
    try {
      if (isAccountMode) {
        backupLog = await recordAccountBackupLog(label, existingById.size);
      } else {
        await recordAutoBackupLog(uid, label, existingById.size);
      }
    } catch {
      // Non-fatal backup log failure
    }
  }

  onProgress?.({
    phase: 'done',
    message: 'Đã hoàn tất đồng bộ Google Drive.',
    processed: totalWork,
    total: totalWork,
  });

  return {
    folderId,
    scannedFiles: allFiles.length,
    createdCount,
    updatedCount,
    uploadedImagesCount,
    unchangedCount,
    syncedAt,
    createdItems,
    updatedItems,
    backupLog,
  };
}
