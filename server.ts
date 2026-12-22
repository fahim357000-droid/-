import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { VERIFIED_PRIORITY_CHANNELS } from './src/config/fallbackChannels.ts';
import type {
  AdminAssistantAction,
  AdminStats,
  AppSettings,
  CategorySummary,
  CountrySummary,
  PaymentMethod,
  PaymentRequestRecord,
  StreamFeed,
  SubscriberRecord,
  TrustedDeviceRecord,
  TvChannel,
} from './src/types/tv.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'subscriptions.json');
if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}

const DEFAULT_OWNER_MAC = 'FC:2A:46:A3:FB:17';
const DEFAULT_BRAND_NAME = '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥';
const DEFAULT_BRAND_LOGO = '/assets/aistudio/image_f790ffc9__2__bcea7488.jpg';
const DEFAULT_TAGLINE = 'Global Live TV Network';
const ALLOWED_THEME_PRESETS = new Set(['midnight', 'ocean', 'royal', 'emerald', 'crimson', 'sunset']);
const ALLOWED_FONT_SCALES = new Set(['normal', 'large', 'xlarge']);
const BOOTSTRAP_ADMIN_EMAILS = new Set([
  'fahim357000@gmail.com',
  'akramulhassanfahimm@gmail.com',
]);

interface FirebaseWebConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

function loadFirebaseWebConfig(): FirebaseWebConfig | null {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<FirebaseWebConfig>;
    if (raw.projectId && raw.firestoreDatabaseId) {
      return { projectId: raw.projectId, firestoreDatabaseId: raw.firestoreDatabaseId };
    }
  } catch {
    // Ignore missing config
  }
  return null;
}

const FIREBASE_WEB_CONFIG = loadFirebaseWebConfig();
const FIREBASE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let googleCertsCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  if (googleCertsCache && googleCertsCache.expiresAt > Date.now()) {
    return googleCertsCache.certs;
  }
  const resp = await fetch(FIREBASE_CERTS_URL, { signal: AbortSignal.timeout(8000) });
  if (!resp.ok) {
    throw new Error('Could not fetch Google auth certificates');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.max(300, Math.min(21600, Number(maxAgeMatch[1]))) : 3600;
  googleCertsCache = { certs, expiresAt: Date.now() + ttlSec * 1000 };
  return certs;
}

interface VerifiedFirebaseToken {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken | null> {
  if (!FIREBASE_WEB_CONFIG || !idToken || typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;
    const certs = await getGooglePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) {
      // One cache refresh in case Google rotated certs
      googleCertsCache = null;
      const refreshed = await getGooglePublicCerts();
      const retryCert = refreshed[header.kid];
      if (!retryCert) return null;
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${headerB64}.${payloadB64}`);
      verifier.end();
      if (!verifier.verify(retryCert, Buffer.from(sigB64, 'base64url'))) return null;
    } else {
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${headerB64}.${payloadB64}`);
      verifier.end();
      if (!verifier.verify(certPem, Buffer.from(sigB64, 'base64url'))) return null;
    }

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      iss?: string;
      aud?: string;
      exp?: number;
      iat?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIss = `https://securetoken.google.com/${FIREBASE_WEB_CONFIG.projectId}`;
    if (
      payload.iss !== expectedIss ||
      payload.aud !== FIREBASE_WEB_CONFIG.projectId ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300 ||
      typeof payload.sub !== 'string' ||
      payload.sub.length === 0 ||
      typeof payload.email !== 'string' ||
      payload.email_verified !== true
    ) {
      return null;
    }
    return {
      sub: payload.sub,
      email: payload.email.trim().toLowerCase(),
      emailVerified: true,
      name: typeof payload.name === 'string' ? payload.name.slice(0, 80) : undefined,
    };
  } catch {
    return null;
  }
}

async function isAuthorizedGoogleAdminOnServer(
  verified: VerifiedFirebaseToken,
  idToken: string,
): Promise<{ allowed: boolean; ownerEmail?: string }> {
  if (!verified.emailVerified) return { allowed: false };
  const email = verified.email.toLowerCase();
  if (BOOTSTRAP_ADMIN_EMAILS.has(email)) {
    return { allowed: true, ownerEmail: email };
  }
  const envAdmins = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (envAdmins.includes(email)) {
    return { allowed: true, ownerEmail: email };
  }
  if (!FIREBASE_WEB_CONFIG) return { allowed: false };
  try {
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_WEB_CONFIG.projectId)}/databases/${encodeURIComponent(FIREBASE_WEB_CONFIG.firestoreDatabaseId)}/documents/adminConfig/owner`;
    const resp = await fetch(docUrl, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      return { allowed: false };
    }
    const docJson = (await resp.json()) as {
      fields?: {
        ownerUid?: { stringValue?: string };
        ownerEmail?: { stringValue?: string };
        adminEmails?: { arrayValue?: { values?: Array<{ stringValue?: string }> } };
      };
    };
    const ownerUid = docJson.fields?.ownerUid?.stringValue || '';
    const ownerEmail = (docJson.fields?.ownerEmail?.stringValue || '').trim().toLowerCase();
    const listEmails = (docJson.fields?.adminEmails?.arrayValue?.values || [])
      .map((v) => (v.stringValue || '').trim().toLowerCase())
      .filter(Boolean);
    if (ownerUid === verified.sub || ownerEmail === email || listEmails.includes(email)) {
      return { allowed: true, ownerEmail: ownerEmail || email };
    }
    return { allowed: false, ownerEmail };
  } catch {
    return { allowed: false };
  }
}

const PLAN_CONFIG = new Map<string, { days: number; priceBdt: number }>([
  ['1m', { days: 30, priceBdt: 80 }],
  ['3m', { days: 90, priceBdt: 200 }],
  ['6m', { days: 180, priceBdt: 450 }],
  ['1y', { days: 365, priceBdt: 800 }],
]);

interface AdminCredential {
  salt: string;
  hash: string;
  createdAt: number;
}

interface TrialClaimRecord {
  startedAt: number;
  expiresAt: number;
  cooldownUntil: number;
}

const DEFAULT_TRIAL_MINUTES = 5;
const TRIAL_DURATION_MS = DEFAULT_TRIAL_MINUTES * 60 * 1000;
const TRIAL_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const DEFAULT_APP_SETTINGS: AppSettings = {
  trialMinutes: DEFAULT_TRIAL_MINUTES,
  announcementEnabled: true,
  announcementText:
    'Start your free trial to watch any channel, or subscribe for permanent access. Support — WhatsApp: +88018-42630091 | Call: +8809611290610',
  maintenanceMode: false,
  bkashNumber: '+88018-42630091',
  supportWhatsapp: '+8801842630091',
  androidApkUrl: '',
  androidTvApkUrl: '',
  windowsExeUrl: '',
  iosAppUrl: '',
  brandName: DEFAULT_BRAND_NAME,
  brandLogoUrl: DEFAULT_BRAND_LOGO,
  tagline: DEFAULT_TAGLINE,
  themePreset: 'midnight',
  bgColorHex: '',
  accentColorHex: '',
  fontScale: 'large',
  defaultChannelId: 'SomoyTV.bd',
};

function sanitizeExternalHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizeLogoUrl(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_BRAND_LOGO;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_BRAND_LOGO;
  // Safe base64 raster images only (block SVG/XSS)
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed.length <= 450_000 ? trimmed : DEFAULT_BRAND_LOGO;
  }
  // Safe relative asset path (no protocol-relative //)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && trimmed.length <= 300) {
    return trimmed.replace(/[\r\n"<>]/g, '');
  }
  const external = sanitizeExternalHttpUrl(trimmed);
  return external || DEFAULT_BRAND_LOGO;
}

function sanitizeHexColor(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : '';
}

function normalizeAppSettings(raw: Partial<AppSettings> | undefined | null): AppSettings {
  const trialRaw = Number(raw?.trialMinutes);
  const trialMinutes =
    Number.isFinite(trialRaw) && trialRaw >= 1
      ? Math.min(60, Math.round(trialRaw))
      : DEFAULT_APP_SETTINGS.trialMinutes;
  const themeRaw = typeof raw?.themePreset === 'string' ? raw.themePreset.trim().toLowerCase() : '';
  const themePreset = ALLOWED_THEME_PRESETS.has(themeRaw)
    ? (themeRaw as AppSettings['themePreset'])
    : DEFAULT_APP_SETTINGS.themePreset;
  const fontRaw = typeof raw?.fontScale === 'string' ? raw.fontScale.trim().toLowerCase() : '';
  const fontScale = ALLOWED_FONT_SCALES.has(fontRaw)
    ? (fontRaw as AppSettings['fontScale'])
    : DEFAULT_APP_SETTINGS.fontScale;
  const brandName =
    typeof raw?.brandName === 'string' && raw.brandName.trim()
      ? raw.brandName.trim().slice(0, 120)
      : DEFAULT_BRAND_NAME;
  const tagline =
    typeof raw?.tagline === 'string' && raw.tagline.trim()
      ? raw.tagline.trim().slice(0, 120)
      : DEFAULT_TAGLINE;
  return {
    trialMinutes,
    announcementEnabled: Boolean(raw?.announcementEnabled),
    announcementText: typeof raw?.announcementText === 'string' ? raw.announcementText.trim().slice(0, 220) : '',
    maintenanceMode: Boolean(raw?.maintenanceMode),
    bkashNumber:
      typeof raw?.bkashNumber === 'string'
        ? raw.bkashNumber.replace(/[^\d+\- ]/g, '').trim().slice(0, 22)
        : '',
    supportWhatsapp:
      typeof raw?.supportWhatsapp === 'string'
        ? raw.supportWhatsapp.replace(/[^\d+\- ]/g, '').trim().slice(0, 22)
        : '',
    androidApkUrl: sanitizeExternalHttpUrl(raw?.androidApkUrl),
    androidTvApkUrl: sanitizeExternalHttpUrl(raw?.androidTvApkUrl),
    windowsExeUrl: sanitizeExternalHttpUrl(raw?.windowsExeUrl),
    iosAppUrl: sanitizeExternalHttpUrl(raw?.iosAppUrl),
    brandName,
    brandLogoUrl: sanitizeLogoUrl(raw?.brandLogoUrl),
    tagline,
    themePreset,
    bgColorHex: sanitizeHexColor(raw?.bgColorHex),
    accentColorHex: sanitizeHexColor(raw?.accentColorHex),
    fontScale,
    defaultChannelId:
      typeof raw?.defaultChannelId === 'string' ? raw.defaultChannelId.trim().slice(0, 120) : '',
  };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

interface VerifiedReceiptRecord {
  id: string;
  method: PaymentMethod;
  txId: string;
  senderNumber: string;
  amountBdt: number;
  receivedAt: number;
  consumedByOrderId?: string;
}

interface SubscriptionStore {
  sessionSecret?: string;
  adminCredential: AdminCredential | null;
  subscribers: SubscriberRecord[];
  trustedDevices: TrustedDeviceRecord[];
  channelOrder: string[];
  trialClaims: Record<string, TrialClaimRecord>;
  paymentRequests: PaymentRequestRecord[];
  verifiedReceipts: VerifiedReceiptRecord[];
  settings: AppSettings;
}

interface TokenPayload {
  kind: 'session' | 'stream';
  role: 'admin' | 'subscriber' | 'device' | 'trial';
  subId?: string;
  deviceId?: string;
  phone?: string;
  email?: string;
  deviceMac?: string;
  iat: number;
  exp: number;
}

interface AuthedRequest extends Request {
  auth?: TokenPayload;
}

interface RawStream {
  channel: string | null;
  title?: string;
  url: string;
  quality: string | null;
  user_agent?: string | null;
  referrer?: string | null;
}

interface RawChannel {
  id: string;
  name: string;
  country: string;
  categories: string[];
  is_nsfw?: boolean;
  closed?: string | null;
}

interface RawCountry {
  code: string;
  name: string;
  flag: string;
}

interface RawCategory {
  id: string;
  name: string;
}

interface RawLogo {
  channel: string;
  in_use?: boolean;
  url: string;
}

interface CatalogCache {
  channels: TvChannel[];
  channelMap: Map<string, TvChannel>;
  countries: CountrySummary[];
  categories: CategorySummary[];
  updatedAt: number;
}

const POPULAR_COUNTRY_CODES = ['BD', 'IN', 'PK', 'SA', 'AE', 'GB', 'US', 'CA', 'TR', 'DE', 'FR', 'JP', 'MY', 'SG', 'AU'];

let catalogCache: CatalogCache | null = null;
let refreshPromise: Promise<CatalogCache> | null = null;
let storeCache: SubscriptionStore | null = null;

// --- Subscription Store (atomic JSON persistence) ---

function ensureDefaultOwnerDevice(store: SubscriptionStore): boolean {
  let changed = false;
  const now = Date.now();
  if (!store.sessionSecret || typeof store.sessionSecret !== 'string' || store.sessionSecret.length < 32) {
    store.sessionSecret = crypto.randomBytes(32).toString('hex');
    changed = true;
  }
  const hasOwner = store.trustedDevices.some((d) => d.mac.toUpperCase() === DEFAULT_OWNER_MAC);
  if (!hasOwner) {
    store.trustedDevices.unshift({
      id: 'dev_owner_default',
      mac: DEFAULT_OWNER_MAC,
      label: 'Owner Mobile (Default)',
      active: true,
      createdAt: now,
      lastSeenAt: now,
    });
    changed = true;
  }
  return changed;
}

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  const store = ensureStore();
  if (!store.sessionSecret || store.sessionSecret.length < 32) {
    store.sessionSecret = crypto.randomBytes(32).toString('hex');
    try {
      saveStore(store);
    } catch (err) {
      console.error('Failed to persist session secret:', err);
    }
  }
  return store.sessionSecret;
}

function ensureStore(): SubscriptionStore {
  if (storeCache) return storeCache;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<SubscriptionStore>;
      const rawTrials = parsed.trialClaims && typeof parsed.trialClaims === 'object' ? parsed.trialClaims : {};
      const validTrials: Record<string, TrialClaimRecord> = {};
      const now = Date.now();
      for (const [k, v] of Object.entries(rawTrials)) {
        if (
          v &&
          typeof v === 'object' &&
          typeof v.startedAt === 'number' &&
          typeof v.expiresAt === 'number' &&
          typeof v.cooldownUntil === 'number' &&
          v.cooldownUntil > now
        ) {
          validTrials[k] = {
            startedAt: v.startedAt,
            expiresAt: v.expiresAt,
            cooldownUntil: v.cooldownUntil,
          };
        }
      }
      storeCache = {
        sessionSecret:
          typeof parsed.sessionSecret === 'string' && parsed.sessionSecret.length >= 32
            ? parsed.sessionSecret
            : undefined,
        adminCredential: parsed.adminCredential ?? null,
        subscribers: Array.isArray(parsed.subscribers) ? parsed.subscribers : [],
        trustedDevices: Array.isArray(parsed.trustedDevices) ? parsed.trustedDevices : [],
        channelOrder: Array.isArray(parsed.channelOrder)
          ? parsed.channelOrder.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          : [],
        trialClaims: validTrials,
        paymentRequests: Array.isArray(parsed.paymentRequests)
          ? parsed.paymentRequests.filter(
              (p): p is PaymentRequestRecord =>
                Boolean(p) &&
                typeof p === 'object' &&
                typeof p.id === 'string' &&
                typeof p.orderId === 'string' &&
                typeof p.phone === 'string' &&
                typeof p.txId === 'string' &&
                (p.status === 'pending' || p.status === 'approved' || p.status === 'rejected'),
            )
          : [],
        verifiedReceipts: Array.isArray(parsed.verifiedReceipts)
          ? parsed.verifiedReceipts.filter(
              (r): r is VerifiedReceiptRecord =>
                Boolean(r) &&
                typeof r === 'object' &&
                typeof r.id === 'string' &&
                typeof r.txId === 'string' &&
                typeof r.amountBdt === 'number' &&
                typeof r.receivedAt === 'number',
            )
          : [],
        settings: normalizeAppSettings(parsed.settings),
      };
      if (ensureDefaultOwnerDevice(storeCache)) {
        try {
          saveStore(storeCache);
        } catch (err) {
          console.error('Failed to persist default owner/session:', err);
        }
      }
      return storeCache;
    }
  } catch (err) {
    console.error('Failed to read subscription store, initializing empty store:', err);
  }
  storeCache = {
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    adminCredential: null,
    subscribers: [],
    trustedDevices: [],
    channelOrder: [],
    trialClaims: {},
    paymentRequests: [],
    verifiedReceipts: [],
    settings: { ...DEFAULT_APP_SETTINGS },
  };
  ensureDefaultOwnerDevice(storeCache);
  try {
    saveStore(storeCache);
  } catch (err) {
    console.error('Failed to write initial subscription store:', err);
  }
  return storeCache;
}

function saveStore(store: SubscriptionStore): void {
  storeCache = store;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const tmpPath = path.resolve(DATA_DIR, `subscriptions.${process.pid}.${Date.now()}.tmp`);
  if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp store path');
  }
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, STORE_PATH);
}

// --- Security & Auth Helpers ---

function hashPasscode(passcode: string): AdminCredential {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash, createdAt: Date.now() };
}

function verifyPasscodeAgainstHash(passcode: string, cred: AdminCredential): boolean {
  try {
    const derived = crypto.scryptSync(passcode, cred.salt, 64);
    const stored = Buffer.from(cred.hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  // Normalize Bangladeshi numbers (+8801XXXXXXXXX / 8801XXXXXXXXX / 1XXXXXXXXX -> 01XXXXXXXXX)
  if (digits.startsWith('8801') && digits.length === 13) {
    return digits.slice(2);
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return `0${digits}`;
  }
  return digits;
}

function isValidPhone(normalized: string): boolean {
  return /^\d{8,15}$/.test(normalized);
}

function normalizeMac(raw: string): string {
  const hex = raw.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  if (hex.length !== 12) return '';
  return hex.match(/.{2}/g)?.join(':') ?? '';
}

function signToken(payload: TokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string, expectedKind?: 'session' | 'stream'): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  if (!timingSafeStringEqual(sig, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload || typeof payload.exp !== 'number' || payload.exp <= Date.now()) {
      return null;
    }
    if (expectedKind && payload.kind !== expectedKind) {
      return null;
    }
    if (
      payload.role !== 'admin' &&
      payload.role !== 'subscriber' &&
      payload.role !== 'device' &&
      payload.role !== 'trial'
    ) {
      return null;
    }
    // Live server-side revocation & expiry check for subscribers
    if (payload.role === 'subscriber') {
      const store = ensureStore();
      const sub = store.subscribers.find((s) => s.id === payload.subId);
      if (!sub || !sub.active || sub.expiresAt <= Date.now()) {
        return null;
      }
    }
    // Live server-side revocation check for trusted admin devices
    if (payload.role === 'device') {
      const store = ensureStore();
      const dev = store.trustedDevices.find((d) => d.id === payload.deviceId);
      if (!dev || !dev.active) {
        return null;
      }
    }
    return payload;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

function computeTrialClientKey(req: Request): string {
  const clientIp = req.ip || 'unknown';
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 60) : '';
  return crypto.createHmac('sha256', getSessionSecret()).update(`trial|${clientIp}|${ua}`).digest('hex');
}

function issueAuthBundle(
  role: 'admin' | 'subscriber' | 'device' | 'trial',
  sub?: SubscriberRecord,
  device?: TrustedDeviceRecord,
  fixedExpiresAt?: number,
  adminEmail?: string,
) {
  const now = Date.now();
  const maxTrialMs = Math.max(1, Math.min(60, ensureStore().settings.trialMinutes || DEFAULT_TRIAL_MINUTES)) * 60 * 1000;
  const sessionExp =
    role === 'trial'
      ? Math.min(fixedExpiresAt ?? now + maxTrialMs, now + maxTrialMs)
      : role === 'subscriber'
        ? Math.min(now + 30 * 24 * 60 * 60 * 1000, sub!.expiresAt)
        : role === 'device'
          ? now + 100 * 365 * 24 * 60 * 60 * 1000
          : now + 365 * 24 * 60 * 60 * 1000;
  const streamExp =
    role === 'trial'
      ? sessionExp
      : role === 'subscriber'
        ? Math.min(now + 7 * 24 * 60 * 60 * 1000, sub!.expiresAt)
        : role === 'device'
          ? now + 10 * 365 * 24 * 60 * 60 * 1000
          : now + 90 * 24 * 60 * 60 * 1000;

  const token = signToken({
    kind: 'session',
    role,
    subId: sub?.id,
    deviceId: device?.id,
    phone: sub?.phone,
    email: adminEmail,
    deviceMac: device?.mac,
    iat: now,
    exp: sessionExp,
  });

  const streamTicket = signToken({
    kind: 'stream',
    role,
    subId: sub?.id,
    deviceId: device?.id,
    phone: sub?.phone,
    email: adminEmail,
    deviceMac: device?.mac,
    iat: now,
    exp: streamExp,
  });

  return {
    role,
    token,
    streamTicket,
    expiresAt: role === 'subscriber' ? sub!.expiresAt : sessionExp,
    phone: sub?.phone,
    name: sub?.name,
    email: adminEmail,
    planId: sub?.planId,
    deviceLabel: device?.label,
    deviceMac: device?.mac,
  };
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const payload = verifyToken(token, 'session');
  if (!payload || payload.role !== 'admin') {
    res.status(401).json({ error: 'Admin authentication required' });
    return;
  }
  req.auth = payload;
  next();
}

function requireAuthorizedViewer(req: AuthedRequest, res: Response, next: NextFunction): void {
  const bearer = extractBearerToken(req);
  const sessionPayload = bearer ? verifyToken(bearer, 'session') : null;
  if (sessionPayload) {
    req.auth = sessionPayload;
    next();
    return;
  }
  const ticket = typeof req.query.st === 'string' ? req.query.st : '';
  const streamPayload = ticket ? verifyToken(ticket, 'stream') : null;
  if (streamPayload) {
    req.auth = streamPayload;
    next();
    return;
  }
  res.status(401).json({ error: 'Active subscription required' });
}

// Simple in-memory rate limiter for auth endpoints
const rateAttempts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxAttempts: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = rateAttempts.get(key);
  if (!existing || existing.resetAt <= now) {
    rateAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxAttempts) {
    return false;
  }
  existing.count += 1;
  return true;
}

function computeStats(
  subscribers: SubscriberRecord[],
  paymentRequests: PaymentRequestRecord[] = [],
): AdminStats {
  const now = Date.now();
  let active = 0;
  let expired = 0;
  let disabled = 0;
  let totalRevenueBdt = 0;

  for (const s of subscribers) {
    totalRevenueBdt += Number.isFinite(s.amountPaid) ? s.amountPaid : 0;
    if (!s.active) {
      disabled += 1;
    } else if (s.expiresAt <= now) {
      expired += 1;
    } else {
      active += 1;
    }
  }

  let pendingPayments = 0;
  for (const p of paymentRequests) {
    if (p.status === 'pending') pendingPayments += 1;
  }

  return {
    total: subscribers.length,
    active,
    expired,
    disabled,
    totalRevenueBdt,
    pendingPayments,
  };
}

function normalizeTxId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9-]/g, '').toUpperCase();
}

function generateOrderId(): string {
  return `SSF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

// --- Official bKash Tokenized Checkout & SMS Auto-Verification Helpers ---

interface BkashConfig {
  baseUrl: string;
  appKey: string;
  appSecret: string;
  username: string;
  password: string;
}

let bkashTokenCache: { token: string; expiresAt: number } | null = null;

function isAllowedBkashUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host.endsWith('.bka.sh') || host === 'bka.sh' || host.endsWith('.bkash.com') || host === 'bkash.com';
  } catch {
    return false;
  }
}

function getBkashConfig(): BkashConfig | null {
  return null;
}

function isSmsAutoEnabled(): boolean {
  return false;
}

async function getBkashIdToken(cfg: BkashConfig): Promise<string> {
  if (bkashTokenCache && bkashTokenCache.expiresAt > Date.now() + 60_000) {
    return bkashTokenCache.token;
  }
  const resp = await fetch(`${cfg.baseUrl}/tokenized/checkout/token/grant`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      username: cfg.username,
      password: cfg.password,
    },
    body: JSON.stringify({
      app_key: cfg.appKey,
      app_secret: cfg.appSecret,
    }),
  });
  if (!resp.ok) {
    throw new Error('Failed to authenticate with bKash gateway');
  }
  const data = (await resp.json()) as { id_token?: string; expires_in?: number; statusMessage?: string };
  if (!data.id_token) {
    throw new Error(data.statusMessage || 'bKash token unavailable');
  }
  const ttlMs = (Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600) * 1000;
  bkashTokenCache = { token: data.id_token, expiresAt: Date.now() + ttlMs };
  return data.id_token;
}

function resolveAppBaseUrl(req: Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && configured !== 'MY_APP_URL') {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return parsed.origin;
      }
    } catch {
      // Fall through to request origin
    }
  }
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'http';
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function parsePaymentSms(raw: string): {
  amountBdt: number;
  senderNumber: string;
  txId: string;
  method: PaymentMethod;
} | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text || text.length > 600) return null;

  const amountMatch = text.match(/(?:received|tk\.?|bdt)\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)/i);
  const txMatch = text.match(/\b(?:trx\s*id|tx\s*id|trxid)\s*[:#-]?\s*([a-z0-9-]{5,32})\b/i);
  const senderMatch = text.match(/\bfrom\s+(\+?(?:88)?0?1[3-9][0-9]{8})\b/i);

  if (!amountMatch || !txMatch) return null;
  const amountBdt = Math.round(Number(amountMatch[1].replace(/,/g, '')));
  const txId = normalizeTxId(txMatch[1]);
  if (!Number.isFinite(amountBdt) || amountBdt <= 0 || txId.length < 5) return null;

  const senderNumber = senderMatch ? normalizePhone(senderMatch[1]) : '01000000000';
  const method: PaymentMethod = 'bKash';

  return { amountBdt, senderNumber, txId, method };
}

function activateSubscriberForPayment(
  store: SubscriptionStore,
  payment: PaymentRequestRecord,
  noteLabel: string,
  autoVerified = false,
): SubscriberRecord {
  const planInfo = PLAN_CONFIG.get(payment.planId);
  const days = planInfo?.days ?? payment.days;
  const amountPaid = planInfo?.priceBdt ?? payment.amountBdt;
  const now = Date.now();

  payment.status = 'approved';
  payment.reviewedAt = now;
  payment.updatedAt = now;
  if (autoVerified) {
    payment.autoVerified = true;
  }

  const existingSub = store.subscribers.find((s) => s.phone === payment.phone);
  if (existingSub) {
    const baseTime = existingSub.expiresAt > now ? existingSub.expiresAt : now;
    existingSub.name = payment.name || existingSub.name;
    existingSub.planId = payment.planId;
    existingSub.amountPaid = existingSub.amountPaid + amountPaid;
    existingSub.paymentMethod = payment.method;
    existingSub.txId = payment.txId;
    existingSub.note = `${noteLabel} ${payment.orderId} (${payment.senderNumber})`;
    existingSub.activatedAt = now;
    existingSub.expiresAt = baseTime + days * 24 * 60 * 60 * 1000;
    existingSub.active = true;
    existingSub.updatedAt = now;
    return existingSub;
  }

  const subscriber: SubscriberRecord = {
    id: `sub_${crypto.randomBytes(6).toString('hex')}`,
    phone: payment.phone,
    name: payment.name || payment.phone,
    planId: payment.planId,
    amountPaid,
    paymentMethod: payment.method,
    txId: payment.txId,
    activatedAt: now,
    expiresAt: now + days * 24 * 60 * 60 * 1000,
    active: true,
    note: `${noteLabel} ${payment.orderId} (${payment.senderNumber})`,
    createdAt: now,
    updatedAt: now,
  };
  store.subscribers.unshift(subscriber);
  return subscriber;
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

// --- IPTV Catalog Loading ---

function buildFallbackCache(): CatalogCache {
  const channelMap = new Map<string, TvChannel>();
  const countryMap = new Map<string, CountrySummary>();
  const categoryCounts = new Map<string, number>();

  for (const ch of VERIFIED_PRIORITY_CHANNELS) {
    channelMap.set(ch.id, ch);
    const existingCountry = countryMap.get(ch.country);
    if (existingCountry) {
      existingCountry.count += 1;
    } else {
      countryMap.set(ch.country, {
        code: ch.country,
        name: ch.countryName,
        flag: ch.countryFlag,
        count: 1,
      });
    }
    for (const cat of ch.categories) {
      categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
    }
  }

  return {
    channels: [...VERIFIED_PRIORITY_CHANNELS],
    channelMap,
    countries: Array.from(countryMap.values()),
    categories: Array.from(categoryCounts.entries()).map(([id, count]) => ({
      id,
      name: id.charAt(0).toUpperCase() + id.slice(1),
      count,
    })),
    updatedAt: 0,
  };
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    headers: { 'User-Agent': 'SSF-Smart-Live-TV/1.0' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status}`);
  }
  return (await res.json()) as T;
}

async function loadGlobalCatalog(): Promise<CatalogCache> {
  try {
    const [streams, rawChannels, rawCountries, rawCategories, rawLogos] = await Promise.all([
      fetchJson<RawStream[]>('https://iptv-org.github.io/api/streams.json'),
      fetchJson<RawChannel[]>('https://iptv-org.github.io/api/channels.json'),
      fetchJson<RawCountry[]>('https://iptv-org.github.io/api/countries.json'),
      fetchJson<RawCategory[]>('https://iptv-org.github.io/api/categories.json'),
      fetchJson<RawLogo[]>('https://iptv-org.github.io/api/logos.json'),
    ]);

    const countryLookup = new Map<string, RawCountry>();
    for (const c of rawCountries) {
      countryLookup.set(c.code, c);
    }

    const categoryNameLookup = new Map<string, string>();
    for (const cat of rawCategories) {
      categoryNameLookup.set(cat.id, cat.name);
    }

    const logoLookup = new Map<string, string>();
    for (const l of rawLogos) {
      if (l.channel && l.url && !logoLookup.has(l.channel) && l.in_use !== false) {
        logoLookup.set(l.channel, l.url);
      }
    }

    const rawChannelLookup = new Map<string, RawChannel>();
    for (const ch of rawChannels) {
      if (!ch.is_nsfw && !ch.closed) {
        rawChannelLookup.set(ch.id, ch);
      }
    }

    const channelMap = new Map<string, TvChannel>();

    for (const verified of VERIFIED_PRIORITY_CHANNELS) {
      const logo = logoLookup.get(verified.id) ?? verified.logo;
      const directStreams = verified.streams.filter(
        (f) => f.url.startsWith('https://') || f.url.startsWith('http://'),
      );
      if (directStreams.length === 0) continue;
      channelMap.set(verified.id, {
        ...verified,
        logo,
        streams: directStreams,
      });
    }

    const BLOCKED_DEAD_CHANNEL_IDS = new Set([
      'ATNMusic.bd',
      'M3UWorld4K.bd',
      'RupashiBanglaTV.bd',
      'VoktaTV.bd',
      'CineJomjomat.in',
      'MTA1World.uk',
      'MTA2Europe.uk',
      'MTA6Asia.uk',
      'MTA7Asia.uk',
      'RPlus.in',
      'Travelxp.in',
      'ZBBhakti.in',
      'ZBCartoon.in',
    ]);

    for (const s of streams) {
      if (!s.url || (!s.url.startsWith('http://') && !s.url.startsWith('https://'))) {
        continue;
      }
      if (/\.mpd(\?|$)/i.test(s.url)) continue;
      if (!s.channel || BLOCKED_DEAD_CHANNEL_IDS.has(s.channel)) continue;
      const meta = rawChannelLookup.get(s.channel);
      if (!meta || BLOCKED_DEAD_CHANNEL_IDS.has(meta.id)) continue;

      const rawUa = typeof s.user_agent === 'string' ? s.user_agent : '';
      const cleanedUa = rawUa
        .replace(/^#EXTVLCOPT:http-user-agent=/i, '')
        .replace(/[\r\n]+/g, ' ')
        .trim();

      const feed: StreamFeed = {
        url: s.url,
        quality: s.quality ?? null,
        userAgent: cleanedUa || null,
        referrer: s.referrer ?? null,
      };

      const existing = channelMap.get(meta.id);
      if (existing) {
        if (!existing.isFeatured && !existing.streams.some((f) => f.url === feed.url)) {
          existing.streams.push(feed);
        }
      } else {
        const countryInfo = countryLookup.get(meta.country);
        channelMap.set(meta.id, {
          id: meta.id,
          name: meta.name,
          country: meta.country,
          countryName: countryInfo?.name ?? meta.country,
          countryFlag: countryInfo?.flag ?? '🌐',
          categories: meta.categories.length > 0 ? meta.categories : ['general'],
          logo: logoLookup.get(meta.id) ?? null,
          streams: [feed],
          isFeatured: false,
        });
      }
    }

    const qualityScore = (q: string | null): number => {
      if (!q) return 0;
      const n = parseInt(q, 10);
      return Number.isFinite(n) ? n : 0;
    };

    const priorityIndexMap = new Map<string, number>(
      VERIFIED_PRIORITY_CHANNELS.map((ch, idx) => [ch.id, idx]),
    );

    const isPreferredFeedUrl = (url?: string): boolean =>
      Boolean(url && url.startsWith('https://'));

    const allChannels = Array.from(channelMap.values()).map((ch) => {
      if (!ch.isFeatured) {
        ch.streams.sort((a, b) => {
          const aScore = isPreferredFeedUrl(a.url) ? 1 : 0;
          const bScore = isPreferredFeedUrl(b.url) ? 1 : 0;
          if (aScore !== bScore) return bScore - aScore;
          return qualityScore(b.quality) - qualityScore(a.quality);
        });
      }
      return ch;
    });

    const popularRank = new Map<string, number>(
      POPULAR_COUNTRY_CODES.map((code, idx) => [code, POPULAR_COUNTRY_CODES.length - idx]),
    );

    allChannels.sort((a, b) => {
      const aFeat = a.isFeatured ? 1 : 0;
      const bFeat = b.isFeatured ? 1 : 0;
      if (aFeat !== bFeat) return bFeat - aFeat;

      if (aFeat && bFeat) {
        const aIdx = priorityIndexMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const bIdx = priorityIndexMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        if (aIdx !== bIdx) return aIdx - bIdx;
      }

      const aHttps = isPreferredFeedUrl(a.streams[0]?.url) ? 1 : 0;
      const bHttps = isPreferredFeedUrl(b.streams[0]?.url) ? 1 : 0;
      if (aHttps !== bHttps) return bHttps - aHttps;

      const aPop = popularRank.get(a.country) ?? 0;
      const bPop = popularRank.get(b.country) ?? 0;
      if (aPop !== bPop) return bPop - aPop;

      return a.name.localeCompare(b.name);
    });

    const countryCountMap = new Map<string, number>();
    const categoryCountMap = new Map<string, number>();

    for (const ch of allChannels) {
      countryCountMap.set(ch.country, (countryCountMap.get(ch.country) ?? 0) + 1);
      for (const cat of ch.categories) {
        categoryCountMap.set(cat, (categoryCountMap.get(cat) ?? 0) + 1);
      }
    }

    const countries: CountrySummary[] = Array.from(countryCountMap.entries())
      .map(([code, count]) => {
        const info = countryLookup.get(code);
        return {
          code,
          name: info?.name ?? code,
          flag: info?.flag ?? '🌐',
          count,
        };
      })
      .sort((a, b) => {
        const aPop = popularRank.get(a.code) ?? 0;
        const bPop = popularRank.get(b.code) ?? 0;
        if (aPop !== bPop) return bPop - aPop;
        return a.name.localeCompare(b.name);
      });

    const categories: CategorySummary[] = Array.from(categoryCountMap.entries())
      .map(([id, count]) => ({
        id,
        name: categoryNameLookup.get(id) ?? id.charAt(0).toUpperCase() + id.slice(1),
        count,
      }))
      .sort((a, b) => b.count - a.count);

    const freshCache: CatalogCache = {
      channels: allChannels,
      channelMap,
      countries,
      categories,
      updatedAt: Date.now(),
    };
    catalogCache = freshCache;
    return freshCache;
  } catch (err) {
    console.error('Failed to refresh iptv-org catalog, using fallback/stale cache:', err);
    if (catalogCache) return catalogCache;
    catalogCache = buildFallbackCache();
    return catalogCache;
  }
}

async function getCatalog(): Promise<CatalogCache> {
  if (catalogCache && Date.now() - catalogCache.updatedAt < CACHE_TTL_MS && catalogCache.updatedAt > 0) {
    return catalogCache;
  }
  if (!refreshPromise) {
    refreshPromise = loadGlobalCatalog().finally(() => {
      refreshPromise = null;
    });
  }
  if (catalogCache && catalogCache.channels.length > 0) {
    return catalogCache;
  }
  return refreshPromise;
}

// --- SSRF-Safe Stream Proxy Helpers ---

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::' || norm.startsWith('fc') || norm.startsWith('fd') || norm.startsWith('fe80')) {
      return true;
    }
    if (norm.startsWith('::ffff:')) {
      return isPrivateIp(norm.slice(7));
    }
    return false;
  }
  return true;
}

async function validateExternalStreamUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Invalid protocol');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Blocked host');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Blocked private IP');
    }
  } else {
    const resolved = await dns.lookup(host, { all: true });
    if (resolved.length === 0 || resolved.some((r) => isPrivateIp(r.address))) {
      throw new Error('Blocked resolved private IP');
    }
  }
  return parsed;
}

function buildProxyUrl(
  targetUrl: string,
  ua?: string | null,
  ref?: string | null,
  streamTicket?: string | null,
): string {
  const params = new URLSearchParams({ url: targetUrl });
  if (ua) params.set('ua', ua);
  if (ref) params.set('ref', ref);
  if (streamTicket) params.set('st', streamTicket);
  return `/api/stream-proxy?${params.toString()}`;
}

function rewriteM3u8Manifest(
  manifestText: string,
  baseUrl: string,
  ua?: string | null,
  ref?: string | null,
  streamTicket?: string | null,
): string {
  const lines = manifestText.split(/\r?\n/);
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_match, rawUri: string) => {
          try {
            const abs = new URL(rawUri, baseUrl).toString();
            return `URI="${buildProxyUrl(abs, ua, ref, streamTicket)}"`;
          } catch {
            return `URI="${rawUri}"`;
          }
        });
      }
      try {
        const abs = new URL(trimmed, baseUrl).toString();
        return buildProxyUrl(abs, ua, ref, streamTicket);
      } catch {
        return line;
      }
    })
    .join('\n');
}

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  // Higher JSON body limit only for authenticated admin restore & settings (base64 logo / full snapshot)
  app.use('/api/admin/cloud-restore', express.json({ limit: '2mb' }));
  app.use('/api/admin/settings', express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '64kb' }));

  ensureStore();
  void getCatalog();

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, cachedChannels: catalogCache?.channels.length ?? 0 });
  });

  // --- Auth & Admin Setup Routes ---

  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const store = ensureStore();
    const envConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const adminSetupRequired = !envConfigured && !store.adminCredential;
    res.json({ adminSetupRequired, envConfigured });
  });

  app.post('/api/admin/setup', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`admin-setup:${clientIp}`, 10, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim() ?? '';
    if (envPasscode) {
      res.status(409).json({ error: 'Admin passcode is already configured on the server.' });
      return;
    }

    const store = ensureStore();
    if (store.adminCredential) {
      res.status(409).json({ error: 'Admin passcode has already been claimed.' });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 64) {
      res.status(400).json({ error: 'Passcode must be between 4 and 64 characters.' });
      return;
    }

    store.adminCredential = hashPasscode(passcode);
    saveStore(store);

    res.status(201).json(issueAuthBundle('admin'));
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`admin-login:${clientIp}`, 12, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes.' });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode) {
      res.status(400).json({ error: 'Passcode is required.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim() ?? '';
    const store = ensureStore();

    let valid = false;
    if (envPasscode) {
      valid = timingSafeStringEqual(passcode, envPasscode);
    } else if (store.adminCredential) {
      valid = verifyPasscodeAgainstHash(passcode, store.adminCredential);
    } else {
      res.status(409).json({ error: 'Admin passcode not set yet.', setupRequired: true });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'Invalid admin passcode.' });
      return;
    }

    res.json(issueAuthBundle('admin'));
  });

  // Exchange a verified Firebase Google ID token for a persistent backend Admin session
  app.post('/api/admin/google-session', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`admin-google:${clientIp}`, 30, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    const bearer = extractBearerToken(req);
    const bodyToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    const idToken = bodyToken || bearer;
    if (!idToken || idToken.length > 4096) {
      res.status(400).json({ error: 'Missing Google ID token.' });
      return;
    }
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ error: 'Google verification failed or expired. Please sign in again.' });
      return;
    }
    const authCheck = await isAuthorizedGoogleAdminOnServer(verified, idToken);
    if (!authCheck.allowed) {
      res.status(403).json({
        error: 'This Gmail is not authorized as a permanent admin yet.',
        email: verified.email,
      });
      return;
    }
    res.json(issueAuthBundle('admin', undefined, undefined, undefined, verified.email));
  });

  app.post('/api/auth/subscriber-login', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`sub-login:${clientIp}`, 25, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many attempts. Please wait a moment.', code: 'RATE_LIMIT' });
      return;
    }

    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    const phone = normalizePhone(rawPhone);
    if (!isValidPhone(phone)) {
      res.status(400).json({ error: 'Invalid mobile number.', code: 'INVALID_PHONE' });
      return;
    }

    const store = ensureStore();
    const sub = store.subscribers.find((s) => s.phone === phone);
    if (!sub) {
      res.status(404).json({ error: 'Number not activated yet.', code: 'NOT_FOUND' });
      return;
    }
    if (!sub.active) {
      res.status(403).json({ error: 'Subscription is currently disabled.', code: 'DISABLED' });
      return;
    }
    if (sub.expiresAt <= Date.now()) {
      res.status(403).json({ error: 'Subscription has expired.', code: 'EXPIRED' });
      return;
    }

    res.json(issueAuthBundle('subscriber', sub));
  });

  // --- Public Online Payment Config, Official bKash Checkout & SMS Auto-Verification ---

  app.get('/api/payments/config', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      bkashAutoEnabled: Boolean(getBkashConfig()),
      smsAutoEnabled: isSmsAutoEnabled(),
    });
  });

  app.post('/api/payments/bkash/create', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`bkash-create:${clientIp}`, 12, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'rate_limited', message: 'Too many payment requests. Please wait.' });
      return;
    }

    const cfg = getBkashConfig();
    if (!cfg) {
      res.status(503).json({
        error: 'gateway_not_configured',
        message: 'Official bKash automatic checkout is not configured yet.',
      });
      return;
    }

    const planIdRaw = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
    const planInfo = PLAN_CONFIG.get(planIdRaw);
    if (!planInfo || (planIdRaw !== '1m' && planIdRaw !== '3m' && planIdRaw !== '6m' && planIdRaw !== '1y')) {
      res.status(400).json({ error: 'invalid_plan', message: 'Invalid subscription plan selected.' });
      return;
    }

    const phone = normalizePhone(typeof req.body?.phone === 'string' ? req.body.phone : '');
    if (!isValidPhone(phone)) {
      res.status(400).json({ error: 'invalid_phone', message: 'Enter a valid mobile number (8-15 digits).' });
      return;
    }

    const name = sanitizeText(req.body?.name, 80) || phone;
    const store = ensureStore();
    const now = Date.now();
    let orderId = generateOrderId();
    while (store.paymentRequests.some((p) => p.orderId === orderId)) {
      orderId = generateOrderId();
    }

    try {
      const idToken = await getBkashIdToken(cfg);
      const callbackBase = resolveAppBaseUrl(req);
      const callbackURL = `${callbackBase}/api/payments/bkash/callback?orderId=${encodeURIComponent(orderId)}`;

      const createResp = await fetch(`${cfg.baseUrl}/tokenized/checkout/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: idToken,
          'X-APP-Key': cfg.appKey,
        },
        body: JSON.stringify({
          mode: '0011',
          payerReference: phone,
          callbackURL,
          amount: String(planInfo.priceBdt),
          currency: 'BDT',
          intent: 'sale',
          merchantInvoiceNumber: orderId,
        }),
      });

      const createData = (await createResp.json()) as {
        statusCode?: string;
        statusMessage?: string;
        paymentID?: string;
        bkashURL?: string;
      };

      if (!createResp.ok || createData.statusCode !== '0000' || !createData.paymentID || !createData.bkashURL) {
        res.status(502).json({
          error: 'bkash_create_failed',
          message: createData.statusMessage || 'Could not start bKash checkout.',
        });
        return;
      }

      if (!isAllowedBkashUrl(createData.bkashURL)) {
        res.status(502).json({ error: 'invalid_gateway_url', message: 'Invalid bKash redirect URL.' });
        return;
      }

      const record: PaymentRequestRecord = {
        id: `pay_${crypto.randomBytes(6).toString('hex')}`,
        orderId,
        phone,
        name,
        planId: planIdRaw,
        days: planInfo.days,
        amountBdt: planInfo.priceBdt,
        method: 'bKash',
        senderNumber: phone,
        txId: `BK-${createData.paymentID.slice(-12).toUpperCase()}`,
        gatewayPaymentId: createData.paymentID,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      store.paymentRequests.unshift(record);
      saveStore(store);

      res.status(201).json({
        orderId,
        paymentID: createData.paymentID,
        bkashURL: createData.bkashURL,
      });
    } catch (err) {
      console.error('bKash create error:', err);
      res.status(502).json({ error: 'gateway_error', message: 'Could not reach bKash payment gateway.' });
    }
  });

  app.get('/api/payments/bkash/callback', async (req: Request, res: Response) => {
    const orderId = sanitizeText(req.query.orderId, 20).toUpperCase();
    const paymentID = typeof req.query.paymentID === 'string' ? req.query.paymentID.trim() : '';
    const cbStatus = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
    const appOrigin = resolveAppBaseUrl(req);

    const store = ensureStore();
    const payment = store.paymentRequests.find((p) => p.orderId === orderId);
    if (!payment || !payment.gatewayPaymentId || payment.gatewayPaymentId !== paymentID) {
      res.redirect(`${appOrigin}/?payment=failed`);
      return;
    }

    if (payment.status === 'approved') {
      res.redirect(`${appOrigin}/?payment=success&orderId=${encodeURIComponent(payment.orderId)}&phone=${encodeURIComponent(payment.phone)}`);
      return;
    }

    const cfg = getBkashConfig();
    if (cbStatus !== 'success' || !cfg) {
      payment.status = 'rejected';
      payment.reviewedAt = Date.now();
      payment.updatedAt = Date.now();
      saveStore(store);
      res.redirect(`${appOrigin}/?payment=failed&orderId=${encodeURIComponent(payment.orderId)}`);
      return;
    }

    try {
      const idToken = await getBkashIdToken(cfg);
      const execResp = await fetch(`${cfg.baseUrl}/tokenized/checkout/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: idToken,
          'X-APP-Key': cfg.appKey,
        },
        body: JSON.stringify({ paymentID }),
      });

      const execData = (await execResp.json()) as {
        statusCode?: string;
        transactionStatus?: string;
        amount?: string;
        trxID?: string;
        customerMsisdn?: string;
      };

      const paidAmount = Math.round(Number(execData.amount));
      const trxId = normalizeTxId(execData.trxID || '');
      if (
        !execResp.ok ||
        execData.statusCode !== '0000' ||
        execData.transactionStatus !== 'Completed' ||
        paidAmount !== payment.amountBdt ||
        !trxId
      ) {
        payment.status = 'rejected';
        payment.reviewedAt = Date.now();
        payment.updatedAt = Date.now();
        saveStore(store);
        res.redirect(`${appOrigin}/?payment=failed&orderId=${encodeURIComponent(payment.orderId)}`);
        return;
      }

      const duplicateTx = store.subscribers.some(
        (s) => s.txId && normalizeTxId(s.txId) === trxId,
      );
      if (duplicateTx) {
        res.redirect(`${appOrigin}/?payment=failed&orderId=${encodeURIComponent(payment.orderId)}`);
        return;
      }

      payment.txId = trxId;
      if (execData.customerMsisdn) {
        payment.senderNumber = normalizePhone(execData.customerMsisdn) || payment.senderNumber;
      }
      activateSubscriberForPayment(store, payment, 'bKash Auto', true);
      saveStore(store);

      res.redirect(
        `${appOrigin}/?payment=success&orderId=${encodeURIComponent(payment.orderId)}&phone=${encodeURIComponent(payment.phone)}`,
      );
    } catch (err) {
      console.error('bKash execute error:', err);
      res.redirect(`${appOrigin}/?payment=failed&orderId=${encodeURIComponent(payment.orderId)}`);
    }
  });

  app.post('/api/payments/webhook/sms', (_req: Request, res: Response) => {
    res.status(503).json({ error: 'Auto-verification is currently disabled.' });
  });

  app.post('/api/payments/submit', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`pay-submit:${clientIp}`, 12, 15 * 60 * 1000)) {
      res.status(429).json({
        error: 'rate_limited',
        message: 'Too many payment submissions. Please wait a few minutes.',
      });
      return;
    }

    const planIdRaw = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
    const planInfo = PLAN_CONFIG.get(planIdRaw);
    if (!planInfo || (planIdRaw !== '1m' && planIdRaw !== '3m' && planIdRaw !== '6m' && planIdRaw !== '1y')) {
      res.status(400).json({ error: 'invalid_plan', message: 'Invalid subscription plan selected.' });
      return;
    }

    const methodRaw = typeof req.body?.method === 'string' && req.body.method.trim()
      ? req.body.method.trim()
      : 'bKash';
    if (methodRaw !== 'bKash') {
      res.status(400).json({ error: 'invalid_method', message: 'Only bKash payments are accepted.' });
      return;
    }
    const method: PaymentMethod = 'bKash';

    const phone = normalizePhone(typeof req.body?.phone === 'string' ? req.body.phone : '');
    if (!isValidPhone(phone)) {
      res.status(400).json({ error: 'invalid_phone', message: 'Enter a valid mobile number (8-15 digits).' });
      return;
    }

    const senderNumber = normalizePhone(
      typeof req.body?.senderNumber === 'string' && req.body.senderNumber.trim()
        ? req.body.senderNumber
        : phone,
    );
    if (!isValidPhone(senderNumber)) {
      res.status(400).json({ error: 'invalid_sender', message: 'Enter a valid sender number.' });
      return;
    }

    const txId = normalizeTxId(typeof req.body?.txId === 'string' ? req.body.txId : '');
    if (txId.length < 5 || txId.length > 32) {
      res.status(400).json({
        error: 'invalid_txid',
        message: 'Enter a valid Transaction ID (TrxID, 5-32 alphanumeric characters).',
      });
      return;
    }

    const name = sanitizeText(req.body?.name, 80) || phone;
    const store = ensureStore();

    // Prevent replay/reuse of the same TrxID across pending/approved requests or active subscribers
    const duplicateInRequests = store.paymentRequests.some(
      (p) => p.txId === txId && p.status !== 'rejected',
    );
    const duplicateInSubs = store.subscribers.some(
      (s) => s.txId && normalizeTxId(s.txId) === txId,
    );
    if (duplicateInRequests || duplicateInSubs) {
      res.status(409).json({
        error: 'duplicate_txid',
        message: 'This TrxID has already been submitted.',
      });
      return;
    }

    const now = Date.now();
    let orderId = generateOrderId();
    while (store.paymentRequests.some((p) => p.orderId === orderId)) {
      orderId = generateOrderId();
    }

    // Price & duration are ALWAYS derived server-side from PLAN_CONFIG
    const record: PaymentRequestRecord = {
      id: `pay_${crypto.randomBytes(6).toString('hex')}`,
      orderId,
      phone,
      name,
      planId: planIdRaw,
      days: planInfo.days,
      amountBdt: planInfo.priceBdt,
      method,
      senderNumber,
      txId,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    // Instant auto-activation if an authenticated SMS receipt for this exact TrxID already arrived!
    const matchedReceipt = store.verifiedReceipts.find(
      (r) =>
        r.txId === txId &&
        !r.consumedByOrderId &&
        r.amountBdt >= planInfo.priceBdt,
    );

    let authSession: ReturnType<typeof issueAuthBundle> | undefined;
    if (matchedReceipt) {
      matchedReceipt.consumedByOrderId = record.orderId;
      const subscriber = activateSubscriberForPayment(store, record, 'SMS Auto', true);
      authSession = issueAuthBundle('subscriber', subscriber);
    }

    store.paymentRequests.unshift(record);
    saveStore(store);

    res.status(201).json({
      orderId: record.orderId,
      status: record.status,
      planId: record.planId,
      days: record.days,
      amountBdt: record.amountBdt,
      method: record.method,
      phone: record.phone,
      createdAt: record.createdAt,
      autoActivated: Boolean(authSession),
      authSession,
    });
  });

  app.get('/api/payments/status/:orderId', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`pay-status:${clientIp}`, 40, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many status checks. Please wait a moment.' });
      return;
    }

    const orderId = sanitizeText(req.params.orderId, 20).toUpperCase();
    const phone = normalizePhone(typeof req.query.phone === 'string' ? req.query.phone : '');
    if (!orderId || !isValidPhone(phone)) {
      res.status(400).json({ error: 'Order ID and mobile number are required.' });
      return;
    }

    const store = ensureStore();
    const payment = store.paymentRequests.find(
      (p) => p.orderId === orderId && timingSafeStringEqual(p.phone, phone),
    );
    if (!payment) {
      res.status(404).json({ error: 'Payment request not found.' });
      return;
    }

    res.json({
      orderId: payment.orderId,
      status: payment.status,
      planId: payment.planId,
      days: payment.days,
      amountBdt: payment.amountBdt,
      method: payment.method,
      phone: payment.phone,
      createdAt: payment.createdAt,
      reviewedAt: payment.reviewedAt,
    });
  });

  app.post('/api/auth/device-login', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`device-login:${clientIp}`, 30, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many attempts. Please wait a moment.' });
      return;
    }

    const rawMac = typeof req.body?.mac === 'string' ? req.body.mac : '';
    const mac = normalizeMac(rawMac);
    if (!mac) {
      res.status(400).json({ error: 'Invalid MAC address format.' });
      return;
    }

    const store = ensureStore();
    const device = store.trustedDevices.find((d) => d.mac === mac);
    if (!device || !device.active) {
      res.status(404).json({ error: 'Device not authorized.' });
      return;
    }

    device.lastSeenAt = Date.now();
    saveStore(store);

    res.json(issueAuthBundle('device', undefined, device));
  });

  app.post('/api/auth/trial', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`trial:${clientIp}`, 15, 10 * 60 * 1000)) {
      res.status(429).json({
        error: 'rate_limited',
        message: 'Too many trial requests. Please wait a moment.',
      });
      return;
    }

    const now = Date.now();
    const store = ensureStore();
    let pruned = false;
    for (const [k, claim] of Object.entries(store.trialClaims)) {
      if (!claim || claim.cooldownUntil <= now) {
        delete store.trialClaims[k];
        pruned = true;
      }
    }

    const key = computeTrialClientKey(req);
    const existing = store.trialClaims[key];
    if (existing && existing.cooldownUntil > now) {
      if (existing.expiresAt > now) {
        if (pruned) saveStore(store);
        res.json(issueAuthBundle('trial', undefined, undefined, existing.expiresAt));
        return;
      }
      if (pruned) saveStore(store);
      res.status(429).json({
        error: 'trial_already_used',
        message: 'The 5-minute free trial was already used on this device. Please subscribe.',
      });
      return;
    }

    const trialDurationMs = Math.max(1, Math.min(60, store.settings.trialMinutes || DEFAULT_TRIAL_MINUTES)) * 60 * 1000;
    const expiresAt = now + trialDurationMs;
    store.trialClaims[key] = {
      startedAt: now,
      expiresAt,
      cooldownUntil: now + TRIAL_COOLDOWN_MS,
    };
    saveStore(store);
    res.json(issueAuthBundle('trial', undefined, undefined, expiresAt));
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const payload = verifyToken(token, 'session');
    if (!payload) {
      res.status(401).json({ error: 'Session invalid or expired' });
      return;
    }
    if (payload.role === 'admin') {
      res.json(issueAuthBundle('admin', undefined, undefined, undefined, payload.email));
      return;
    }
    if (payload.role === 'trial') {
      if (payload.exp <= Date.now()) {
        res.status(401).json({ error: 'Trial expired' });
        return;
      }
      // Preserve the original fixed 5-minute expiry so refreshing never extends the trial
      res.json(issueAuthBundle('trial', undefined, undefined, payload.exp));
      return;
    }
    const store = ensureStore();
    if (payload.role === 'device') {
      const device = store.trustedDevices.find((d) => d.id === payload.deviceId);
      if (!device || !device.active) {
        res.status(401).json({ error: 'Device access revoked' });
        return;
      }
      res.json(issueAuthBundle('device', undefined, device));
      return;
    }
    const sub = store.subscribers.find((s) => s.id === payload.subId);
    if (!sub || !sub.active || sub.expiresAt <= Date.now()) {
      res.status(401).json({ error: 'Subscription expired or revoked' });
      return;
    }
    res.json(issueAuthBundle('subscriber', sub));
  });

  // --- Admin Trusted Devices (MAC Address) Routes ---

  app.get('/api/admin/devices', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const store = ensureStore();
    const sorted = [...store.trustedDevices].sort((a, b) => b.createdAt - a.createdAt);
    res.json({ devices: sorted });
  });

  app.post('/api/admin/devices', requireAdmin, (req: AuthedRequest, res: Response) => {
    const rawMac = typeof req.body?.mac === 'string' ? req.body.mac : '';
    const mac = normalizeMac(rawMac);
    if (!mac) {
      res.status(400).json({ error: 'Enter a valid MAC address (e.g. AA:BB:CC:DD:EE:FF).' });
      return;
    }
    const label = sanitizeText(req.body?.label, 60) || 'Admin Device';
    const now = Date.now();
    const store = ensureStore();
    const existing = store.trustedDevices.find((d) => d.mac === mac);
    if (existing) {
      existing.label = label || existing.label;
      existing.active = true;
      saveStore(store);
      res.json({ device: existing, updated: true });
      return;
    }
    const record: TrustedDeviceRecord = {
      id: `dev_${crypto.randomBytes(6).toString('hex')}`,
      mac,
      label,
      active: true,
      createdAt: now,
      lastSeenAt: 0,
    };
    store.trustedDevices.unshift(record);
    saveStore(store);
    res.status(201).json({ device: record, updated: false });
  });

  app.patch('/api/admin/devices/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? '');
    const store = ensureStore();
    const dev = store.trustedDevices.find((d) => d.id === id);
    if (!dev) {
      res.status(404).json({ error: 'Device not found' });
      return;
    }
    if (typeof req.body?.active === 'boolean') {
      dev.active = req.body.active;
    }
    if (typeof req.body?.label === 'string') {
      const cleaned = sanitizeText(req.body.label, 60);
      if (cleaned) dev.label = cleaned;
    }
    saveStore(store);
    res.json({ device: dev });
  });

  app.delete('/api/admin/devices/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? '');
    const store = ensureStore();
    const idx = store.trustedDevices.findIndex((d) => d.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Device not found' });
      return;
    }
    store.trustedDevices.splice(idx, 1);
    saveStore(store);
    res.json({ deleted: true });
  });

  // --- Admin Online Payment Approval Routes ---

  app.get('/api/admin/payments', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const store = ensureStore();
    const statusWeight = (s: PaymentRequestRecord['status']) =>
      s === 'pending' ? 0 : s === 'approved' ? 1 : 2;
    const sorted = [...store.paymentRequests].sort((a, b) => {
      const diff = statusWeight(a.status) - statusWeight(b.status);
      return diff !== 0 ? diff : b.createdAt - a.createdAt;
    });
    res.json({
      payments: sorted,
      pendingCount: sorted.filter((p) => p.status === 'pending').length,
      bkashAutoEnabled: Boolean(getBkashConfig()),
      smsAutoEnabled: isSmsAutoEnabled(),
      verifiedReceiptsCount: store.verifiedReceipts.length,
    });
  });

  app.post('/api/admin/payments/:id/approve', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? '');
    const store = ensureStore();
    const payment = store.paymentRequests.find((p) => p.id === id);
    if (!payment) {
      res.status(404).json({ error: 'Payment request not found.' });
      return;
    }
    if (payment.status !== 'pending') {
      res.status(409).json({ error: `Payment is already ${payment.status}.` });
      return;
    }

    const subscriber = activateSubscriberForPayment(store, payment, 'Online order', false);
    saveStore(store);
    res.json({
      payment,
      subscriber,
      stats: computeStats(store.subscribers, store.paymentRequests),
    });
  });

  app.post('/api/admin/payments/:id/reject', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? '');
    const store = ensureStore();
    const payment = store.paymentRequests.find((p) => p.id === id);
    if (!payment) {
      res.status(404).json({ error: 'Payment request not found.' });
      return;
    }
    if (payment.status !== 'pending') {
      res.status(409).json({ error: `Payment is already ${payment.status}.` });
      return;
    }
    const now = Date.now();
    payment.status = 'rejected';
    payment.reviewedAt = now;
    payment.updatedAt = now;
    saveStore(store);
    res.json({
      payment,
      stats: computeStats(store.subscribers, store.paymentRequests),
    });
  });

  // --- Admin Subscriber Management Routes ---

  app.get('/api/admin/subscribers', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const store = ensureStore();
    const sorted = [...store.subscribers].sort((a, b) => b.updatedAt - a.updatedAt);
    res.json({
      subscribers: sorted,
      stats: computeStats(sorted, store.paymentRequests),
    });
  });

  app.post('/api/admin/subscribers', requireAdmin, (req: AuthedRequest, res: Response) => {
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    const phone = normalizePhone(rawPhone);
    if (!isValidPhone(phone)) {
      res.status(400).json({ error: 'Enter a valid mobile number (8-15 digits).' });
      return;
    }

    const name = sanitizeText(req.body?.name, 80) || phone;
    const planId = sanitizeText(req.body?.planId, 20) || '1m';
    const paymentMethod = sanitizeText(req.body?.paymentMethod, 40) || 'bKash';
    const txId = sanitizeText(req.body?.txId, 60);
    const note = sanitizeText(req.body?.note, 200);

    const planInfo = PLAN_CONFIG.get(planId);
    const customDays = Number(req.body?.days);
    const days = Number.isFinite(customDays) && customDays > 0
      ? Math.min(3650, Math.round(customDays))
      : (planInfo?.days ?? 30);

    const rawAmount = req.body?.amountPaid;
    const amountPaid =
      rawAmount !== undefined && Number.isFinite(Number(rawAmount)) && Number(rawAmount) >= 0
        ? Math.round(Number(rawAmount))
        : (planInfo?.priceBdt ?? 0);

    const extendExisting = Boolean(req.body?.extendExisting);
    const now = Date.now();
    const store = ensureStore();
    const existing = store.subscribers.find((s) => s.phone === phone);

    if (existing) {
      const baseTime = extendExisting && existing.expiresAt > now ? existing.expiresAt : now;
      existing.name = name || existing.name;
      existing.planId = planId;
      existing.amountPaid = extendExisting ? existing.amountPaid + amountPaid : amountPaid;
      existing.paymentMethod = paymentMethod;
      if (txId) existing.txId = txId;
      if (note) existing.note = note;
      existing.activatedAt = now;
      existing.expiresAt = baseTime + days * 24 * 60 * 60 * 1000;
      existing.active = true;
      existing.updatedAt = now;
      saveStore(store);
      res.json({ subscriber: existing, stats: computeStats(store.subscribers), updated: true });
      return;
    }

    const record: SubscriberRecord = {
      id: `sub_${crypto.randomBytes(6).toString('hex')}`,
      phone,
      name,
      planId,
      amountPaid,
      paymentMethod,
      txId,
      activatedAt: now,
      expiresAt: now + days * 24 * 60 * 60 * 1000,
      active: true,
      note,
      createdAt: now,
      updatedAt: now,
    };

    store.subscribers.unshift(record);
    saveStore(store);
    res.status(201).json({ subscriber: record, stats: computeStats(store.subscribers), updated: false });
  });

  app.patch('/api/admin/subscribers/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? '');
    const store = ensureStore();
    const sub = store.subscribers.find((s) => s.id === id);
    if (!sub) {
      res.status(404).json({ error: 'Subscriber not found' });
      return;
    }

    const now = Date.now();
    if (typeof req.body?.active === 'boolean') {
      sub.active = req.body.active;
    }
    if (typeof req.body?.name === 'string') {
      const cleaned = sanitizeText(req.body.name, 80);
      if (cleaned) sub.name = cleaned;
    }
    if (typeof req.body?.note === 'string') {
      sub.note = sanitizeText(req.body.note, 200);
    }
    if (typeof req.body?.txId === 'string') {
      sub.txId = sanitizeText(req.body.txId, 60);
    }
    if (typeof req.body?.addDays === 'number' && Number.isFinite(req.body.addDays)) {
      const delta = Math.max(-3650, Math.min(3650, Math.round(req.body.addDays)));
      const baseTime = delta > 0 && sub.expiresAt > now ? sub.expiresAt : (delta > 0 ? now : sub.expiresAt);
      sub.expiresAt = baseTime + delta * 24 * 60 * 60 * 1000;
      if (delta > 0 && sub.expiresAt > now) {
        sub.active = true;
      }
    }
    if (typeof req.body?.setDaysFromNow === 'number' && Number.isFinite(req.body.setDaysFromNow)) {
      const days = Math.max(0, Math.min(3650, Math.round(req.body.setDaysFromNow)));
      sub.expiresAt = now + days * 24 * 60 * 60 * 1000;
      sub.activatedAt = now;
      sub.active = days > 0;
    }

    sub.updatedAt = now;
    saveStore(store);
    res.json({ subscriber: sub, stats: computeStats(store.subscribers) });
  });

  app.delete('/api/admin/subscribers/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? '');
    const store = ensureStore();
    const idx = store.subscribers.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Subscriber not found' });
      return;
    }
    store.subscribers.splice(idx, 1);
    saveStore(store);
    res.json({ deleted: true, stats: computeStats(store.subscribers) });
  });

  app.put('/api/admin/channel-order', requireAdmin, (req: AuthedRequest, res: Response) => {
    const rawOrder = req.body?.order;
    if (!Array.isArray(rawOrder)) {
      res.status(400).json({ error: 'order must be an array of channel IDs' });
      return;
    }
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const item of rawOrder) {
      if (typeof item !== 'string') continue;
      const id = item.trim().slice(0, 120);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      cleaned.push(id);
      if (cleaned.length >= 500) break;
    }
    const store = ensureStore();
    store.channelOrder = cleaned;
    store.settings = normalizeAppSettings({
      ...store.settings,
      defaultChannelId: cleaned[0] || '',
    });
    saveStore(store);
    res.json({ ok: true, channelOrder: store.channelOrder, settings: store.settings });
  });

  // --- Public & Admin App Settings Routes ---

  app.get('/api/app-settings', (_req: Request, res: Response) => {
    const store = ensureStore();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ settings: normalizeAppSettings(store.settings) });
  });

  app.put('/api/admin/settings', requireAdmin, (req: AuthedRequest, res: Response) => {
    const store = ensureStore();
    const current = normalizeAppSettings(store.settings);
    const body = req.body && typeof req.body === 'object' ? (req.body as Partial<AppSettings>) : {};
    const merged: AppSettings = normalizeAppSettings({
      trialMinutes: body.trialMinutes !== undefined ? body.trialMinutes : current.trialMinutes,
      announcementEnabled:
        body.announcementEnabled !== undefined ? body.announcementEnabled : current.announcementEnabled,
      announcementText:
        body.announcementText !== undefined ? body.announcementText : current.announcementText,
      maintenanceMode:
        body.maintenanceMode !== undefined ? body.maintenanceMode : current.maintenanceMode,
      bkashNumber: body.bkashNumber !== undefined ? body.bkashNumber : current.bkashNumber,
      supportWhatsapp:
        body.supportWhatsapp !== undefined ? body.supportWhatsapp : current.supportWhatsapp,
      androidApkUrl: body.androidApkUrl !== undefined ? body.androidApkUrl : current.androidApkUrl,
      androidTvApkUrl: body.androidTvApkUrl !== undefined ? body.androidTvApkUrl : current.androidTvApkUrl,
      windowsExeUrl: body.windowsExeUrl !== undefined ? body.windowsExeUrl : current.windowsExeUrl,
      iosAppUrl: body.iosAppUrl !== undefined ? body.iosAppUrl : current.iosAppUrl,
      brandName: body.brandName !== undefined ? body.brandName : current.brandName,
      brandLogoUrl: body.brandLogoUrl !== undefined ? body.brandLogoUrl : current.brandLogoUrl,
      tagline: body.tagline !== undefined ? body.tagline : current.tagline,
      themePreset: body.themePreset !== undefined ? body.themePreset : current.themePreset,
      bgColorHex: body.bgColorHex !== undefined ? body.bgColorHex : current.bgColorHex,
      accentColorHex: body.accentColorHex !== undefined ? body.accentColorHex : current.accentColorHex,
      fontScale: body.fontScale !== undefined ? body.fontScale : current.fontScale,
      defaultChannelId:
        body.defaultChannelId !== undefined ? body.defaultChannelId : current.defaultChannelId,
    });
    store.settings = merged;
    saveStore(store);
    res.json({ settings: merged });
  });

  // --- Admin Permanent Cloud Vault Sync Endpoints (Firebase Firestore Bridge) ---

  app.get('/api/admin/cloud-snapshot', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const store = ensureStore();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      settings: normalizeAppSettings(store.settings),
      channelOrder: store.channelOrder,
      trustedDevices: store.trustedDevices,
      subscribers: store.subscribers,
      paymentRequests: store.paymentRequests,
    });
  });

  app.post('/api/admin/cloud-restore', requireAdmin, (req: AuthedRequest, res: Response) => {
    const store = ensureStore();
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const now = Date.now();
    let restoredDevices = 0;
    let restoredSubscribers = 0;
    let restoredPayments = 0;

    if (body.settings && typeof body.settings === 'object') {
      store.settings = normalizeAppSettings(body.settings as Partial<AppSettings>);
    }

    if (Array.isArray(body.channelOrder)) {
      const seen = new Set<string>();
      const cleaned: string[] = [];
      for (const item of body.channelOrder) {
        if (typeof item !== 'string') continue;
        const id = item.trim().slice(0, 120);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        cleaned.push(id);
        if (cleaned.length >= 500) break;
      }
      store.channelOrder = cleaned;
      if (cleaned[0]) {
        store.settings = normalizeAppSettings({ ...store.settings, defaultChannelId: cleaned[0] });
      }
    }

    if (Array.isArray(body.trustedDevices)) {
      const byMac = new Map<string, TrustedDeviceRecord>();
      for (const existing of store.trustedDevices) {
        byMac.set(existing.mac.toUpperCase(), existing);
      }
      for (const item of body.trustedDevices.slice(0, 500)) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Partial<TrustedDeviceRecord>;
        const mac = typeof rec.mac === 'string' ? normalizeMac(rec.mac) : '';
        if (!mac) continue;
        if (!byMac.has(mac)) {
          byMac.set(mac, {
            id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 128) : `dev_${crypto.randomBytes(6).toString('hex')}`,
            mac,
            label: sanitizeText(rec.label, 80) || 'Saved Device',
            active: rec.active !== false,
            createdAt: typeof rec.createdAt === 'number' && rec.createdAt > 0 ? rec.createdAt : now,
            lastSeenAt: typeof rec.lastSeenAt === 'number' && rec.lastSeenAt > 0 ? rec.lastSeenAt : now,
          });
          restoredDevices += 1;
        }
      }
      store.trustedDevices = Array.from(byMac.values());
      ensureDefaultOwnerDevice(store);
    }

    if (Array.isArray(body.subscribers)) {
      const byPhone = new Map<string, SubscriberRecord>();
      for (const existing of store.subscribers) {
        byPhone.set(existing.phone, existing);
      }
      for (const item of body.subscribers.slice(0, 500)) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Partial<SubscriberRecord>;
        const phone = typeof rec.phone === 'string' ? normalizePhone(rec.phone) : '';
        if (!phone || !isValidPhone(phone)) continue;
        if (!byPhone.has(phone)) {
          byPhone.set(phone, {
            id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 128) : `sub_${crypto.randomBytes(6).toString('hex')}`,
            name: sanitizeText(rec.name, 80),
            phone,
            planId:
              rec.planId === '1m' || rec.planId === '3m' || rec.planId === '6m' || rec.planId === '1y'
                ? rec.planId
                : 'custom',
            paymentMethod: 'bKash',
            amountPaid: Math.max(0, Math.min(1_000_000, Number(rec.amountPaid) || 0)),
            note: sanitizeText(rec.note, 200),
            active: rec.active !== false,
            activatedAt: typeof rec.activatedAt === 'number' && rec.activatedAt > 0 ? rec.activatedAt : now,
            expiresAt: typeof rec.expiresAt === 'number' && rec.expiresAt > 0 ? rec.expiresAt : now + 30 * 24 * 60 * 60 * 1000,
            createdAt: typeof rec.createdAt === 'number' && rec.createdAt > 0 ? rec.createdAt : now,
            updatedAt: now,
          });
          restoredSubscribers += 1;
        }
      }
      store.subscribers = Array.from(byPhone.values());
    }

    if (Array.isArray(body.paymentRequests)) {
      const byId = new Set(store.paymentRequests.map((p) => p.id));
      for (const item of body.paymentRequests.slice(0, 500)) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Partial<PaymentRequestRecord>;
        if (!rec.id || byId.has(rec.id) || !rec.txId || !rec.phone) continue;
        const phone = normalizePhone(rec.phone);
        if (!isValidPhone(phone)) continue;
        store.paymentRequests.push({
          id: String(rec.id).slice(0, 128),
          orderId: String(rec.orderId || rec.id).slice(0, 40),
          name: sanitizeText(rec.name, 80),
          phone,
          senderNumber: String(rec.senderNumber || '').slice(0, 22),
          txId: String(rec.txId).slice(0, 40),
          method: 'bKash',
          planId:
            rec.planId === '1m' || rec.planId === '3m' || rec.planId === '6m' || rec.planId === '1y'
              ? rec.planId
              : '1m',
          days: Math.max(1, Math.min(3650, Math.round(Number(rec.days) || 30))),
          amountBdt: Math.max(0, Math.min(1_000_000, Number(rec.amountBdt) || 0)),
          status:
            rec.status === 'approved' || rec.status === 'rejected' ? rec.status : 'pending',
          createdAt: typeof rec.createdAt === 'number' && rec.createdAt > 0 ? rec.createdAt : now,
          reviewedAt: typeof rec.reviewedAt === 'number' && rec.reviewedAt > 0 ? rec.reviewedAt : undefined,
          updatedAt: now,
        });
        byId.add(String(rec.id));
        restoredPayments += 1;
      }
    }

    saveStore(store);
    res.json({
      ok: true,
      restoredDevices,
      restoredSubscribers,
      restoredPayments,
      totals: {
        devices: store.trustedDevices.length,
        subscribers: store.subscribers.length,
        payments: store.paymentRequests.length,
      },
    });
  });

  // --- Admin Complete Extracted HTML Backup Download ---

  app.get('/api/admin/export-html', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const store = ensureStore();
    const appUrl = `${resolvePublicAppUrl(req)}/`;
    const safeUrl = escapeXml(appUrl);
    const settings = normalizeAppSettings(store.settings);
    const stats = computeStats(store.subscribers, store.paymentRequests);
    let catalogTotal = VERIFIED_PRIORITY_CHANNELS.length;
    try {
      const cat = await getCatalog();
      catalogTotal = cat.channels.length;
    } catch {
      // Keep fallback count
    }

    const exportedAt = new Date().toISOString();
    const safeSnapshot = JSON.stringify({
      app: settings.brandName,
      appUrl,
      exportedAt,
      stats,
      catalogTotal,
      settings,
      channelOrder: store.channelOrder,
      subscribers: store.subscribers,
      paymentRequests: store.paymentRequests,
      trustedDevices: store.trustedDevices,
    }).replace(/</g, '\\u003c');

    const subRows = store.subscribers
      .slice(0, 500)
      .map(
        (s) =>
          `<tr><td>${escapeXml(s.name)}</td><td>${escapeXml(s.phone)}</td><td>${escapeXml(s.planId)}</td><td>৳${Number(s.amountPaid) || 0}</td><td>${escapeXml(new Date(s.expiresAt).toLocaleDateString('en-GB'))}</td><td>${s.active && s.expiresAt > Date.now() ? 'Active' : s.active ? 'Expired' : 'Disabled'}</td></tr>`,
      )
      .join('');

    const payRows = store.paymentRequests
      .slice(0, 500)
      .map(
        (p) =>
          `<tr><td>${escapeXml(p.orderId)}</td><td>${escapeXml(p.phone)}</td><td>${escapeXml(p.senderNumber)}</td><td>${escapeXml(p.txId)}</td><td>৳${Number(p.amountBdt) || 0}</td><td>${escapeXml(p.status)}</td></tr>`,
      )
      .join('');

    const devRows = store.trustedDevices
      .slice(0, 200)
      .map(
        (d) =>
          `<tr><td>${escapeXml(d.label)}</td><td>${escapeXml(d.mac)}</td><td>${d.active ? 'Active' : 'Disabled'}</td></tr>`,
      )
      .join('');

    const html = `<!doctype html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 — Extracted HTML Backup</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;background:linear-gradient(160deg,#1B2640,#0F172A);color:#F8FAFC;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:24px;line-height:1.5}
    .wrap{max-width:1040px;margin:0 auto;space-y:20px}
    .hero{background:rgba(21,32,56,.95);border:1px solid rgba(255,255,255,.16);border-radius:20px;padding:24px;margin-bottom:20px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px}
    h1{margin:0 0 6px;font-size:24px;color:#fff}
    .muted{color:#CBD5E1;font-size:14px;margin:0}
    .btn{display:inline-block;background:linear-gradient(90deg,#F59E0B,#F97316);color:#0F172A;font-weight:800;text-decoration:none;padding:12px 20px;border-radius:12px;font-size:14px}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:20px}
    .kpi{background:rgba(15,23,42,.85);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:14px}
    .kpi small{color:#94A3B8;display:block;font-size:12px}
    .kpi strong{font-size:24px;color:#FBBF24}
    .card{background:rgba(15,23,42,.88);border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:18px;margin-bottom:18px;overflow-x:auto}
    h2{margin:0 0 12px;font-size:17px;color:#38BDF8}
    table{width:100%;border-collapse:collapse;font-size:13px}
    th,td{padding:8px 10px;border-bottom:1px solid rgba(255,255,255,.08);text-align:left;white-space:nowrap}
    th{color:#94A3B8;background:rgba(255,255,255,.04)}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <div>
        <h1>𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 — Extracted HTML</h1>
        <p class="muted">Exported: ${escapeXml(exportedAt)} • চ্যানেল: ${catalogTotal}টি • ফ্রি ট্রায়াল: ${settings.trialMinutes} মিনিট</p>
      </div>
      <a class="btn" href="${safeUrl}">লাইভ টিভি অ্যাপ চালু করুন</a>
    </div>
    <div class="grid">
      <div class="kpi"><small>মোট সাবস্ক্রাইবার</small><strong>${stats.total}</strong></div>
      <div class="kpi"><small>এক্টিভ</small><strong style="color:#34D399">${stats.active}</strong></div>
      <div class="kpi"><small>পেন্ডিং পেমেন্ট</small><strong style="color:#F472B6">${stats.pendingPayments ?? 0}</strong></div>
      <div class="kpi"><small>মোট আয়</small><strong>৳${stats.totalRevenueBdt}</strong></div>
      <div class="kpi"><small>সেভড MAC ডিভাইস</small><strong style="color:#A78BFA">${store.trustedDevices.length}</strong></div>
    </div>
    <div class="card">
      <h2>সাবস্ক্রাইবার তালিকা (${store.subscribers.length})</h2>
      <table><thead><tr><th>নাম</th><th>মোবাইল</th><th>প্যাকেজ</th><th>টাকা</th><th>মেয়াদ</th><th>স্ট্যাটাস</th></tr></thead><tbody>${subRows || '<tr><td colspan="6">কোনো সাবস্ক্রাইবার নেই</td></tr>'}</tbody></table>
    </div>
    <div class="card">
      <h2>পেমেন্ট রিকোয়েস্ট (${store.paymentRequests.length})</h2>
      <table><thead><tr><th>Order ID</th><th>গ্রাহকের নাম্বার</th><th>Sender</th><th>TrxID</th><th>টাকা</th><th>স্ট্যাটাস</th></tr></thead><tbody>${payRows || '<tr><td colspan="6">কোনো পেমেন্ট নেই</td></tr>'}</tbody></table>
    </div>
    <div class="card">
      <h2>Trusted MAC ডিভাইস (${store.trustedDevices.length})</h2>
      <table><thead><tr><th>নাম</th><th>MAC</th><th>স্ট্যাটাস</th></tr></thead><tbody>${devRows || '<tr><td colspan="3">কোনো ডিভাইস নেই</td></tr>'}</tbody></table>
    </div>
  </div>
  <script type="application/json" id="ssf-backup-data">${safeSnapshot}</script>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="SSF-SMART-LIVE-TV-Extracted.html"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(html);
  });

  // --- Admin AI Assistant (Gemini Interactions API + Function Calling) ---

  const ADMIN_AI_TOOLS = [
    {
      type: 'function' as const,
      name: 'get_dashboard_overview',
      description: 'Get live KPIs, channel count, payment gateway status, and current app settings.',
      parameters: { type: 'object', properties: { includeTopChannels: { type: 'boolean', description: 'Include top 15 channel names/IDs.' } } },
    },
    {
      type: 'function' as const,
      name: 'list_subscribers',
      description: 'Search or list subscribers filtered by status (all, active, expired, disabled).',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional name or phone filter.' },
          status: { type: 'string', description: 'all | active | expired | disabled' },
        },
      },
    },
    {
      type: 'function' as const,
      name: 'add_or_extend_subscriber',
      description: 'Activate a new subscriber or extend an existing subscriber by phone number.',
      parameters: {
        type: 'object',
        properties: {
          phone: { type: 'string', description: 'Customer mobile number (e.g. 017XXXXXXXX).' },
          name: { type: 'string', description: 'Customer name.' },
          planId: { type: 'string', description: '1m | 3m | 6m | 1y' },
          days: { type: 'number', description: 'Optional custom validity days (1-3650).' },
          amountPaid: { type: 'number', description: 'Amount paid in BDT.' },
          paymentMethod: { type: 'string', description: 'bKash or Free' },
          note: { type: 'string', description: 'Optional admin note.' },
          extendExisting: { type: 'boolean', description: 'Extend from current expiry if active.' },
        },
        required: ['phone'],
      },
    },
    {
      type: 'function' as const,
      name: 'update_subscriber',
      description: 'Enable/disable a subscriber, update name/note, or add/set days by phone or id.',
      parameters: {
        type: 'object',
        properties: {
          target: { type: 'string', description: 'Subscriber phone number or id.' },
          active: { type: 'boolean', description: 'Set active true or false.' },
          name: { type: 'string', description: 'New customer name.' },
          note: { type: 'string', description: 'New note.' },
          addDays: { type: 'number', description: 'Days to add (or negative to subtract).' },
          setDaysFromNow: { type: 'number', description: 'Set exact validity days from today.' },
        },
        required: ['target'],
      },
    },
    {
      type: 'function' as const,
      name: 'delete_subscriber',
      description: 'Permanently delete a subscriber by phone number or id.',
      parameters: {
        type: 'object',
        properties: {
          target: { type: 'string', description: 'Subscriber phone number or id.' },
        },
        required: ['target'],
      },
    },
    {
      type: 'function' as const,
      name: 'list_payments',
      description: 'List online bKash payment requests filtered by status (all, pending, approved, rejected).',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', description: 'all | pending | approved | rejected' },
        },
      },
    },
    {
      type: 'function' as const,
      name: 'review_payment',
      description: 'Approve or reject a pending payment request by orderId, txId, or id. Approving activates the customer.',
      parameters: {
        type: 'object',
        properties: {
          target: { type: 'string', description: 'Order ID, TrxID, or payment record ID.' },
          action: { type: 'string', description: 'approve or reject' },
        },
        required: ['target', 'action'],
      },
    },
    {
      type: 'function' as const,
      name: 'manage_trusted_device',
      description: 'List, add, enable, disable, or delete a manual trusted MAC address device.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'list | add | enable | disable | delete' },
          mac: { type: 'string', description: 'MAC address (e.g. AA:BB:CC:DD:EE:FF).' },
          label: { type: 'string', description: 'Device label for add.' },
        },
        required: ['action'],
      },
    },
    {
      type: 'function' as const,
      name: 'manage_channels',
      description: 'Search live TV channels, view current top custom order, move a channel to top/bottom/position, or reset channel order.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'search | list_order | move | reset_order' },
          query: { type: 'string', description: 'Channel name or ID to search/move.' },
          position: { type: 'string', description: 'top | bottom | 1-based number (e.g. 1, 2, 5).' },
        },
        required: ['action'],
      },
    },
    {
      type: 'function' as const,
      name: 'update_app_settings',
      description: 'Update live app settings & branding/theme: trialMinutes (1-60), announcementEnabled, announcementText, maintenanceMode, bkashNumber, supportWhatsapp, androidApkUrl, androidTvApkUrl, windowsExeUrl, iosAppUrl, brandName, tagline, brandLogoUrl, themePreset (midnight|ocean|royal|emerald|crimson|sunset), bgColorHex, accentColorHex, fontScale (normal|large|xlarge), defaultChannelId.',
      parameters: {
        type: 'object',
        properties: {
          trialMinutes: { type: 'number', description: 'Free trial duration in minutes (1 to 60).' },
          announcementEnabled: { type: 'boolean', description: 'Show or hide top announcement banner.' },
          announcementText: { type: 'string', description: 'Banner message shown to all users.' },
          maintenanceMode: { type: 'boolean', description: 'Turn maintenance notice banner on/off.' },
          bkashNumber: { type: 'string', description: 'Optional override bKash number shown in app.' },
          supportWhatsapp: { type: 'string', description: 'Optional override WhatsApp number.' },
          androidApkUrl: { type: 'string', description: 'Direct HTTPS download link for real Android Mobile .apk.' },
          androidTvApkUrl: { type: 'string', description: 'Direct HTTPS download link for real Android TV .apk.' },
          windowsExeUrl: { type: 'string', description: 'Direct HTTPS download link for real Windows .exe/.msix installer.' },
          iosAppUrl: { type: 'string', description: 'Direct HTTPS App Store / IPA link for iPhone.' },
          brandName: { type: 'string', description: 'Main software/app title shown everywhere.' },
          tagline: { type: 'string', description: 'Short subtitle/tagline shown in header.' },
          brandLogoUrl: { type: 'string', description: 'HTTPS logo URL or relative /pwa-192x192.png path.' },
          themePreset: { type: 'string', description: 'midnight | ocean | royal | emerald | crimson | sunset' },
          bgColorHex: { type: 'string', description: 'Optional custom background hex color (#RRGGBB).' },
          accentColorHex: { type: 'string', description: 'Optional custom accent hex color (#RRGGBB).' },
          fontScale: { type: 'string', description: 'normal | large | xlarge' },
          defaultChannelId: { type: 'string', description: 'Channel ID that auto-plays on startup.' },
        },
      },
    },
  ];

  async function executeAdminAiTool(
    toolName: string,
    rawArgs: unknown,
    actions: AdminAssistantAction[],
    refreshScopes: Set<'admin' | 'catalog' | 'settings'>,
  ): Promise<Record<string, unknown>> {
    const args = rawArgs && typeof rawArgs === 'object' ? (rawArgs as Record<string, unknown>) : {};
    const store = ensureStore();
    const now = Date.now();

    if (toolName === 'get_dashboard_overview') {
      const cat = await getCatalog();
      const stats = computeStats(store.subscribers, store.paymentRequests);
      actions.push({ tool: toolName, summary: 'ড্যাশবোর্ডের লাইভ তথ্য দেখা হয়েছে', ok: true });
      return {
        stats,
        trustedDevicesCount: store.trustedDevices.length,
        totalChannels: cat.channels.length,
        customChannelOrderCount: store.channelOrder.length,
        bkashAutoEnabled: Boolean(getBkashConfig()),
        smsAutoEnabled: isSmsAutoEnabled(),
        settings: normalizeAppSettings(store.settings),
        ...(args.includeTopChannels
          ? { topChannels: cat.channels.slice(0, 15).map((c) => ({ id: c.id, name: c.name, country: c.country })) }
          : {}),
      };
    }

    if (toolName === 'list_subscribers') {
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const status = typeof args.status === 'string' ? args.status.trim().toLowerCase() : 'all';
      const rows = store.subscribers.filter((s) => {
        if (q && !s.name.toLowerCase().includes(q) && !s.phone.includes(q)) return false;
        const expired = s.expiresAt <= now;
        if (status === 'active') return s.active && !expired;
        if (status === 'expired') return s.active && expired;
        if (status === 'disabled') return !s.active;
        return true;
      });
      actions.push({ tool: toolName, summary: `${rows.length} জন সাবস্ক্রাইবার পাওয়া গেছে`, ok: true });
      return {
        count: rows.length,
        subscribers: rows.slice(0, 30).map((s) => ({
          id: s.id,
          name: s.name,
          phone: s.phone,
          planId: s.planId,
          amountPaid: s.amountPaid,
          active: s.active,
          daysLeft: Math.max(0, Math.ceil((s.expiresAt - now) / (24 * 60 * 60 * 1000))),
          expiresAt: new Date(s.expiresAt).toLocaleDateString('en-GB'),
        })),
      };
    }

    if (toolName === 'add_or_extend_subscriber') {
      const phone = normalizePhone(typeof args.phone === 'string' ? args.phone : '');
      if (!isValidPhone(phone)) {
        actions.push({ tool: toolName, summary: 'সঠিক মোবাইল নাম্বার পাওয়া যায়নি', ok: false });
        return { error: 'Invalid phone number (8-15 digits required).' };
      }
      const planId = typeof args.planId === 'string' && PLAN_CONFIG.has(args.planId) ? args.planId : '1m';
      const planInfo = PLAN_CONFIG.get(planId)!;
      const customDays = Number(args.days);
      const days = Number.isFinite(customDays) && customDays > 0 ? Math.min(3650, Math.round(customDays)) : planInfo.days;
      const amountRaw = Number(args.amountPaid);
      const amountPaid = Number.isFinite(amountRaw) && amountRaw >= 0 ? Math.round(amountRaw) : planInfo.priceBdt;
      const name = sanitizeText(args.name, 80) || phone;
      const paymentMethod = sanitizeText(args.paymentMethod, 40) || 'bKash';
      const note = sanitizeText(args.note, 200);
      const extendExisting = args.extendExisting !== false;

      const existing = store.subscribers.find((s) => s.phone === phone);
      if (existing) {
        const base = extendExisting && existing.expiresAt > now ? existing.expiresAt : now;
        existing.name = name || existing.name;
        existing.planId = planId;
        existing.paymentMethod = paymentMethod;
        existing.amountPaid = extendExisting ? existing.amountPaid + amountPaid : amountPaid;
        if (note) existing.note = note;
        existing.active = true;
        existing.activatedAt = now;
        existing.expiresAt = base + days * 24 * 60 * 60 * 1000;
        existing.updatedAt = now;
        saveStore(store);
        refreshScopes.add('admin');
        actions.push({ tool: toolName, summary: `${phone}-এর মেয়াদ +${days} দিন বাড়ানো হয়েছে`, ok: true });
        return { ok: true, updated: true, subscriber: { phone: existing.phone, name: existing.name, expiresAt: new Date(existing.expiresAt).toLocaleDateString('en-GB') } };
      }

      const record: SubscriberRecord = {
        id: `sub_${crypto.randomBytes(6).toString('hex')}`,
        phone,
        name,
        planId,
        amountPaid,
        paymentMethod,
        txId: '',
        activatedAt: now,
        expiresAt: now + days * 24 * 60 * 60 * 1000,
        active: true,
        note,
        createdAt: now,
        updatedAt: now,
      };
      store.subscribers.unshift(record);
      saveStore(store);
      refreshScopes.add('admin');
      actions.push({ tool: toolName, summary: `নতুন গ্রাহক ${phone} (${days} দিন) চালু হয়েছে`, ok: true });
      return { ok: true, updated: false, subscriber: { phone: record.phone, name: record.name, expiresAt: new Date(record.expiresAt).toLocaleDateString('en-GB') } };
    }

    if (toolName === 'update_subscriber') {
      const rawTarget = typeof args.target === 'string' ? args.target.trim() : '';
      const normPhone = normalizePhone(rawTarget);
      const sub = store.subscribers.find((s) => s.id === rawTarget || (normPhone && s.phone === normPhone));
      if (!sub) {
        actions.push({ tool: toolName, summary: `সাবস্ক্রাইবার "${rawTarget}" পাওয়া যায়নি`, ok: false });
        return { error: 'Subscriber not found.' };
      }
      if (typeof args.active === 'boolean') sub.active = args.active;
      if (typeof args.name === 'string' && sanitizeText(args.name, 80)) sub.name = sanitizeText(args.name, 80);
      if (typeof args.note === 'string') sub.note = sanitizeText(args.note, 200);
      if (typeof args.addDays === 'number' && Number.isFinite(args.addDays)) {
        const delta = Math.max(-3650, Math.min(3650, Math.round(args.addDays)));
        const base = delta > 0 && sub.expiresAt > now ? sub.expiresAt : (delta > 0 ? now : sub.expiresAt);
        sub.expiresAt = base + delta * 24 * 60 * 60 * 1000;
        if (delta > 0 && sub.expiresAt > now) sub.active = true;
      }
      if (typeof args.setDaysFromNow === 'number' && Number.isFinite(args.setDaysFromNow)) {
        const d = Math.max(0, Math.min(3650, Math.round(args.setDaysFromNow)));
        sub.expiresAt = now + d * 24 * 60 * 60 * 1000;
        sub.active = d > 0;
      }
      sub.updatedAt = now;
      saveStore(store);
      refreshScopes.add('admin');
      actions.push({ tool: toolName, summary: `গ্রাহক ${sub.phone} আপডেট হয়েছে`, ok: true });
      return { ok: true, phone: sub.phone, active: sub.active, expiresAt: new Date(sub.expiresAt).toLocaleDateString('en-GB') };
    }

    if (toolName === 'delete_subscriber') {
      const rawTarget = typeof args.target === 'string' ? args.target.trim() : '';
      const normPhone = normalizePhone(rawTarget);
      const idx = store.subscribers.findIndex((s) => s.id === rawTarget || (normPhone && s.phone === normPhone));
      if (idx === -1) {
        actions.push({ tool: toolName, summary: `গ্রাহক "${rawTarget}" পাওয়া যায়নি`, ok: false });
        return { error: 'Subscriber not found.' };
      }
      const [removed] = store.subscribers.splice(idx, 1);
      saveStore(store);
      refreshScopes.add('admin');
      actions.push({ tool: toolName, summary: `গ্রাহক ${removed.phone} ডিলিট করা হয়েছে`, ok: true });
      return { ok: true, deleted: removed.phone };
    }

    if (toolName === 'list_payments') {
      const status = typeof args.status === 'string' ? args.status.trim().toLowerCase() : 'all';
      const rows = store.paymentRequests.filter((p) => status === 'all' || p.status === status);
      actions.push({ tool: toolName, summary: `${rows.length}টি পেমেন্ট রেকর্ড দেখা হয়েছে`, ok: true });
      return {
        count: rows.length,
        payments: rows.slice(0, 25).map((p) => ({
          id: p.id,
          orderId: p.orderId,
          phone: p.phone,
          senderNumber: p.senderNumber,
          txId: p.txId,
          amountBdt: p.amountBdt,
          days: p.days,
          status: p.status,
        })),
      };
    }

    if (toolName === 'review_payment') {
      const target = typeof args.target === 'string' ? args.target.trim().toUpperCase() : '';
      const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : '';
      const pay = store.paymentRequests.find(
        (p) => p.id.toUpperCase() === target || p.orderId.toUpperCase() === target || p.txId.toUpperCase() === target,
      );
      if (!pay) {
        actions.push({ tool: toolName, summary: `পেমেন্ট "${target}" পাওয়া যায়নি`, ok: false });
        return { error: 'Payment request not found.' };
      }
      if (pay.status !== 'pending') {
        actions.push({ tool: toolName, summary: `${pay.orderId} ইতিমধ্যেই ${pay.status}`, ok: false });
        return { error: `Payment is already ${pay.status}.` };
      }
      if (action === 'approve') {
        const sub = activateSubscriberForPayment(store, pay, 'Approved by AI Admin', false);
        saveStore(store);
        refreshScopes.add('admin');
        actions.push({ tool: toolName, summary: `পেমেন্ট ${pay.orderId} অনুমোদন ও ${sub.phone} চালু হয়েছে`, ok: true });
        return { ok: true, status: 'approved', orderId: pay.orderId, phone: sub.phone };
      }
      if (action === 'reject') {
        pay.status = 'rejected';
        pay.reviewedAt = now;
        pay.updatedAt = now;
        saveStore(store);
        refreshScopes.add('admin');
        actions.push({ tool: toolName, summary: `পেমেন্ট ${pay.orderId} বাতিল করা হয়েছে`, ok: true });
        return { ok: true, status: 'rejected', orderId: pay.orderId };
      }
      return { error: 'action must be approve or reject.' };
    }

    if (toolName === 'manage_trusted_device') {
      const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : 'list';
      if (action === 'list') {
        actions.push({ tool: toolName, summary: `${store.trustedDevices.length}টি MAC ডিভাইস দেখা হয়েছে`, ok: true });
        return { devices: store.trustedDevices };
      }
      const norm = normalizeMac(typeof args.mac === 'string' ? args.mac : '');
      if (!norm) return { error: 'Valid MAC address required (e.g. AA:BB:CC:DD:EE:FF).' };
      if (action === 'add') {
        const label = sanitizeText(args.label, 80) || 'Admin Device';
        const existing = store.trustedDevices.find((d) => d.mac === norm);
        if (existing) {
          existing.label = label;
          existing.active = true;
          existing.lastSeenAt = now;
        } else {
          store.trustedDevices.unshift({
            id: `dev_${crypto.randomBytes(6).toString('hex')}`,
            mac: norm,
            label,
            active: true,
            createdAt: now,
            lastSeenAt: now,
          });
        }
        saveStore(store);
        refreshScopes.add('admin');
        actions.push({ tool: toolName, summary: `MAC ডিভাইস ${norm} সেভ করা হয়েছে`, ok: true });
        return { ok: true, mac: norm };
      }
      const idx = store.trustedDevices.findIndex((d) => d.mac === norm);
      if (idx === -1) return { error: 'Device not found.' };
      if (action === 'delete') {
        store.trustedDevices.splice(idx, 1);
        saveStore(store);
        refreshScopes.add('admin');
        actions.push({ tool: toolName, summary: `MAC ডিভাইস ${norm} ডিলিট করা হয়েছে`, ok: true });
        return { ok: true, deleted: norm };
      }
      store.trustedDevices[idx].active = action === 'enable';
      saveStore(store);
      refreshScopes.add('admin');
      actions.push({ tool: toolName, summary: `MAC ডিভাইস ${norm} ${action === 'enable' ? 'চালু' : 'বন্ধ'} করা হয়েছে`, ok: true });
      return { ok: true, mac: norm, active: store.trustedDevices[idx].active };
    }

    if (toolName === 'manage_channels') {
      const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : 'search';
      const cat = await getCatalog();
      if (action === 'reset_order') {
        store.channelOrder = [];
        store.settings = normalizeAppSettings({ ...store.settings, defaultChannelId: '' });
        saveStore(store);
        refreshScopes.add('catalog');
        refreshScopes.add('settings');
        actions.push({ tool: toolName, summary: 'চ্যানেলের ক্রম ডিফল্টে রিসেট হয়েছে', ok: true });
        return { ok: true, reset: true };
      }
      if (action === 'list_order') {
        actions.push({ tool: toolName, summary: 'বর্তমান শীর্ষ চ্যানেল তালিকা দেখা হয়েছে', ok: true });
        return {
          customOrderCount: store.channelOrder.length,
          topChannels: cat.channels.slice(0, 20).map((c, i) => ({ pos: i + 1, id: c.id, name: c.name, country: c.country })),
        };
      }
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const matches = cat.channels.filter((c) => c.id.toLowerCase() === query || c.name.toLowerCase().includes(query));
      if (action === 'search') {
        actions.push({ tool: toolName, summary: `"${query}"-এর জন্য ${matches.length}টি চ্যানেল পাওয়া গেছে`, ok: true });
        return { matches: matches.slice(0, 20).map((c) => ({ id: c.id, name: c.name, country: c.country })) };
      }
      if (action === 'move') {
        const ch = matches[0];
        if (!ch) {
          actions.push({ tool: toolName, summary: `চ্যানেল "${query}" পাওয়া যায়নি`, ok: false });
          return { error: 'Channel not found.' };
        }
        const currentIds = cat.channels.map((c) => c.id).filter((id) => id !== ch.id);
        const posRaw = typeof args.position === 'string' ? args.position.trim().toLowerCase() : 'top';
        let targetIndex = 0;
        if (posRaw === 'bottom' || posRaw === 'end') {
          targetIndex = currentIds.length;
        } else if (posRaw !== 'top' && posRaw !== 'first') {
          const parsed = Number(posRaw);
          if (Number.isFinite(parsed)) {
            targetIndex = Math.max(0, Math.min(currentIds.length, Math.round(parsed) - 1));
          }
        }
        currentIds.splice(targetIndex, 0, ch.id);
        store.channelOrder = currentIds.slice(0, 500);
        store.settings = normalizeAppSettings({
          ...store.settings,
          defaultChannelId: store.channelOrder[0] || '',
        });
        saveStore(store);
        refreshScopes.add('catalog');
        refreshScopes.add('settings');
        actions.push({ tool: toolName, summary: `"${ch.name}"-কে ${targetIndex + 1} নম্বরে সরানো হয়েছে`, ok: true });
        return { ok: true, channel: ch.name, position: targetIndex + 1 };
      }
      return { error: 'Unknown channel action.' };
    }

    if (toolName === 'update_app_settings') {
      const current = normalizeAppSettings(store.settings);
      const next = normalizeAppSettings({
        trialMinutes: args.trialMinutes !== undefined ? Number(args.trialMinutes) : current.trialMinutes,
        announcementEnabled:
          typeof args.announcementEnabled === 'boolean' ? args.announcementEnabled : current.announcementEnabled,
        announcementText:
          typeof args.announcementText === 'string' ? args.announcementText : current.announcementText,
        maintenanceMode:
          typeof args.maintenanceMode === 'boolean' ? args.maintenanceMode : current.maintenanceMode,
        bkashNumber: typeof args.bkashNumber === 'string' ? args.bkashNumber : current.bkashNumber,
        supportWhatsapp: typeof args.supportWhatsapp === 'string' ? args.supportWhatsapp : current.supportWhatsapp,
        androidApkUrl: typeof args.androidApkUrl === 'string' ? args.androidApkUrl : current.androidApkUrl,
        androidTvApkUrl: typeof args.androidTvApkUrl === 'string' ? args.androidTvApkUrl : current.androidTvApkUrl,
        windowsExeUrl: typeof args.windowsExeUrl === 'string' ? args.windowsExeUrl : current.windowsExeUrl,
        iosAppUrl: typeof args.iosAppUrl === 'string' ? args.iosAppUrl : current.iosAppUrl,
        brandName: typeof args.brandName === 'string' ? args.brandName : current.brandName,
        tagline: typeof args.tagline === 'string' ? args.tagline : current.tagline,
        brandLogoUrl: typeof args.brandLogoUrl === 'string' ? args.brandLogoUrl : current.brandLogoUrl,
        themePreset:
          typeof args.themePreset === 'string' ? (args.themePreset as AppSettings['themePreset']) : current.themePreset,
        bgColorHex: typeof args.bgColorHex === 'string' ? args.bgColorHex : current.bgColorHex,
        accentColorHex: typeof args.accentColorHex === 'string' ? args.accentColorHex : current.accentColorHex,
        fontScale:
          typeof args.fontScale === 'string' ? (args.fontScale as AppSettings['fontScale']) : current.fontScale,
        defaultChannelId:
          typeof args.defaultChannelId === 'string' ? args.defaultChannelId : current.defaultChannelId,
      });
      store.settings = next;
      saveStore(store);
      refreshScopes.add('settings');
      actions.push({ tool: toolName, summary: 'অ্যাপ প্রোফাইল ও সেটিংস আপডেট করা হয়েছে', ok: true });
      return { ok: true, settings: next };
    }

    return { error: `Unknown tool: ${toolName}` };
  }

  app.post('/api/admin/assistant', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const client = getGeminiClient();
    if (!client) {
      res.status(503).json({
        error: 'ai_not_configured',
        message: 'Gemini API key সেট করা নেই। অনুগ্রহ করে AI Studio-এর Settings > Secrets প্যানেল চেক করুন।',
      });
      return;
    }

    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 1500) : '';
    if (!message) {
      res.status(400).json({ error: 'মেসেজ লিখুন।' });
      return;
    }

    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const safeHistory = rawHistory
      .slice(-8)
      .filter(
        (h: unknown): h is { role: 'user' | 'assistant'; text: string } =>
          Boolean(h) &&
          typeof h === 'object' &&
          ((h as { role?: string }).role === 'user' || (h as { role?: string }).role === 'assistant') &&
          typeof (h as { text?: unknown }).text === 'string' &&
          (h as { text: string }).text.trim().length > 0,
      )
      .map((h: { role: 'user' | 'assistant'; text: string }) => ({
        type: h.role === 'user' ? ('user_input' as const) : ('model_output' as const),
        content: [{ type: 'text' as const, text: h.text.slice(0, 1200) }],
      }));

    const systemInstruction =
      'You are the 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 Admin Control Assistant. Reply concisely and clearly in Bengali (unless the admin writes in English). ' +
      'You have real tools to inspect stats, manage subscribers, approve/reject bKash payments, manage trusted MAC devices, search/reorder TV channels, and update live app settings & branding/theme (trialMinutes, announcementText, announcementEnabled, maintenanceMode, bkashNumber, supportWhatsapp, androidApkUrl, androidTvApkUrl, windowsExeUrl, iosAppUrl, brandName, tagline, brandLogoUrl, themePreset, bgColorHex, accentColorHex, fontScale, defaultChannelId). ' +
      'Always execute the right tool instead of guessing data, then confirm clearly what was done. Never ask for or expose API keys, passcodes, or secrets.';

    const actions: AdminAssistantAction[] = [];
    const refreshScopes = new Set<'admin' | 'catalog' | 'settings'>();

    try {
      const conversation: Array<Record<string, unknown>> = [
        ...safeHistory,
        { type: 'user_input', content: [{ type: 'text', text: message }] },
      ];

      let finalText = '';
      for (let round = 0; round < 4; round++) {
        const interaction = await client.interactions.create({
          model: 'gemini-helium',
          system_instruction: systemInstruction,
          input: conversation as never,
          tools: ADMIN_AI_TOOLS,
          store: false,
        });

        const steps = interaction.steps ?? [];
        const functionCalls = steps.filter(
          (step): step is Extract<typeof step, { type: 'function_call' }> => step.type === 'function_call',
        );

        if (functionCalls.length === 0) {
          finalText = interaction.output_text?.trim() || 'কাজটি সম্পন্ন হয়েছে।';
          break;
        }

        conversation.push(...(steps as Array<Record<string, unknown>>));
        for (const call of functionCalls) {
          const result = await executeAdminAiTool(call.name, call.arguments, actions, refreshScopes);
          conversation.push({
            type: 'function_result',
            call_id: call.id,
            name: call.name,
            result: JSON.stringify(result),
          });
        }
        finalText = interaction.output_text?.trim() || finalText;
      }

      res.json({
        reply: finalText || 'সম্পন্ন হয়েছে।',
        actions,
        refreshScopes: Array.from(refreshScopes),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI service error';
      console.error('Admin AI assistant error:', msg);
      const isAuth = /403|PERMISSION_DENIED|API_KEY_INVALID|401/i.test(msg);
      const isQuota = /429|RESOURCE_EXHAUSTED/i.test(msg);
      res.status(isAuth ? 403 : isQuota ? 429 : 502).json({
        error: isAuth ? 'api_key_error' : isQuota ? 'rate_limited' : 'ai_failed',
        message: isAuth
          ? 'Gemini API Key-এ সমস্যা আছে। অনুগ্রহ করে Settings > Secrets প্যানেল চেক করুন।'
          : isQuota
            ? 'এই মুহূর্তে AI কোটা শেষ বা সীমিত আছে। কিছুক্ষণ পর আবার চেষ্টা করুন।'
            : `AI সার্ভার থেকে উত্তর আসেনি: ${msg.slice(0, 160)}`,
      });
    }
  });

  // --- Channel Catalog & Protected Streaming Routes ---

  app.get('/api/catalog', async (req: Request, res: Response) => {
    try {
      const catalog = await getCatalog();
      const token = extractBearerToken(req);
      const authPayload = token ? verifyToken(token, 'session') : null;
      const streamsAuthorized = Boolean(authPayload);

      const country = String(req.query.country ?? 'ALL').toUpperCase();
      const category = String(req.query.category ?? 'ALL').toLowerCase();
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(120, Math.max(12, Number(req.query.limit) || 48));

      let filtered = catalog.channels;

      if (country && country !== 'ALL') {
        filtered = filtered.filter((ch) => ch.country === country);
      }

      if (category && category !== 'all') {
        filtered = filtered.filter((ch) => ch.categories.includes(category));
      }

      if (q) {
        filtered = filtered.filter(
          (ch) =>
            ch.name.toLowerCase().includes(q) ||
            ch.countryName.toLowerCase().includes(q) ||
            ch.categories.some((c) => c.toLowerCase().includes(q)),
        );
      }

      const store = ensureStore();
      const savedOrder = store.channelOrder;
      if (savedOrder.length > 0) {
        const orderIndex = new Map<string, number>();
        savedOrder.forEach((id, idx) => orderIndex.set(id, idx));
        filtered = [...filtered].sort((a, b) => {
          const aIdx = orderIndex.get(a.id);
          const bIdx = orderIndex.get(b.id);
          if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
          if (aIdx !== undefined) return -1;
          if (bIdx !== undefined) return 1;
          return 0;
        });
      }

      const total = filtered.length;
      const start = (page - 1) * limit;
      const pageItems = filtered.slice(start, start + limit).map((ch) =>
        streamsAuthorized ? ch : { ...ch, streams: [] },
      );

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        channels: pageItems,
        total,
        page,
        limit,
        hasMore: start + pageItems.length < total,
        countries: catalog.countries,
        categories: catalog.categories,
        totalCatalogChannels: catalog.channels.length,
        featuredChannelId:
          savedOrder[0] ||
          store.settings.defaultChannelId ||
          catalog.channels[0]?.id ||
          VERIFIED_PRIORITY_CHANNELS[0]?.id ||
          '',
        streamsAuthorized,
        channelOrder: savedOrder,
      });
    } catch (err) {
      console.error('Catalog error:', err);
      res.status(500).json({ error: 'Failed to load channel catalog' });
    }
  });

  app.get('/api/channel/:id', requireAuthorizedViewer, async (req: AuthedRequest, res: Response) => {
    try {
      const catalog = await getCatalog();
      const id = String(req.params.id ?? '');
      const channel = catalog.channelMap.get(id);
      if (!channel) {
        res.status(404).json({ error: 'Channel not found' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json(channel);
    } catch (err) {
      console.error('Channel lookup error:', err);
      res.status(500).json({ error: 'Failed to look up channel' });
    }
  });

  app.get('/api/stream-proxy', requireAuthorizedViewer, async (req: AuthedRequest, res: Response) => {
    const rawUrl = String(req.query.url ?? '');
    const ua = req.query.ua ? String(req.query.ua) : null;
    const ref = req.query.ref ? String(req.query.ref) : null;
    const incomingTicket = typeof req.query.st === 'string' ? req.query.st : null;

    if (!rawUrl) {
      res.status(400).send('Missing url');
      return;
    }

    const upstreamAbort = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let nodeStream: ReturnType<typeof Readable.fromWeb> | null = null;
    let cleanedUp = false;

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (nodeStream && !nodeStream.destroyed) {
        nodeStream.destroy();
      }
      res.off('close', onClientClose);
    };

    const onClientClose = () => {
      if (!res.writableEnded) {
        upstreamAbort.abort();
      }
      cleanup();
    };
    res.on('close', onClientClose);

    try {
      const validated = await validateExternalStreamUrl(rawUrl);
      const sanitizedUa = ua
        ? ua
            .replace(/^#EXTVLCOPT:http-user-agent=/i, '')
            .replace(/[\r\n]+/g, ' ')
            .trim()
        : '';
      const headers: Record<string, string> = {
        'User-Agent':
          sanitizedUa ||
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/147.0.0.0 Safari/537.36',
        Accept: '*/*',
      };
      if (ref) {
        const sanitizedRef = ref.replace(/[\r\n]+/g, '').trim();
        if (sanitizedRef) {
          headers.Referer = sanitizedRef;
        }
      }
      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && rangeHeader.trim()) {
        headers.Range = rangeHeader.trim();
      }

      const lowerRawUrl = validated.pathname.toLowerCase();
      const likelyPlaylist =
        lowerRawUrl.endsWith('.m3u8') || lowerRawUrl.endsWith('.m3u') || lowerRawUrl.includes('.m3u8');
      const timeoutMs = likelyPlaylist ? 10000 : 15000;

      const fetchWithRetry = async (target: string): Promise<globalThis.Response> => {
        const maxAttempts = 2;
        let lastErr: unknown = null;
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          if (upstreamAbort.signal.aborted) {
            throw new Error('Client aborted');
          }
          timeoutId = setTimeout(() => {
            upstreamAbort.abort();
          }, timeoutMs);
          try {
            const resp = await fetch(target, {
              headers,
              redirect: 'follow',
              signal: upstreamAbort.signal,
            });
            if (timeoutId) {
              clearTimeout(timeoutId);
              timeoutId = null;
            }
            if (!resp.ok && (resp.status === 502 || resp.status === 503 || resp.status === 504) && attempt < maxAttempts) {
              console.warn(`[stream-proxy] transient HTTP ${resp.status} for ${validated.hostname}, retrying`);
              await new Promise((r) => setTimeout(r, 350));
              continue;
            }
            return resp;
          } catch (err) {
            if (timeoutId) {
              clearTimeout(timeoutId);
              timeoutId = null;
            }
            lastErr = err;
            if (upstreamAbort.signal.aborted || attempt >= maxAttempts) {
              throw err;
            }
            await new Promise((r) => setTimeout(r, 350));
          }
        }
        throw lastErr ?? new Error('Proxy fetch failed');
      };

      const upstream = await fetchWithRetry(validated.toString());

      if (!upstream.ok) {
        console.warn(`[stream-proxy] upstream HTTP ${upstream.status} ${validated.hostname}${validated.pathname}`);
        cleanup();
        res.status(upstream.status).send(`Upstream error: ${upstream.status}`);
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const finalUrl = upstream.url || validated.toString();
      const lowerFinalUrl = finalUrl.toLowerCase();
      const lowerContentType = contentType.toLowerCase();
      const isPlaylist =
        lowerFinalUrl.includes('.m3u8') ||
        lowerContentType.includes('mpegurl') ||
        lowerContentType.includes('m3u');

      // Mint a short-lived stream ticket for rewritten manifest child URLs
      const childTicket =
        incomingTicket ||
        (req.auth
          ? signToken({
              kind: 'stream',
              role: req.auth.role,
              subId: req.auth.subId,
              phone: req.auth.phone,
              deviceId: req.auth.deviceId,
              deviceMac: req.auth.deviceMac,
              iat: Date.now(),
              exp: Math.min(req.auth.exp, Date.now() + 2 * 60 * 60 * 1000),
            })
          : null);

      if (isPlaylist) {
        res.setHeader('Cache-Control', 'no-store');
        const text = await upstream.text();
        cleanup();
        if (text.trimStart().startsWith('#EXTM3U')) {
          const rewritten = rewriteM3u8Manifest(text, finalUrl, ua, ref, childTicket);
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.send(rewritten);
          return;
        }
        res.setHeader('Content-Type', contentType);
        res.send(text);
        return;
      }

      // Briefly cache immutable live segments to avoid wasted re-downloads on flaky mobile networks
      const isMediaSegment =
        /\.(ts|m4s|aac|mp4|m4a|cmfv|cmfa)(\?|$)/i.test(lowerFinalUrl) ||
        lowerContentType.startsWith('video/') ||
        lowerContentType.startsWith('audio/');
      res.setHeader('Cache-Control', isMediaSegment ? 'public, max-age=10' : 'no-store');

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      // Do not forward Content-Length when Node fetch auto-decompresses Content-Encoding
      const contentEncoding = upstream.headers.get('content-encoding');
      const contentLength = upstream.headers.get('content-length');
      if (contentLength && !contentEncoding) {
        res.setHeader('Content-Length', contentLength);
      }
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) {
        res.setHeader('Content-Range', contentRange);
      }
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges) {
        res.setHeader('Accept-Ranges', acceptRanges);
      }

      if (upstream.body) {
        res.flushHeaders();
        nodeStream = Readable.fromWeb(upstream.body as never);
        nodeStream.on('error', (streamErr) => {
          console.warn(`[stream-proxy] stream pipe error ${validated.hostname}:`, streamErr?.message || streamErr);
          if (!res.headersSent) res.status(502).end();
          else if (!res.writableEnded) res.end();
          cleanup();
        });
        nodeStream.on('end', cleanup);
        nodeStream.on('close', cleanup);
        nodeStream.pipe(res);
      } else {
        cleanup();
        res.end();
      }
    } catch (err) {
      cleanup();
      if (res.writableEnded || res.destroyed) return;
      const isAbort = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
      if (isAbort && upstreamAbort.signal.aborted && !req.destroyed) {
        console.warn(`[stream-proxy] upstream timeout ${rawUrl}`);
        res.status(504).send('Upstream timeout');
        return;
      }
      const message = err instanceof Error ? err.message : 'Proxy failed';
      console.warn(`[stream-proxy] proxy error ${rawUrl}: ${message}`);
      if (!res.headersSent) {
        res.status(502).send(message);
      }
    }
  });

  // --- Direct App Launcher Downloads (Windows, macOS, Universal HTML) ---

  const resolvePublicAppUrl = (req: Request): string => {
    const envUrl = process.env.APP_URL?.trim();
    if (envUrl) {
      try {
        const parsed = new URL(envUrl);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return parsed.origin;
        }
      } catch {
        // Fallback to validated request host
      }
    }
    const rawHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : `localhost:${PORT}`;
    const rawProto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const safeProto = rawProto === 'http' ? 'http' : 'https';
    return `${safeProto}://${safeHost}`;
  };

  const escapeXml = (str: string): string =>
    str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  app.get('/api/download/windows-shortcut', (req: Request, res: Response) => {
    const appUrl = `${resolvePublicAppUrl(req)}/`;
    const body = `[InternetShortcut]\r\nURL=${appUrl}\r\nIconIndex=0\r\nIconFile=${appUrl}favicon-32x32.png\r\n`;
    res.setHeader('Content-Type', 'application/internet-shortcut; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="SSF-SMART-LIVE-TV.url"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(body);
  });

  app.get('/api/download/mac-shortcut', (req: Request, res: Response) => {
    const appUrl = `${resolvePublicAppUrl(req)}/`;
    const plist =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n` +
      `<plist version="1.0">\n<dict>\n  <key>URL</key>\n  <string>${escapeXml(appUrl)}</string>\n</dict>\n</plist>\n`;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="SSF-SMART-LIVE-TV.webloc"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(plist);
  });

  app.get('/api/download/launcher', (req: Request, res: Response) => {
    const appUrl = `${resolvePublicAppUrl(req)}/`;
    const safeHtmlUrl = escapeXml(appUrl);
    const rawDevice = typeof req.query.device === 'string' ? req.query.device.trim().toLowerCase() : '';

    const LAUNCHER_VARIANTS: Record<
      string,
      {
        filename: string;
        badge: string;
        heading: string;
        subtitle: string;
        accent: string;
        accentDark: string;
        glow: string;
        guide: string;
      }
    > = {
      android: {
        filename: 'SSF-SMART-LIVE-TV-Android-Mobile.html',
        badge: 'Android মোবাইল',
        heading: '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 — Android',
        subtitle: 'আপনার Android মোবাইলের Chrome ব্রাউজারে সরাসরি লাইভ টিভি চালু হচ্ছে...',
        accent: '#10B981',
        accentDark: '#059669',
        glow: 'rgba(16,185,129,0.28)',
        guide: 'Chrome-এর ডান কোণার (⋮) মেনু থেকে "Install app" বা "Add to Home screen" চাপলে ফোনে অ্যাপ আইকন বসে যাবে।',
      },
      tv: {
        filename: 'SSF-SMART-LIVE-TV-Android-TV.html',
        badge: 'Android টিভি / Smart TV',
        heading: '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 — Android TV',
        subtitle: 'আপনার Android TV বা Smart TV ব্রাউজারে সরাসরি লাইভ টিভি চালু হচ্ছে...',
        accent: '#8B5CF6',
        accentDark: '#6D28D9',
        glow: 'rgba(139,92,246,0.3)',
        guide: 'পেনড্রাইভ থেকে টিভির Chrome বা TV Bro ব্রাউজারে এই ফাইলটি খুলুন এবং "Add to Home Screen" বা "Bookmark" করে রাখুন।',
      },
      pc: {
        filename: 'SSF-SMART-LIVE-TV-Laptop-PC.html',
        badge: 'ল্যাপটপ / পিসি',
        heading: '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 — PC / Laptop',
        subtitle: 'আপনার কম্পিউটার বা ল্যাপটপের ব্রাউজারে সরাসরি লাইভ টিভি চালু হচ্ছে...',
        accent: '#0EA5E9',
        accentDark: '#2563EB',
        glow: 'rgba(14,165,233,0.3)',
        guide: 'ডেস্কটপ বা পেনড্রাইভ থেকে ডাবল ক্লিক করলেই চালু হবে। Chrome বা Edge-এর Address Bar-এর Install আইকন দিয়ে ডেস্কটপ অ্যাপ হিসেবে সেভ করুন।',
      },
      ios: {
        filename: 'SSF-SMART-LIVE-TV-iPhone.html',
        badge: 'iPhone / iPad',
        heading: '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 — iPhone',
        subtitle: 'আপনার iPhone বা iPad-এর Safari ব্রাউজারে সরাসরি লাইভ টিভি চালু হচ্ছে...',
        accent: '#F43F5E',
        accentDark: '#DB2777',
        glow: 'rgba(244,63,94,0.28)',
        guide: 'Safari ব্রাউজারের নিচের Share বাটনে ট্যাপ করে "Add to Home Screen" চাপলেই ফুলস্ক্রিন অ্যাপ হিসেবে সেভ হয়ে যাবে।',
      },
    };

    const variant = LAUNCHER_VARIANTS[rawDevice] ?? {
      filename: 'SSF-SMART-LIVE-TV.html',
      badge: 'ইউনিভার্সাল লঞ্চার',
      heading: '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥',
      subtitle: 'যেকোনো ডিভাইসে সরাসরি লাইভ টিভি অ্যাপ চালু হচ্ছে...',
      accent: '#F59E0B',
      accentDark: '#D97706',
      glow: 'rgba(245,158,11,0.28)',
      guide: 'মোবাইল, টিভি বা পিসিতে ফাইলটি ক্লিক করলেই সরাসরি লাইভ টিভি চালু হবে। পেনড্রাইভে কপি করে যেকোনো ডিভাইসে ব্যবহার করতে পারবেন।',
    };

    const html = `<!doctype html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="refresh" content="2;url=${safeHtmlUrl}" />
  <title>${escapeXml(variant.heading)}</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at top,${variant.glow},transparent 55%),linear-gradient(160deg,#1B2640 0%,#101829 60%,#0B111E 100%);color:#F8FAFC;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:20px}
    .card{max-width:460px;width:100%;background:rgba(21,32,56,0.94);border:1px solid rgba(255,255,255,0.18);border-radius:22px;padding:30px 24px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,0.45)}
    .bar{height:5px;border-radius:999px;background:linear-gradient(90deg,${variant.accent},${variant.accentDark});margin:-10px auto 22px;width:88px}
    .badge{display:inline-block;padding:6px 14px;border-radius:999px;background:${variant.accent};color:#0B111E;font-size:13px;font-weight:800;margin-bottom:14px}
    h1{margin:0 0 10px;font-size:23px;line-height:1.3;color:#FFFFFF}
    p{margin:0 0 22px;font-size:15px;color:#E2E8F0;line-height:1.6}
    .btn{display:inline-block;width:100%;background:linear-gradient(90deg,${variant.accent},${variant.accentDark});color:#FFFFFF;text-decoration:none;font-weight:800;padding:14px 22px;border-radius:14px;font-size:16px;box-shadow:0 10px 24px ${variant.glow}}
    .guide{margin-top:20px;padding:14px 16px;border-radius:14px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);font-size:14px;color:#CBD5E1;line-height:1.6;text-align:left}
  </style>
</head>
<body>
  <div class="card">
    <div class="bar"></div>
    <span class="badge">${escapeXml(variant.badge)}</span>
    <h1>${escapeXml(variant.heading)}</h1>
    <p>${escapeXml(variant.subtitle)}</p>
    <a class="btn" href="${safeHtmlUrl}">এখনই লাইভ টিভি চালু করুন</a>
    <div class="guide">${escapeXml(variant.guide)}</div>
  </div>
</body>
</html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${variant.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(html);
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  ensureStore();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 server listening on http://0.0.0.0:${PORT}`);
  });
}

void createApp();
