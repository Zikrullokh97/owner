import { CompatDatabase } from './sqliteCompat.js';
import { DB_PATH, ensureDirectories } from './config.js';
import { getBishkekNow } from './timeUtils.js';

let dbInstance: CompatDatabase | null = null;

export function getDb(): CompatDatabase {
  if (dbInstance) return dbInstance;
  ensureDirectories();
  const db = new CompatDatabase(DB_PATH);
  db.pragma('busy_timeout = 5000');
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  dbInstance = db;
  return db;
}

export function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function reloadDb(): CompatDatabase {
  closeDb();
  return getDb();
}

const MIGRATIONS: Array<{ version: number; name: string; sql: string }> = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS classes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        grade INTEGER NOT NULL,
        shift INTEGER NOT NULL CHECK(shift IN (1, 2, 3)),
        student_count INTEGER NOT NULL DEFAULT 28,
        display_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS subjects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        short_name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#3B82F6'
      );

      CREATE TABLE IF NOT EXISTS teachers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL UNIQUE,
        short_name TEXT NOT NULL,
        phone TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS classrooms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        building TEXT DEFAULT 'Main',
        floor INTEGER DEFAULT 1,
        capacity INTEGER DEFAULT 30
      );

      CREATE TABLE IF NOT EXISTS timetable_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 1 AND 6),
        shift INTEGER NOT NULL CHECK(shift IN (1, 2, 3)),
        lesson_number INTEGER NOT NULL CHECK(lesson_number BETWEEN 1 AND 6),
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
        classroom_id INTEGER REFERENCES classrooms(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'normal' CHECK(status IN ('normal', 'substitution', 'cancelled')),
        substitute_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
        note TEXT DEFAULT '',
        updated_at TEXT NOT NULL,
        UNIQUE(class_id, day_of_week, shift, lesson_number)
      );

      CREATE TABLE IF NOT EXISTS audio_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        original_name TEXT NOT NULL,
        filename TEXT NOT NULL UNIQUE,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        category TEXT NOT NULL DEFAULT 'bell_start' CHECK(category IN ('bell_start', 'bell_end', 'announcement')),
        duration_sec INTEGER NOT NULL DEFAULT 5,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bell_schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shift INTEGER NOT NULL CHECK(shift IN (1, 2, 3)),
        lesson_number INTEGER NOT NULL CHECK(lesson_number BETWEEN 1 AND 6),
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        start_sound_id INTEGER REFERENCES audio_files(id) ON DELETE SET NULL,
        end_sound_id INTEGER REFERENCES audio_files(id) ON DELETE SET NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        UNIQUE(shift, lesson_number)
      );

      CREATE TABLE IF NOT EXISTS holiday_exceptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        title TEXT NOT NULL,
        shift INTEGER NOT NULL DEFAULT 0 CHECK(shift BETWEEN 0 AND 3),
        is_working_day INTEGER NOT NULL DEFAULT 0,
        UNIQUE(date, shift)
      );

      CREATE TABLE IF NOT EXISTS bell_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exec_key TEXT UNIQUE,
        shift INTEGER NOT NULL,
        lesson_number INTEGER NOT NULL,
        bell_type TEXT NOT NULL CHECK(bell_type IN ('start', 'end', 'manual', 'test', 'announcement')),
        scheduled_time TEXT NOT NULL,
        executed_at TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('played', 'skipped', 'stopped', 'error')),
        zones_json TEXT NOT NULL DEFAULT '[]',
        audio_file_id INTEGER REFERENCES audio_files(id) ON DELETE SET NULL,
        triggered_by TEXT NOT NULL DEFAULT 'scheduler'
      );

      CREATE TABLE IF NOT EXISTS monitors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        monitor_number INTEGER NOT NULL UNIQUE,
        name TEXT NOT NULL,
        location TEXT NOT NULL DEFAULT '',
        resolution TEXT NOT NULL DEFAULT '1920x1080',
        classes_per_page INTEGER NOT NULL DEFAULT 12,
        page_interval_sec INTEGER NOT NULL DEFAULT 12,
        shift_mode TEXT NOT NULL DEFAULT 'auto',
        class_ids_json TEXT NOT NULL DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1,
        last_seen_at TEXT,
        online INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS audio_devices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_number INTEGER NOT NULL UNIQUE,
        name TEXT NOT NULL,
        zone_id INTEGER NOT NULL DEFAULT 1,
        zone_name TEXT NOT NULL DEFAULT 'Zone 1',
        device_type TEXT NOT NULL DEFAULT 'central' CHECK(device_type IN ('central', 'android_box')),
        is_primary INTEGER NOT NULL DEFAULT 1,
        enabled INTEGER NOT NULL DEFAULT 1,
        volume INTEGER NOT NULL DEFAULT 85,
        max_duration_sec INTEGER NOT NULL DEFAULT 10,
        last_seen_at TEXT,
        online INTEGER NOT NULL DEFAULT 0,
        audio_unlocked INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS announcements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal', 'high')),
        audio_file_id INTEGER REFERENCES audio_files(id) ON DELETE SET NULL,
        target_monitors_json TEXT NOT NULL DEFAULT '[1,2,3]',
        target_zones_json TEXT NOT NULL DEFAULT '[1,2]',
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS activity_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL DEFAULT 'info' CHECK(level IN ('info', 'warn', 'error')),
        category TEXT NOT NULL,
        message TEXT NOT NULL,
        details_json TEXT DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_timetable_lookup ON timetable_entries(day_of_week, shift, lesson_number);
      CREATE INDEX IF NOT EXISTS idx_bell_history_exec ON bell_history(executed_at DESC);
      CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs(created_at DESC);
    `
  },
  {
    version: 2,
    name: 'real_timetable_pdf_schema',
    sql: `
      -- Extend classes
      ALTER TABLE classes ADD COLUMN curriculum_type TEXT NOT NULL DEFAULT 'standard';
      ALTER TABLE classes ADD COLUMN is_individual INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE classes ADD COLUMN student_name TEXT NOT NULL DEFAULT '';
      ALTER TABLE classes ADD COLUMN display_name TEXT NOT NULL DEFAULT '';
      ALTER TABLE classes ADD COLUMN class_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL;
      ALTER TABLE classes ADD COLUMN source_file TEXT NOT NULL DEFAULT '';
      ALTER TABLE classes ADD COLUMN source_page INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE classes ADD COLUMN approved INTEGER NOT NULL DEFAULT 1;

      -- Extend monitors
      ALTER TABLE monitors ADD COLUMN display_mode TEXT NOT NULL DEFAULT 'all';
      ALTER TABLE monitors ADD COLUMN grade_min INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE monitors ADD COLUMN grade_max INTEGER NOT NULL DEFAULT 11;
      ALTER TABLE monitors ADD COLUMN font_size TEXT NOT NULL DEFAULT 'md';
      ALTER TABLE monitors ADD COLUMN show_teacher INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE monitors ADD COLUMN show_time INTEGER NOT NULL DEFAULT 1;

      -- Shifts metadata
      CREATE TABLE IF NOT EXISTS shifts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shift_number INTEGER NOT NULL UNIQUE CHECK(shift_number IN (1, 2, 3)),
        name TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        auto_assigned INTEGER NOT NULL DEFAULT 1,
        approved INTEGER NOT NULL DEFAULT 1
      );

      -- Per-class lesson periods (individual start/end times)
      CREATE TABLE IF NOT EXISTS lesson_periods (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        shift INTEGER NOT NULL DEFAULT 1,
        lesson_number INTEGER NOT NULL CHECK(lesson_number BETWEEN 1 AND 12),
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        duration_min INTEGER NOT NULL DEFAULT 45,
        UNIQUE(class_id, lesson_number)
      );

      -- Recreate timetable_entries without 6-lesson limit and with per-entry time/source/flags
      CREATE TABLE IF NOT EXISTS timetable_entries_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 1 AND 6),
        shift INTEGER NOT NULL CHECK(shift IN (1, 2, 3)),
        lesson_number INTEGER NOT NULL CHECK(lesson_number BETWEEN 1 AND 12),
        start_time TEXT NOT NULL DEFAULT '',
        end_time TEXT NOT NULL DEFAULT '',
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
        classroom_id INTEGER REFERENCES classrooms(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'normal' CHECK(status IN ('normal', 'substitution', 'cancelled')),
        substitute_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
        note TEXT DEFAULT '',
        source_file TEXT NOT NULL DEFAULT '',
        source_page INTEGER NOT NULL DEFAULT 0,
        is_flagged INTEGER NOT NULL DEFAULT 0,
        flag_reason TEXT NOT NULL DEFAULT '',
        approved INTEGER NOT NULL DEFAULT 1,
        import_id INTEGER DEFAULT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(class_id, day_of_week, shift, lesson_number)
      );

      INSERT INTO timetable_entries_new
        (id, class_id, day_of_week, shift, lesson_number, subject_id, teacher_id, classroom_id, status, substitute_teacher_id, note, updated_at)
      SELECT id, class_id, day_of_week, shift, lesson_number, subject_id, teacher_id, classroom_id, status, substitute_teacher_id, note, updated_at
      FROM timetable_entries;

      DROP TABLE timetable_entries;
      ALTER TABLE timetable_entries_new RENAME TO timetable_entries;
      CREATE INDEX IF NOT EXISTS idx_timetable_lookup ON timetable_entries(day_of_week, shift, lesson_number);

      -- Lesson groups (multiple teachers/groups within the same lesson)
      CREATE TABLE IF NOT EXISTS lesson_groups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timetable_entry_id INTEGER NOT NULL REFERENCES timetable_entries(id) ON DELETE CASCADE,
        group_number INTEGER NOT NULL DEFAULT 1,
        subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
        teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
        raw_text TEXT NOT NULL DEFAULT ''
      );

      -- Individual schedules
      CREATE TABLE IF NOT EXISTS individual_schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        class_id INTEGER NOT NULL UNIQUE REFERENCES classes(id) ON DELETE CASCADE,
        student_name TEXT NOT NULL,
        supervisor_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
        schedule_type TEXT NOT NULL DEFAULT 'individual',
        source_file TEXT NOT NULL DEFAULT '',
        source_page INTEGER NOT NULL DEFAULT 0
      );

      -- Substitutions history
      CREATE TABLE IF NOT EXISTS substitutions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timetable_entry_id INTEGER NOT NULL REFERENCES timetable_entries(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        original_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
        substitute_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
        reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      -- Import history
      CREATE TABLE IF NOT EXISTS import_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        filename TEXT NOT NULL,
        grade_number INTEGER DEFAULT 0,
        total_classes INTEGER NOT NULL DEFAULT 0,
        total_entries INTEGER NOT NULL DEFAULT 0,
        warnings_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('preview', 'confirmed', 'rolled_back')),
        summary_json TEXT NOT NULL DEFAULT '{}',
        snapshot_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      -- Recreate bell_schedules to support up to 12 lessons and approval status
      CREATE TABLE IF NOT EXISTS bell_schedules_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shift INTEGER NOT NULL CHECK(shift IN (1, 2, 3)),
        lesson_number INTEGER NOT NULL CHECK(lesson_number BETWEEN 1 AND 12),
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        start_sound_id INTEGER REFERENCES audio_files(id) ON DELETE SET NULL,
        end_sound_id INTEGER REFERENCES audio_files(id) ON DELETE SET NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        approved INTEGER NOT NULL DEFAULT 1,
        conflict_note TEXT NOT NULL DEFAULT '',
        UNIQUE(shift, lesson_number)
      );

      INSERT INTO bell_schedules_new (id, shift, lesson_number, start_time, end_time, start_sound_id, end_sound_id, enabled)
      SELECT id, shift, lesson_number, start_time, end_time, start_sound_id, end_sound_id, enabled
      FROM bell_schedules;

      DROP TABLE bell_schedules;
      ALTER TABLE bell_schedules_new RENAME TO bell_schedules;
    `
  },
  {
    version: 3,
    name: 'display_shift_switch_and_pagination_defaults',
    sql: `
      INSERT OR IGNORE INTO settings (key, value) VALUES ('shift_switch_time', '13:00');
      UPDATE monitors SET page_interval_sec = 10 WHERE page_interval_sec IN (12, 15, 18);
      UPDATE monitors SET classes_per_page = 15 WHERE classes_per_page IN (12, 14);
    `
  },
  {
    version: 4,
    name: 'teacher_qr_attendance_schema',
    sql: `
      -- Extend users for Teacher accounts (login via username OR phone, RBAC role='admin'|'teacher')
      ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL;
      ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
      CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);
      CREATE INDEX IF NOT EXISTS idx_users_teacher_id ON users(teacher_id);

      -- 1. TeacherProfiles
      CREATE TABLE IF NOT EXISTS teacher_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        teacher_id INTEGER NOT NULL UNIQUE REFERENCES teachers(id) ON DELETE CASCADE,
        user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
        phone TEXT NOT NULL DEFAULT '',
        username TEXT NOT NULL DEFAULT '',
        department TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      -- 2. TeacherWorkSchedules (individual per-teacher approved work schedule per weekday)
      CREATE TABLE IF NOT EXISTS teacher_work_schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
        day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 1 AND 6),
        work_start_time TEXT NOT NULL,
        work_end_time TEXT NOT NULL,
        grace_minutes INTEGER NOT NULL DEFAULT 5,
        approved INTEGER NOT NULL DEFAULT 1,
        source TEXT NOT NULL DEFAULT 'timetable' CHECK(source IN ('timetable', 'manual')),
        updated_at TEXT NOT NULL,
        UNIQUE(teacher_id, day_of_week)
      );
      CREATE INDEX IF NOT EXISTS idx_teacher_work_sched_day ON teacher_work_schedules(day_of_week, approved);

      -- 3. RegisteredDisplays
      CREATE TABLE IF NOT EXISTS registered_displays (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        monitor_number INTEGER NOT NULL UNIQUE,
        display_uid TEXT NOT NULL UNIQUE,
        school_code TEXT NOT NULL DEFAULT 'GAFUR_GULYAM_KG',
        name TEXT NOT NULL,
        location TEXT NOT NULL DEFAULT '',
        qr_enabled INTEGER NOT NULL DEFAULT 1,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      -- 4. QRTokens (cryptographic server-issued 60s dynamic tokens bound to school + display)
      CREATE TABLE IF NOT EXISTS qr_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT NOT NULL UNIQUE,
        school_code TEXT NOT NULL,
        display_id INTEGER NOT NULL REFERENCES registered_displays(id) ON DELETE CASCADE,
        monitor_number INTEGER NOT NULL,
        issued_at_ms INTEGER NOT NULL,
        expires_at_ms INTEGER NOT NULL,
        issued_at_iso TEXT NOT NULL,
        expires_at_iso TEXT NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0,
        scan_count INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_qr_tokens_exp ON qr_tokens(expires_at_ms);

      -- 5. TeacherAttendance (DB-level UNIQUE(teacher_id, attendance_date) prevents duplicate Check-IN)
      CREATE TABLE IF NOT EXISTS teacher_attendance (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
        attendance_date TEXT NOT NULL,
        scheduled_start TEXT NOT NULL DEFAULT '',
        scheduled_end TEXT NOT NULL DEFAULT '',
        check_in_at TEXT DEFAULT NULL,
        check_in_time TEXT DEFAULT NULL,
        check_out_at TEXT DEFAULT NULL,
        check_out_time TEXT DEFAULT NULL,
        arrival_status TEXT NOT NULL DEFAULT 'pending' CHECK(arrival_status IN ('early', 'on_time', 'late', 'excused', 'absent', 'pending')),
        minutes_delta INTEGER NOT NULL DEFAULT 0,
        check_in_token_id INTEGER REFERENCES qr_tokens(id) ON DELETE SET NULL,
        check_out_token_id INTEGER REFERENCES qr_tokens(id) ON DELETE SET NULL,
        check_in_display_id INTEGER REFERENCES registered_displays(id) ON DELETE SET NULL,
        check_out_display_id INTEGER REFERENCES registered_displays(id) ON DELETE SET NULL,
        is_manual INTEGER NOT NULL DEFAULT 0,
        approved_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(teacher_id, attendance_date)
      );
      CREATE INDEX IF NOT EXISTS idx_teacher_attendance_date ON teacher_attendance(attendance_date, arrival_status);

      -- 6. AttendanceExceptions (excused absences, sick leave, official duty)
      CREATE TABLE IF NOT EXISTS attendance_exceptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
        attendance_date TEXT NOT NULL,
        exception_type TEXT NOT NULL DEFAULT 'excused_absence' CHECK(exception_type IN ('excused_absence', 'sick_leave', 'official_duty', 'approved_late')),
        reason TEXT NOT NULL DEFAULT '',
        approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        UNIQUE(teacher_id, attendance_date)
      );

      -- 7. AttendanceSettings (singleton configuration row)
      CREATE TABLE IF NOT EXISTS attendance_settings (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        school_code TEXT NOT NULL DEFAULT 'GAFUR_GULYAM_KG',
        public_base_url TEXT NOT NULL DEFAULT '',
        qr_ttl_seconds INTEGER NOT NULL DEFAULT 60,
        availability_start TEXT NOT NULL DEFAULT '06:00',
        availability_end TEXT NOT NULL DEFAULT '18:00',
        early_threshold_min INTEGER NOT NULL DEFAULT 10,
        late_grace_min INTEGER NOT NULL DEFAULT 5,
        require_school_network INTEGER NOT NULL DEFAULT 0,
        allowed_ip_prefixes TEXT NOT NULL DEFAULT '192.168.,10.,172.16.,127.0.0.1,::1,::ffff:127.0.0.1,::ffff:192.168.,::ffff:10.',
        updated_at TEXT NOT NULL
      );

      INSERT OR IGNORE INTO attendance_settings (id, updated_at)
      VALUES (1, datetime('now'));

      -- 8. AttendanceAuditLogs
      CREATE TABLE IF NOT EXISTS attendance_audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        actor_role TEXT NOT NULL DEFAULT 'system',
        teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
        monitor_number INTEGER DEFAULT NULL,
        ip_address TEXT NOT NULL DEFAULT '',
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_attendance_audit_created ON attendance_audit_logs(created_at DESC);
    `
  },
  {
    version: 5,
    name: 'production_rbac_roles_and_hardening',
    sql: `
      -- 1. Roles table (Super Admin, Director, Academic Head, Teacher, Display Client)
      CREATE TABLE IF NOT EXISTS roles (
        code TEXT PRIMARY KEY,
        name_ky TEXT NOT NULL,
        name_uz TEXT NOT NULL,
        name_ru TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT ''
      );

      INSERT OR IGNORE INTO roles (code, name_ky, name_uz, name_ru, description) VALUES
        ('super_admin', 'Супер Администратор', 'Super Administrator', 'Супер Администратор', 'Толук системалык укуктар'),
        ('director', 'Мектеп директору', 'Maktab direktori', 'Директор школы', 'Башкаруу, отчёттор жана бекитүү укуктары'),
        ('academic_head', 'Окуу бөлүмүнүн башчысы (Завуч)', 'Oʻquv ishlari boʻyicha direktor oʻrinbosari', 'Завуч', 'Жадыбал, алмаштыруу жана катышуу башкаруусу'),
        ('teacher', 'Мугалим', 'Oʻqituvchi', 'Учитель', 'Жеке QR катышуу каттоосу (Check-IN / Check-OUT)'),
        ('display_client', 'Экран клиенти', 'Ekran klienti', 'Клиент экрана', 'Коомдук Smart TV окуу режими');

      -- 2. Expand attendance_exceptions to include vacation and business_trip while preserving existing rows
      CREATE TABLE IF NOT EXISTS attendance_exceptions_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
        attendance_date TEXT NOT NULL,
        exception_type TEXT NOT NULL DEFAULT 'excused_absence'
          CHECK(exception_type IN ('excused_absence', 'sick_leave', 'vacation', 'business_trip', 'official_duty', 'approved_late')),
        reason TEXT NOT NULL DEFAULT '',
        approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        UNIQUE(teacher_id, attendance_date)
      );

      INSERT OR IGNORE INTO attendance_exceptions_new (id, teacher_id, attendance_date, exception_type, reason, approved_by, created_at)
      SELECT id, teacher_id, attendance_date, exception_type, reason, approved_by, created_at
      FROM attendance_exceptions;

      DROP TABLE attendance_exceptions;
      ALTER TABLE attendance_exceptions_new RENAME TO attendance_exceptions;

      -- 3. Additional performance indexes for low-power Smart TVs and concurrent QR scans
      CREATE INDEX IF NOT EXISTS idx_timetable_class_day ON timetable_entries(class_id, day_of_week, lesson_number);
      CREATE INDEX IF NOT EXISTS idx_lesson_periods_class ON lesson_periods(class_id, lesson_number);
      CREATE INDEX IF NOT EXISTS idx_qr_tokens_hash_exp ON qr_tokens(token_hash, expires_at_ms);
      CREATE INDEX IF NOT EXISTS idx_attendance_teacher_date ON teacher_attendance(teacher_id, attendance_date DESC);
      CREATE INDEX IF NOT EXISTS idx_audit_event_created ON attendance_audit_logs(event_type, created_at DESC);
    `
  },
  {
    version: 6,
    name: 'grade_based_pagination_groups',
    sql: `
      ALTER TABLE monitors ADD COLUMN grade_groups_json TEXT NOT NULL DEFAULT '[[11,10],[9,8],[7],[5]]';
      UPDATE monitors SET grade_groups_json = '[[11,10],[9,8],[7],[5],[4,3],[2,1]]' WHERE monitor_number = 1;
      UPDATE monitors SET grade_groups_json = '[[5],[4,3],[2,1]]' WHERE monitor_number = 2;
      UPDATE monitors SET grade_min = 5, grade_max = 11, grade_groups_json = '[[11,10],[9,8],[7],[5]]' WHERE monitor_number = 3;
    `
  },
  {
    version: 7,
    name: 'monitor_1_upper_grade_groups_default',
    sql: `
      UPDATE monitors SET display_mode = 'grades', grade_min = 5, grade_max = 11, grade_groups_json = '[[11,10],[9,8],[7],[5]]' WHERE monitor_number = 1;
    `
  },
  {
    version: 8,
    name: 'document_approval_versions',
    sql: `
      CREATE TABLE documents (
        id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id),
        title TEXT NOT NULL
      );
      CREATE TABLE document_versions (
        document_id INTEGER NOT NULL REFERENCES documents(id), version INTEGER NOT NULL,
        filename TEXT NOT NULL, content BLOB NOT NULL,
        submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        approved_by INTEGER REFERENCES users(id), approved_at TEXT,
        PRIMARY KEY (document_id, version)
      );
    `
  },
  {
    version: 9,
    name: 'scheduled_bell_audio_receipts',
    sql: `
      CREATE TABLE bell_history_v9 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exec_key TEXT UNIQUE,
        shift INTEGER NOT NULL,
        lesson_number INTEGER NOT NULL,
        bell_type TEXT NOT NULL CHECK(bell_type IN ('start', 'end', 'manual', 'test', 'announcement')),
        scheduled_time TEXT NOT NULL,
        executed_at TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('sent', 'played', 'skipped', 'stopped', 'error')),
        zones_json TEXT NOT NULL DEFAULT '[]',
        audio_file_id INTEGER REFERENCES audio_files(id) ON DELETE SET NULL,
        triggered_by TEXT NOT NULL DEFAULT 'scheduler',
        target_devices_json TEXT NOT NULL DEFAULT '[]'
      );
      INSERT INTO bell_history_v9 (id, exec_key, shift, lesson_number, bell_type, scheduled_time, executed_at, status, zones_json, audio_file_id, triggered_by)
        SELECT id, exec_key, shift, lesson_number, bell_type, scheduled_time, executed_at, status, zones_json, audio_file_id, triggered_by FROM bell_history;
      DROP TABLE bell_history;
      ALTER TABLE bell_history_v9 RENAME TO bell_history;
    `
  },
  {
    version: 10,
    name: 'grade_pages_individual_8s_rotation',
    sql: `
      UPDATE monitors SET display_mode = 'all', grade_min = 1, grade_max = 11, page_interval_sec = 8, classes_per_page = 12, grade_groups_json = '[[11,10],[9],[8],[7],[5],[4],[3],[2],[1]]' WHERE monitor_number = 1;
      UPDATE monitors SET display_mode = 'grades', grade_min = 1, grade_max = 5, page_interval_sec = 8, classes_per_page = 12, grade_groups_json = '[[5],[4],[3],[2],[1]]' WHERE monitor_number = 2;
      UPDATE monitors SET display_mode = 'grades', grade_min = 5, grade_max = 11, page_interval_sec = 8, classes_per_page = 12, grade_groups_json = '[[11,10],[9],[8],[7],[5]]' WHERE monitor_number = 3;
    `
  },
  {
    version: 11,
    name: 'official_lesson_regulation',
    sql: `
      UPDATE bell_schedules SET start_time = '08:00', end_time = '08:45' WHERE shift = 1 AND lesson_number = 1;
      UPDATE bell_schedules SET start_time = '08:50', end_time = '09:35' WHERE shift = 1 AND lesson_number = 2;
      UPDATE bell_schedules SET start_time = '09:40', end_time = '10:25' WHERE shift = 1 AND lesson_number = 3;
      UPDATE bell_schedules SET start_time = '10:35', end_time = '11:20' WHERE shift = 1 AND lesson_number = 4;
      UPDATE bell_schedules SET start_time = '11:25', end_time = '12:10' WHERE shift = 1 AND lesson_number = 5;
      UPDATE bell_schedules SET start_time = '12:15', end_time = '13:00' WHERE shift = 1 AND lesson_number = 6;
      UPDATE bell_schedules SET start_time = '13:00', end_time = '13:45' WHERE shift = 2 AND lesson_number = 1;
      UPDATE bell_schedules SET start_time = '13:50', end_time = '14:35' WHERE shift = 2 AND lesson_number = 2;
      UPDATE bell_schedules SET start_time = '14:40', end_time = '15:20' WHERE shift = 2 AND lesson_number = 3;
      UPDATE bell_schedules SET start_time = '15:25', end_time = '16:05' WHERE shift = 2 AND lesson_number = 4;
      UPDATE bell_schedules SET start_time = '16:10', end_time = '16:50' WHERE shift = 2 AND lesson_number = 5;
      UPDATE bell_schedules SET start_time = '16:55', end_time = '17:35' WHERE shift = 2 AND lesson_number = 6;
    `
  },
  {
    version: 12,
    name: 'performance_indexes',
    sql: `
      CREATE INDEX IF NOT EXISTS idx_tt_day_shift_class_lesson ON timetable_entries(day_of_week, shift, class_id, lesson_number);
      CREATE INDEX IF NOT EXISTS idx_lg_entry ON lesson_groups(timetable_entry_id);
      CREATE INDEX IF NOT EXISTS idx_lp_class_lesson ON lesson_periods(class_id, lesson_number);
      CREATE INDEX IF NOT EXISTS idx_classes_display ON classes(approved, is_individual, shift, grade);
    `
  },
  {
    version: 13,
    name: 'android_monitor_pairing_fields',
    sql: `
      ALTER TABLE monitors ADD COLUMN pairing_code TEXT NOT NULL DEFAULT '';
      ALTER TABLE monitors ADD COLUMN device_name TEXT NOT NULL DEFAULT '';
      ALTER TABLE monitors ADD COLUMN apk_version TEXT NOT NULL DEFAULT '';
      ALTER TABLE monitors ADD COLUMN android_version TEXT NOT NULL DEFAULT '';
      ALTER TABLE monitors ADD COLUMN theme_mode TEXT NOT NULL DEFAULT 'auto';
      ALTER TABLE monitors ADD COLUMN volume INTEGER NOT NULL DEFAULT 85;
      ALTER TABLE monitors ADD COLUMN is_bell_speaker INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE monitors ADD COLUMN approved INTEGER NOT NULL DEFAULT 1;
      UPDATE monitors SET is_bell_speaker = 1 WHERE monitor_number = 1;
    `
  }
];

function runMigrations(db: CompatDatabase) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<number>(
    (db.prepare('SELECT version FROM migrations').all() as Array<{ version: number }>).map(r => r.version)
  );

  for (const m of MIGRATIONS) {
    if (!applied.has(m.version)) {
      const tx = db.transaction(() => {
        db.exec(m.sql);
        db.prepare('INSERT INTO migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
          m.version,
          m.name,
          getBishkekNow().iso
        );
      });
      tx();
    }
  }
}

export function logActivity(
  db: CompatDatabase,
  level: 'info' | 'warn' | 'error',
  category: string,
  message: string,
  details: unknown = {}
) {
  try {
    db.prepare(
      'INSERT INTO activity_logs (level, category, message, details_json, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(level, category, message, JSON.stringify(details), getBishkekNow().iso);
  } catch {
    // ignore logging failure
  }
}

export function getSetting(db: CompatDatabase, key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setSetting(db: CompatDatabase, key: string, value: string) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value
  );
}
