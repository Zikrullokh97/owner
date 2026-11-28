import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import * as XLSX from 'xlsx';
import type { Server as SocketIOServer } from 'socket.io';
import type { CompatDatabase } from '../sqliteCompat.js';
import { hashPassword, requireAdmin, requireSuperOrDirector, type AuthenticatedRequest } from '../auth.js';
import { BellEngine } from '../bellEngine.js';
import { DB_PATH, UPLOADS_DIR } from '../config.js';
import { getSetting, logActivity, reloadDb, setSetting } from '../db.js';
import { computeShiftStatus, getBellSchedulesWithFiles } from '../scheduleHelper.js';
import { getBishkekNow } from '../timeUtils.js';
import { extractPdfSchedule, type ExtractedPdfResult } from '../pdfExtractor.js';
import { importPdfResultToDb } from '../realDataLoader.js';

function isValidAudioBuffer(buf: Buffer, ext: string): boolean {
  if (buf.length < 12) return false;
  if (ext === '.wav') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE';
  }
  if (ext === '.mp3') {
    const id3 = buf.subarray(0, 3).toString('ascii') === 'ID3';
    const frameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    return id3 || frameSync;
  }
  return false;
}

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 } // 25MB max
});

export function createAdminRouter(
  getDbRef: () => CompatDatabase,
  io: SocketIOServer,
  bellEngine: BellEngine
): Router {
  const router = Router();
  router.use(requireAdmin);

  const broadcastDisplayUpdate = () => {
    io.to('displays').emit('display:refresh');
  };
  const broadcastAudioSync = () => {
    io.to('audio_clients').emit('audio:sync');
  };

  // 1. Dashboard Summary (all statistics calculated from actual imported data)
  router.get('/dashboard', (_req, res) => {
    const db = getDbRef();
    const status = computeShiftStatus(db);
    const totalClasses = (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c;
    const totalTeachers = (db.prepare('SELECT COUNT(*) as c FROM teachers').get() as { c: number }).c;
    const totalSubjects = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;
    const totalEntries = (db.prepare('SELECT COUNT(*) as c FROM timetable_entries').get() as { c: number }).c;
    const warningsCount = (db.prepare('SELECT COUNT(*) as c FROM timetable_entries WHERE is_flagged = 1').get() as { c: number }).c;
    const dayOfWeek = status.now.dayOfWeek >= 1 && status.now.dayOfWeek <= 6 ? status.now.dayOfWeek : 1;
    const activeLessonsCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM timetable_entries
           WHERE day_of_week = ? AND status != 'cancelled'
             AND start_time != '' AND end_time != ''
             AND start_time <= ? AND end_time > ?`
        )
        .get(dayOfWeek, status.now.hhmm, status.now.hhmm) as { c: number }
    ).c;

    const monitors = db.prepare('SELECT * FROM monitors ORDER BY monitor_number ASC').all() as Array<Record<string, unknown>>;
    const audioDevices = db.prepare('SELECT * FROM audio_devices ORDER BY device_number ASC').all() as Array<Record<string, unknown>>;
    const recentLogs = db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 20').all();
    const recentBells = db.prepare('SELECT * FROM bell_history ORDER BY id DESC LIMIT 10').all();

    res.json({
      schoolName: getSetting(db, 'school_name'),
      bellsEnabled: getSetting(db, 'bells_enabled', '1') === '1',
      totalClasses,
      totalTeachers,
      totalSubjects,
      totalEntries,
      warningsCount,
      activeLessonsCount,
      shiftStatus: status,
      monitors,
      audioDevices,
      connectedMonitors: monitors.filter(m => m.online === 1).length,
      connectedAudioDevices: audioDevices.filter(a => a.online === 1).length,
      recentLogs,
      recentBells
    });
  });

  // 2. Classes CRUD
  router.get('/classes', (_req, res) => {
    const db = getDbRef();
    res.json(db.prepare('SELECT * FROM classes ORDER BY shift ASC, display_order ASC, name ASC').all());
  });

  router.post('/classes', (req, res) => {
    const db = getDbRef();
    const { name, grade, shift, student_count, display_order } = req.body || {};
    if (!name || ![1, 2, 3].includes(Number(shift))) {
      res.status(400).json({ error: 'Name and valid shift (1-3) required' });
      return;
    }
    const count = (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c;
    if (count >= 120) {
      res.status(400).json({ error: 'Maximum 120 classes supported' });
      return;
    }
    try {
      const r = db
        .prepare('INSERT INTO classes (name, grade, shift, student_count, display_order) VALUES (?, ?, ?, ?, ?)')
        .run(String(name).trim(), Number(grade || 1), Number(shift), Number(student_count || 28), Number(display_order || count + 1));
      broadcastDisplayUpdate();
      res.json({ id: Number(r.lastInsertRowid) });
    } catch (e: unknown) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.patch('/classes/:id', (req, res) => {
    const db = getDbRef();
    const { name, grade, shift, student_count, display_order } = req.body || {};
    db.prepare('UPDATE classes SET name = ?, grade = ?, shift = ?, student_count = ?, display_order = ? WHERE id = ?').run(
      String(name).trim(),
      Number(grade),
      Number(shift),
      Number(student_count),
      Number(display_order || 0),
      Number(req.params.id)
    );
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  router.delete('/classes/:id', (req, res) => {
    const db = getDbRef();
    db.prepare('DELETE FROM classes WHERE id = ?').run(Number(req.params.id));
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  // 3. Subjects CRUD
  router.get('/subjects', (_req, res) => {
    res.json(getDbRef().prepare('SELECT * FROM subjects ORDER BY name ASC').all());
  });

  router.post('/subjects', (req, res) => {
    const db = getDbRef();
    const { name, short_name, color } = req.body || {};
    if (!name) {
      res.status(400).json({ error: 'Subject name is required' });
      return;
    }
    try {
      const r = db
        .prepare('INSERT INTO subjects (name, short_name, color) VALUES (?, ?, ?)')
        .run(String(name).trim(), String(short_name || name).trim(), String(color || '#3B82F6'));
      res.json({ id: Number(r.lastInsertRowid) });
    } catch (e: unknown) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.patch('/subjects/:id', (req, res) => {
    const { name, short_name, color } = req.body || {};
    getDbRef()
      .prepare('UPDATE subjects SET name = ?, short_name = ?, color = ? WHERE id = ?')
      .run(String(name).trim(), String(short_name).trim(), String(color || '#3B82F6'), Number(req.params.id));
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  router.delete('/subjects/:id', (req, res) => {
    getDbRef().prepare('DELETE FROM subjects WHERE id = ?').run(Number(req.params.id));
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  // 4. Teachers CRUD
  router.get('/teachers', (_req, res) => {
    res.json(getDbRef().prepare('SELECT * FROM teachers ORDER BY full_name ASC').all());
  });

  router.post('/teachers', (req, res) => {
    const { full_name, short_name, phone } = req.body || {};
    if (!full_name) {
      res.status(400).json({ error: 'Teacher name is required' });
      return;
    }
    try {
      const r = getDbRef()
        .prepare('INSERT INTO teachers (full_name, short_name, phone) VALUES (?, ?, ?)')
        .run(String(full_name).trim(), String(short_name || full_name).trim(), String(phone || ''));
      res.json({ id: Number(r.lastInsertRowid) });
    } catch (e: unknown) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.patch('/teachers/:id', (req, res) => {
    const { full_name, short_name, phone } = req.body || {};
    getDbRef()
      .prepare('UPDATE teachers SET full_name = ?, short_name = ?, phone = ? WHERE id = ?')
      .run(String(full_name).trim(), String(short_name).trim(), String(phone || ''), Number(req.params.id));
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  router.delete('/teachers/:id', (req, res) => {
    getDbRef().prepare('DELETE FROM teachers WHERE id = ?').run(Number(req.params.id));
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  // 5. Classrooms CRUD
  router.get('/classrooms', (_req, res) => {
    res.json(getDbRef().prepare('SELECT * FROM classrooms ORDER BY name ASC').all());
  });

  router.post('/classrooms', (req, res) => {
    const { name, building, floor, capacity } = req.body || {};
    if (!name) {
      res.status(400).json({ error: 'Classroom name is required' });
      return;
    }
    try {
      const r = getDbRef()
        .prepare('INSERT INTO classrooms (name, building, floor, capacity) VALUES (?, ?, ?, ?)')
        .run(String(name).trim(), String(building || 'Башкы корпус'), Number(floor || 1), Number(capacity || 30));
      res.json({ id: Number(r.lastInsertRowid) });
    } catch (e: unknown) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.patch('/classrooms/:id', (req, res) => {
    const { name, building, floor, capacity } = req.body || {};
    getDbRef()
      .prepare('UPDATE classrooms SET name = ?, building = ?, floor = ?, capacity = ? WHERE id = ?')
      .run(String(name).trim(), String(building || ''), Number(floor || 1), Number(capacity || 30), Number(req.params.id));
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  router.delete('/classrooms/:id', (req, res) => {
    getDbRef().prepare('DELETE FROM classrooms WHERE id = ?').run(Number(req.params.id));
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  // 6. Timetable CRUD + Conflict Validation
  router.get('/timetable', (req, res) => {
    const db = getDbRef();
    const shift = Number(req.query.shift || 1);
    const day = Number(req.query.day || 1);
    const entries = db
      .prepare(
        `SELECT t.*,
                c.name AS class_name,
                s.name AS subject_name, s.short_name AS subject_short, s.color AS subject_color,
                tr.full_name AS teacher_name, tr.short_name AS teacher_short,
                str.full_name AS sub_teacher_name, str.short_name AS sub_teacher_short,
                r.name AS room_name
         FROM timetable_entries t
         JOIN classes c ON c.id = t.class_id
         LEFT JOIN subjects s ON s.id = t.subject_id
         LEFT JOIN teachers tr ON tr.id = t.teacher_id
         LEFT JOIN teachers str ON str.id = t.substitute_teacher_id
         LEFT JOIN classrooms r ON r.id = t.classroom_id
         WHERE t.shift = ? AND t.day_of_week = ?`
      )
      .all(shift, day);
    res.json(entries);
  });

  router.put('/timetable', (req, res) => {
    const db = getDbRef();
    const {
      class_id,
      day_of_week,
      shift,
      lesson_number,
      subject_id,
      teacher_id,
      classroom_id,
      status = 'normal',
      substitute_teacher_id = null,
      note = '',
      start_time = '',
      end_time = ''
    } = req.body || {};

    if (!class_id || !day_of_week || !shift || !lesson_number) {
      res.status(400).json({ error: 'class_id, day_of_week, shift, and lesson_number are required' });
      return;
    }

    const effectiveTeacherId = status === 'substitution' && substitute_teacher_id ? Number(substitute_teacher_id) : teacher_id ? Number(teacher_id) : null;

    // Conflict validation (skip if cancelled)
    if (status !== 'cancelled') {
      if (effectiveTeacherId) {
        const teacherConflict = db
          .prepare(
            `SELECT c.name AS class_name
             FROM timetable_entries t
             JOIN classes c ON c.id = t.class_id
             WHERE t.day_of_week = ? AND t.shift = ? AND t.lesson_number = ?
               AND t.class_id != ? AND t.status != 'cancelled'
               AND (CASE WHEN t.status = 'substitution' AND t.substitute_teacher_id IS NOT NULL THEN t.substitute_teacher_id ELSE t.teacher_id END) = ?`
          )
          .get(Number(day_of_week), Number(shift), Number(lesson_number), Number(class_id), effectiveTeacherId) as
          | { class_name: string }
          | undefined;

        if (teacherConflict) {
          res.status(409).json({
            error: `Конфликт: Бул мугалим ошол эле убакта "${teacherConflict.class_name}" классында сабак өтөт!`,
            conflictType: 'teacher',
            conflictClass: teacherConflict.class_name
          });
          return;
        }
      }

      if (classroom_id) {
        const roomConflict = db
          .prepare(
            `SELECT c.name AS class_name
             FROM timetable_entries t
             JOIN classes c ON c.id = t.class_id
             WHERE t.day_of_week = ? AND t.shift = ? AND t.lesson_number = ?
               AND t.class_id != ? AND t.status != 'cancelled'
               AND t.classroom_id = ?`
          )
          .get(Number(day_of_week), Number(shift), Number(lesson_number), Number(class_id), Number(classroom_id)) as
          | { class_name: string }
          | undefined;

        if (roomConflict) {
          res.status(409).json({
            error: `Конфликт: Бул кабинет ошол эле убакта "${roomConflict.class_name}" классына бекитилген!`,
            conflictType: 'classroom',
            conflictClass: roomConflict.class_name
          });
          return;
        }
      }
    }

    const nowIso = getBishkekNow().iso;
    db.prepare(
      `INSERT INTO timetable_entries
        (class_id, day_of_week, shift, lesson_number, start_time, end_time, subject_id, teacher_id, classroom_id, status, substitute_teacher_id, note, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(class_id, day_of_week, shift, lesson_number) DO UPDATE SET
        start_time = COALESCE(NULLIF(excluded.start_time, ''), timetable_entries.start_time),
        end_time = COALESCE(NULLIF(excluded.end_time, ''), timetable_entries.end_time),
        subject_id = excluded.subject_id,
        teacher_id = excluded.teacher_id,
        classroom_id = excluded.classroom_id,
        status = excluded.status,
        substitute_teacher_id = excluded.substitute_teacher_id,
        note = excluded.note,
        updated_at = excluded.updated_at`
    ).run(
      Number(class_id),
      Number(day_of_week),
      Number(shift),
      Number(lesson_number),
      String(start_time || ''),
      String(end_time || ''),
      subject_id ? Number(subject_id) : null,
      teacher_id ? Number(teacher_id) : null,
      classroom_id ? Number(classroom_id) : null,
      status,
      substitute_teacher_id ? Number(substitute_teacher_id) : null,
      String(note || ''),
      nowIso
    );

    broadcastDisplayUpdate();
    logActivity(db, 'info', 'timetable', `Жадыбал жаңыртылды (Смена ${shift}, Күн ${day_of_week}, Сабак ${lesson_number})`, {
      class_id,
      status
    });
    res.json({ ok: true });
  });

  router.delete('/timetable/:id', (req, res) => {
    const db = getDbRef();
    db.prepare('DELETE FROM timetable_entries WHERE id = ?').run(Number(req.params.id));
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  // 7. Excel Export & Import (SheetJS)
  router.get('/timetable/export', (_req, res) => {
    const db = getDbRef();
    const rows = db
      .prepare(
        `SELECT c.name AS "Class",
                t.shift AS "Shift",
                t.day_of_week AS "Day",
                t.lesson_number AS "Lesson",
                COALESCE(s.name, '') AS "Subject",
                COALESCE(tr.full_name, '') AS "Teacher",
                COALESCE(r.name, '') AS "Classroom",
                t.status AS "Status",
                COALESCE(str.full_name, '') AS "SubstituteTeacher",
                COALESCE(t.note, '') AS "Note"
         FROM timetable_entries t
         JOIN classes c ON c.id = t.class_id
         LEFT JOIN subjects s ON s.id = t.subject_id
         LEFT JOIN teachers tr ON tr.id = t.teacher_id
         LEFT JOIN teachers str ON str.id = t.substitute_teacher_id
         LEFT JOIN classrooms r ON r.id = t.classroom_id
         ORDER BY t.shift ASC, c.display_order ASC, t.day_of_week ASC, t.lesson_number ASC`
      )
      .all();

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Timetable');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="edusphere-timetable.xlsx"');
    res.send(buf);
  });

  router.get('/timetable/template', (_req, res) => {
    const sample = [
      {
        Class: '9А',
        Shift: 1,
        Day: 1,
        Lesson: 1,
        Subject: 'Алгебра',
        Teacher: 'Нурдинов А. Н.',
        Classroom: '101',
        Status: 'normal',
        SubstituteTeacher: '',
        Note: ''
      }
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(sample);
    XLSX.utils.book_append_sheet(wb, ws, 'Timetable');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="edusphere-timetable-template.xlsx"');
    res.send(buf);
  });

  router.post('/timetable/import', memoryUpload.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Excel file is required' });
      return;
    }
    const db = getDbRef();
    try {
      const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) {
        res.status(400).json({ error: 'Empty workbook' });
        return;
      }
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName]);
      const nowIso = getBishkekNow().iso;

      let imported = 0;
      const errors: string[] = [];

      const tx = db.transaction(() => {
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const className = String(r.Class || r['Класс'] || '').trim();
          const shift = Number(r.Shift || r['Смена'] || 1);
          const day = Number(r.Day || r['Күн'] || 0);
          const lesson = Number(r.Lesson || r['Сабак'] || 0);
          const subjectName = String(r.Subject || r['Предмет'] || '').trim();
          const teacherName = String(r.Teacher || r['Мугалим'] || '').trim();
          const roomName = String(r.Classroom || r['Кабинет'] || '').trim();
          const statusRaw = String(r.Status || 'normal').trim().toLowerCase();
          const status = ['normal', 'substitution', 'cancelled'].includes(statusRaw) ? statusRaw : 'normal';
          const subTeacherName = String(r.SubstituteTeacher || '').trim();
          const note = String(r.Note || '').trim();

          if (!className || day < 1 || day > 6 || lesson < 1 || lesson > 12 || ![1, 2, 3].includes(shift)) {
            errors.push(`Row ${i + 2}: Invalid class/shift/day/lesson`);
            continue;
          }

          // Ensure class exists
          let cls = db.prepare('SELECT id FROM classes WHERE name = ?').get(className) as { id: number } | undefined;
          if (!cls) {
            const grade = parseInt(className, 10) || 1;
            const cr = db
              .prepare('INSERT INTO classes (name, grade, shift, student_count, display_order) VALUES (?, ?, ?, 28, 99)')
              .run(className, grade, shift);
            cls = { id: Number(cr.lastInsertRowid) };
          }

          let subjId: number | null = null;
          if (subjectName) {
            let s = db.prepare('SELECT id FROM subjects WHERE name = ?').get(subjectName) as { id: number } | undefined;
            if (!s) {
              const sr = db
                .prepare('INSERT INTO subjects (name, short_name, color) VALUES (?, ?, ?)')
                .run(subjectName, subjectName.slice(0, 10), '#3B82F6');
              s = { id: Number(sr.lastInsertRowid) };
            }
            subjId = s.id;
          }

          const ensureTeacher = (tName: string): number | null => {
            if (!tName) return null;
            let t = db.prepare('SELECT id FROM teachers WHERE full_name = ?').get(tName) as { id: number } | undefined;
            if (!t) {
              const tr = db
                .prepare('INSERT INTO teachers (full_name, short_name, phone) VALUES (?, ?, ?)')
                .run(tName, tName.slice(0, 14), '');
              t = { id: Number(tr.lastInsertRowid) };
            }
            return t.id;
          };

          const teacherId = ensureTeacher(teacherName);
          const subTeacherId = ensureTeacher(subTeacherName);

          let roomId: number | null = null;
          if (roomName) {
            let rm = db.prepare('SELECT id FROM classrooms WHERE name = ?').get(roomName) as { id: number } | undefined;
            if (!rm) {
              const rr = db.prepare('INSERT INTO classrooms (name, building, floor, capacity) VALUES (?, ?, 1, 30)').run(roomName, 'Башкы корпус');
              rm = { id: Number(rr.lastInsertRowid) };
            }
            roomId = rm.id;
          }

          db.prepare(
            `INSERT INTO timetable_entries
              (class_id, day_of_week, shift, lesson_number, subject_id, teacher_id, classroom_id, status, substitute_teacher_id, note, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(class_id, day_of_week, shift, lesson_number) DO UPDATE SET
              subject_id = excluded.subject_id,
              teacher_id = excluded.teacher_id,
              classroom_id = excluded.classroom_id,
              status = excluded.status,
              substitute_teacher_id = excluded.substitute_teacher_id,
              note = excluded.note,
              updated_at = excluded.updated_at`
          ).run(cls.id, day, shift, lesson, subjId, teacherId, roomId, status, subTeacherId, note, nowIso);
          imported++;
        }
      });

      tx();
      broadcastDisplayUpdate();
      logActivity(db, 'info', 'timetable', `Excel аркылуу ${imported} сабак импорттолду`, { errorsCount: errors.length });
      res.json({ imported, errors });
    } catch (e: unknown) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  // 8. Bell Schedules & Holidays
  router.get('/bells/schedules', (_req, res) => {
    res.json(getBellSchedulesWithFiles(getDbRef()));
  });

  router.put('/bells/schedules', (req, res) => {
    const db = getDbRef();
    const { schedules } = req.body || {};
    if (!Array.isArray(schedules)) {
      res.status(400).json({ error: 'schedules array required' });
      return;
    }
    const stmt = db.prepare(
      `INSERT INTO bell_schedules (shift, lesson_number, start_time, end_time, start_sound_id, end_sound_id, enabled, approved)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(shift, lesson_number) DO UPDATE SET
        start_time = excluded.start_time,
        end_time = excluded.end_time,
        start_sound_id = excluded.start_sound_id,
        end_sound_id = excluded.end_sound_id,
        enabled = excluded.enabled,
        approved = excluded.approved`
    );
    const tx = db.transaction(() => {
      for (const s of schedules) {
        stmt.run(
          Number(s.shift),
          Number(s.lesson_number),
          s.start_time,
          s.end_time,
          s.start_sound_id || null,
          s.end_sound_id || null,
          s.enabled ? 1 : 0,
          s.approved !== undefined ? (s.approved ? 1 : 0) : 1
        );
      }
    });
    tx();
    broadcastAudioSync();
    broadcastDisplayUpdate();
    logActivity(db, 'info', 'bell', 'Коңгуроо жадыбалы жаңыртылды');
    res.json({ ok: true });
  });

  router.get('/bells/holidays', (_req, res) => {
    res.json(getDbRef().prepare('SELECT * FROM holiday_exceptions ORDER BY date ASC').all());
  });

  router.post('/bells/holidays', (req, res) => {
    const db = getDbRef();
    const { date, title, shift = 0, is_working_day = 0 } = req.body || {};
    if (!date || !title) {
      res.status(400).json({ error: 'date and title required' });
      return;
    }
    try {
      const r = db
        .prepare('INSERT INTO holiday_exceptions (date, title, shift, is_working_day) VALUES (?, ?, ?, ?)')
        .run(String(date), String(title), Number(shift), is_working_day ? 1 : 0);
      broadcastAudioSync();
      broadcastDisplayUpdate();
      res.json({ id: Number(r.lastInsertRowid) });
    } catch (e: unknown) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.delete('/bells/holidays/:id', (req, res) => {
    getDbRef().prepare('DELETE FROM holiday_exceptions WHERE id = ?').run(Number(req.params.id));
    broadcastAudioSync();
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  // 9. Bell Controls & History
  router.post('/bells/manual', (req, res) => {
    const { bellType = 'start', targetZones, audioFileId } = req.body || {};
    const result = bellEngine.triggerManualOrTest('manual', bellType, targetZones, audioFileId, 'admin');
    res.json(result);
  });

  router.post('/bells/test', (req, res) => {
    const { bellType = 'start', targetZones, audioFileId } = req.body || {};
    const result = bellEngine.triggerManualOrTest('test', bellType, targetZones, audioFileId, 'admin');
    res.json(result);
  });

  router.post('/bells/stop', (_req, res) => {
    bellEngine.emergencyStop('admin');
    res.json({ ok: true });
  });

  router.get('/bells/history', (_req, res) => {
    res.json(getDbRef().prepare('SELECT * FROM bell_history ORDER BY id DESC LIMIT 100').all());
  });

  // 10. Audio Files Upload (MP3/WAV with magic bytes validation)
  router.get('/audio/files', (_req, res) => {
    res.json(getDbRef().prepare('SELECT * FROM audio_files ORDER BY id DESC').all());
  });

  router.post('/audio/upload', memoryUpload.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Audio file is required' });
      return;
    }
    const ext = path.extname(req.file.originalname).toLowerCase();
    if (ext !== '.mp3' && ext !== '.wav') {
      res.status(400).json({ error: 'Only .mp3 and .wav files are allowed' });
      return;
    }
    if (!isValidAudioBuffer(req.file.buffer, ext)) {
      res.status(400).json({ error: 'Invalid audio file signature (magic bytes mismatch)' });
      return;
    }

    const safeBase = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
    const filename = `${Date.now()}_${safeBase}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), req.file.buffer);

    const category = ['bell_start', 'bell_end', 'announcement'].includes(String(req.body?.category))
      ? String(req.body.category)
      : 'bell_start';
    const name = String(req.body?.name || req.file.originalname).trim();
    const mimeType = ext === '.mp3' ? 'audio/mpeg' : 'audio/wav';

    const db = getDbRef();
    const r = db
      .prepare(
        `INSERT INTO audio_files (name, original_name, filename, mime_type, size_bytes, category, duration_sec, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(name, req.file.originalname, filename, mimeType, req.file.size, category, 5, getBishkekNow().iso);

    broadcastAudioSync();
    logActivity(db, 'info', 'audio', `Жаңы аудио файл жүктөлдү: ${name}`);
    res.json({ id: Number(r.lastInsertRowid), filename });
  });

  router.delete('/audio/files/:id', (req, res) => {
    const db = getDbRef();
    const file = db.prepare('SELECT * FROM audio_files WHERE id = ?').get(Number(req.params.id)) as
      | { filename: string }
      | undefined;
    if (file && !file.filename.startsWith('default-bell-')) {
      const fullPath = path.join(UPLOADS_DIR, path.basename(file.filename));
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      db.prepare('DELETE FROM audio_files WHERE id = ?').run(Number(req.params.id));
      broadcastAudioSync();
    }
    res.json({ ok: true });
  });

  // 11. Audio Devices Management
  router.get('/audio/devices', (_req, res) => {
    res.json(getDbRef().prepare('SELECT * FROM audio_devices ORDER BY device_number ASC').all());
  });

  router.post('/audio/devices', (req, res) => {
    const db = getDbRef();
    const { device_number, name, zone_id, zone_name, device_type = 'android_box', is_primary = 0, volume = 85, max_duration_sec = 10 } =
      req.body || {};
    try {
      const r = db
        .prepare(
          `INSERT INTO audio_devices (device_number, name, zone_id, zone_name, device_type, is_primary, enabled, volume, max_duration_sec)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(Number(device_number), String(name), Number(zone_id), String(zone_name), device_type, is_primary ? 1 : 0, Number(volume), Number(max_duration_sec));
      broadcastAudioSync();
      res.json({ id: Number(r.lastInsertRowid) });
    } catch (e: unknown) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.patch('/audio/devices/:id', (req, res) => {
    const db = getDbRef();
    const { name, zone_id, zone_name, device_type, is_primary, enabled, volume, max_duration_sec } = req.body || {};
    db.prepare(
      `UPDATE audio_devices
       SET name = ?, zone_id = ?, zone_name = ?, device_type = ?, is_primary = ?, enabled = ?, volume = ?, max_duration_sec = ?
       WHERE id = ?`
    ).run(
      String(name),
      Number(zone_id),
      String(zone_name),
      device_type || 'central',
      is_primary ? 1 : 0,
      enabled ? 1 : 0,
      Number(volume),
      Number(max_duration_sec),
      Number(req.params.id)
    );
    broadcastAudioSync();
    res.json({ ok: true });
  });

  router.delete('/audio/devices/:id', (req, res) => {
    getDbRef().prepare('DELETE FROM audio_devices WHERE id = ?').run(Number(req.params.id));
    broadcastAudioSync();
    res.json({ ok: true });
  });

  // 12. Monitors Management
  router.get('/monitors', (_req, res) => {
    res.json(getDbRef().prepare('SELECT * FROM monitors ORDER BY monitor_number ASC').all());
  });

  router.patch('/monitors/:id', (req, res) => {
    const db = getDbRef();
    const {
      name,
      location,
      resolution,
      classes_per_page,
      page_interval_sec,
      shift_mode,
      class_ids_json,
      enabled,
      display_mode = 'all',
      grade_min = 1,
      grade_max = 11,
      font_size = 'md',
      show_teacher = 1,
      show_time = 1,
      grade_groups_json = '[[11,10],[9,8],[7],[5]]'
    } = req.body || {};
    db.prepare(
      `UPDATE monitors
       SET name = ?, location = ?, resolution = ?, classes_per_page = ?, page_interval_sec = ?, shift_mode = ?, class_ids_json = ?, enabled = ?,
           display_mode = ?, grade_min = ?, grade_max = ?, font_size = ?, show_teacher = ?, show_time = ?, grade_groups_json = ?
       WHERE id = ?`
    ).run(
      String(name),
      String(location || ''),
      String(resolution || '1920x1080'),
      Number(classes_per_page || 12),
      Number(page_interval_sec || 10),
      String(shift_mode || 'auto'),
      typeof class_ids_json === 'string' ? class_ids_json : JSON.stringify(class_ids_json || []),
      enabled ? 1 : 0,
      String(display_mode),
      Number(grade_min),
      Number(grade_max),
      String(font_size),
      show_teacher ? 1 : 0,
      show_time ? 1 : 0,
      typeof grade_groups_json === 'string' ? grade_groups_json : JSON.stringify(grade_groups_json || [[11, 10], [9, 8], [7], [5]]),
      Number(req.params.id)
    );
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  // 13. Announcements
  router.get('/announcements', (_req, res) => {
    res.json(
      getDbRef()
        .prepare(
          `SELECT a.*, af.name AS audio_name, af.filename AS audio_filename
           FROM announcements a
           LEFT JOIN audio_files af ON af.id = a.audio_file_id
           ORDER BY a.id DESC`
        )
        .all()
    );
  });

  router.post('/announcements', (req, res) => {
    const db = getDbRef();
    const {
      title,
      message,
      priority = 'normal',
      audio_file_id = null,
      target_monitors = [1, 2, 3],
      target_zones = [1, 2],
      start_at,
      end_at,
      active = 1
    } = req.body || {};
    if (!title || !message) {
      res.status(400).json({ error: 'Title and message are required' });
      return;
    }
    const r = db
      .prepare(
        `INSERT INTO announcements (title, message, priority, audio_file_id, target_monitors_json, target_zones_json, start_at, end_at, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        String(title),
        String(message),
        priority === 'high' ? 'high' : 'normal',
        audio_file_id ? Number(audio_file_id) : null,
        JSON.stringify(target_monitors),
        JSON.stringify(target_zones),
        String(start_at || '2026-01-01T00:00'),
        String(end_at || '2027-12-31T23:59'),
        active ? 1 : 0,
        getBishkekNow().iso
      );
    broadcastDisplayUpdate();
    logActivity(db, 'info', 'announcement', `Жаңы кулактандыруу кошулду: ${title}`);
    res.json({ id: Number(r.lastInsertRowid) });
  });

  router.patch('/announcements/:id', (req, res) => {
    const db = getDbRef();
    const { title, message, priority, audio_file_id, target_monitors, target_zones, start_at, end_at, active } = req.body || {};
    db.prepare(
      `UPDATE announcements
       SET title = ?, message = ?, priority = ?, audio_file_id = ?, target_monitors_json = ?, target_zones_json = ?, start_at = ?, end_at = ?, active = ?
       WHERE id = ?`
    ).run(
      String(title),
      String(message),
      priority === 'high' ? 'high' : 'normal',
      audio_file_id ? Number(audio_file_id) : null,
      JSON.stringify(target_monitors || [1, 2, 3]),
      JSON.stringify(target_zones || [1, 2]),
      String(start_at),
      String(end_at),
      active ? 1 : 0,
      Number(req.params.id)
    );
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  router.delete('/announcements/:id', (req, res) => {
    getDbRef().prepare('DELETE FROM announcements WHERE id = ?').run(Number(req.params.id));
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  router.post('/announcements/:id/play', (req, res) => {
    const db = getDbRef();
    const ann = db.prepare('SELECT * FROM announcements WHERE id = ?').get(Number(req.params.id)) as
      | { id: number; audio_file_id: number | null; target_zones_json: string; title: string }
      | undefined;
    if (!ann || !ann.audio_file_id) {
      res.status(400).json({ error: 'Announcement has no attached audio file' });
      return;
    }
    const zones = JSON.parse(ann.target_zones_json || '[1,2]') as number[];
    const result = bellEngine.triggerManualOrTest('manual', 'start', zones, ann.audio_file_id, `announcement:${ann.title}`);
    res.json(result);
  });

  // 14. Activity Logs & Settings
  router.get('/logs', (_req, res) => {
    res.json(getDbRef().prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 150').all());
  });

  router.get('/settings', (_req, res) => {
    const rows = getDbRef().prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
    const obj: Record<string, string> = {};
    for (const r of rows) obj[r.key] = r.value;
    res.json(obj);
  });

  router.put('/settings', (req, res) => {
    const db = getDbRef();
    const updates = req.body || {};
    for (const [k, v] of Object.entries(updates)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        setSetting(db, k, String(v));
      }
    }
    broadcastDisplayUpdate();
    broadcastAudioSync();
    logActivity(db, 'info', 'settings', 'Система жөндөөлөрү жаңыртылды');
    res.json({ ok: true });
  });

  // 15. Database Backup & Restore
  router.get('/backup/download', requireSuperOrDirector, (_req, res) => {
    const db = getDbRef();
    db.pragma('wal_checkpoint(TRUNCATE)');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="edusphere-backup-${getBishkekNow().dateStr}.sqlite"`);
    res.sendFile(DB_PATH);
  });

  router.post('/backup/restore', requireSuperOrDirector, memoryUpload.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'SQLite backup file required' });
      return;
    }
    // Validate SQLite 3 magic header
    if (req.file.buffer.subarray(0, 16).toString('ascii') !== 'SQLite format 3\0') {
      res.status(400).json({ error: 'Invalid SQLite database file' });
      return;
    }
    const db = getDbRef();
    db.close();
    fs.writeFileSync(DB_PATH, req.file.buffer);
    const walPath = `${DB_PATH}-wal`;
    const shmPath = `${DB_PATH}-shm`;
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);

    const newDb = reloadDb();
    logActivity(newDb, 'warn', 'backup', 'Маалымат базасы резервдик көчүрмөдөн калыбына келтирилди');
    broadcastDisplayUpdate();
    broadcastAudioSync();
    res.json({ ok: true });
  });

  // 16. JSON Export for Timetable
  router.get('/timetable/export-json', (_req, res) => {
    const db = getDbRef();
    const classes = db.prepare('SELECT * FROM classes ORDER BY grade ASC, display_order ASC').all();
    const entries = db
      .prepare(
        `SELECT t.*, c.name AS class_name, s.name AS subject_name, tr.full_name AS teacher_name
         FROM timetable_entries t
         JOIN classes c ON c.id = t.class_id
         LEFT JOIN subjects s ON s.id = t.subject_id
         LEFT JOIN teachers tr ON tr.id = t.teacher_id
         ORDER BY c.grade ASC, c.name ASC, t.day_of_week ASC, t.lesson_number ASC`
      )
      .all();
    res.setHeader('Content-Disposition', `attachment; filename="edusphere-timetable-${getBishkekNow().dateStr}.json"`);
    res.json({ exportedAt: getBishkekNow().iso, classes, entries });
  });

  // 17. PDF Import Module (Multi-upload Preview, Confirm, History, Rollback)
  router.post('/pdf/preview', memoryUpload.array('files', 15), async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'PDF файлдар тандалган жок' });
      return;
    }
    const db = getDbRef();
    try {
      const results: Array<ExtractedPdfResult & { duplicateCount: number }> = [];
      for (const f of files) {
        if (!f.originalname.toLowerCase().endsWith('.pdf')) {
          res.status(400).json({ error: `Жараксыз файл форматы: ${f.originalname}` });
          return;
        }
        const extracted = await extractPdfSchedule(f.buffer, f.originalname);
        let duplicateCount = 0;
        for (const cls of extracted.classes) {
          const existingClass = db.prepare('SELECT id FROM classes WHERE name = ?').get(cls.className) as
            | { id: number }
            | undefined;
          if (existingClass) {
            for (const ent of cls.entries) {
              if (ent.isEmpty) continue;
              const exists = db
                .prepare('SELECT id FROM timetable_entries WHERE class_id = ? AND day_of_week = ? AND lesson_number = ?')
                .get(existingClass.id, ent.dayOfWeek, ent.lessonNumber);
              if (exists) duplicateCount++;
            }
          }
        }
        results.push({ ...extracted, duplicateCount });
      }
      res.json({ previews: results });
    } catch (e: unknown) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.post('/pdf/confirm', (req, res) => {
    const { previews, overwriteApproved = false } = req.body || {};
    if (!Array.isArray(previews) || previews.length === 0) {
      res.status(400).json({ error: 'Ырастоо үчүн маалымат жок' });
      return;
    }
    const db = getDbRef();
    const summary = [];
    for (const p of previews as ExtractedPdfResult[]) {
      const result = importPdfResultToDb(db, p, { overwriteApproved: Boolean(overwriteApproved) });
      summary.push({ filename: p.filename, ...result });
    }
    broadcastDisplayUpdate();
    broadcastAudioSync();
    logActivity(db, 'info', 'pdf_import', `${summary.length} PDF файл импорттолду`, summary);
    res.json({ ok: true, summary });
  });

  router.get('/pdf/history', (_req, res) => {
    res.json(getDbRef().prepare('SELECT * FROM import_history ORDER BY id DESC LIMIT 50').all());
  });

  router.post('/pdf/rollback/:id', (req, res) => {
    const db = getDbRef();
    const imp = db.prepare('SELECT * FROM import_history WHERE id = ?').get(Number(req.params.id)) as
      | { id: number; status: string; snapshot_json: string; filename: string }
      | undefined;
    if (!imp || imp.status === 'rolled_back') {
      res.status(404).json({ error: 'Импорт табылган жок же мурда артка кайтарылган' });
      return;
    }
    const snap = JSON.parse(imp.snapshot_json || '{}') as {
      insertedClassIds?: number[];
      insertedEntryIds?: number[];
    };
    db.transaction(() => {
      if (snap.insertedEntryIds?.length) {
        const delEntry = db.prepare('DELETE FROM timetable_entries WHERE id = ?');
        for (const eid of snap.insertedEntryIds) delEntry.run(eid);
      }
      if (snap.insertedClassIds?.length) {
        const delCls = db.prepare('DELETE FROM classes WHERE id = ?');
        for (const cid of snap.insertedClassIds) delCls.run(cid);
      }
      db.prepare("UPDATE import_history SET status = 'rolled_back' WHERE id = ?").run(imp.id);
    })();
    broadcastDisplayUpdate();
    logActivity(db, 'warn', 'pdf_import', `Импорт артка кайтарылды: ${imp.filename}`);
    res.json({ ok: true });
  });

  // 18. Shifts Management
  router.get('/shifts', (_req, res) => {
    const db = getDbRef();
    const shifts = db.prepare('SELECT * FROM shifts ORDER BY shift_number ASC').all();
    const classCounts = db
      .prepare('SELECT shift, COUNT(*) as count FROM classes GROUP BY shift')
      .all() as Array<{ shift: number; count: number }>;
    res.json({ shifts, classCounts });
  });

  router.put('/shifts/:shiftNumber', (req, res) => {
    const db = getDbRef();
    const shiftNum = Number(req.params.shiftNumber);
    const { name, start_time, end_time, approved = 1 } = req.body || {};
    db.prepare(
      `INSERT INTO shifts (shift_number, name, start_time, end_time, auto_assigned, approved)
       VALUES (?, ?, ?, ?, 0, ?)
       ON CONFLICT(shift_number) DO UPDATE SET
        name = excluded.name,
        start_time = excluded.start_time,
        end_time = excluded.end_time,
        approved = excluded.approved`
    ).run(shiftNum, String(name), String(start_time), String(end_time), approved ? 1 : 0);
    broadcastDisplayUpdate();
    res.json({ ok: true });
  });

  router.post('/shifts/suggest', (_req, res) => {
    const db = getDbRef();
    const classes = db.prepare('SELECT id, name FROM classes').all() as Array<{ id: number; name: string }>;
    const suggestions: Array<{ classId: number; className: string; firstStart: string; suggestedShift: number }> = [];
    for (const c of classes) {
      const first = db
        .prepare("SELECT MIN(start_time) as st FROM lesson_periods WHERE class_id = ? AND start_time != ''")
        .get(c.id) as { st: string | null } | undefined;
      const st = first?.st || '08:00';
      const [h, m] = st.split(':').map(Number);
      const mins = (h || 0) * 60 + (m || 0);
      const suggestedShift = mins < 12 * 60 + 30 ? 1 : mins < 17 * 60 + 30 ? 2 : 3;
      suggestions.push({ classId: c.id, className: c.name, firstStart: st, suggestedShift });
    }
    res.json({ suggestions });
  });

  // 19. Substitutions List & Quick Create
  router.get('/substitutions', (_req, res) => {
    const db = getDbRef();
    const rows = db
      .prepare(
        `SELECT t.id, t.class_id, t.day_of_week, t.shift, t.lesson_number, t.start_time, t.end_time,
                t.status, t.note, c.name AS class_name,
                s.name AS subject_name, tr.full_name AS teacher_name,
                str.full_name AS substitute_teacher_name
         FROM timetable_entries t
         JOIN classes c ON c.id = t.class_id
         LEFT JOIN subjects s ON s.id = t.subject_id
         LEFT JOIN teachers tr ON tr.id = t.teacher_id
         LEFT JOIN teachers str ON str.id = t.substitute_teacher_id
         WHERE t.status IN ('substitution', 'cancelled')
         ORDER BY t.day_of_week ASC, t.shift ASC, t.lesson_number ASC`
      )
      .all();
    res.json(rows);
  });

  // 20. Suggested Bell Schedules from Imported Lesson Periods (requires admin approval)
  router.post('/bells/schedules/suggest', (_req, res) => {
    const db = getDbRef();
    const suggestions: Array<{
      shift: number;
      lesson_number: number;
      start_time: string;
      end_time: string;
      classCount: number;
      conflict: boolean;
    }> = [];

    for (const shift of [1, 2, 3]) {
      for (let lesson = 1; lesson <= 7; lesson++) {
        const variants = db
          .prepare(
            `SELECT lp.start_time, lp.end_time, COUNT(*) as cnt
             FROM lesson_periods lp
             JOIN classes c ON c.id = lp.class_id
             WHERE c.shift = ? AND lp.lesson_number = ?
             GROUP BY lp.start_time, lp.end_time
             ORDER BY cnt DESC`
          )
          .all(shift, lesson) as Array<{ start_time: string; end_time: string; cnt: number }>;

        if (variants.length > 0) {
          suggestions.push({
            shift,
            lesson_number: lesson,
            start_time: variants[0].start_time,
            end_time: variants[0].end_time,
            classCount: variants[0].cnt,
            conflict: variants.length > 1
          });
        }
      }
    }
    res.json({ suggestions });
  });

  // 21. Reports (Actual per-PDF counts, flagged/ambiguous records, missing Grade 6)
  router.get('/reports', (_req, res) => {
    const db = getDbRef();
    const perFile = db
      .prepare(
        `SELECT source_file,
                COUNT(DISTINCT class_id) AS classes_count,
                COUNT(*) AS entries_count,
                SUM(CASE WHEN is_flagged = 1 THEN 1 ELSE 0 END) AS flagged_count
         FROM timetable_entries
         WHERE source_file != ''
         GROUP BY source_file
         ORDER BY source_file ASC`
      )
      .all();

    const flaggedEntries = db
      .prepare(
        `SELECT t.id, c.name AS class_name, t.day_of_week, t.lesson_number, t.start_time, t.end_time,
                s.name AS subject_name, tr.full_name AS teacher_name, t.source_file, t.source_page, t.flag_reason
         FROM timetable_entries t
         JOIN classes c ON c.id = t.class_id
         LEFT JOIN subjects s ON s.id = t.subject_id
         LEFT JOIN teachers tr ON tr.id = t.teacher_id
         WHERE t.is_flagged = 1
         ORDER BY t.source_file ASC, c.name ASC, t.lesson_number ASC`
      )
      .all();

    const gradeCounts = db
      .prepare('SELECT grade, COUNT(*) as classes_count FROM classes GROUP BY grade ORDER BY grade ASC')
      .all() as Array<{ grade: number; classes_count: number }>;

    const hasGrade6 = gradeCounts.some(g => g.grade === 6 && g.classes_count > 0);
    const individualCount = (db.prepare('SELECT COUNT(*) as c FROM classes WHERE is_individual = 1').get() as { c: number }).c;

    res.json({
      perFile,
      flaggedEntries,
      gradeCounts,
      missingGrades: hasGrade6 ? [] : [6],
      individualCount,
      importHistory: db.prepare('SELECT * FROM import_history ORDER BY id DESC LIMIT 30').all()
    });
  });

  // 22. User Management & Role-Based Access Control (Super Admin, Director, Academic Head, Teacher, Display Client)
  router.get('/roles', (_req, res) => {
    const db = getDbRef();
    res.json(db.prepare('SELECT * FROM roles ORDER BY code ASC').all());
  });

  router.get('/users', (_req, res) => {
    const db = getDbRef();
    const users = db
      .prepare(
        `SELECT u.id, u.username, u.role, u.phone, u.teacher_id, u.active, u.created_at,
                t.full_name AS teacher_name
         FROM users u
         LEFT JOIN teachers t ON t.id = u.teacher_id
         ORDER BY u.id ASC`
      )
      .all();
    res.json(users);
  });

  router.post('/users', requireSuperOrDirector, (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const { username, password, role = 'academic_head', phone = '', teacher_id = null, active = 1 } = req.body || {};
    const validRoles = ['admin', 'super_admin', 'director', 'academic_head', 'teacher', 'display_client'];
    if (!username || !password || String(password).length < 6 || !validRoles.includes(String(role))) {
      res.status(400).json({ error: 'Жарактуу логин, роль жана кеминде 6 белгиден турган сырсөз талап кылынат' });
      return;
    }
    try {
      const nowIso = getBishkekNow().iso;
      const r = db
        .prepare(
          `INSERT INTO users (username, password_hash, role, phone, teacher_id, active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          String(username).trim(),
          hashPassword(String(password)),
          String(role),
          String(phone || '').trim(),
          teacher_id ? Number(teacher_id) : null,
          active ? 1 : 0,
          nowIso
        );
      logActivity(db, 'info', 'users', `Жаңы колдонуучу түзүлдү: ${username} (${role})`, {
        createdBy: req.user?.username
      });
      res.json({ id: Number(r.lastInsertRowid) });
    } catch (e: unknown) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.patch('/users/:id', requireSuperOrDirector, (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const id = Number(req.params.id);
    const { username, password, role, phone, teacher_id, active } = req.body || {};
    const cur = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
      | { id: number; username: string; role: string; phone: string; teacher_id: number | null; active: number }
      | undefined;
    if (!cur) {
      res.status(404).json({ error: 'Колдонуучу табылган жок' });
      return;
    }
    const nextUsername = String(username ?? cur.username).trim();
    const nextRole = String(role ?? cur.role).trim();
    const nextPhone = String(phone ?? cur.phone).trim();
    const nextTeacherId = teacher_id !== undefined ? (teacher_id ? Number(teacher_id) : null) : cur.teacher_id;
    const nextActive = active !== undefined ? (active ? 1 : 0) : cur.active;

    if (password && String(password).length >= 6) {
      db.prepare(
        'UPDATE users SET username = ?, password_hash = ?, role = ?, phone = ?, teacher_id = ?, active = ? WHERE id = ?'
      ).run(nextUsername, hashPassword(String(password)), nextRole, nextPhone, nextTeacherId, nextActive, id);
    } else {
      db.prepare('UPDATE users SET username = ?, role = ?, phone = ?, teacher_id = ?, active = ? WHERE id = ?').run(
        nextUsername,
        nextRole,
        nextPhone,
        nextTeacherId,
        nextActive,
        id
      );
    }
    logActivity(db, 'info', 'users', `Колдонуучу жаңыртылды: ${nextUsername} (${nextRole})`, {
      updatedBy: req.user?.username
    });
    res.json({ ok: true });
  });

  router.delete('/users/:id', requireSuperOrDirector, (req: AuthenticatedRequest, res) => {
    const db = getDbRef();
    const id = Number(req.params.id);
    if (id === 1 || id === req.user?.userId) {
      res.status(400).json({ error: 'Башкы администраторду же өз аккаунтуңузду өчүрүүгө болбойт' });
      return;
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    logActivity(db, 'warn', 'users', `Колдонуучу #${id} өчүрүлдү`, { deletedBy: req.user?.username });
    res.json({ ok: true });
  });

  // 23. Unified System & Security Audit Logs
  router.get('/audit-logs', (req, res) => {
    const db = getDbRef();
    const limit = Math.max(20, Math.min(500, Number(req.query.limit || 200)));
    const attendanceAudits = db
      .prepare(
        `SELECT a.id, a.event_type, a.actor_role, a.ip_address, a.details_json, a.created_at,
                t.full_name AS teacher_name, u.username AS actor_username
         FROM attendance_audit_logs a
         LEFT JOIN teachers t ON t.id = a.teacher_id
         LEFT JOIN users u ON u.id = a.actor_user_id
         ORDER BY a.id DESC
         LIMIT ?`
      )
      .all(limit);
    const systemLogs = db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT ?').all(limit);
    res.json({ attendanceAudits, systemLogs });
  });

  return router;
}
