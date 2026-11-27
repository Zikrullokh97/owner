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
import { logAttendanceAudit } from '../attendanceService.js';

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
      logAttendanceAudit(db, {
        eventType: 'unauthorized',
        actorRole: 'anonymous',
        ipAddress: ip,
        details: { username: username.trim(), target: 'admin_login' }
      });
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

  // Teacher Login (phone number OR username + password)
  router.post('/teacher-login', (req, res) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const key = `teacher:${ip}`;
    const record = loginAttempts.get(key);
    if (record && record.lockedUntil > now) {
      res.status(429).json({ error: 'Өтө көп аракет жасалды. Бир мүнөт күтүңүз.' });
      return;
    }

    const identifierRaw = req.body?.identifier ?? req.body?.username ?? req.body?.phone ?? '';
    const password = req.body?.password ?? '';
    if (typeof identifierRaw !== 'string' || typeof password !== 'string' || !identifierRaw.trim() || !password) {
      res.status(400).json({ error: 'Телефон номери/логин жана сырсөз талап кылынат' });
      return;
    }

    const identifier = identifierRaw.trim();
    const normalizedDigits = identifier.replace(/[\s\-()]/g, '');

    const user = db
      .prepare(
        `SELECT u.id, u.username, u.phone, u.password_hash, u.role, u.teacher_id, u.active,
                t.full_name AS teacher_name
         FROM users u
         LEFT JOIN teachers t ON t.id = u.teacher_id
         WHERE u.role = 'teacher'
           AND (u.username = ? OR u.phone = ? OR REPLACE(REPLACE(REPLACE(REPLACE(u.phone, ' ', ''), '-', ''), '(', ''), ')', '') = ?)`
      )
      .get(identifier, identifier, normalizedDigits) as
      | {
          id: number;
          username: string;
          phone: string;
          password_hash: string;
          role: string;
          teacher_id: number | null;
          active: number;
          teacher_name: string | null;
        }
      | undefined;

    if (!user || user.active === 0 || !user.teacher_id || !verifyPassword(password, user.password_hash)) {
      const nextCount = (record?.count || 0) + 1;
      loginAttempts.set(key, {
        count: nextCount,
        lockedUntil: nextCount >= 8 ? now + 60_000 : 0
      });
      logAttendanceAudit(db, {
        eventType: 'unauthorized',
        actorRole: 'anonymous',
        ipAddress: ip,
        details: { identifier, reason: 'invalid_teacher_credentials' }
      });
      res.status(401).json({ error: 'Логин/телефон же сырсөз туура эмес' });
      return;
    }

    loginAttempts.delete(key);
    const token = signToken(
      {
        userId: user.id,
        username: user.username,
        role: 'teacher',
        teacherId: user.teacher_id,
        fullName: user.teacher_name || user.username
      },
      86400 * 30 // 30-day persistent mobile session
    );

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        phone: user.phone,
        role: 'teacher',
        teacherId: user.teacher_id,
        fullName: user.teacher_name || user.username
      }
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
