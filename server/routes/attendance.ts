import crypto from 'node:crypto';
import { Router } from 'express';
import * as XLSX from 'xlsx';
import type { Server as SocketIOServer } from 'socket.io';
import type { CompatDatabase } from '../sqliteCompat.js';
import { hashPassword, requireAdmin, requireTeacher, type AuthenticatedRequest } from '../auth.js';
import { getBishkekNow } from '../timeUtils.js';
import {
  getAttendanceReport,
  getAttendanceSettings,
  inspectQrTokenForTeacher,
  logAttendanceAudit,
  normalizeHHMM,
  registerTeacherAttendance,
  syncWorkSchedulesFromTimetable
} from '../attendanceService.js';

function getClientIp(req: AuthenticatedRequest): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function createTeacherAttendanceRouter(getDbRef: () => CompatDatabase, io: SocketIOServer): Router {
  const router = Router();
  router.use(requireTeacher);

  // Mobile page initial status & QR inspection (server-authoritative time ONLY)
  router.get('/status', (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const rawToken = typeof req.query.t === 'string' ? req.query.t : undefined;
    const data = inspectQrTokenForTeacher(db, rawToken, req.user!.teacherId!);
    res.json(data);
  });

  // Explicit Check-IN
  router.post('/check-in', (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const result = registerTeacherAttendance(db, {
      rawToken: token,
      teacherId: req.user!.teacherId!,
      userId: req.user!.userId,
      action: 'check_in',
      ipAddress: getClientIp(req)
    });

    if (!result.ok) {
      res.status(result.statusCode).json(result);
      return;
    }

    io.to('displays').emit('attendance:updated');
    io.to('admin').emit('attendance:updated');
    res.json(result);
  });

  // Explicit Check-OUT (requires confirmed: true — never automatic on duplicate scan)
  router.post('/check-out', (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const confirmed = req.body?.confirmed === true;

    const result = registerTeacherAttendance(db, {
      rawToken: token,
      teacherId: req.user!.teacherId!,
      userId: req.user!.userId,
      action: 'check_out',
      confirmed,
      ipAddress: getClientIp(req)
    });

    if (!result.ok) {
      res.status(result.statusCode).json(result);
      return;
    }

    io.to('displays').emit('attendance:updated');
    io.to('admin').emit('attendance:updated');
    res.json(result);
  });

  return router;
}

export function createAdminAttendanceRouter(getDbRef: () => CompatDatabase, io: SocketIOServer): Router {
  const router = Router();
  router.use(requireAdmin);

  // 1. Daily / Weekly / Monthly Attendance Report
  router.get('/report', (req, res) => {
    const db = getDbRef();
    const periodRaw = String(req.query.period || 'daily');
    const period = periodRaw === 'weekly' || periodRaw === 'monthly' ? periodRaw : 'daily';
    const dateStr = typeof req.query.date === 'string' ? req.query.date : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';

    res.json(getAttendanceReport(db, { period, dateStr, search, statusFilter }));
  });

  // 2. Excel Export (.xlsx via SheetJS)
  router.get('/export', (req, res) => {
    const db = getDbRef();
    const periodRaw = String(req.query.period || 'daily');
    const period = periodRaw === 'weekly' || periodRaw === 'monthly' ? periodRaw : 'daily';
    const dateStr = typeof req.query.date === 'string' ? req.query.date : undefined;
    const report = getAttendanceReport(db, { period, dateStr });

    const statusLabels: Record<string, string> = {
      early: 'Эрте келди',
      on_time: 'Өз убагында',
      late: 'Кечикти',
      excused: 'Себептүү жок',
      sick_leave: 'Оорусуна байланыштуу',
      vacation: 'Өргүү (Отпуск)',
      business_trip: 'Иш сапар (Командировка)',
      absent: 'Келген жок',
      pending: 'Каттала элек (Күтүлүүдө)'
    };

    const excelRows = report.rows.map(r => ({
      Дата: String(r.attendance_date || report.stats.date),
      Мугалим: String(r.full_name || ''),
      Телефон: String(r.phone || ''),
      'График (башталышы)': String(r.scheduled_start || '—'),
      'График (аягы)': String(r.scheduled_end || '—'),
      'Кирүү (Check-IN)': String(r.check_in_time || '—'),
      'Чыгуу (Check-OUT)': String(r.check_out_time || '—'),
      Абалы: statusLabels[String(r.computed_status || 'pending')] || String(r.computed_status || ''),
      'Айырма (мүн)': Number(r.minutes_delta || 0),
      Эскертүү: String(r.note || r.exception_reason || '')
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(excelRows);
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="teacher-attendance-${period}-${report.stats.date}.xlsx"`);
    res.send(buf);
  });

  // 3. Manual Attendance Correction (with Admin Approval & Audit Log)
  router.post('/manual', (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const {
      teacher_id,
      attendance_date,
      check_in_time = null,
      check_out_time = null,
      arrival_status = 'on_time',
      note = ''
    } = req.body || {};

    if (!teacher_id || !attendance_date || !/^\d{4}-\d{2}-\d{2}$/.test(String(attendance_date))) {
      res.status(400).json({ error: 'teacher_id жана жарактуу attendance_date (YYYY-MM-DD) талап кылынат' });
      return;
    }

    const validStatuses = ['early', 'on_time', 'late', 'excused', 'absent', 'pending'];
    const safeStatus = validStatuses.includes(String(arrival_status)) ? String(arrival_status) : 'on_time';
    const nowIso = getBishkekNow().iso;

    const cleanIn = check_in_time ? `${String(check_in_time).slice(0, 5)}:00` : null;
    const cleanOut = check_out_time ? `${String(check_out_time).slice(0, 5)}:00` : null;
    const checkInIso = cleanIn ? `${attendance_date}T${cleanIn}+06:00` : null;
    const checkOutIso = cleanOut ? `${attendance_date}T${cleanOut}+06:00` : null;

    db.prepare(
      `INSERT INTO teacher_attendance
        (teacher_id, attendance_date, check_in_at, check_in_time, check_out_at, check_out_time,
         arrival_status, is_manual, approved_by_admin_id, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
       ON CONFLICT(teacher_id, attendance_date) DO UPDATE SET
         check_in_at = excluded.check_in_at,
         check_in_time = excluded.check_in_time,
         check_out_at = excluded.check_out_at,
         check_out_time = excluded.check_out_time,
         arrival_status = excluded.arrival_status,
         is_manual = 1,
         approved_by_admin_id = excluded.approved_by_admin_id,
         note = excluded.note,
         updated_at = excluded.updated_at`
    ).run(
      Number(teacher_id),
      String(attendance_date),
      checkInIso,
      cleanIn,
      checkOutIso,
      cleanOut,
      safeStatus,
      req.user!.userId,
      String(note || 'Администратор тарабынан кол менен оңдолду'),
      nowIso,
      nowIso
    );

    logAttendanceAudit(db, {
      eventType: 'manual_correction',
      actorUserId: req.user!.userId,
      actorRole: 'admin',
      teacherId: Number(teacher_id),
      ipAddress: getClientIp(req),
      details: { attendance_date, check_in_time: cleanIn, check_out_time: cleanOut, arrival_status: safeStatus, note }
    });

    io.to('displays').emit('attendance:updated');
    io.to('admin').emit('attendance:updated');
    res.json({ ok: true });
  });

  // 4. Attendance Exceptions (Excused Absences)
  router.post('/exceptions', (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const { teacher_id, attendance_date, exception_type = 'excused_absence', reason = '' } = req.body || {};
    if (!teacher_id || !attendance_date) {
      res.status(400).json({ error: 'teacher_id and attendance_date required' });
      return;
    }
    const nowIso = getBishkekNow().iso;
    db.transaction(() => {
      db.prepare(
        `INSERT INTO attendance_exceptions (teacher_id, attendance_date, exception_type, reason, approved_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(teacher_id, attendance_date) DO UPDATE SET
           exception_type = excluded.exception_type,
           reason = excluded.reason,
           approved_by = excluded.approved_by`
      ).run(Number(teacher_id), String(attendance_date), String(exception_type), String(reason), req.user!.userId, nowIso);

      db.prepare(
        `INSERT INTO teacher_attendance
          (teacher_id, attendance_date, arrival_status, is_manual, approved_by_admin_id, note, created_at, updated_at)
         VALUES (?, ?, 'excused', 1, ?, ?, ?, ?)
         ON CONFLICT(teacher_id, attendance_date) DO UPDATE SET
           arrival_status = CASE WHEN teacher_attendance.check_in_at IS NULL THEN 'excused' ELSE teacher_attendance.arrival_status END,
           approved_by_admin_id = excluded.approved_by_admin_id,
           note = excluded.note,
           updated_at = excluded.updated_at`
      ).run(Number(teacher_id), String(attendance_date), req.user!.userId, String(reason || exception_type), nowIso, nowIso);
    })();

    logAttendanceAudit(db, {
      eventType: 'exception_added',
      actorUserId: req.user!.userId,
      actorRole: 'admin',
      teacherId: Number(teacher_id),
      ipAddress: getClientIp(req),
      details: { attendance_date, exception_type, reason }
    });

    io.to('displays').emit('attendance:updated');
    io.to('admin').emit('attendance:updated');
    res.json({ ok: true });
  });

  // 5. Attendance Settings & QR Configuration
  router.get('/settings', (_req, res) => {
    res.json(getAttendanceSettings(getDbRef()));
  });

  router.put('/settings', (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const cur = getAttendanceSettings(db);
    const body = req.body || {};
    const nowIso = getBishkekNow().iso;

    const schoolCode = String(body.school_code || cur.school_code).trim() || 'GAFUR_GULYAM_KG';
    const publicBaseUrl = String(body.public_base_url ?? cur.public_base_url).trim();
    const qrTtlSeconds = Math.max(15, Math.min(300, Number(body.qr_ttl_seconds ?? cur.qr_ttl_seconds ?? 60)));
    const availStart = normalizeHHMM(body.availability_start, cur.availability_start || '06:00');
    const availEnd = normalizeHHMM(body.availability_end, cur.availability_end || '18:00');
    const earlyMin = Math.max(0, Math.min(120, Number(body.early_threshold_min ?? cur.early_threshold_min ?? 10)));
    const graceMin = Math.max(0, Math.min(60, Number(body.late_grace_min ?? cur.late_grace_min ?? 5)));
    const reqNet = body.require_school_network !== undefined ? (body.require_school_network ? 1 : 0) : cur.require_school_network;
    const allowedIps = String(body.allowed_ip_prefixes ?? cur.allowed_ip_prefixes).trim();

    db.prepare(
      `UPDATE attendance_settings
       SET school_code = ?, public_base_url = ?, qr_ttl_seconds = ?, availability_start = ?, availability_end = ?,
           early_threshold_min = ?, late_grace_min = ?, require_school_network = ?, allowed_ip_prefixes = ?, updated_at = ?
       WHERE id = 1`
    ).run(schoolCode, publicBaseUrl, qrTtlSeconds, availStart, availEnd, earlyMin, graceMin, reqNet, allowedIps, nowIso);

    db.prepare('UPDATE registered_displays SET school_code = ?').run(schoolCode);

    logAttendanceAudit(db, {
      eventType: 'settings_updated',
      actorUserId: req.user!.userId,
      actorRole: 'admin',
      ipAddress: getClientIp(req),
      details: { availStart, availEnd, qrTtlSeconds, reqNet }
    });

    io.to('displays').emit('attendance:updated');
    io.to('displays').emit('display:refresh');
    res.json(getAttendanceSettings(db));
  });

  // 6. Registered Displays Management
  router.get('/displays', (_req, res) => {
    const db = getDbRef();
    res.json(db.prepare('SELECT * FROM registered_displays ORDER BY monitor_number ASC').all());
  });

  router.patch('/displays/:id', (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const id = Number(req.params.id);
    const cur = db.prepare('SELECT * FROM registered_displays WHERE id = ?').get(id) as
      | { id: number; monitor_number: number; name: string; location: string; qr_enabled: number; active: number; display_uid: string }
      | undefined;
    if (!cur) {
      res.status(404).json({ error: 'Registered display not found' });
      return;
    }

    const body = req.body || {};
    const name = String(body.name ?? cur.name).trim();
    const location = String(body.location ?? cur.location).trim();
    const qrEnabled = body.qr_enabled !== undefined ? (body.qr_enabled ? 1 : 0) : cur.qr_enabled;
    const active = body.active !== undefined ? (body.active ? 1 : 0) : cur.active;
    const displayUid = body.regenerate_uid
      ? `DSP-${String(cur.monitor_number).padStart(2, '0')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
      : cur.display_uid;

    db.prepare(
      'UPDATE registered_displays SET name = ?, location = ?, qr_enabled = ?, active = ?, display_uid = ? WHERE id = ?'
    ).run(name, location, qrEnabled, active, displayUid, id);

    if (body.regenerate_uid || !qrEnabled || !active) {
      db.prepare('UPDATE qr_tokens SET revoked = 1 WHERE display_id = ?').run(id);
    }

    logAttendanceAudit(db, {
      eventType: 'display_updated',
      actorUserId: req.user!.userId,
      actorRole: 'admin',
      monitorNumber: cur.monitor_number,
      ipAddress: getClientIp(req),
      details: { id, qrEnabled, active, regeneratedUid: Boolean(body.regenerate_uid) }
    });

    io.to('displays').emit('display:refresh');
    res.json({ ok: true, display_uid: displayUid });
  });

  // 7. Teachers Profiles, Individual Accounts & Individual Work Schedules
  router.get('/teachers', (_req, res) => {
    const db = getDbRef();
    const teachers = db
      .prepare(
        `SELECT t.id AS teacher_id, t.full_name, t.short_name,
                COALESCE(NULLIF(tp.phone, ''), t.phone, '') AS phone,
                COALESCE(u.username, tp.username, '') AS username,
                u.id AS user_id,
                COALESCE(tp.department, '') AS department,
                COALESCE(tp.active, 1) AS active
         FROM teachers t
         LEFT JOIN teacher_profiles tp ON tp.teacher_id = t.id
         LEFT JOIN users u ON u.teacher_id = t.id AND u.role = 'teacher'
         ORDER BY t.full_name ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const scheds = db
      .prepare('SELECT * FROM teacher_work_schedules ORDER BY teacher_id ASC, day_of_week ASC')
      .all() as Array<{ teacher_id: number; day_of_week: number; work_start_time: string; work_end_time: string; grace_minutes: number; approved: number; source: string }>;

    const byTeacher = new Map<number, typeof scheds>();
    for (const s of scheds) {
      const list = byTeacher.get(s.teacher_id) || [];
      list.push(s);
      byTeacher.set(s.teacher_id, list);
    }

    res.json(
      teachers.map(tr => ({
        ...tr,
        has_account: Boolean(tr.user_id),
        schedules: byTeacher.get(Number(tr.teacher_id)) || []
      }))
    );
  });

  router.post('/teachers/:teacherId/account', (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const teacherId = Number(req.params.teacherId);
    const teacher = db.prepare('SELECT id, full_name FROM teachers WHERE id = ?').get(teacherId) as
      | { id: number; full_name: string }
      | undefined;
    if (!teacher) {
      res.status(404).json({ error: 'Мугалим табылган жок' });
      return;
    }

    const { username, phone = '', password = '', department = '', active = 1 } = req.body || {};
    const cleanUsername = String(username || '').trim();
    const cleanPhone = String(phone || '').trim();

    if (!cleanUsername && !cleanPhone) {
      res.status(400).json({ error: 'Колдонуучу аты же телефон номери талап кылынат' });
      return;
    }

    const effectiveUsername = cleanUsername || cleanPhone;
    const nowIso = getBishkekNow().iso;

    const existingUser = db
      .prepare("SELECT id FROM users WHERE teacher_id = ? AND role = 'teacher'")
      .get(teacherId) as { id: number } | undefined;

    if (!existingUser && (!password || String(password).length < 6)) {
      res.status(400).json({ error: 'Жаңы аккаунт үчүн кеминде 6 белгиден турган сырсөз талап кылынат' });
      return;
    }

    try {
      let userId = existingUser?.id || 0;
      db.transaction(() => {
        if (existingUser) {
          if (password && String(password).length >= 6) {
            db.prepare('UPDATE users SET username = ?, phone = ?, password_hash = ?, active = ? WHERE id = ?').run(
              effectiveUsername,
              cleanPhone,
              hashPassword(String(password)),
              active ? 1 : 0,
              existingUser.id
            );
          } else {
            db.prepare('UPDATE users SET username = ?, phone = ?, active = ? WHERE id = ?').run(
              effectiveUsername,
              cleanPhone,
              active ? 1 : 0,
              existingUser.id
            );
          }
          userId = existingUser.id;
        } else {
          const r = db
            .prepare(
              `INSERT INTO users (username, password_hash, role, phone, teacher_id, active, created_at)
               VALUES (?, ?, 'teacher', ?, ?, ?, ?)`
            )
            .run(effectiveUsername, hashPassword(String(password)), cleanPhone, teacherId, active ? 1 : 0, nowIso);
          userId = Number(r.lastInsertRowid);
        }

        db.prepare('UPDATE teachers SET phone = ? WHERE id = ?').run(cleanPhone, teacherId);

        db.prepare(
          `INSERT INTO teacher_profiles (teacher_id, user_id, phone, username, department, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(teacher_id) DO UPDATE SET
             user_id = excluded.user_id,
             phone = excluded.phone,
             username = excluded.username,
             department = excluded.department,
             active = excluded.active,
             updated_at = excluded.updated_at`
        ).run(teacherId, userId, cleanPhone, effectiveUsername, String(department || ''), active ? 1 : 0, nowIso, nowIso);
      })();

      res.json({ ok: true, userId, username: effectiveUsername });
    } catch (e: unknown) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.put('/teachers/:teacherId/schedules', (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const teacherId = Number(req.params.teacherId);
    const { schedules } = req.body || {};
    if (!Array.isArray(schedules)) {
      res.status(400).json({ error: 'schedules array required' });
      return;
    }

    const nowIso = getBishkekNow().iso;
    const stmt = db.prepare(
      `INSERT INTO teacher_work_schedules
        (teacher_id, day_of_week, work_start_time, work_end_time, grace_minutes, approved, source, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'manual', ?)
       ON CONFLICT(teacher_id, day_of_week) DO UPDATE SET
         work_start_time = excluded.work_start_time,
         work_end_time = excluded.work_end_time,
         grace_minutes = excluded.grace_minutes,
         approved = excluded.approved,
         source = 'manual',
         updated_at = excluded.updated_at`
    );

    db.transaction(() => {
      for (const s of schedules) {
        const dow = Number(s.day_of_week);
        if (dow < 1 || dow > 6) continue;
        if (!s.work_start_time || !s.work_end_time) {
          db.prepare('DELETE FROM teacher_work_schedules WHERE teacher_id = ? AND day_of_week = ?').run(teacherId, dow);
          continue;
        }
        stmt.run(
          teacherId,
          dow,
          normalizeHHMM(s.work_start_time, '08:00'),
          normalizeHHMM(s.work_end_time, '13:00'),
          Number(s.grace_minutes ?? 5),
          s.approved !== undefined ? (s.approved ? 1 : 0) : 1,
          nowIso
        );
      }
    })();

    io.to('displays').emit('attendance:updated');
    res.json({ ok: true });
  });

  router.post('/schedules/sync', (_req, res) => {
    const synced = syncWorkSchedulesFromTimetable(getDbRef(), true);
    io.to('displays').emit('attendance:updated');
    res.json({ ok: true, synced });
  });

  // 7b. Individual Teacher Attendance History
  router.get('/teachers/:teacherId/history', (req, res) => {
    const db = getDbRef();
    const teacherId = Number(req.params.teacherId);
    const teacher = db.prepare('SELECT id, full_name, short_name, phone FROM teachers WHERE id = ?').get(teacherId);
    if (!teacher) {
      res.status(404).json({ error: 'Мугалим табылган жок' });
      return;
    }
    const history = db
      .prepare(
        `SELECT ta.*, ae.exception_type, ae.reason AS exception_reason
         FROM teacher_attendance ta
         LEFT JOIN attendance_exceptions ae ON ae.teacher_id = ta.teacher_id AND ae.attendance_date = ta.attendance_date
         WHERE ta.teacher_id = ?
         ORDER BY ta.attendance_date DESC
         LIMIT 90`
      )
      .all(teacherId);
    res.json({ teacher, history });
  });

  // 8. Audit History
  router.get('/audit', (req, res) => {
    const db = getDbRef();
    const limit = Math.max(10, Math.min(500, Number(req.query.limit || 150)));
    const rows = db
      .prepare(
        `SELECT a.*, t.full_name AS teacher_name, u.username AS actor_username
         FROM attendance_audit_logs a
         LEFT JOIN teachers t ON t.id = a.teacher_id
         LEFT JOIN users u ON u.id = a.actor_user_id
         ORDER BY a.id DESC
         LIMIT ?`
      )
      .all(limit);
    res.json(rows);
  });

  return router;
}
