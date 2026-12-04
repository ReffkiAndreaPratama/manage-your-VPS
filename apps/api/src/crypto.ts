import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// ---------------- Password hashing (scrypt) ----------------

const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES).toString('hex');
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  let expected: Buffer;
  try {
    expected = Buffer.from(expectedHex, 'hex');
  } catch {
    return false;
  }
  const actual = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

// ---------------- Secret encryption at rest (AES-256-GCM) ----------------

const SECRET_VERSION = 'v1';
const IV_BYTES = 12;
const KEY_FILE_ENV = 'FLEETPANEL_SECRET_KEY';

let cachedKey: Buffer | null = null;

function dataDir(): string {
  return process.env.FLEETPANEL_DATA_DIR || path.resolve(process.cwd(), 'data');
}

function loadKey(): Buffer {
  if (cachedKey) return cachedKey;

  const fromEnv = process.env[KEY_FILE_ENV];
  if (fromEnv && fromEnv.trim().length > 0) {
    // Derive a 32-byte key from any supplied secret material.
    cachedKey = crypto.createHash('sha256').update(fromEnv.trim()).digest();
    return cachedKey;
  }

  // Persist a generated key so encrypted secrets survive restarts.
  const dir = dataDir();
  const keyFile = path.join(dir, 'secret.key');
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(keyFile)) {
      const raw = fs.readFileSync(keyFile, 'utf8').trim();
      cachedKey = Buffer.from(raw, 'hex');
      if (cachedKey.length !== 32) {
        cachedKey = crypto.createHash('sha256').update(raw).digest();
      }
      return cachedKey;
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(keyFile, generated.toString('hex'), { mode: 0o600 });
    cachedKey = generated;
    return cachedKey;
  } catch (err) {
    // Fall back to an ephemeral key (secrets won't persist across restarts).
    console.warn(
      `[fleetpanel] WARNING: could not persist secret key file (${(err as Error).message}); using ephemeral key.`
    );
    cachedKey = crypto.randomBytes(32);
    return cachedKey;
  }
}

export function encryptSecret(plaintext: string): string {
  const key = loadKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    SECRET_VERSION,
    iv.toString('base64'),
    tag.toString('base64'),
    enc.toString('base64'),
  ].join('.');
}

export function decryptSecret(payload: string): string {
  const parts = payload.split('.');
  if (parts.length !== 4 || parts[0] !== SECRET_VERSION) {
    throw new Error('Invalid encrypted secret payload');
  }
  const key = loadKey();
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const data = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(data), decipher.final()]);
  return dec.toString('utf8');
}

export function encryptNullable(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  return encryptSecret(value);
}

export function decryptNullable(payload: string | null | undefined): string | null {
  if (payload === null || payload === undefined || payload === '') return null;
  return decryptSecret(payload);
}

// ---------------- Tokens ----------------

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateId(): string {
  return crypto.randomUUID();
}
