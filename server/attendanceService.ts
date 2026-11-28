import crypto from 'node:crypto';
import QRCode from 'qrcode';
import type { CompatDatabase } from './sqliteCompat.js';
import { getBishkekNow, secondsFromBishkekNow, timeToSeconds } from './timeUtils.js';

export interface AttendanceSettingsRow {
  id: number;
  school_code: string;
  public_base_url: string;
  qr_ttl_seconds: number;
  availability_start: string;
  availability_end: string;
  early_threshold_min: number;
  late_grace_min: number;
  require_school_network: number;
  allowed_ip_prefixes: string;
  updated_at: string;
}

export interface RegisteredDisplayRow {
  id: number;
  monitor_number: number;
  display_uid: string;
  school_code: string;
  name: string;
  location: string;
  qr_enabled: number;
  active: number;
  created_at: string;
}

export interface TeacherAttendanceRow {
  id: number;
  teacher_id: number;
  attendance_date: string;
  scheduled_start: string;
  scheduled_end: string;
  check_in_at: string | null;
  check_in_time: string | null;
  check_out_at: string | null;
  check_out_time: string | null;
  arrival_status: 'early' | 'on_time' | 'late' | 'excused' | 'absent' | 'pending';
  minutes_delta: number;
  check_in_token_id: number | null;
  check_out_token_id: number | null;
  check_in_display_id: number | null;
  check_out_display_id: number | null;
  is_manual: number;
  approved_by_admin_id: number | null;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface PublicAttendanceSummary {
  scheduledCount: number;
  arrivedCount: number;
  pendingCount: number;
  checkedOutCount: number;
  availabilityStart: string;
  availabilityEnd: string;
  isOpen: boolean;
}

export interface AttendanceServiceError {
  ok: false;
  statusCode: number;
  code: string;
  error: string;
  existingRecord?: TeacherAttendanceRow;
}

export interface AttendanceServiceSuccess {
  ok: true;
  message: string;
  action: 'check_in' | 'check_out';
  record: TeacherAttendanceRow;
}

// Sliding-window rate limiter per key (IP / teacherId)
const rateLimitBuckets = new Map<string, number[]>();

export function checkAttendanceRateLimit(key: string, maxRequests = 25, windowMs = 60_000, nowMs = Date.now()): boolean {
  const arr = rateLimitBuckets.get(key) || [];
  const fresh = arr.filter(ts => nowMs - ts < windowMs);
  if (fresh.length >= maxRequests) {
    rateLimitBuckets.set(key, fresh);
    return false;
  }
  fresh.push(nowMs);
  rateLimitBuckets.set(key, fresh);
  return true;
}

export function clearAttendanceRateLimits() {
  rateLimitBuckets.clear();
}

export function hashQrToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function normalizeHHMM(raw: string | undefined | null, fallback: string): string {
  const s = String(raw || '').trim();
  if (/^\d{1,2}:\d{2}$/.test(s)) {
    const [h, m] = s.split(':').map(Number);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  return fallback;
}

export function getAttendanceSettings(db: CompatDatabase): AttendanceSettingsRow {
  const row = db.prepare('SELECT * FROM attendance_settings WHERE id = 1').get() as AttendanceSettingsRow | undefined;
  if (row) return row;
  const nowIso = getBishkekNow().iso;
  db.prepare('INSERT OR IGNORE INTO attendance_settings (id, updated_at) VALUES (1, ?)').run(nowIso);
  return db.prepare('SELECT * FROM attendance_settings WHERE id = 1').get() as AttendanceSettingsRow;
}

export function logAttendanceAudit(
  db: CompatDatabase,
  params: {
    eventType: string;
    actorUserId?: number | null;
    actorRole?: string;
    teacherId?: number | null;
    monitorNumber?: number | null;
    ipAddress?: string;
    details?: unknown;
    date?: Date;
  }
) {
  try {
    db.prepare(
      `INSERT INTO attendance_audit_logs
        (event_type, actor_user_id, actor_role, teacher_id, monitor_number, ip_address, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      params.eventType,
      params.actorUserId ?? null,
      params.actorRole || 'system',
      params.teacherId ?? null,
      params.monitorNumber ?? null,
      params.ipAddress || '',
      JSON.stringify(params.details || {}),
      getBishkekNow(params.date).iso
    );
  } catch {
    // non-fatal
  }
}

/**
 * Safely ensures RegisteredDisplays, AttendanceSettings, TeacherProfiles, and
 * individual per-teacher TeacherWorkSchedules (derived from actual timetable entries) exist.
 * Never deletes or overwrites manual schedules or existing timetable data.
 */
export function ensureAttendanceBootstrap(db: CompatDatabase) {
  const nowIso = getBishkekNow().iso;
  const settings = getAttendanceSettings(db);

  // 1. Sync RegisteredDisplays from monitors
  const monitors = db.prepare('SELECT monitor_number, name, location, enabled FROM monitors ORDER BY monitor_number ASC').all() as Array<{
    monitor_number: number;
    name: string;
    location: string;
    enabled: number;
  }>;

  const insDisplay = db.prepare(
    `INSERT OR IGNORE INTO registered_displays
      (monitor_number, display_uid, school_code, name, location, qr_enabled, active, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  );
  for (const m of monitors) {
    const uid = `DSP-${String(m.monitor_number).padStart(2, '0')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    insDisplay.run(m.monitor_number, uid, settings.school_code, m.name, m.location || '', m.enabled ? 1 : 0, nowIso);
  }

  // 2. Sync TeacherProfiles from teachers table
  const teachers = db.prepare('SELECT id, full_name, phone FROM teachers').all() as Array<{
    id: number;
    full_name: string;
    phone: string;
  }>;
  const insProfile = db.prepare(
    `INSERT OR IGNORE INTO teacher_profiles (teacher_id, phone, username, department, active, created_at, updated_at)
     VALUES (?, ?, '', '', 1, ?, ?)`
  );
  for (const tr of teachers) {
    insProfile.run(tr.id, tr.phone || '', nowIso, nowIso);
  }

  // 3. Derive default individual TeacherWorkSchedules from actual timetable entries + lesson_groups
  syncWorkSchedulesFromTimetable(db, false);
}

export function syncWorkSchedulesFromTimetable(db: CompatDatabase, overwriteAuto = false): number {
  const nowIso = getBishkekNow().iso;

  // Gather every (teacher_id, day_of_week) start_time & end_time across timetable_entries AND lesson_groups
  const rows = db
    .prepare(
      `SELECT teacher_id, day_of_week, MIN(start_time) AS min_start, MAX(end_time) AS max_end
       FROM (
         SELECT t.teacher_id AS teacher_id, t.day_of_week AS day_of_week,
                COALESCE(NULLIF(t.start_time, ''), lp.start_time, '') AS start_time,
                COALESCE(NULLIF(t.end_time, ''), lp.end_time, '') AS end_time
         FROM timetable_entries t
         LEFT JOIN lesson_periods lp ON lp.class_id = t.class_id AND lp.lesson_number = t.lesson_number
         WHERE t.teacher_id IS NOT NULL AND t.status != 'cancelled'
         UNION ALL
         SELECT lg.teacher_id AS teacher_id, t.day_of_week AS day_of_week,
                COALESCE(NULLIF(t.start_time, ''), lp.start_time, '') AS start_time,
                COALESCE(NULLIF(t.end_time, ''), lp.end_time, '') AS end_time
         FROM lesson_groups lg
         JOIN timetable_entries t ON t.id = lg.timetable_entry_id
         LEFT JOIN lesson_periods lp ON lp.class_id = t.class_id AND lp.lesson_number = t.lesson_number
         WHERE lg.teacher_id IS NOT NULL AND t.status != 'cancelled'
       )
       WHERE start_time != '' AND end_time != ''
       GROUP BY teacher_id, day_of_week`
    )
    .all() as Array<{ teacher_id: number; day_of_week: number; min_start: string; max_end: string }>;

  let synced = 0;
  const sql = overwriteAuto
    ? `INSERT INTO teacher_work_schedules (teacher_id, day_of_week, work_start_time, work_end_time, grace_minutes, approved, source, updated_at)
       VALUES (?, ?, ?, ?, 5, 1, 'timetable', ?)
       ON CONFLICT(teacher_id, day_of_week) DO UPDATE SET
         work_start_time = CASE WHEN teacher_work_schedules.source = 'manual' THEN teacher_work_schedules.work_start_time ELSE excluded.work_start_time END,
         work_end_time = CASE WHEN teacher_work_schedules.source = 'manual' THEN teacher_work_schedules.work_end_time ELSE excluded.work_end_time END,
         updated_at = excluded.updated_at`
    : `INSERT OR IGNORE INTO teacher_work_schedules (teacher_id, day_of_week, work_start_time, work_end_time, grace_minutes, approved, source, updated_at)
       VALUES (?, ?, ?, ?, 5, 1, 'timetable', ?)`;

  const stmt = db.prepare(sql);
  db.transaction(() => {
    for (const r of rows) {
      const info = stmt.run(r.teacher_id, r.day_of_week, r.min_start, r.max_end, nowIso);
      if (info.changes > 0) synced++;
    }
  })();

  return synced;
}

export function isWithinAvailabilityWindow(nowSec: number, settings: AttendanceSettingsRow): boolean {
  const startSec = timeToSeconds(normalizeHHMM(settings.availability_start, '06:00'));
  const endSec = timeToSeconds(normalizeHHMM(settings.availability_end, '18:00'));
  return nowSec >= startSec && nowSec <= endSec;
}

export function isAllowedSchoolIp(rawIp: string, settings: AttendanceSettingsRow): boolean {
  if (!settings.require_school_network) return true;
  const ip = String(rawIp || '').trim();
  if (!ip) return false;
  const prefixes = String(settings.allowed_ip_prefixes || '')
    .split(',')
    .map(p => p.trim())
    .filter(Boolean);
  if (prefixes.length === 0) return true;
  return prefixes.some(prefix => ip.startsWith(prefix));
}

export function getTeacherScheduleForDay(
  db: CompatDatabase,
  teacherId: number,
  dayOfWeek: number
): { work_start_time: string; work_end_time: string; grace_minutes: number } | null {
  if (dayOfWeek < 1 || dayOfWeek > 6) return null;
  const sched = db
    .prepare(
      `SELECT work_start_time, work_end_time, grace_minutes
       FROM teacher_work_schedules
       WHERE teacher_id = ? AND day_of_week = ? AND approved = 1`
    )
    .get(teacherId, dayOfWeek) as { work_start_time: string; work_end_time: string; grace_minutes: number } | undefined;

  if (sched) return sched;

  // Fallback directly to teacher's actual timetable entries for that day
  const tt = db
    .prepare(
      `SELECT MIN(COALESCE(NULLIF(t.start_time, ''), lp.start_time, '')) AS min_s,
              MAX(COALESCE(NULLIF(t.end_time, ''), lp.end_time, '')) AS max_e
       FROM timetable_entries t
       LEFT JOIN lesson_periods lp ON lp.class_id = t.class_id AND lp.lesson_number = t.lesson_number
       WHERE t.teacher_id = ? AND t.day_of_week = ? AND t.status != 'cancelled'
         AND COALESCE(NULLIF(t.start_time, ''), lp.start_time, '') != ''`
    )
    .get(teacherId, dayOfWeek) as { min_s: string | null; max_e: string | null } | undefined;

  if (tt?.min_s && tt?.max_e) {
    return { work_start_time: tt.min_s, work_end_time: tt.max_e, grace_minutes: 5 };
  }
  return null;
}

/**
 * Public aggregate attendance statistics for Smart TV QR panel.
 * NEVER exposes individual teacher names, statuses, or personal information.
 */
export function getPublicAttendanceSummary(db: CompatDatabase, date = new Date()): PublicAttendanceSummary {
  const settings = getAttendanceSettings(db);
  const now = getBishkekNow(date);
  const nowSec = secondsFromBishkekNow(now);
  const isOpen = isWithinAvailabilityWindow(nowSec, settings);

  const dayOfWeek = now.dayOfWeek >= 1 && now.dayOfWeek <= 6 ? now.dayOfWeek : 0;
  let scheduledCount = 0;
  if (dayOfWeek >= 1 && dayOfWeek <= 6) {
    scheduledCount = (
      db
        .prepare(
          `SELECT COUNT(DISTINCT tws.teacher_id) AS c
           FROM teacher_work_schedules tws
           JOIN teachers t ON t.id = tws.teacher_id
           LEFT JOIN teacher_profiles tp ON tp.teacher_id = t.id
           WHERE tws.day_of_week = ? AND tws.approved = 1 AND COALESCE(tp.active, 1) = 1`
        )
        .get(dayOfWeek) as { c: number }
    ).c;
  }

  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN check_in_at IS NOT NULL THEN 1 ELSE 0 END) AS arrived,
         SUM(CASE WHEN check_out_at IS NOT NULL THEN 1 ELSE 0 END) AS checked_out,
         SUM(CASE WHEN arrival_status = 'excused' THEN 1 ELSE 0 END) AS excused
       FROM teacher_attendance
       WHERE attendance_date = ?`
    )
    .get(now.dateStr) as { arrived: number | null; checked_out: number | null; excused: number | null };

  const arrivedCount = Number(counts?.arrived || 0);
  const checkedOutCount = Number(counts?.checked_out || 0);
  const excusedCount = Number(counts?.excused || 0);
  const pendingCount = Math.max(0, scheduledCount - arrivedCount - excusedCount);

  return {
    scheduledCount,
    arrivedCount,
    pendingCount,
    checkedOutCount,
    availabilityStart: settings.availability_start,
    availabilityEnd: settings.availability_end,
    isOpen
  };
}

/**
 * Generates a cryptographically secure, server-authoritative 60-second QR token
 * bound to school_code + RegisteredDisplay. Contains NO teacher PII or API keys.
 */
export async function issueDisplayQrToken(
  db: CompatDatabase,
  monitorNumber: number,
  requestOrigin: string,
  date = new Date()
) {
  const settings = getAttendanceSettings(db);
  const now = getBishkekNow(date);
  const nowSec = secondsFromBishkekNow(now);
  const nowMs = date.getTime();
  const summary = getPublicAttendanceSummary(db, date);

  const display = db
    .prepare('SELECT * FROM registered_displays WHERE monitor_number = ?')
    .get(monitorNumber) as RegisteredDisplayRow | undefined;

  if (!display || display.active !== 1 || display.qr_enabled !== 1) {
    return {
      available: false,
      reason: 'disabled' as const,
      serverEpochMs: nowMs,
      ttlSeconds: settings.qr_ttl_seconds,
      summary
    };
  }

  if (!isWithinAvailabilityWindow(nowSec, settings)) {
    return {
      available: false,
      reason: 'closed' as const,
      serverEpochMs: nowMs,
      ttlSeconds: settings.qr_ttl_seconds,
      availabilityStart: settings.availability_start,
      availabilityEnd: settings.availability_end,
      summary
    };
  }

  const ttlSeconds = Math.max(15, Math.min(300, Number(settings.qr_ttl_seconds || 60)));
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashQrToken(rawToken);
  const expiresAtMs = nowMs + ttlSeconds * 1000;
  const expiresAtIso = getBishkekNow(new Date(expiresAtMs)).iso;

  const info = db
    .prepare(
      `INSERT INTO qr_tokens
        (token_hash, school_code, display_id, monitor_number, issued_at_ms, expires_at_ms, issued_at_iso, expires_at_iso, revoked, scan_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`
    )
    .run(tokenHash, display.school_code, display.id, monitorNumber, nowMs, expiresAtMs, now.iso, expiresAtIso);

  const effectiveBase = (settings.public_base_url || requestOrigin || '').replace(/\/+$/, '');
  const scanUrl = `${effectiveBase}/attend?t=${encodeURIComponent(rawToken)}`;

  const qrDataUrl = await QRCode.toDataURL(scanUrl, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 280,
    color: {
      dark: '#060D1F',
      light: '#FFFFFF'
    }
  });

  return {
    available: true,
    reason: 'ok' as const,
    tokenId: Number(info.lastInsertRowid),
    displayUid: display.display_uid,
    schoolCode: display.school_code,
    qrDataUrl,
    scanUrl,
    issuedAtMs: nowMs,
    expiresAtMs,
    ttlSeconds,
    serverEpochMs: nowMs,
    summary
  };
}

export interface TeacherTodayLesson {
  id: number;
  shift: number;
  lesson_number: number;
  class_name: string;
  subject_name: string;
  start_time: string;
  end_time: string;
  room_name: string | null;
  group_number: number | null;
}

export function getTeacherLessonsForDay(
  db: CompatDatabase,
  teacherId: number,
  dayOfWeek: number
): { effectiveDayOfWeek: number; isPreviewDay: boolean; lessons: TeacherTodayLesson[] } {
  const isPreviewDay = dayOfWeek === 0 || dayOfWeek === 6;
  const effectiveDay = dayOfWeek >= 1 && dayOfWeek <= 5 ? dayOfWeek : 1;

  const directRows = db
    .prepare(
      `SELECT t.id, t.shift, t.lesson_number,
              CASE WHEN c.is_individual = 1 AND c.display_name != '' THEN c.display_name ELSE c.name END AS class_name,
              s.name AS subject_name,
              COALESCE(NULLIF(t.start_time, ''), lp.start_time, '') AS start_time,
              COALESCE(NULLIF(t.end_time, ''), lp.end_time, '') AS end_time,
              r.name AS room_name,
              NULL AS group_number
       FROM timetable_entries t
       JOIN classes c ON c.id = t.class_id
       LEFT JOIN subjects s ON s.id = t.subject_id
       LEFT JOIN lesson_periods lp ON lp.class_id = t.class_id AND lp.lesson_number = t.lesson_number
       LEFT JOIN classrooms r ON r.id = t.classroom_id
       WHERE (t.teacher_id = ? OR t.substitute_teacher_id = ?)
         AND t.day_of_week = ?
         AND t.status != 'cancelled'`
    )
    .all(teacherId, teacherId, effectiveDay) as TeacherTodayLesson[];

  const groupRows = db
    .prepare(
      `SELECT t.id, t.shift, t.lesson_number,
              CASE WHEN c.is_individual = 1 AND c.display_name != '' THEN c.display_name ELSE c.name END AS class_name,
              COALESCE(gs.name, s.name) AS subject_name,
              COALESCE(NULLIF(t.start_time, ''), lp.start_time, '') AS start_time,
              COALESCE(NULLIF(t.end_time, ''), lp.end_time, '') AS end_time,
              r.name AS room_name,
              lg.group_number AS group_number
       FROM lesson_groups lg
       JOIN timetable_entries t ON t.id = lg.timetable_entry_id
       JOIN classes c ON c.id = t.class_id
       LEFT JOIN subjects gs ON gs.id = lg.subject_id
       LEFT JOIN subjects s ON s.id = t.subject_id
       LEFT JOIN lesson_periods lp ON lp.class_id = t.class_id AND lp.lesson_number = t.lesson_number
       LEFT JOIN classrooms r ON r.id = t.classroom_id
       WHERE lg.teacher_id = ?
         AND t.day_of_week = ?
         AND t.status != 'cancelled'`
    )
    .all(teacherId, effectiveDay) as TeacherTodayLesson[];

  const byKey = new Map<string, TeacherTodayLesson>();
  for (const r of [...directRows, ...groupRows]) {
    if (!r.subject_name) continue;
    const key = `${r.id}_${r.group_number ?? 0}`;
    if (!byKey.has(key)) byKey.set(key, r);
  }

  const lessons = [...byKey.values()].sort((a, b) => {
    const sa = timeToSeconds(a.start_time);
    const sb = timeToSeconds(b.start_time);
    if (sa !== sb) return sa - sb;
    if (a.shift !== b.shift) return a.shift - b.shift;
    return a.lesson_number - b.lesson_number;
  });

  return { effectiveDayOfWeek: effectiveDay, isPreviewDay, lessons };
}

export function inspectQrTokenForTeacher(
  db: CompatDatabase,
  rawToken: string | undefined,
  teacherId: number,
  date = new Date()
) {
  const settings = getAttendanceSettings(db);
  const now = getBishkekNow(date);
  const nowSec = secondsFromBishkekNow(now);
  const nowMs = date.getTime();
  const isOpen = isWithinAvailabilityWindow(nowSec, settings);

  const teacher = db.prepare('SELECT id, full_name, short_name, phone FROM teachers WHERE id = ?').get(teacherId) as
    | { id: number; full_name: string; short_name: string; phone: string }
    | undefined;

  const todayRecord = db
    .prepare('SELECT * FROM teacher_attendance WHERE teacher_id = ? AND attendance_date = ?')
    .get(teacherId, now.dateStr) as TeacherAttendanceRow | undefined;

  const todaySchedule = getTeacherScheduleForDay(db, teacherId, now.dayOfWeek);
  const teacherDayLessons = getTeacherLessonsForDay(db, teacherId, now.dayOfWeek);

  const recentHistory = db
    .prepare(
      `SELECT attendance_date, scheduled_start, scheduled_end, check_in_time, check_out_time, arrival_status, minutes_delta, note
       FROM teacher_attendance
       WHERE teacher_id = ?
       ORDER BY attendance_date DESC
       LIMIT 10`
    )
    .all(teacherId);

  let tokenState: 'missing' | 'valid' | 'expired' | 'invalid' = 'missing';
  let remainingSeconds = 0;
  let displayName = '';

  if (rawToken && rawToken.trim()) {
    const tokenHash = hashQrToken(rawToken.trim());
    const row = db
      .prepare(
        `SELECT q.*, d.name AS display_name, d.active AS display_active, d.qr_enabled AS display_qr_enabled, d.school_code AS display_school_code
         FROM qr_tokens q
         JOIN registered_displays d ON d.id = q.display_id
         WHERE q.token_hash = ?`
      )
      .get(tokenHash) as
      | {
          id: number;
          school_code: string;
          expires_at_ms: number;
          revoked: number;
          display_name: string;
          display_active: number;
          display_qr_enabled: number;
          display_school_code: string;
        }
      | undefined;

    if (!row || row.revoked === 1 || row.display_active !== 1 || row.display_qr_enabled !== 1 || row.school_code !== settings.school_code) {
      tokenState = 'invalid';
    } else if (nowMs >= row.expires_at_ms) {
      tokenState = 'expired';
    } else {
      tokenState = 'valid';
      remainingSeconds = Math.max(0, Math.ceil((row.expires_at_ms - nowMs) / 1000));
      displayName = row.display_name;
    }
  }

  return {
    serverNow: now,
    serverEpochMs: nowMs,
    isOpen,
    availabilityStart: settings.availability_start,
    availabilityEnd: settings.availability_end,
    teacher: teacher || null,
    todaySchedule,
    todayLessons: teacherDayLessons.lessons,
    lessonsDayOfWeek: teacherDayLessons.effectiveDayOfWeek,
    lessonsIsPreviewDay: teacherDayLessons.isPreviewDay,
    todayRecord: todayRecord || null,
    recentHistory,
    tokenState,
    remainingSeconds,
    displayName
  };
}

export function registerTeacherAttendance(
  db: CompatDatabase,
  params: {
    rawToken: string;
    teacherId: number;
    userId: number;
    action: 'check_in' | 'check_out';
    confirmed?: boolean;
    ipAddress: string;
    date?: Date;
  }
): AttendanceServiceSuccess | AttendanceServiceError {
  const date = params.date || new Date();
  const now = getBishkekNow(date);
  const nowMs = date.getTime();
  const nowSec = secondsFromBishkekNow(now);
  const settings = getAttendanceSettings(db);

  // 1. Rate limiting (per IP and per teacher)
  if (
    !checkAttendanceRateLimit(`ip:${params.ipAddress}`, 30, 60_000, nowMs) ||
    !checkAttendanceRateLimit(`teacher:${params.teacherId}`, 15, 60_000, nowMs)
  ) {
    logAttendanceAudit(db, {
      eventType: 'rate_limited',
      actorUserId: params.userId,
      actorRole: 'teacher',
      teacherId: params.teacherId,
      ipAddress: params.ipAddress,
      details: { action: params.action },
      date
    });
    return {
      ok: false,
      statusCode: 429,
      code: 'rate_limited',
      error: 'Өтө көп аракет жасалды. Бир мүнөттөн кийин кайра аракет кылыңыз.'
    };
  }

  // 2. Optional school-network verification
  if (!isAllowedSchoolIp(params.ipAddress, settings)) {
    logAttendanceAudit(db, {
      eventType: 'network_blocked',
      actorUserId: params.userId,
      actorRole: 'teacher',
      teacherId: params.teacherId,
      ipAddress: params.ipAddress,
      details: { action: params.action },
      date
    });
    return {
      ok: false,
      statusCode: 403,
      code: 'network_blocked',
      error: 'Мектептин локалдык тармагы аркылуу гана катталууга болот.'
    };
  }

  // 3. Availability window check (06:00-18:00 configurable; QR expiration never closes window)
  if (!isWithinAvailabilityWindow(nowSec, settings)) {
    return {
      ok: false,
      statusCode: 403,
      code: 'window_closed',
      error: `Каттоо убактылуу жабык (${settings.availability_start}–${settings.availability_end}).`
    };
  }

  // 4. Cryptographic QR token validation (server-authoritative time ONLY)
  if (!params.rawToken || !params.rawToken.trim()) {
    logAttendanceAudit(db, {
      eventType: 'invalid_qr',
      actorUserId: params.userId,
      actorRole: 'teacher',
      teacherId: params.teacherId,
      ipAddress: params.ipAddress,
      details: { reason: 'missing_token' },
      date
    });
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_qr',
      error: 'QR код табылган жок. Экрандагы QR кодду сканерлеңиз.'
    };
  }

  const tokenHash = hashQrToken(params.rawToken.trim());
  const tokenRow = db
    .prepare(
      `SELECT q.*, d.active AS display_active, d.qr_enabled AS display_qr_enabled, d.school_code AS display_school_code
       FROM qr_tokens q
       JOIN registered_displays d ON d.id = q.display_id
       WHERE q.token_hash = ?`
    )
    .get(tokenHash) as
    | {
        id: number;
        school_code: string;
        display_id: number;
        monitor_number: number;
        expires_at_ms: number;
        revoked: number;
        display_active: number;
        display_qr_enabled: number;
        display_school_code: string;
      }
    | undefined;

  if (
    !tokenRow ||
    tokenRow.revoked === 1 ||
    tokenRow.display_active !== 1 ||
    tokenRow.display_qr_enabled !== 1 ||
    tokenRow.school_code !== settings.school_code ||
    tokenRow.display_school_code !== settings.school_code
  ) {
    logAttendanceAudit(db, {
      eventType: 'invalid_qr',
      actorUserId: params.userId,
      actorRole: 'teacher',
      teacherId: params.teacherId,
      ipAddress: params.ipAddress,
      details: { reason: 'not_found_or_revoked' },
      date
    });
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_qr',
      error: 'Жараксыз же өчүрүлгөн QR код.'
    };
  }

  if (nowMs >= tokenRow.expires_at_ms) {
    logAttendanceAudit(db, {
      eventType: 'expired_qr',
      actorUserId: params.userId,
      actorRole: 'teacher',
      teacherId: params.teacherId,
      monitorNumber: tokenRow.monitor_number,
      ipAddress: params.ipAddress,
      details: { tokenId: tokenRow.id, expiredAt: tokenRow.expires_at_ms, nowMs },
      date
    });
    return {
      ok: false,
      statusCode: 410,
      code: 'expired_qr',
      error: 'QR коддун мөөнөтү бүттү (60 сек). Экрандан жаңы QR кодду сканерлеңиз.'
    };
  }

  // 5. Explicit Check-IN vs Check-OUT inside transaction (DB UNIQUE prevents race duplicates!)
  const existing = db
    .prepare('SELECT * FROM teacher_attendance WHERE teacher_id = ? AND attendance_date = ?')
    .get(params.teacherId, now.dateStr) as TeacherAttendanceRow | undefined;

  if (params.action === 'check_in') {
    if (existing && existing.check_in_at) {
      logAttendanceAudit(db, {
        eventType: 'duplicate_blocked',
        actorUserId: params.userId,
        actorRole: 'teacher',
        teacherId: params.teacherId,
        monitorNumber: tokenRow.monitor_number,
        ipAddress: params.ipAddress,
        details: { action: 'check_in', existingCheckIn: existing.check_in_time },
        date
      });
      return {
        ok: false,
        statusCode: 409,
        code: 'duplicate_check_in',
        error: `Сиз бүгүн ${existing.check_in_time} убактысында мурда эле кирүү (Check-IN) катары катталгансыз!`,
        existingRecord: existing
      };
    }

    const sched = getTeacherScheduleForDay(db, params.teacherId, now.dayOfWeek);
    const scheduledStart = sched?.work_start_time || '';
    const scheduledEnd = sched?.work_end_time || '';
    const graceMin = sched?.grace_minutes ?? settings.late_grace_min ?? 5;
    const earlyMin = settings.early_threshold_min ?? 10;

    let arrivalStatus: 'early' | 'on_time' | 'late' = 'on_time';
    let minutesDelta = 0;

    if (scheduledStart) {
      const schedStartSec = timeToSeconds(scheduledStart);
      minutesDelta = Math.round((nowSec - schedStartSec) / 60);
      if (minutesDelta <= -earlyMin) {
        arrivalStatus = 'early';
      } else if (minutesDelta <= graceMin) {
        arrivalStatus = 'on_time';
      } else {
        arrivalStatus = 'late';
      }
    }

    try {
      db.transaction(() => {
        if (existing) {
          // Existing row (e.g. pending/excused placeholder) without check_in_at
          db.prepare(
            `UPDATE teacher_attendance
             SET scheduled_start = ?, scheduled_end = ?, check_in_at = ?, check_in_time = ?,
                 arrival_status = ?, minutes_delta = ?, check_in_token_id = ?, check_in_display_id = ?, updated_at = ?
             WHERE id = ? AND check_in_at IS NULL`
          ).run(
            scheduledStart,
            scheduledEnd,
            now.iso,
            now.timeStr,
            arrivalStatus,
            minutesDelta,
            tokenRow.id,
            tokenRow.display_id,
            now.iso,
            existing.id
          );
        } else {
          db.prepare(
            `INSERT INTO teacher_attendance
              (teacher_id, attendance_date, scheduled_start, scheduled_end, check_in_at, check_in_time,
               arrival_status, minutes_delta, check_in_token_id, check_in_display_id, is_manual, note, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?)`
          ).run(
            params.teacherId,
            now.dateStr,
            scheduledStart,
            scheduledEnd,
            now.iso,
            now.timeStr,
            arrivalStatus,
            minutesDelta,
            tokenRow.id,
            tokenRow.display_id,
            now.iso,
            now.iso
          );
        }
        db.prepare('UPDATE qr_tokens SET scan_count = scan_count + 1 WHERE id = ?').run(tokenRow.id);
      })();
    } catch {
      return {
        ok: false,
        statusCode: 409,
        code: 'duplicate_check_in',
        error: 'Сиз бүгүн мурда эле кирүү (Check-IN) катары катталгансыз!'
      };
    }

    const saved = db
      .prepare('SELECT * FROM teacher_attendance WHERE teacher_id = ? AND attendance_date = ?')
      .get(params.teacherId, now.dateStr) as TeacherAttendanceRow;

    logAttendanceAudit(db, {
      eventType: 'check_in',
      actorUserId: params.userId,
      actorRole: 'teacher',
      teacherId: params.teacherId,
      monitorNumber: tokenRow.monitor_number,
      ipAddress: params.ipAddress,
      details: {
        tokenId: tokenRow.id,
        checkInTime: saved.check_in_time,
        scheduledStart,
        arrivalStatus,
        minutesDelta
      },
      date
    });

    return {
      ok: true,
      message: 'Каттоо ийгиликтүү аяктады!',
      action: 'check_in',
      record: saved
    };
  }

  // action === 'check_out': MUST be explicitly confirmed!
  if (!params.confirmed) {
    return {
      ok: false,
      statusCode: 400,
      code: 'confirmation_required',
      error: 'Чыгуу (Check-OUT) үчүн атайын ырастоо талап кылынат.'
    };
  }

  if (!existing || !existing.check_in_at) {
    return {
      ok: false,
      statusCode: 400,
      code: 'no_check_in',
      error: 'Алгач кирүү (Check-IN) каттоосун аткарыңыз.'
    };
  }

  if (existing.check_out_at) {
    logAttendanceAudit(db, {
      eventType: 'duplicate_blocked',
      actorUserId: params.userId,
      actorRole: 'teacher',
      teacherId: params.teacherId,
      monitorNumber: tokenRow.monitor_number,
      ipAddress: params.ipAddress,
      details: { action: 'check_out', existingCheckOut: existing.check_out_time },
      date
    });
    return {
      ok: false,
      statusCode: 409,
      code: 'duplicate_check_out',
      error: `Сиз бүгүн ${existing.check_out_time} убактысында мурда эле чыгуу (Check-OUT) катары катталгансыз!`,
      existingRecord: existing
    };
  }

  db.transaction(() => {
    db.prepare(
      `UPDATE teacher_attendance
       SET check_out_at = ?, check_out_time = ?, check_out_token_id = ?, check_out_display_id = ?, updated_at = ?
       WHERE id = ?`
    ).run(now.iso, now.timeStr, tokenRow.id, tokenRow.display_id, now.iso, existing.id);
    db.prepare('UPDATE qr_tokens SET scan_count = scan_count + 1 WHERE id = ?').run(tokenRow.id);
  })();

  const updated = db
    .prepare('SELECT * FROM teacher_attendance WHERE id = ?')
    .get(existing.id) as TeacherAttendanceRow;

  logAttendanceAudit(db, {
    eventType: 'check_out',
    actorUserId: params.userId,
    actorRole: 'teacher',
    teacherId: params.teacherId,
    monitorNumber: tokenRow.monitor_number,
    ipAddress: params.ipAddress,
    details: { tokenId: tokenRow.id, checkOutTime: updated.check_out_time },
    date
  });

  return {
    ok: true,
    message: 'Каттоо ийгиликтүү аяктады!',
    action: 'check_out',
    record: updated
  };
}

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function dayOfWeekFromDateStr(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function getAttendanceReport(
  db: CompatDatabase,
  options: {
    period?: 'daily' | 'weekly' | 'monthly';
    dateStr?: string;
    search?: string;
    statusFilter?: string;
  } = {}
) {
  const today = getBishkekNow().dateStr;
  const dateStr = options.dateStr && /^\d{4}-\d{2}-\d{2}$/.test(options.dateStr) ? options.dateStr : today;
  const period = options.period || 'daily';
  const search = String(options.search || '').trim().toLowerCase();
  const statusFilter = String(options.statusFilter || 'all').trim();

  if (period === 'daily') {
    const dow = dayOfWeekFromDateStr(dateStr);
    const teachers = db
      .prepare(
        `SELECT t.id AS teacher_id, t.full_name, t.short_name,
                COALESCE(NULLIF(tp.phone, ''), t.phone, '') AS phone,
                COALESCE(tp.username, '') AS username,
                COALESCE(tp.department, '') AS department,
                COALESCE(tp.active, 1) AS active,
                tws.work_start_time AS scheduled_start,
                tws.work_end_time AS scheduled_end,
                tws.approved AS schedule_approved,
                ta.id AS attendance_id,
                ta.check_in_at, ta.check_in_time,
                ta.check_out_at, ta.check_out_time,
                ta.arrival_status, ta.minutes_delta,
                ta.is_manual, ta.note,
                ae.exception_type, ae.reason AS exception_reason
         FROM teachers t
         LEFT JOIN teacher_profiles tp ON tp.teacher_id = t.id
         LEFT JOIN teacher_work_schedules tws ON tws.teacher_id = t.id AND tws.day_of_week = ? AND tws.approved = 1
         LEFT JOIN teacher_attendance ta ON ta.teacher_id = t.id AND ta.attendance_date = ?
         LEFT JOIN attendance_exceptions ae ON ae.teacher_id = t.id AND ae.attendance_date = ?
         WHERE COALESCE(tp.active, 1) = 1
         ORDER BY t.full_name ASC`
      )
      .all(dow, dateStr, dateStr) as Array<Record<string, unknown>>;

    // Only count scheduled teachers (or teachers who actually registered/have an exception today)
    const relevant = teachers.filter(r => r.scheduled_start || r.attendance_id || r.exception_type);

    const enriched: Array<Record<string, unknown>> = relevant.map(r => {
      let computedStatus: string = 'pending';
      if (r.exception_type && !r.check_in_at) {
        computedStatus = 'excused';
      } else if (r.arrival_status) {
        computedStatus = String(r.arrival_status);
      } else if (r.check_in_at) {
        computedStatus = 'on_time';
      } else {
        computedStatus = 'pending';
      }
      return {
        ...r,
        attendance_date: dateStr,
        computed_status: computedStatus,
        is_scheduled: Boolean(r.scheduled_start)
      };
    });

    const stats = {
      date: dateStr,
      period: 'daily' as const,
      totalScheduled: enriched.filter(r => r.is_scheduled).length,
      arrived: enriched.filter(r => Boolean(r.check_in_at)).length,
      early: enriched.filter(r => r.computed_status === 'early').length,
      onTime: enriched.filter(r => r.computed_status === 'on_time').length,
      late: enriched.filter(r => r.computed_status === 'late').length,
      notRegistered: enriched.filter(r => r.is_scheduled && !r.check_in_at && r.computed_status !== 'excused').length,
      excused: enriched.filter(r => r.computed_status === 'excused').length,
      checkedOut: enriched.filter(r => Boolean(r.check_out_at)).length
    };

    let filtered = enriched;
    if (search) {
      filtered = filtered.filter(
        r =>
          String(r.full_name || '').toLowerCase().includes(search) ||
          String(r.phone || '').toLowerCase().includes(search) ||
          String(r.username || '').toLowerCase().includes(search)
      );
    }
    if (statusFilter !== 'all') {
      if (statusFilter === 'checked_out') {
        filtered = filtered.filter(r => Boolean(r.check_out_at));
      } else if (statusFilter === 'arrived') {
        filtered = filtered.filter(r => Boolean(r.check_in_at));
      } else {
        filtered = filtered.filter(r => r.computed_status === statusFilter);
      }
    }

    return { stats, rows: filtered, dateRange: { start: dateStr, end: dateStr } };
  }

  // Weekly (7 days ending on dateStr) or Monthly (YYYY-MM-01..YYYY-MM-31)
  const startDate = period === 'weekly' ? addDays(dateStr, -6) : `${dateStr.slice(0, 7)}-01`;
  const endDate = period === 'weekly' ? dateStr : `${dateStr.slice(0, 7)}-31`;

  const rows = db
    .prepare(
      `SELECT ta.*, t.full_name, t.short_name, COALESCE(NULLIF(tp.phone, ''), t.phone, '') AS phone
       FROM teacher_attendance ta
       JOIN teachers t ON t.id = ta.teacher_id
       LEFT JOIN teacher_profiles tp ON tp.teacher_id = t.id
       WHERE ta.attendance_date >= ? AND ta.attendance_date <= ?
       ORDER BY ta.attendance_date DESC, t.full_name ASC`
    )
    .all(startDate, endDate) as Array<Record<string, unknown>>;

  const totalScheduled = (
    db.prepare('SELECT COUNT(DISTINCT teacher_id) AS c FROM teacher_work_schedules WHERE approved = 1').get() as { c: number }
  ).c;

  const stats = {
    date: dateStr,
    period,
    totalScheduled,
    arrived: rows.filter(r => Boolean(r.check_in_at)).length,
    early: rows.filter(r => r.arrival_status === 'early').length,
    onTime: rows.filter(r => r.arrival_status === 'on_time').length,
    late: rows.filter(r => r.arrival_status === 'late').length,
    notRegistered: 0,
    excused: rows.filter(r => r.arrival_status === 'excused').length,
    checkedOut: rows.filter(r => Boolean(r.check_out_at)).length
  };

  let filtered: Array<Record<string, unknown>> = rows.map(r => ({ ...r, computed_status: String(r.arrival_status || 'pending') }));
  if (search) {
    filtered = filtered.filter(
      r =>
        String(r.full_name || '').toLowerCase().includes(search) ||
        String(r.phone || '').toLowerCase().includes(search)
    );
  }
  if (statusFilter !== 'all') {
    if (statusFilter === 'checked_out') {
      filtered = filtered.filter(r => Boolean(r.check_out_at));
    } else if (statusFilter === 'arrived') {
      filtered = filtered.filter(r => Boolean(r.check_in_at));
    } else {
      filtered = filtered.filter(r => r.computed_status === statusFilter);
    }
  }

  return { stats, rows: filtered, dateRange: { start: startDate, end: endDate } };
}
