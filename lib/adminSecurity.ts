import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

// Load Firebase projectId from firebase-applet-config.json with static fallback for bundled runtimes
function getFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId) return parsed.projectId;
  } catch {
    // Fallback when serverless file tracing omits root JSON
  }
  return process.env.FIREBASE_PROJECT_ID || 'youthful-xerocopy-wkpm1';
}

const FIREBASE_PROJECT_ID = getFirebaseProjectId();

// Strictly authorized Admin Google/Email accounts
export const ADMIN_EMAILS = ['mkedit654@gmail.com', 'admin@mashallahbroker.com'];

// Ephemeral fallback signing key when ADMIN_SESSION_SECRET env var is unset
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32);

function getSessionSecret(): Buffer {
  const envSecret = process.env.ADMIN_SESSION_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return crypto.createHash('sha256').update(envSecret.trim()).digest();
  }
  return EPHEMERAL_SESSION_SECRET;
}

// Ephemeral bootstrap TOTP secret (used ONLY in non-production preview when ADMIN_2FA_SECRET is unset)
let ephemeralBootstrapTotpSecret: string | null = null;

// In-memory rate limit & replay protection maps
const failed2faAttempts = new Map<string, { count: number; resetAt: number }>();
const lastAcceptedTotpStep = new Map<string, number>();

// Cached Google SecureToken JWKS keys
let cachedJwks: { keys: Array<{ kid: string; [key: string]: unknown }>; expiresAt: number } | null = null;

export function normalizeIp(rawIp: string | undefined | null): string {
  if (!rawIp) return '';
  let ip = rawIp.trim().replace(/^["']|["']$/g, '');
  // Handle bracketed IPv6 with optional port (e.g. [2001:db8::1]:12345)
  const bracketMatch = ip.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketMatch) {
    ip = bracketMatch[1];
  }
  if (ip.toLowerCase().startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  // Handle IPv4 with port (e.g. 1.2.3.4:12345)
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.split(':')[0];
  }
  if (ip === '::1' || ip === '0:0:0:0:0:0:0:1') {
    return '127.0.0.1';
  }
  return ip.includes(':') ? ip.toLowerCase() : ip;
}

export function extractClientIp(req: IncomingMessage): string {
  const headers = req.headers;
  const vercelFwd = headers['x-vercel-forwarded-for'];
  const realIp = headers['x-real-ip'];
  const fwdFor = headers['x-forwarded-for'];

  const pickFirst = (val: string | string[] | undefined): string => {
    if (!val) return '';
    const str = Array.isArray(val) ? val[0] : val;
    return str.split(',')[0]?.trim() || '';
  };

  const candidate =
    pickFirst(vercelFwd) ||
    pickFirst(realIp) ||
    pickFirst(fwdFor) ||
    req.socket?.remoteAddress ||
    '';

  return normalizeIp(candidate);
}

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    num = (num << 8) | octet;
  }
  return num >>> 0;
}

function ipv6ToBigInt(ip: string): bigint | null {
  let clean = ip.toLowerCase();
  const zoneIdx = clean.indexOf('%');
  if (zoneIdx !== -1) clean = clean.slice(0, zoneIdx);
  if (!clean.includes(':')) return null;

  const halves = clean.split('::');
  if (halves.length > 2) return null;

  const parseGroups = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes('.') && i === tokens.length - 1) {
        const v4 = ipv4ToUint32(tok);
        if (v4 === null) return null;
        out.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else if (/^[0-9a-f]{1,4}$/.test(tok)) {
        out.push(parseInt(tok, 16));
      } else {
        return null;
      }
    }
    return out;
  };

  const left = parseGroups(halves[0]);
  if (!left) return null;

  let groups: number[];
  if (halves.length === 2) {
    const right = parseGroups(halves[1]);
    if (!right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill(0), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }

  let res = 0n;
  for (const g of groups) {
    res = (res << 16n) | BigInt(g);
  }
  return res;
}

function matchIpRule(clientIp: string, rule: string): boolean {
  const cleanRule = normalizeIp(rule);
  if (!cleanRule || !clientIp) return false;

  if (cleanRule.includes('/')) {
    const [networkIp, prefixStr] = cleanRule.split('/');
    const prefix = Number(prefixStr);
    const normNet = normalizeIp(networkIp);

    // IPv4 CIDR
    const clientNum = ipv4ToUint32(clientIp);
    const netNum = ipv4ToUint32(normNet);
    if (clientNum !== null && netNum !== null) {
      if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
      const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
      return (clientNum & mask) === (netNum & mask);
    }

    // IPv6 CIDR
    const clientV6 = ipv6ToBigInt(clientIp);
    const netV6 = ipv6ToBigInt(normNet);
    if (clientV6 !== null && netV6 !== null) {
      if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
      if (prefix === 0) return true;
      const shift = BigInt(128 - prefix);
      return (clientV6 >> shift) === (netV6 >> shift);
    }

    return false;
  }

  if (clientIp === cleanRule) return true;

  // Canonical IPv6 equality
  const clientV6 = ipv6ToBigInt(clientIp);
  const ruleV6 = ipv6ToBigInt(cleanRule);
  if (clientV6 !== null && ruleV6 !== null) {
    return clientV6 === ruleV6;
  }

  return false;
}

export interface IpAccessResult {
  allowed: boolean;
  clientIp: string;
  ipConfigured: boolean;
  isProductionMode: boolean;
}

export function checkIpAccess(req: IncomingMessage): IpAccessResult {
  const clientIp = extractClientIp(req);
  const rawAllowed = (process.env.ADMIN_ALLOWED_IPS || '').trim().replace(/^["']|["']$/g, '');
  const isProductionMode = process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';

  if (rawAllowed.length > 0) {
    const rules = rawAllowed
      .split(/[\s,;]+/)
      .map((s) => s.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
    const allowed = rules.some((rule) => matchIpRule(clientIp, rule));
    return {
      allowed,
      clientIp,
      ipConfigured: true,
      isProductionMode,
    };
  }

  // Fail closed in production when ADMIN_ALLOWED_IPS is not yet configured
  if (isProductionMode) {
    return {
      allowed: false,
      clientIp,
      ipConfigured: false,
      isProductionMode: true,
    };
  }

  // In local/AI Studio dev preview before ADMIN_ALLOWED_IPS is configured,
  // allow access to reach the authenticated login + 2FA gate so the owner can inspect their IP.
  return {
    allowed: true,
    clientIp,
    ipConfigured: false,
    isProductionMode: false,
  };
}

// ============================================================================
// RFC 4648 Base32 & RFC 6238 TOTP Implementation (Zero external dependencies)
// ============================================================================
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(byteLength = 20): string {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(base32Secret: string, stepOffset = 0, nowMs = Date.now()): string {
  const key = decodeBase32(base32Secret);
  if (key.length === 0) {
    throw new Error('Invalid TOTP secret');
  }
  const counter = Math.floor(nowMs / 1000 / 30) + stepOffset;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(base32Secret: string, code: string, uidKey: string, nowMs = Date.now()): boolean {
  const cleanCode = code.trim();
  if (!/^\d{6}$/.test(cleanCode)) return false;

  const currentStep = Math.floor(nowMs / 1000 / 30);
  const lastStep = lastAcceptedTotpStep.get(uidKey);

  for (const offset of [-1, 0, 1]) {
    const candidateStep = currentStep + offset;
    if (lastStep !== undefined && candidateStep <= lastStep) {
      continue; // Replay prevention
    }
    const expected = generateTotpCode(base32Secret, offset, nowMs);
    const a = Buffer.from(cleanCode, 'utf-8');
    const b = Buffer.from(expected, 'utf-8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      lastAcceptedTotpStep.set(uidKey, candidateStep);
      return true;
    }
  }
  return false;
}

export function getActiveTotpSecret(): { secret: string | null; configuredViaEnv: boolean } {
  const envSecret = (process.env.ADMIN_2FA_SECRET || '').trim().toUpperCase().replace(/\s+/g, '');
  if (envSecret.length >= 16) {
    return { secret: envSecret, configuredViaEnv: true };
  }
  const isProd = process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
  if (isProd) {
    return { secret: null, configuredViaEnv: false };
  }
  if (!ephemeralBootstrapTotpSecret) {
    ephemeralBootstrapTotpSecret = generateBase32Secret(20);
  }
  return { secret: ephemeralBootstrapTotpSecret, configuredViaEnv: false };
}

// ============================================================================
// Firebase ID Token Signature Verification (Zero IAM / Zero heavy SDK)
// ============================================================================
export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

function base64UrlToBuffer(str: string): Buffer {
  const padLen = (4 - (str.length % 4)) % 4;
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(b64, 'base64');
}

async function fetchGoogleJwks(): Promise<Array<{ kid: string; [key: string]: unknown }>> {
  const now = Date.now();
  if (cachedJwks && cachedJwks.expiresAt > now) {
    return cachedJwks.keys;
  }
  const res = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Failed to fetch Firebase verification keys');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 300_000;
  const data = (await res.json()) as { keys?: Array<{ kid: string; [key: string]: unknown }> };
  if (!Array.isArray(data.keys) || data.keys.length === 0) {
    throw new Error('Invalid Google JWKS payload');
  }
  cachedJwks = { keys: data.keys, expiresAt: now + maxAgeMs };
  return data.keys;
}

export async function verifyFirebaseAdminToken(idToken: string): Promise<VerifiedFirebaseUser> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase projectId missing on server');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid token algorithm or key id');
  }

  const keys = await fetchGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Signing key not found');
  }

  const publicKey = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' });
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = base64UrlToBuffer(sigB64);

  if (!verifier.verify(publicKey, signature)) {
    throw new Error('Invalid Firebase ID token signature');
  }

  const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Invalid token audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Invalid token issuer');
  }
  if (!payload.sub || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issued-at time');
  }

  const email = (payload.email || '').toLowerCase();
  if (!email || !ADMIN_EMAILS.includes(email)) {
    throw new Error('Account is not authorized as administrator');
  }
  if (payload.email_verified !== true) {
    throw new Error('Admin email must be verified before access');
  }

  return {
    uid: payload.sub,
    email,
    emailVerified: true,
  };
}

// ============================================================================
// Stateless HMAC-SHA256 Admin 2FA Session Tokens (Held in React Memory Only)
// ============================================================================
interface TwoFaSessionPayload {
  uid: string;
  email: string;
  ip: string;
  iat: number;
  exp: number;
}

export function issueTwoFaToken(uid: string, email: string, ip: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: TwoFaSessionPayload = {
    uid,
    email,
    ip,
    iat: now,
    exp: now + 60 * 60 * 4, // 4 hours
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyTwoFaToken(
  token: string | undefined,
  expectedUid: string,
  expectedIp: string
): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(sigB64, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const payload = JSON.parse(
      base64UrlToBuffer(payloadB64).toString('utf-8')
    ) as TwoFaSessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (
      payload.uid !== expectedUid ||
      payload.ip !== expectedIp ||
      typeof payload.exp !== 'number' ||
      payload.exp <= now
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ============================================================================
// Unified HTTP Handler for both Express (`server.ts`) and Vercel (`/api/admin/*`)
// ============================================================================
function sendJson(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage & { body?: unknown }): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > 16 * 1024) {
        reject(new Error('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')) as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function getBearerToken(req: IncomingMessage): string {
  const authHeader = req.headers['authorization'];
  const headerStr = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!headerStr || !headerStr.startsWith('Bearer ')) return '';
  return headerStr.slice(7).trim();
}

export async function handleAdminApiRequest(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
  actionPath: string
): Promise<void> {
  // Block non-GET/POST methods cleanly
  const method = (req.method || 'GET').toUpperCase();

  // Layer 1: Server-Side IP Allowlist Check on EVERY admin API endpoint
  const ipResult = checkIpAccess(req);
  if (!ipResult.allowed) {
    sendJson(res, 403, {
      allowed: false,
      detectedIp: ipResult.clientIp || 'unknown',
      ipConfigured: ipResult.ipConfigured,
      error: ipResult.ipConfigured
        ? '403 Forbidden: Your current public IP is not in ADMIN_ALLOWED_IPS.'
        : '403 Forbidden: ADMIN_ALLOWED_IPS is not configured on the server yet.',
    });
    return;
  }

  // 1. IP Gate Probe (Safe pre-auth check — never reveals allowlist rules)
  if (actionPath === 'gate' && method === 'GET') {
    sendJson(res, 200, {
      allowed: true,
      ipConfigured: ipResult.ipConfigured,
    });
    return;
  }

  // All subsequent routes require a valid, verified Firebase Admin ID Token
  const idToken = getBearerToken(req);
  if (!idToken) {
    sendJson(res, 401, { error: 'Authentication token required.' });
    return;
  }

  let adminUser: VerifiedFirebaseUser;
  try {
    adminUser = await verifyFirebaseAdminToken(idToken);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    sendJson(res, 403, { error: msg });
    return;
  }

  // 2. Get current 2FA status & caller IP (only visible after Firebase Admin auth)
  if (actionPath === '2fa/status' && method === 'GET') {
    const totp = getActiveTotpSecret();
    const twoFaHeader = req.headers['x-admin-2fa'];
    const twoFaToken = Array.isArray(twoFaHeader) ? twoFaHeader[0] : twoFaHeader;
    const verified = verifyTwoFaToken(twoFaToken, adminUser.uid, ipResult.clientIp);

    sendJson(res, 200, {
      email: adminUser.email,
      clientIp: ipResult.clientIp,
      ipConfigured: ipResult.ipConfigured,
      twoFaConfigured: !!totp.secret,
      configuredViaEnv: totp.configuredViaEnv,
      verified,
    });
    return;
  }

  // 3. Get 2FA QR setup info (ONLY when ADMIN_2FA_SECRET is NOT already set in env vars,
  //    OR in non-production setup mode — once configured via env, the secret is never exposed!)
  if (actionPath === '2fa/setup' && method === 'GET') {
    const totp = getActiveTotpSecret();
    if (totp.configuredViaEnv) {
      sendJson(res, 200, {
        configuredViaEnv: true,
        alreadyLocked: true,
      });
      return;
    }

    // Generate a display secret if none active in memory (for Vercel env var onboarding too)
    const setupSecret = totp.secret || generateBase32Secret(20);
    const label = encodeURIComponent(`Mashallah Rice Broker:${adminUser.email}`);
    const issuer = encodeURIComponent('Mashallah Rice Broker');
    const otpauthUri = `otpauth://totp/${label}?secret=${setupSecret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;

    sendJson(res, 200, {
      configuredViaEnv: false,
      alreadyLocked: false,
      secret: setupSecret,
      otpauthUri,
      clientIp: ipResult.clientIp,
      ipConfigured: ipResult.ipConfigured,
    });
    return;
  }

  // 4. Verify 6-digit TOTP 2FA code and issue bound 2FA Session Token
  if (actionPath === '2fa/verify' && method === 'POST') {
    const totp = getActiveTotpSecret();
    if (!totp.secret) {
      sendJson(res, 400, {
        error: 'ADMIN_2FA_SECRET is not configured on the server yet.',
        requiresEnvConfig: true,
      });
      return;
    }

    const rateKey = `${ipResult.clientIp}:${adminUser.uid}`;
    const now = Date.now();
    const record = failed2faAttempts.get(rateKey);
    if (record && record.resetAt > now && record.count >= 5) {
      const waitSec = Math.ceil((record.resetAt - now) / 1000);
      sendJson(res, 429, {
        error: `Too many invalid 2FA attempts. Please wait ${waitSec} seconds.`,
      });
      return;
    }

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { error: 'Invalid request payload.' });
      return;
    }

    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!/^\d{6}$/.test(code)) {
      sendJson(res, 400, { error: 'Please enter a valid 6-digit verification code.' });
      return;
    }

    const isValid = verifyTotpCode(totp.secret, code, adminUser.uid, now);
    if (!isValid) {
      const currentCount = record && record.resetAt > now ? record.count + 1 : 1;
      failed2faAttempts.set(rateKey, {
        count: currentCount,
        resetAt: record && record.resetAt > now ? record.resetAt : now + 5 * 60 * 1000,
      });
      sendJson(res, 401, { error: 'Invalid or expired 2FA code. Please try again.' });
      return;
    }

    failed2faAttempts.delete(rateKey);
    const twoFaToken = issueTwoFaToken(adminUser.uid, adminUser.email, ipResult.clientIp);
    sendJson(res, 200, {
      verified: true,
      twoFaToken,
      clientIp: ipResult.clientIp,
      ipConfigured: ipResult.ipConfigured,
      configuredViaEnv: totp.configuredViaEnv,
    });
    return;
  }

  // 5. Verify active 2FA session token
  if (actionPath === '2fa/session' && method === 'GET') {
    const twoFaHeader = req.headers['x-admin-2fa'];
    const twoFaToken = Array.isArray(twoFaHeader) ? twoFaHeader[0] : twoFaHeader;
    const valid = verifyTwoFaToken(twoFaToken, adminUser.uid, ipResult.clientIp);
    if (!valid) {
      sendJson(res, 401, { verified: false, error: '2FA verification required.' });
      return;
    }
    sendJson(res, 200, {
      verified: true,
      email: adminUser.email,
      clientIp: ipResult.clientIp,
      ipConfigured: ipResult.ipConfigured,
    });
    return;
  }

  sendJson(res, 404, { error: 'Unknown admin security endpoint.' });
}
