import crypto from 'node:crypto';
import pool from '../config/db.js';
import AppError from '../utils/AppError.js';

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const runtimeFallbackSecret = crypto.randomBytes(32).toString('hex');
let warnedMissingSecret = false;
let cachedCerts = { keys: [], expiresAt: 0 };

function getJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (!warnedMissingSecret) {
    console.warn(
      'JWT_SECRET is not set; using an ephemeral per-process secret.',
    );
    warnedMissingSecret = true;
  }
  return runtimeFallbackSecret;
}

function formatUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatar_url || null,
  };
}

async function getGoogleCerts(forceRefresh = false) {
  if (!forceRefresh && cachedCerts.keys.length && Date.now() < cachedCerts.expiresAt) {
    return cachedCerts.keys;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Google JWKS: HTTP ${res.status}`);
  }
  const data = await res.json();
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;

  cachedCerts = {
    keys: Array.isArray(data.keys) ? data.keys : [],
    expiresAt: Date.now() + ttlMs,
  };
  return cachedCerts.keys;
}

async function verifyGoogleIdToken(idToken, expectedClientId) {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Google token algorithm');
  }

  let keys = await getGoogleCerts(false);
  let jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) {
    keys = await getGoogleCerts(true);
    jwk = keys.find(k => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('Matching Google signing key not found');
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const isValid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    publicKey,
    Buffer.from(sigB64, 'base64url'),
  );

  if (!isValid) {
    throw new Error('Invalid Google token signature');
  }
  if (payload.aud !== expectedClientId) {
    throw new Error('Google token audience mismatch');
  }
  if (
    payload.iss !== 'https://accounts.google.com' &&
    payload.iss !== 'accounts.google.com'
  ) {
    throw new Error('Google token issuer mismatch');
  }
  if (typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) {
    throw new Error('Google token expired');
  }
  if (payload.email_verified === false) {
    throw new Error('Google email is not verified');
  }

  return payload;
}

export function signAppToken(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  ).toString('base64url');
  const payloadB64 = Buffer.from(
    JSON.stringify({
      userId: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      iat: nowSec,
      exp: nowSec + 7 * 24 * 60 * 60,
    }),
  ).toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');

  return `${headerB64}.${payloadB64}.${sigB64}`;
}

export function verifyAppToken(token) {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${headerB64}.${payloadB64}`)
    .digest();
  const actualSig = Buffer.from(sigB64, 'base64url');

  if (
    expectedSig.length !== actualSig.length ||
    !crypto.timingSafeEqual(expectedSig, actualSig)
  ) {
    throw new Error('Invalid token signature');
  }

  const payload = JSON.parse(
    Buffer.from(payloadB64, 'base64url').toString('utf8'),
  );
  if (typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) {
    throw new Error('Token expired');
  }
  return payload;
}

export async function loginWithGoogleCredential(credential) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new AppError(
      'Google login is not configured on the server (missing GOOGLE_CLIENT_ID).',
      503,
    );
  }

  if (typeof credential !== 'string' || !credential.trim()) {
    throw new AppError('Google credential token is required.', 400);
  }

  let payload;
  try {
    payload = await verifyGoogleIdToken(credential.trim(), clientId);
  } catch (err) {
    console.error('Google token verification failed:', err.message);
    throw new AppError('Invalid Google sign-in token.', 401);
  }

  if (!payload?.sub || !payload?.email) {
    throw new AppError('Google account details are incomplete.', 401);
  }

  const displayName = payload.name || payload.email.split('@')[0];
  const avatarUrl = payload.picture || null;

  await pool.query(
    `INSERT INTO users (google_sub, email, name, avatar_url)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       email = VALUES(email),
       name = VALUES(name),
       avatar_url = VALUES(avatar_url)`,
    [payload.sub, payload.email, displayName, avatarUrl],
  );

  const [rows] = await pool.query(
    `SELECT id, email, name, avatar_url FROM users WHERE google_sub = ? LIMIT 1`,
    [payload.sub],
  );

  const user = formatUser(rows[0]);
  const token = signAppToken(user);
  return { token, user };
}

export async function getUserById(userId) {
  const [rows] = await pool.query(
    `SELECT id, email, name, avatar_url FROM users WHERE id = ? LIMIT 1`,
    [userId],
  );
  if (rows.length === 0) return null;
  return formatUser(rows[0]);
}
