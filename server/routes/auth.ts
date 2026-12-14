import { Router } from 'express';
import type { CompatDatabase } from '../sqliteCompat.js';
import {
  STAFF_ADMIN_ROLES,
  hashPassword,
  requireAuth,
  signToken,
  verifyPassword,
  type AuthenticatedRequest
} from '../auth.js';
import { logActivity } from '../db.js';

const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();

export function createAuthRouter(db: CompatDatabase): Router {
  const router = Router();

  // Staff / Admin Panel Login (Super Admin, Director, Academic Head)
  router.post('/login', (req, res) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const record = loginAttempts.get(ip);
    if (record && record.lockedUntil > now) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a minute.' });
      return;
    }

    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      res.status(400).json({ error: 'Username and password are required' });
      return;
    }

    const user = db
      .prepare('SELECT id, username, password_hash, role, active FROM users WHERE username = ?')
      .get(username.trim()) as { id: number; username: string; password_hash: string; role: string; active: number } | undefined;

    if (!user || user.active === 0 || !STAFF_ADMIN_ROLES.has(user.role) || !verifyPassword(password, user.password_hash)) {
      const nextCount = (record?.count || 0) + 1;
      loginAttempts.set(ip, {
        count: nextCount,
        lockedUntil: nextCount >= 8 ? now + 60_000 : 0
      });
      logActivity(db, 'warn', 'auth', `Ийгиликсиз кирүү аракети: "${username.trim()}"`, { ip });
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    loginAttempts.delete(ip);
    const token = signToken({ userId: user.id, username: user.username, role: user.role });
    logActivity(db, 'info', 'auth', `Колдонуучу "${user.username}" (${user.role}) башкаруу панелине кирди`, { ip });

    res.json({
      token,
      user: { id: user.id, username: user.username, role: user.role }
    });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  router.post('/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters' });
      return;
    }
    const user = db
      .prepare('SELECT id, password_hash FROM users WHERE id = ?')
      .get(req.user!.userId) as { id: number; password_hash: string } | undefined;

    if (!user || !verifyPassword(currentPassword, user.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect' });
      return;
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
    logActivity(db, 'info', 'auth', 'Администратор сырсөзүн жаңылады', { userId: user.id });
    res.json({ ok: true });
  });

  return router;
}
