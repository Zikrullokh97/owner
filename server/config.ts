import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || '0.0.0.0';
export const TIMEZONE = 'Asia/Bishkek';

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const UPLOADS_DIR = process.env.EDUSPHERE_UPLOADS_DIR || path.join(DATA_DIR, 'uploads');
export const DB_PATH = process.env.EDUSPHERE_DB_PATH || path.join(DATA_DIR, 'edusphere.db');
export const CLIENT_DIST_DIR = path.join(ROOT_DIR, 'dist-client');

export function ensureDirectories() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const dbDir = path.dirname(DB_PATH);
  if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

let cachedSecret: string | null = null;
export function getAuthSecret(): string {
  if (cachedSecret) return cachedSecret;
  ensureDirectories();
  const secretFile = path.join(DATA_DIR, '.jwt_secret');
  if (fs.existsSync(secretFile)) {
    cachedSecret = fs.readFileSync(secretFile, 'utf-8').trim();
    if (cachedSecret.length >= 32) return cachedSecret;
  }
  cachedSecret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretFile, cachedSecret, { mode: 0o600 });
  return cachedSecret;
}
