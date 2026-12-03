import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import express, { type NextFunction, type Request, type Response } from 'express';
import nodemailer from 'nodemailer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;

// Session HMAC secret: use env var if configured, otherwise cryptographically random per server boot
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 24
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const OTP_TTL_MS = 1000 * 60 * 10; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;

const DEFAULT_FIREBASE_WEB_API_KEY = 'AIzaSyCMB3vY68BAdCKEl1POY6bI-9NHIbFXsig';

function loadFirebaseWebApiKey(): string {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return DEFAULT_FIREBASE_WEB_API_KEY;
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: unknown; projectId?: unknown };
    if (
      typeof parsed.projectId === 'string' &&
      parsed.projectId === 'chuyentaunangha' &&
      typeof parsed.apiKey === 'string' &&
      parsed.apiKey.trim()
    ) {
      return parsed.apiKey.trim();
    }
    return DEFAULT_FIREBASE_WEB_API_KEY;
  } catch {
    return DEFAULT_FIREBASE_WEB_API_KEY;
  }
}

const FIREBASE_WEB_API_KEY = loadFirebaseWebApiKey();

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  displayName: string;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser | null> {
  if (!FIREBASE_WEB_API_KEY || !idToken || idToken.length > 4096) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        disabled?: boolean;
      }>;
    };
    const u = data.users?.[0];
    if (!u || !u.localId || !u.email || u.emailVerified !== true || u.disabled === true) {
      return null;
    }
    return {
      uid: u.localId,
      email: u.email,
      displayName: (u.displayName || u.email.split('@')[0] || 'Bạn').slice(0, 80),
    };
  } catch {
    return null;
  }
}

// =========================================================================
// SQLITE DATABASE (PARAMETERIZED QUERIES ONLY)
// =========================================================================

const DATA_DIR = path.resolve(__dirname, '.data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}

const db = new Database(path.join(DATA_DIR, 'vault.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_lower TEXT NOT NULL UNIQUE,
    nickname TEXT NOT NULL DEFAULT '',
    linked_email TEXT NOT NULL DEFAULT '',
    linked_email_lower TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    password_hint TEXT NOT NULL DEFAULT '',
    avatar_frame_id TEXT NOT NULL DEFAULT 'acanthus_crest',
    avatar_data_url TEXT NOT NULL DEFAULT '',
    custom_frames_json TEXT NOT NULL DEFAULT '[]',
    token_version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_accounts_email_lower ON accounts(linked_email_lower);

  CREATE TABLE IF NOT EXISTS password_reset_otps (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    otp_salt TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    used INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_reset_otps_account ON password_reset_otps(account_id, created_at);

  CREATE TABLE IF NOT EXISTS gmail_reset_otps (
    id TEXT PRIMARY KEY,
    firebase_uid TEXT NOT NULL,
    email TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    otp_salt TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    used INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_gmail_reset_otps_uid ON gmail_reset_otps(firebase_uid, created_at);

  CREATE TABLE IF NOT EXISTS prompt_items (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    section TEXT NOT NULL DEFAULT 'prompt',
    character_name TEXT NOT NULL,
    title TEXT NOT NULL,
    item_type TEXT NOT NULL DEFAULT 'both',
    category TEXT NOT NULL DEFAULT 'Khác',
    prompt_text TEXT NOT NULL DEFAULT '',
    negative_prompt TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    media_items_json TEXT NOT NULL DEFAULT '[]',
    pinned INTEGER NOT NULL DEFAULT 0,
    copy_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_prompt_items_account ON prompt_items(account_id);

  CREATE TABLE IF NOT EXISTS appearance_settings (
    account_id TEXT PRIMARY KEY,
    settings_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS prompt_drafts (
    account_id TEXT PRIMARY KEY,
    draft_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS backup_logs (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    action_label TEXT NOT NULL,
    item_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_backup_logs_account ON backup_logs(account_id, created_at);

  CREATE TABLE IF NOT EXISTS shared_prompt_items (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL DEFAULT 'shared',
    section TEXT NOT NULL DEFAULT 'prompt',
    character_name TEXT NOT NULL,
    title TEXT NOT NULL,
    item_type TEXT NOT NULL DEFAULT 'both',
    category TEXT NOT NULL DEFAULT 'Khác',
    prompt_text TEXT NOT NULL DEFAULT '',
    negative_prompt TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    media_items_json TEXT NOT NULL DEFAULT '[]',
    pinned INTEGER NOT NULL DEFAULT 0,
    copy_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shared_media_assets (
    id TEXT PRIMARY KEY,
    mime_type TEXT NOT NULL,
    data_url TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS deleted_shared_item_ids (
    id TEXT PRIMARY KEY,
    deleted_at INTEGER NOT NULL
  );
`);

// =========================================================================
// CRYPTOGRAPHY HELPERS (SCRYPT + TIMING-SAFE + HMAC BEARER TOKENS)
// =========================================================================

function hashPasswordScrypt(password: string, saltHex?: string): { hash: string; salt: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return { hash: derived.toString('hex'), salt };
}

function verifyPasswordScrypt(password: string, salt: string, storedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashOtp(code: string, salt: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(`${salt}:${code}`).digest('hex');
}

function verifyOtpHash(code: string, salt: string, storedHash: string): boolean {
  try {
    const candidate = Buffer.from(hashOtp(code, salt), 'hex');
    const expected = Buffer.from(storedHash, 'hex');
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

interface SessionPayload {
  sub: string;
  tv: number;
  exp: number;
}

function signSessionToken(accountId: string, tokenVersion: number): string {
  const payload: SessionPayload = {
    sub: accountId,
    tv: tokenVersion,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionPayload;
    if (
      typeof parsed.sub !== 'string' ||
      typeof parsed.tv !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

// =========================================================================
// RATE LIMITER (IN-MEMORY SLIDING WINDOW)
// =========================================================================

interface RateBucket {
  hits: number[];
}

const rateBuckets = new Map<string, RateBucket>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const bucket = rateBuckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((ts) => ts > cutoff);
  if (bucket.hits.length >= maxRequests) {
    const oldest = bucket.hits[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(key, bucket);
    return { allowed: false, retryAfterSec };
  }
  bucket.hits.push(now);
  rateBuckets.set(key, bucket);
  return { allowed: true, retryAfterSec: 0 };
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket.remoteAddress || 'unknown').slice(0, 64);
}

// =========================================================================
// INPUT VALIDATION & SANITIZATION HELPERS
// =========================================================================

const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,32}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SAFE_DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const ALLOWED_FRAME_ID_REGEX = /^[a-zA-Z0-9_:-]{1,64}$/;

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function cleanMultiline(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n').slice(0, maxLen);
}

function validateSafeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 1000) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function validateAvatarDataUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 260_000) return '';
  if (!SAFE_DATA_IMAGE_REGEX.test(trimmed)) return '';
  return trimmed;
}

interface CustomFrameRecord {
  id: string;
  name: string;
  imageUrl: string;
  isLocal: boolean;
}

function sanitizeCustomFrames(raw: unknown): CustomFrameRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomFrameRecord[] = [];
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && ALLOWED_FRAME_ID_REGEX.test(obj.id) ? obj.id : '';
    const name = cleanText(obj.name, 48);
    const isLocal = Boolean(obj.isLocal);
    let imageUrl = '';
    if (!isLocal && typeof obj.imageUrl === 'string') {
      const candidate = obj.imageUrl.trim();
      if (candidate.startsWith('https://') && candidate.length <= 1000) {
        imageUrl = validateSafeHttpUrl(candidate);
      } else if (SAFE_DATA_IMAGE_REGEX.test(candidate) && candidate.length <= 320_000) {
        imageUrl = candidate;
      }
    }
    if (id && name) {
      out.push({ id, name, imageUrl, isLocal });
    }
  }
  return out;
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local.slice(0, 1) : `${local.slice(0, 2)}***${local.slice(-1)}`;
  return `${visible}@${domain}`;
}

interface AccountRow {
  id: string;
  username: string;
  username_lower: string;
  nickname: string;
  linked_email: string;
  linked_email_lower: string;
  password_hash: string;
  password_salt: string;
  password_hint: string;
  avatar_frame_id: string;
  avatar_data_url: string;
  custom_frames_json: string;
  token_version: number;
  created_at: number;
  updated_at: number;
}

function serializeAccount(row: AccountRow) {
  let customFrames: CustomFrameRecord[] = [];
  try {
    customFrames = sanitizeCustomFrames(JSON.parse(row.custom_frames_json || '[]'));
  } catch {
    customFrames = [];
  }
  return {
    uid: row.id,
    username: row.username,
    nickname: row.nickname,
    displayName: row.nickname || row.username,
    email: row.linked_email,
    avatarFrameId: row.avatar_frame_id || 'acanthus_crest',
    avatarDataUrl: row.avatar_data_url || '',
    customFrames,
    passwordHint: row.password_hint || '',
    authMode: 'account' as const,
  };
}

// =========================================================================
// SMTP EMAIL SENDER (GMAIL APP PASSWORD / STANDARD SMTP)
// =========================================================================

function getMailTransporter() {
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  if (!user || !pass) {
    return null;
  }
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT) || 465;
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE !== 'false' : port === 465;
  const from = (process.env.SMTP_FROM || `Chuyến Tàu Nắng Hạ <${user}>`).trim();

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });

  return { transporter, from };
}

async function sendRecoveryOtpEmail(toEmail: string, username: string, code: string): Promise<void> {
  const mailer = getMailTransporter();
  if (!mailer) {
    throw new Error('SMTP_NOT_CONFIGURED');
  }

  const safeUser = username.replace(/[<>&"']/g, '');
  await mailer.transporter.sendMail({
    from: mailer.from,
    to: toEmail,
    subject: `[Chuyến Tàu Nắng Hạ] Mã xác minh đặt lại mật khẩu: ${code}`,
    text:
      `Xin chào ${safeUser},\n\n` +
      `Bạn vừa yêu cầu đặt lại mật khẩu cho tài khoản tại Chuyến Tàu Nắng Hạ / Khu Vườn Nắng Hạ.\n` +
      `Mã xác minh 6 số của bạn là: ${code}\n\n` +
      `Mã có hiệu lực trong 10 phút và chỉ sử dụng được một lần. Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này và không chia sẻ mã cho bất kỳ ai.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; background: #18120c; color: #fef6df; border: 1px solid #d4af37; border-radius: 16px; padding: 28px;">
        <h2 style="margin: 0 0 8px; color: #fce29a; font-size: 20px;">Chuyến Tàu Nắng Hạ</h2>
        <p style="margin: 0 0 18px; color: #f6e7c1; font-size: 14px; line-height: 1.6;">
          Xin chào <strong>${safeUser}</strong>, đây là mã xác minh để đặt lại mật khẩu cho tài khoản đã liên kết Gmail của bạn:
        </p>
        <div style="text-align: center; margin: 22px 0; padding: 16px; background: rgba(246, 213, 134, 0.12); border: 1px solid rgba(246, 213, 134, 0.48); border-radius: 12px;">
          <span style="font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #fff4cc;">${code}</span>
        </div>
        <p style="margin: 0; color: #d8c7a0; font-size: 12px; line-height: 1.6;">
          Mã có hiệu lực trong <strong>10 phút</strong> và chỉ dùng 1 lần. Tuyệt đối không chia sẻ mã này cho bất kỳ ai.
        </p>
      </div>
    `,
  });
}

// =========================================================================
// AUTH MIDDLEWARE
// =========================================================================

interface AuthenticatedRequest extends Request {
  account?: AccountRow;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Vui lòng đăng nhập lại để tiếp tục.' });
    return;
  }
  const token = header.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM accounts WHERE id = ?')
    .get(payload.sub) as AccountRow | undefined;

  if (!row || row.token_version !== payload.tv) {
    res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã đăng xuất.' });
    return;
  }

  req.account = row;
  next();
}

// =========================================================================
// EXPRESS APPLICATION SETUP
// =========================================================================

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  // Baseline security headers (keep iframe & Google Sign-In popup compatible)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.headers['sec-fetch-dest'] !== 'iframe') {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    }
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // -----------------------------------------------------------------------
  // AUTH ROUTES
  // -----------------------------------------------------------------------

  app.post('/api/auth/register', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`register:${ip}`, 10, 60 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Bạn đã tạo quá nhiều tài khoản trong thời gian ngắn. Vui lòng thử lại sau ${rl.retryAfterSec} giây.`,
      });
      return;
    }

    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const nickname = cleanText(req.body?.nickname, 60);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const linkedEmailRaw = typeof req.body?.linkedEmail === 'string' ? req.body.linkedEmail.trim() : '';
    const passwordHint = cleanText(req.body?.passwordHint, 120);
    const avatarFrameId =
      typeof req.body?.avatarFrameId === 'string' && ALLOWED_FRAME_ID_REGEX.test(req.body.avatarFrameId)
        ? req.body.avatarFrameId
        : 'acanthus_crest';

    if (!USERNAME_REGEX.test(username)) {
      res.status(400).json({
        error: 'Tên đăng nhập dài 3–32 ký tự, chỉ gồm chữ cái không dấu, số và ký tự _ . -',
      });
      return;
    }

    if (password.length < 8 || password.length > 128) {
      res.status(400).json({
        error: 'Mật khẩu cần tối thiểu 8 ký tự (tối đa 128 ký tự) để đảm bảo an toàn.',
      });
      return;
    }

    let linkedEmail = '';
    let linkedEmailLower = '';
    if (linkedEmailRaw) {
      if (linkedEmailRaw.length > 254 || !EMAIL_REGEX.test(linkedEmailRaw)) {
        res.status(400).json({ error: 'Địa chỉ Gmail liên kết chưa đúng định dạng.' });
        return;
      }
      linkedEmail = linkedEmailRaw;
      linkedEmailLower = linkedEmailRaw.toLowerCase();
    }

    const usernameLower = username.toLowerCase();
    const existing = db
      .prepare('SELECT id FROM accounts WHERE username_lower = ?')
      .get(usernameLower) as { id: string } | undefined;

    if (existing) {
      res.status(409).json({ error: 'Tên đăng nhập này đã được sử dụng. Vui lòng chọn tên khác.' });
      return;
    }

    const now = Date.now();
    const accountId = `acc_${crypto.randomBytes(12).toString('hex')}`;
    const { hash, salt } = hashPasswordScrypt(password);

    db.prepare(
      `INSERT INTO accounts (
        id, username, username_lower, nickname, linked_email, linked_email_lower,
        password_hash, password_salt, password_hint, avatar_frame_id, avatar_data_url,
        custom_frames_json, token_version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '[]', 1, ?, ?)`
    ).run(
      accountId,
      username,
      usernameLower,
      nickname,
      linkedEmail,
      linkedEmailLower,
      hash,
      salt,
      passwordHint,
      avatarFrameId,
      now,
      now
    );

    db.prepare(
      `INSERT INTO backup_logs (id, account_id, action_label, item_count, created_at)
       VALUES (?, ?, ?, 0, ?)`
    ).run(
      `bak_${crypto.randomBytes(8).toString('hex')}`,
      accountId,
      'Khởi tạo tài khoản & không gian cá nhân an toàn',
      now
    );

    const created = db
      .prepare('SELECT * FROM accounts WHERE id = ?')
      .get(accountId) as AccountRow;

    const token = signSessionToken(created.id, created.token_version);
    res.status(201).json({ token, account: serializeAccount(created) });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const usernameInput = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const lookupKey = usernameInput.toLowerCase();

    const rl = checkRateLimit(`login:${ip}:${lookupKey.slice(0, 32)}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Bạn đã thử đăng nhập quá nhiều lần. Vui lòng chờ ${rl.retryAfterSec} giây rồi thử lại.`,
      });
      return;
    }

    if (!usernameInput || !password) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM accounts WHERE username_lower = ?')
      .get(lookupKey) as AccountRow | undefined;

    if (!row || !verifyPasswordScrypt(password, row.password_salt, row.password_hash)) {
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
      return;
    }

    const token = signSessionToken(row.id, row.token_version);
    res.json({ token, account: serializeAccount(row) });
  });

  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    if (!identifier) {
      res.status(400).json({ error: 'Vui lòng nhập tên đăng nhập hoặc Gmail đã liên kết.' });
      return;
    }

    const rl = checkRateLimit(`forgot:${ip}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Bạn gửi yêu cầu quá nhanh. Vui lòng chờ ${rl.retryAfterSec} giây rồi thử lại.`,
      });
      return;
    }

    const lower = identifier.toLowerCase();
    const row = db
      .prepare('SELECT * FROM accounts WHERE username_lower = ? OR (linked_email_lower != "" AND linked_email_lower = ?)')
      .get(lower, lower) as AccountRow | undefined;

    if (!row) {
      res.status(404).json({
        error: 'Không tìm thấy tài khoản khớp với thông tin bạn nhập.',
      });
      return;
    }

    if (!row.linked_email) {
      res.status(400).json({
        error:
          'Tài khoản này chưa liên kết Gmail từ trước nên không thể gửi mã xác minh khôi phục mật khẩu.',
      });
      return;
    }

    // 60-second cooldown between OTP sends per account
    const recentOtp = db
      .prepare('SELECT created_at FROM password_reset_otps WHERE account_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(row.id) as { created_at: number } | undefined;

    const now = Date.now();
    if (recentOtp && now - recentOtp.created_at < 60_000) {
      const waitSec = Math.ceil((60_000 - (now - recentOtp.created_at)) / 1000);
      res.status(429).json({
        error: `Vui lòng chờ ${waitSec} giây trước khi yêu cầu gửi lại mã xác minh mới.`,
      });
      return;
    }

    // Check SMTP availability before creating active OTP
    if (!getMailTransporter()) {
      res.status(503).json({
        error:
          'Hệ thống gửi email Gmail chưa được cấu hình (cần thiết lập SMTP_USER và SMTP_PASS là Mật khẩu ứng dụng Gmail trong Secrets của môi trường).',
      });
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const otpSalt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtp(otpCode, otpSalt);
    const otpId = `otp_${crypto.randomBytes(10).toString('hex')}`;

    // Invalidate any previous unused OTPs for this account
    db.prepare('UPDATE password_reset_otps SET used = 1 WHERE account_id = ? AND used = 0').run(row.id);

    db.prepare(
      `INSERT INTO password_reset_otps (id, account_id, otp_hash, otp_salt, expires_at, attempts, used, created_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, ?)`
    ).run(otpId, row.id, otpHash, otpSalt, now + OTP_TTL_MS, now);

    try {
      await sendRecoveryOtpEmail(row.linked_email, row.username, otpCode);
      res.json({
        sent: true,
        maskedEmail: maskEmail(row.linked_email),
        expiresInMinutes: 10,
      });
    } catch {
      // Mark OTP unused/invalidated if mail failed
      db.prepare('UPDATE password_reset_otps SET used = 1 WHERE id = ?').run(otpId);
      res.status(502).json({
        error:
          'Không thể gửi email xác minh qua máy chủ SMTP lúc này. Vui lòng kiểm tra lại cấu hình SMTP_USER / SMTP_PASS và thử lại.',
      });
    }
  });

  app.post('/api/auth/reset-password', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`reset:${ip}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Bạn đã thử quá nhiều lần. Vui lòng chờ ${rl.retryAfterSec} giây.`,
      });
      return;
    }

    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!identifier || !/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Vui lòng nhập đúng tên tài khoản và mã xác minh gồm 6 chữ số.' });
      return;
    }

    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'Mật khẩu mới cần tối thiểu 8 ký tự (tối đa 128 ký tự).' });
      return;
    }

    const lower = identifier.toLowerCase();
    const row = db
      .prepare('SELECT * FROM accounts WHERE username_lower = ? OR (linked_email_lower != "" AND linked_email_lower = ?)')
      .get(lower, lower) as AccountRow | undefined;

    if (!row || !row.linked_email) {
      res.status(400).json({ error: 'Mã xác minh không hợp lệ hoặc đã hết hạn.' });
      return;
    }

    const otpRow = db
      .prepare(
        `SELECT * FROM password_reset_otps
         WHERE account_id = ? AND used = 0
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(row.id) as
      | {
          id: string;
          otp_hash: string;
          otp_salt: string;
          expires_at: number;
          attempts: number;
          used: number;
        }
      | undefined;

    const now = Date.now();
    if (!otpRow || otpRow.expires_at < now || otpRow.attempts >= OTP_MAX_ATTEMPTS) {
      res.status(400).json({
        error: 'Mã xác minh đã hết hạn hoặc vượt quá số lần thử. Vui lòng yêu cầu gửi mã mới.',
      });
      return;
    }

    if (!verifyOtpHash(code, otpRow.otp_salt, otpRow.otp_hash)) {
      const nextAttempts = otpRow.attempts + 1;
      db.prepare('UPDATE password_reset_otps SET attempts = ?, used = ? WHERE id = ?').run(
        nextAttempts,
        nextAttempts >= OTP_MAX_ATTEMPTS ? 1 : 0,
        otpRow.id
      );
      const left = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
      res.status(400).json({
        error:
          left > 0
            ? `Mã xác minh chưa chính xác (còn ${left} lần thử).`
            : 'Bạn đã nhập sai mã quá nhiều lần. Vui lòng yêu cầu gửi mã xác minh mới.',
      });
      return;
    }

    // Consume OTP & update password hash + rotate token_version to revoke old sessions
    const { hash, salt } = hashPasswordScrypt(newPassword);
    db.prepare('UPDATE password_reset_otps SET used = 1 WHERE account_id = ?').run(row.id);
    db.prepare(
      `UPDATE accounts
       SET password_hash = ?, password_salt = ?, token_version = token_version + 1, updated_at = ?
       WHERE id = ?`
    ).run(hash, salt, now, row.id);

    db.prepare(
      `INSERT INTO backup_logs (id, account_id, action_label, item_count, created_at)
       VALUES (?, ?, ?, (SELECT COUNT(*) FROM prompt_items WHERE account_id = ?), ?)`
    ).run(
      `bak_${crypto.randomBytes(8).toString('hex')}`,
      row.id,
      'Đặt lại mật khẩu an toàn qua mã xác minh Gmail',
      row.id,
      now
    );

    const updated = db.prepare('SELECT * FROM accounts WHERE id = ?').get(row.id) as AccountRow;
    const token = signSessionToken(updated.id, updated.token_version);
    res.json({ token, account: serializeAccount(updated) });
  });

  // -----------------------------------------------------------------------
  // GMAIL VAULT PASSWORD RECOVERY OTP ROUTES (FIREBASE ID TOKEN VERIFIED)
  // -----------------------------------------------------------------------

  app.post('/api/gmail-reset/request', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`gmail_otp_req:${ip}`, 6, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Bạn gửi yêu cầu quá nhanh. Vui lòng chờ ${rl.retryAfterSec} giây rồi thử lại.`,
      });
      return;
    }

    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Vui lòng đăng nhập lại bằng Gmail trước khi yêu cầu mã xác minh.' });
      return;
    }
    const idToken = header.slice(7).trim();
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ error: 'Phiên Gmail chưa được xác thực hoặc đã hết hạn. Vui lòng đăng nhập lại.' });
      return;
    }

    const recent = db
      .prepare('SELECT created_at FROM gmail_reset_otps WHERE firebase_uid = ? ORDER BY created_at DESC LIMIT 1')
      .get(verified.uid) as { created_at: number } | undefined;

    const now = Date.now();
    if (recent && now - recent.created_at < 45_000) {
      const waitSec = Math.ceil((45_000 - (now - recent.created_at)) / 1000);
      res.status(429).json({
        error: `Vui lòng chờ ${waitSec} giây trước khi yêu cầu gửi lại mã mới.`,
      });
      return;
    }

    if (!getMailTransporter()) {
      res.status(503).json({
        smtpNotConfigured: true,
        error:
          'Hệ thống gửi mail tự động chưa được cấu hình SMTP_USER / SMTP_PASS. Bạn có thể bấm "Xác thực nhanh bằng cửa sổ Gmail" ngay bên dưới để đặt lại mật khẩu tức thì.',
      });
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const otpSalt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtp(otpCode, otpSalt);
    const otpId = `gotp_${crypto.randomBytes(10).toString('hex')}`;

    db.prepare('UPDATE gmail_reset_otps SET used = 1 WHERE firebase_uid = ? AND used = 0').run(verified.uid);
    db.prepare(
      `INSERT INTO gmail_reset_otps (id, firebase_uid, email, otp_hash, otp_salt, expires_at, attempts, used, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)`
    ).run(otpId, verified.uid, verified.email, otpHash, otpSalt, now + OTP_TTL_MS, now);

    try {
      await sendRecoveryOtpEmail(verified.email, verified.displayName, otpCode);
      res.json({
        sent: true,
        maskedEmail: maskEmail(verified.email),
        expiresInMinutes: 10,
      });
    } catch {
      db.prepare('UPDATE gmail_reset_otps SET used = 1 WHERE id = ?').run(otpId);
      res.status(502).json({
        error:
          'Không thể gửi email xác minh qua máy chủ SMTP lúc này. Bạn có thể thử lại hoặc dùng nút xác thực nhanh bằng cửa sổ Gmail.',
      });
    }
  });

  app.post('/api/gmail-reset/verify', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`gmail_otp_ver:${ip}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({
        error: `Bạn đã thử quá nhiều lần. Vui lòng chờ ${rl.retryAfterSec} giây.`,
      });
      return;
    }

    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Vui lòng đăng nhập lại bằng Gmail.' });
      return;
    }
    const idToken = header.slice(7).trim();
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ error: 'Phiên Gmail không hợp lệ hoặc đã hết hạn.' });
      return;
    }

    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Vui lòng nhập đủ 6 chữ số của mã xác minh.' });
      return;
    }

    const otpRow = db
      .prepare(
        `SELECT * FROM gmail_reset_otps
         WHERE firebase_uid = ? AND used = 0
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(verified.uid) as
      | {
          id: string;
          otp_hash: string;
          otp_salt: string;
          expires_at: number;
          attempts: number;
          used: number;
        }
      | undefined;

    const now = Date.now();
    if (!otpRow || otpRow.expires_at < now || otpRow.attempts >= OTP_MAX_ATTEMPTS) {
      res.status(400).json({
        error: 'Mã xác minh đã hết hạn hoặc vượt quá số lần thử. Vui lòng gửi lại mã mới.',
      });
      return;
    }

    if (!verifyOtpHash(code, otpRow.otp_salt, otpRow.otp_hash)) {
      const nextAttempts = otpRow.attempts + 1;
      db.prepare('UPDATE gmail_reset_otps SET attempts = ?, used = ? WHERE id = ?').run(
        nextAttempts,
        nextAttempts >= OTP_MAX_ATTEMPTS ? 1 : 0,
        otpRow.id
      );
      const left = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
      res.status(400).json({
        error:
          left > 0
            ? `Mã xác minh chưa đúng (còn ${left} lần thử).`
            : 'Bạn đã nhập sai mã quá nhiều lần. Vui lòng yêu cầu gửi mã mới.',
      });
      return;
    }

    db.prepare('UPDATE gmail_reset_otps SET used = 1 WHERE firebase_uid = ?').run(verified.uid);
    res.json({ verified: true, email: verified.email });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ account: serializeAccount(req.account!) });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const account = req.account!;
    db.prepare('UPDATE accounts SET token_version = token_version + 1, updated_at = ? WHERE id = ?').run(
      Date.now(),
      account.id
    );
    res.json({ ok: true });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const account = req.account!;
    const nickname =
      req.body?.nickname !== undefined ? cleanText(req.body.nickname, 60) : account.nickname;

    let linkedEmail = account.linked_email;
    let linkedEmailLower = account.linked_email_lower;
    if (req.body?.linkedEmail !== undefined) {
      const rawEmail = typeof req.body.linkedEmail === 'string' ? req.body.linkedEmail.trim() : '';
      if (!rawEmail) {
        linkedEmail = '';
        linkedEmailLower = '';
      } else if (rawEmail.length > 254 || !EMAIL_REGEX.test(rawEmail)) {
        res.status(400).json({ error: 'Địa chỉ Gmail liên kết chưa đúng định dạng.' });
        return;
      } else {
        linkedEmail = rawEmail;
        linkedEmailLower = rawEmail.toLowerCase();
      }
    }

    const avatarFrameId =
      typeof req.body?.avatarFrameId === 'string' && ALLOWED_FRAME_ID_REGEX.test(req.body.avatarFrameId)
        ? req.body.avatarFrameId
        : account.avatar_frame_id;

    let avatarDataUrl = account.avatar_data_url;
    if (req.body?.avatarDataUrl !== undefined) {
      if (req.body.avatarDataUrl === '' || req.body.avatarDataUrl === null) {
        avatarDataUrl = '';
      } else {
        const validated = validateAvatarDataUrl(req.body.avatarDataUrl);
        if (!validated) {
          res.status(400).json({ error: 'Ảnh avatar không hợp lệ hoặc quá dung lượng cho phép.' });
          return;
        }
        avatarDataUrl = validated;
      }
    }

    let customFramesJson = account.custom_frames_json;
    if (req.body?.customFrames !== undefined) {
      customFramesJson = JSON.stringify(sanitizeCustomFrames(req.body.customFrames));
    }

    const passwordHint =
      req.body?.passwordHint !== undefined
        ? cleanText(req.body.passwordHint, 120)
        : account.password_hint;

    const now = Date.now();
    db.prepare(
      `UPDATE accounts
       SET nickname = ?, linked_email = ?, linked_email_lower = ?,
           avatar_frame_id = ?, avatar_data_url = ?, custom_frames_json = ?,
           password_hint = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nickname,
      linkedEmail,
      linkedEmailLower,
      avatarFrameId,
      avatarDataUrl,
      customFramesJson,
      passwordHint,
      now,
      account.id
    );

    const updated = db.prepare('SELECT * FROM accounts WHERE id = ?').get(account.id) as AccountRow;
    res.json({ account: serializeAccount(updated) });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const account = req.account!;
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const passwordHint =
      req.body?.passwordHint !== undefined
        ? cleanText(req.body.passwordHint, 120)
        : account.password_hint;

    if (!verifyPasswordScrypt(currentPassword, account.password_salt, account.password_hash)) {
      res.status(400).json({ error: 'Mật khẩu hiện tại chưa chính xác.' });
      return;
    }

    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'Mật khẩu mới cần tối thiểu 8 ký tự (tối đa 128 ký tự).' });
      return;
    }

    const { hash, salt } = hashPasswordScrypt(newPassword);
    const now = Date.now();
    db.prepare(
      `UPDATE accounts
       SET password_hash = ?, password_salt = ?, password_hint = ?,
           token_version = token_version + 1, updated_at = ?
       WHERE id = ?`
    ).run(hash, salt, passwordHint, now, account.id);

    const updated = db.prepare('SELECT * FROM accounts WHERE id = ?').get(account.id) as AccountRow;
    const token = signSessionToken(updated.id, updated.token_version);
    res.json({ token, account: serializeAccount(updated) });
  });

  // -----------------------------------------------------------------------
  // VAULT DATA ROUTES (STRICTLY SCOPED TO AUTHENTICATED ACCOUNT)
  // -----------------------------------------------------------------------

  interface PromptRow {
    id: string;
    account_id: string;
    section: string;
    character_name: string;
    title: string;
    item_type: string;
    category: string;
    prompt_text: string;
    negative_prompt: string;
    url: string;
    notes: string;
    tags_json: string;
    media_items_json: string;
    pinned: number;
    copy_count: number;
    created_at: number;
    updated_at: number;
  }

  function serializePromptRow(row: PromptRow) {
    let tags: string[] = [];
    let mediaItems: unknown[] = [];
    try {
      tags = JSON.parse(row.tags_json || '[]');
    } catch {
      tags = [];
    }
    try {
      mediaItems = JSON.parse(row.media_items_json || '[]');
    } catch {
      mediaItems = [];
    }
    return {
      id: row.id,
      uid: row.account_id,
      section: row.section === 'chat_theme' ? 'chat_theme' : 'prompt',
      characterName: row.character_name,
      title: row.title,
      itemType:
        row.item_type === 'prompt' || row.item_type === 'link' || row.item_type === 'both'
          ? row.item_type
          : 'both',
      category: row.category,
      promptText: row.prompt_text,
      negativePrompt: row.negative_prompt,
      url: row.url,
      notes: row.notes,
      tags,
      mediaItems,
      pinned: Boolean(row.pinned),
      copyCount: row.copy_count,
      createdAtMs: row.created_at,
      updatedAtMs: row.updated_at,
    };
  }

  app.get('/api/vault/bootstrap', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    const items = (
      db
        .prepare('SELECT * FROM prompt_items WHERE account_id = ? ORDER BY updated_at DESC')
        .all(accountId) as PromptRow[]
    ).map(serializePromptRow);

    const appRow = db
      .prepare('SELECT settings_json FROM appearance_settings WHERE account_id = ?')
      .get(accountId) as { settings_json: string } | undefined;

    const draftRow = db
      .prepare('SELECT draft_json FROM prompt_drafts WHERE account_id = ?')
      .get(accountId) as { draft_json: string } | undefined;

    const backupRows = db
      .prepare(
        'SELECT id, account_id, action_label, item_count, created_at FROM backup_logs WHERE account_id = ? ORDER BY created_at DESC LIMIT 30'
      )
      .all(accountId) as Array<{
      id: string;
      account_id: string;
      action_label: string;
      item_count: number;
      created_at: number;
    }>;

    res.json({
      items,
      appearance: appRow ? JSON.parse(appRow.settings_json) : null,
      draft: draftRow ? JSON.parse(draftRow.draft_json) : null,
      backups: backupRows.map((b) => ({
        id: b.id,
        uid: b.account_id,
        actionLabel: b.action_label,
        itemCount: b.item_count,
        createdAtMs: b.created_at,
      })),
    });
  });

  app.post('/api/vault/items', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    const body = req.body ?? {};
    const characterName = cleanText(body.characterName, 120);
    const title = cleanText(body.title, 160);
    if (!characterName || !title) {
      res.status(400).json({ error: 'Vui lòng nhập tên Creator và tiêu đề.' });
      return;
    }

    const customId =
      typeof body.id === 'string' && /^[a-zA-Z0-9_-]{3,128}$/.test(body.id)
        ? body.id
        : `prompt_${crypto.randomBytes(10).toString('hex')}`;

    const section = body.section === 'chat_theme' ? 'chat_theme' : 'prompt';
    const itemType =
      body.itemType === 'prompt' || body.itemType === 'link' || body.itemType === 'both'
        ? body.itemType
        : 'both';
    const category = cleanText(body.category, 60) || 'Khác';
    const promptText = cleanMultiline(body.promptText, 500000).trim();
    const negativePrompt = cleanMultiline(body.negativePrompt, 3000).trim();
    const url = validateSafeHttpUrl(body.url);
    const notes = cleanMultiline(body.notes, 3000).trim();
    const tags = Array.isArray(body.tags)
      ? body.tags
          .map((t: unknown) => cleanText(t, 40))
          .filter(Boolean)
          .slice(0, 10)
      : [];
    const mediaItems = Array.isArray(body.mediaItems) ? body.mediaItems.slice(0, 6) : [];
    const pinned = body.pinned ? 1 : 0;
    const now = Date.now();

    db.prepare(
      `INSERT OR IGNORE INTO prompt_items (
        id, account_id, section, character_name, title, item_type, category,
        prompt_text, negative_prompt, url, notes, tags_json, media_items_json,
        pinned, copy_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      customId,
      accountId,
      section,
      characterName,
      title,
      itemType,
      category,
      promptText,
      negativePrompt,
      url,
      notes,
      JSON.stringify(tags),
      JSON.stringify(mediaItems),
      pinned,
      now,
      now
    );

    const saved = db
      .prepare('SELECT * FROM prompt_items WHERE id = ? AND account_id = ?')
      .get(customId, accountId) as PromptRow | undefined;

    res.status(201).json({ item: saved ? serializePromptRow(saved) : null });
  });

  app.put('/api/vault/items/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    const itemId = req.params.id;
    const body = req.body ?? {};

    const characterName = cleanText(body.characterName, 120);
    const title = cleanText(body.title, 160);
    if (!characterName || !title) {
      res.status(400).json({ error: 'Vui lòng nhập tên Creator và tiêu đề.' });
      return;
    }

    const section = body.section === 'chat_theme' ? 'chat_theme' : 'prompt';
    const itemType =
      body.itemType === 'prompt' || body.itemType === 'link' || body.itemType === 'both'
        ? body.itemType
        : 'both';
    const category = cleanText(body.category, 60) || 'Khác';
    const promptText = cleanMultiline(body.promptText, 500000).trim();
    const negativePrompt = cleanMultiline(body.negativePrompt, 3000).trim();
    const url = validateSafeHttpUrl(body.url);
    const notes = cleanMultiline(body.notes, 3000).trim();
    const tags = Array.isArray(body.tags)
      ? body.tags
          .map((t: unknown) => cleanText(t, 40))
          .filter(Boolean)
          .slice(0, 10)
      : [];
    const mediaItems = Array.isArray(body.mediaItems) ? body.mediaItems.slice(0, 6) : [];
    const pinned = body.pinned ? 1 : 0;
    const now = Date.now();

    const result = db
      .prepare(
        `UPDATE prompt_items
         SET section = ?, character_name = ?, title = ?, item_type = ?, category = ?,
             prompt_text = ?, negative_prompt = ?, url = ?, notes = ?,
             tags_json = ?, media_items_json = ?, pinned = ?, updated_at = ?
         WHERE id = ? AND account_id = ?`
      )
      .run(
        section,
        characterName,
        title,
        itemType,
        category,
        promptText,
        negativePrompt,
        url,
        notes,
        JSON.stringify(tags),
        JSON.stringify(mediaItems),
        pinned,
        now,
        itemId,
        accountId
      );

    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy mục cần cập nhật.' });
      return;
    }

    const updated = db
      .prepare('SELECT * FROM prompt_items WHERE id = ? AND account_id = ?')
      .get(itemId, accountId) as PromptRow;
    res.json({ item: serializePromptRow(updated) });
  });

  app.patch('/api/vault/items/:id/move', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    const itemId = req.params.id;
    const section = req.body?.section === 'chat_theme' ? 'chat_theme' : 'prompt';
    const category = cleanText(req.body?.category, 60) || 'Khác';
    const now = Date.now();

    const result = db
      .prepare('UPDATE prompt_items SET section = ?, category = ?, updated_at = ? WHERE id = ? AND account_id = ?')
      .run(section, category, now, itemId, accountId);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy mục.' });
      return;
    }
    res.json({ ok: true, updatedAtMs: now });
  });

  app.patch('/api/vault/items/:id/pin', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    const itemId = req.params.id;
    const pinned = req.body?.pinned ? 1 : 0;
    const now = Date.now();

    const result = db
      .prepare('UPDATE prompt_items SET pinned = ?, updated_at = ? WHERE id = ? AND account_id = ?')
      .run(pinned, now, itemId, accountId);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy mục.' });
      return;
    }
    res.json({ ok: true, updatedAtMs: now });
  });

  app.post('/api/vault/items/:id/copy', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    const itemId = req.params.id;
    const now = Date.now();

    db.prepare(
      'UPDATE prompt_items SET copy_count = copy_count + 1, updated_at = ? WHERE id = ? AND account_id = ?'
    ).run(now, itemId, accountId);
    res.json({ ok: true });
  });

  app.delete('/api/vault/items/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    const itemId = req.params.id;
    db.prepare('DELETE FROM prompt_items WHERE id = ? AND account_id = ?').run(itemId, accountId);
    if (typeof itemId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(itemId)) {
      db.prepare('DELETE FROM shared_prompt_items WHERE id = ?').run(itemId);
      db.prepare(
        'INSERT OR REPLACE INTO deleted_shared_item_ids (id, deleted_at) VALUES (?, ?)'
      ).run(itemId, Date.now());
    }
    res.json({ ok: true });
  });

  app.put('/api/vault/appearance', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    const now = Date.now();
    const safeJson = JSON.stringify(req.body ?? {}).slice(0, 8000);
    db.prepare(
      `INSERT INTO appearance_settings (account_id, settings_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at`
    ).run(accountId, safeJson, now);
    res.json({ ok: true });
  });

  app.put('/api/vault/draft', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    const now = Date.now();
    const safeJson = JSON.stringify({ ...(req.body ?? {}), uid: accountId }).slice(0, 600_000);
    db.prepare(
      `INSERT INTO prompt_drafts (account_id, draft_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET draft_json = excluded.draft_json, updated_at = excluded.updated_at`
    ).run(accountId, safeJson, now);
    res.json({ ok: true });
  });

  app.delete('/api/vault/draft', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    db.prepare('DELETE FROM prompt_drafts WHERE account_id = ?').run(accountId);
    res.json({ ok: true });
  });

  app.post('/api/vault/backups', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const accountId = req.account!.id;
    const actionLabel = cleanText(req.body?.actionLabel, 140) || 'Tự động sao lưu';
    const itemCount = Math.max(0, Math.min(100000, Math.floor(Number(req.body?.itemCount) || 0)));
    const id = `bak_${crypto.randomBytes(8).toString('hex')}`;
    const now = Date.now();

    db.prepare(
      `INSERT INTO backup_logs (id, account_id, action_label, item_count, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, accountId, actionLabel, itemCount, now);

    res.status(201).json({
      log: {
        id,
        uid: accountId,
        actionLabel,
        itemCount,
        createdAtMs: now,
      },
    });
  });

  // -----------------------------------------------------------------------
  // SHARED COLLABORATIVE VAULT MIRROR ROUTES (CROSS-ACCOUNT & CROSS-DEVICE)
  // -----------------------------------------------------------------------

  interface SharedPromptRow {
    id: string;
    uid: string;
    section: string;
    character_name: string;
    title: string;
    item_type: string;
    category: string;
    prompt_text: string;
    negative_prompt: string;
    url: string;
    notes: string;
    tags_json: string;
    media_items_json: string;
    pinned: number;
    copy_count: number;
    created_at: number;
    updated_at: number;
  }

  function serializeSharedPromptRow(row: SharedPromptRow) {
    let tags: string[] = [];
    let mediaItems: unknown[] = [];
    try {
      tags = JSON.parse(row.tags_json || '[]');
    } catch {
      tags = [];
    }
    try {
      mediaItems = JSON.parse(row.media_items_json || '[]');
    } catch {
      mediaItems = [];
    }
    return {
      id: row.id,
      uid: row.uid || 'shared',
      visibility: 'shared' as const,
      section: row.section === 'chat_theme' ? 'chat_theme' : 'prompt',
      characterName: row.character_name,
      title: row.title,
      itemType:
        row.item_type === 'prompt' || row.item_type === 'link' || row.item_type === 'both'
          ? row.item_type
          : 'both',
      category: row.category || 'Khác',
      promptText: row.prompt_text,
      negativePrompt: row.negative_prompt,
      url: row.url,
      notes: row.notes,
      tags,
      mediaItems,
      pinned: Boolean(row.pinned),
      copyCount: row.copy_count,
      createdAtMs: row.created_at,
      updatedAtMs: row.updated_at,
    };
  }

  app.get('/api/shared-vault/bootstrap', (_req: Request, res: Response) => {
    const deletedRows = db
      .prepare('SELECT id FROM deleted_shared_item_ids')
      .all() as Array<{ id: string }>;
    const deletedSet = new Set(deletedRows.map((d) => d.id));

    const sharedRows = db
      .prepare('SELECT * FROM shared_prompt_items ORDER BY updated_at DESC')
      .all() as SharedPromptRow[];

    const legacyRows = db
      .prepare('SELECT * FROM prompt_items ORDER BY updated_at DESC')
      .all() as PromptRow[];

    const byId = new Map<string, ReturnType<typeof serializeSharedPromptRow>>();
    for (const r of sharedRows) {
      if (deletedSet.has(r.id)) continue;
      byId.set(r.id, serializeSharedPromptRow(r));
    }
    for (const r of legacyRows) {
      if (deletedSet.has(r.id)) continue;
      if (!byId.has(r.id)) {
        const s = serializePromptRow(r);
        byId.set(r.id, { ...s, visibility: 'shared' as const });
      }
    }

    const mediaRows = db
      .prepare('SELECT id FROM shared_media_assets')
      .all() as Array<{ id: string }>;

    res.json({
      items: Array.from(byId.values()),
      mediaIds: mediaRows.map((m) => m.id),
      deletedIds: Array.from(deletedSet),
    });
  });

  app.post('/api/shared-vault/items/sync', (req: Request, res: Response) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const authoritative = Boolean(req.body?.authoritative);
    const deletedRows = db
      .prepare('SELECT id FROM deleted_shared_item_ids')
      .all() as Array<{ id: string }>;
    const deletedSet = new Set(deletedRows.map((d) => d.id));

    const upsertStmt = db.prepare(
      `INSERT INTO shared_prompt_items (
        id, uid, section, character_name, title, item_type, category,
        prompt_text, negative_prompt, url, notes, tags_json, media_items_json,
        pinned, copy_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        section = excluded.section,
        character_name = excluded.character_name,
        title = excluded.title,
        item_type = excluded.item_type,
        category = excluded.category,
        prompt_text = excluded.prompt_text,
        negative_prompt = excluded.negative_prompt,
        url = excluded.url,
        notes = excluded.notes,
        tags_json = excluded.tags_json,
        media_items_json = excluded.media_items_json,
        pinned = excluded.pinned,
        copy_count = MAX(shared_prompt_items.copy_count, excluded.copy_count),
        updated_at = excluded.updated_at`
    );

    let syncedCount = 0;
    const now = Date.now();
    const activeIds = new Set<string>();

    for (const raw of rawItems.slice(0, 500)) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const id =
        typeof item.id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(item.id)
          ? item.id
          : '';
      const characterName = cleanText(item.characterName, 120);
      const title = cleanText(item.title, 160);
      if (!id || !characterName || !title) continue;
      if (!authoritative && deletedSet.has(id)) continue;
      activeIds.add(id);

      const uid =
        typeof item.uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(item.uid)
          ? item.uid
          : 'shared';
      const section = item.section === 'chat_theme' ? 'chat_theme' : 'prompt';
      const itemType =
        item.itemType === 'prompt' || item.itemType === 'link' || item.itemType === 'both'
          ? item.itemType
          : 'both';
      const category = cleanText(item.category, 60) || 'Khác';
      const promptText = cleanMultiline(item.promptText, 500000).trim();
      const negativePrompt = cleanMultiline(item.negativePrompt, 3000).trim();
      const url = validateSafeHttpUrl(item.url);
      const notes = cleanMultiline(item.notes, 3000).trim();
      const tags = Array.isArray(item.tags)
        ? item.tags
            .map((t: unknown) => cleanText(t, 40))
            .filter(Boolean)
            .slice(0, 10)
        : [];
      const mediaItems = Array.isArray(item.mediaItems) ? item.mediaItems.slice(0, 6) : [];
      const pinned = item.pinned ? 1 : 0;
      const copyCount = Math.max(0, Math.min(1000000, Math.floor(Number(item.copyCount) || 0)));

      upsertStmt.run(
        id,
        uid,
        section,
        characterName,
        title,
        itemType,
        category,
        promptText,
        negativePrompt,
        url,
        notes,
        JSON.stringify(tags),
        JSON.stringify(mediaItems),
        pinned,
        copyCount,
        now,
        now
      );
      syncedCount += 1;
    }

    if (authoritative) {
      const authoritativeIdsRaw = Array.isArray(req.body?.authoritativeIds)
        ? req.body.authoritativeIds
        : null;
      const keepIds = authoritativeIdsRaw
        ? new Set(
            authoritativeIdsRaw.filter(
              (id: unknown): id is string =>
                typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
            )
          )
        : activeIds;
      const existingRows = db
        .prepare('SELECT id FROM shared_prompt_items')
        .all() as Array<{ id: string }>;
      const deleteStmt = db.prepare('DELETE FROM shared_prompt_items WHERE id = ?');
      for (const row of existingRows) {
        if (!keepIds.has(row.id)) {
          deleteStmt.run(row.id);
        }
      }
    }

    res.json({ ok: true, syncedCount });
  });

  app.delete('/api/shared-vault/items/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    if (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
      db.prepare('DELETE FROM shared_prompt_items WHERE id = ?').run(id);
      db.prepare('DELETE FROM prompt_items WHERE id = ?').run(id);
      db.prepare(
        'INSERT OR REPLACE INTO deleted_shared_item_ids (id, deleted_at) VALUES (?, ?)'
      ).run(id, Date.now());
    }
    res.json({ ok: true });
  });

  app.get('/api/shared-vault/media/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
      res.status(400).json({ error: 'ID không hợp lệ.' });
      return;
    }
    const row = db
      .prepare('SELECT id, mime_type, data_url FROM shared_media_assets WHERE id = ?')
      .get(id) as { id: string; mime_type: string; data_url: string } | undefined;

    if (!row) {
      res.status(404).json({ error: 'Không tìm thấy ảnh.' });
      return;
    }
    res.json({ id: row.id, mimeType: row.mime_type, dataUrl: row.data_url });
  });

  app.post('/api/shared-vault/media', (req: Request, res: Response) => {
    const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : '';
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';

    if (
      !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
      !['image/webp', 'image/jpeg', 'image/png', 'image/gif'].includes(mimeType) ||
      !SAFE_DATA_IMAGE_REGEX.test(dataUrl) ||
      dataUrl.length > 750_000
    ) {
      res.status(400).json({ error: 'Dữ liệu ảnh không hợp lệ.' });
      return;
    }

    db.prepare(
      `INSERT INTO shared_media_assets (id, mime_type, data_url, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET mime_type = excluded.mime_type, data_url = excluded.data_url`
    ).run(id, mimeType, dataUrl, Date.now());

    res.json({ ok: true });
  });

  app.delete('/api/shared-vault/media/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    if (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
      db.prepare('DELETE FROM shared_media_assets WHERE id = ?').run(id);
    }
    res.json({ ok: true });
  });

  // -----------------------------------------------------------------------
  // FRONTEND SERVING (VITE MIDDLEWARE IN DEV, STATIC DIST IN PROD)
  // -----------------------------------------------------------------------

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Chuyến Tàu Nắng Hạ] Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
