import fs from 'node:fs';
import path from 'node:path';
import type { CompatDatabase } from './sqliteCompat.js';
import { extractPdfFromPath, type ExtractedPdfResult } from './pdfExtractor.js';
import { getBishkekNow } from './timeUtils.js';
import { logActivity } from './db.js';

const SUBJECT_COLORS = [
  '#2563EB', '#4F46E5', '#0284C7', '#0D9488', '#16A34A',
  '#D97706', '#9333EA', '#E11D48', '#0891B2', '#EA580C'
];

function makeShortName(name: string): string {
  if (name.length <= 22) return name;
  const parenIdx = name.indexOf('(');
  if (parenIdx > 4) return name.slice(0, parenIdx).trim();
  return name.slice(0, 20).trim() + '…';
}

export interface ImportOptions {
  overwriteApproved?: boolean;
  isInitialSeed?: boolean;
}

export function importPdfResultToDb(
  db: CompatDatabase,
  extracted: ExtractedPdfResult,
  options: ImportOptions = {}
): { importId: number; classesImported: number; entriesImported: number; skippedApproved: number } {
  const nowIso = getBishkekNow().iso;
  const overwriteApproved = Boolean(options.overwriteApproved);
  let classesImported = 0;
  let entriesImported = 0;
  let skippedApproved = 0;
  const insertedEntryIds: number[] = [];
  const insertedClassIds: number[] = [];

  const getOrCreateTeacher = (fullName: string): number | null => {
    const clean = fullName.trim();
    if (!clean) return null;
    const existing = db.prepare('SELECT id FROM teachers WHERE full_name = ?').get(clean) as { id: number } | undefined;
    if (existing) return existing.id;
    const r = db.prepare('INSERT INTO teachers (full_name, short_name, phone) VALUES (?, ?, ?)').run(clean, clean, '');
    return Number(r.lastInsertRowid);
  };

  const getOrCreateSubject = (name: string): number | null => {
    const clean = name.trim();
    if (!clean) return null;
    const existing = db.prepare('SELECT id FROM subjects WHERE name = ?').get(clean) as { id: number } | undefined;
    if (existing) return existing.id;
    const color = SUBJECT_COLORS[Math.abs(clean.length * 7 + clean.charCodeAt(0)) % SUBJECT_COLORS.length];
    const r = db
      .prepare('INSERT INTO subjects (name, short_name, color) VALUES (?, ?, ?)')
      .run(clean, makeShortName(clean), color);
    return Number(r.lastInsertRowid);
  };

  let importId = 0;

  const tx = db.transaction(() => {
    const gradeMatch = extracted.filename.match(/grade-(\d+)/i);
    const gradeNum = gradeMatch ? Number(gradeMatch[1]) : extracted.classes[0]?.grade || 0;

    const impRes = db
      .prepare(
        `INSERT INTO import_history (filename, grade_number, total_classes, total_entries, warnings_count, status, summary_json, snapshot_json, created_at)
         VALUES (?, ?, ?, ?, ?, 'confirmed', ?, '{}', ?)`
      )
      .run(
        extracted.filename,
        gradeNum,
        extracted.classes.length,
        extracted.totalEntries,
        extracted.warnings.length,
        JSON.stringify({ warnings: extracted.warnings }),
        nowIso
      );
    importId = Number(impRes.lastInsertRowid);

    for (let idx = 0; idx < extracted.classes.length; idx++) {
      const cls = extracted.classes[idx];
      const classTeacherId = getOrCreateTeacher(cls.classTeacher);

      let classRow = db.prepare('SELECT id, approved FROM classes WHERE name = ?').get(cls.className) as
        | { id: number; approved: number }
        | undefined;

      if (!classRow) {
        const order = cls.grade * 100 + idx + 1;
        const cr = db
          .prepare(
            `INSERT INTO classes
              (name, grade, shift, student_count, display_order, curriculum_type, is_individual, student_name, display_name, class_teacher_id, source_file, source_page, approved)
             VALUES (?, ?, ?, 28, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
          )
          .run(
            cls.className,
            cls.grade,
            cls.suggestedShift,
            order,
            cls.curriculumType,
            cls.isIndividual ? 1 : 0,
            cls.studentName,
            cls.displayName,
            classTeacherId,
            cls.sourceFile,
            cls.sourcePage
          );
        classRow = { id: Number(cr.lastInsertRowid), approved: 1 };
        insertedClassIds.push(classRow.id);
        classesImported++;
      } else {
        db.prepare(
          `UPDATE classes
           SET grade = ?, shift = ?, curriculum_type = ?, is_individual = ?, student_name = ?, display_name = ?, class_teacher_id = ?, source_file = ?, source_page = ?
           WHERE id = ?`
        ).run(
          cls.grade,
          cls.suggestedShift,
          cls.curriculumType,
          cls.isIndividual ? 1 : 0,
          cls.studentName,
          cls.displayName,
          classTeacherId,
          cls.sourceFile,
          cls.sourcePage,
          classRow.id
        );
        classesImported++;
      }

      if (cls.isIndividual) {
        db.prepare(
          `INSERT INTO individual_schedules (class_id, student_name, supervisor_teacher_id, schedule_type, source_file, source_page)
           VALUES (?, ?, ?, 'individual', ?, ?)
           ON CONFLICT(class_id) DO UPDATE SET
             student_name = excluded.student_name,
             supervisor_teacher_id = excluded.supervisor_teacher_id,
             source_file = excluded.source_file,
             source_page = excluded.source_page`
        ).run(classRow.id, cls.studentName, classTeacherId, cls.sourceFile, cls.sourcePage);
      }

      // Track unique lesson periods for this class
      const seenPeriods = new Set<number>();

      for (const entry of cls.entries) {
        if (!seenPeriods.has(entry.lessonNumber)) {
          seenPeriods.add(entry.lessonNumber);
          const [sh, sm] = entry.startTime.split(':').map(Number);
          const [eh, em] = entry.endTime.split(':').map(Number);
          const dur = (eh * 60 + em) - (sh * 60 + sm);
          db.prepare(
            `INSERT INTO lesson_periods (class_id, shift, lesson_number, start_time, end_time, duration_min)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(class_id, lesson_number) DO UPDATE SET
               shift = excluded.shift,
               start_time = excluded.start_time,
               end_time = excluded.end_time,
               duration_min = excluded.duration_min`
          ).run(classRow.id, cls.suggestedShift, entry.lessonNumber, entry.startTime, entry.endTime, dur);
        }

        if (entry.isEmpty) continue;

        const existingEntry = db
          .prepare('SELECT id, approved FROM timetable_entries WHERE class_id = ? AND day_of_week = ? AND shift = ? AND lesson_number = ?')
          .get(classRow.id, entry.dayOfWeek, cls.suggestedShift, entry.lessonNumber) as
          | { id: number; approved: number }
          | undefined;

        if (existingEntry && existingEntry.approved === 1 && !overwriteApproved && !options.isInitialSeed) {
          skippedApproved++;
          continue;
        }

        const firstGroup = entry.groups[0];
        const primarySubjectId = getOrCreateSubject(firstGroup?.subject || entry.subject);
        const primaryTeacherId = getOrCreateTeacher(firstGroup?.teacher || entry.teacher);

        let entryId = existingEntry?.id;
        if (!existingEntry) {
          const er = db
            .prepare(
              `INSERT INTO timetable_entries
                (class_id, day_of_week, shift, lesson_number, start_time, end_time, subject_id, teacher_id, classroom_id, status, substitute_teacher_id, note, source_file, source_page, is_flagged, flag_reason, approved, import_id, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'normal', NULL, '', ?, ?, ?, ?, 1, ?, ?)`
            )
            .run(
              classRow.id,
              entry.dayOfWeek,
              cls.suggestedShift,
              entry.lessonNumber,
              entry.startTime,
              entry.endTime,
              primarySubjectId,
              primaryTeacherId,
              cls.sourceFile,
              entry.sourcePage,
              entry.isFlagged ? 1 : 0,
              entry.flagReason,
              importId,
              nowIso
            );
          entryId = Number(er.lastInsertRowid);
          insertedEntryIds.push(entryId);
        } else {
          db.prepare(
            `UPDATE timetable_entries
             SET start_time = ?, end_time = ?, subject_id = ?, teacher_id = ?, source_file = ?, source_page = ?, is_flagged = ?, flag_reason = ?, import_id = ?, updated_at = ?
             WHERE id = ?`
          ).run(
            entry.startTime,
            entry.endTime,
            primarySubjectId,
            primaryTeacherId,
            cls.sourceFile,
            entry.sourcePage,
            entry.isFlagged ? 1 : 0,
            entry.flagReason,
            importId,
            nowIso,
            entryId
          );
          db.prepare('DELETE FROM lesson_groups WHERE timetable_entry_id = ?').run(entryId);
        }

        // Insert lesson groups
        for (const g of entry.groups) {
          const gSubjId = getOrCreateSubject(g.subject);
          const gTeachId = getOrCreateTeacher(g.teacher);
          db.prepare(
            'INSERT INTO lesson_groups (timetable_entry_id, group_number, subject_id, teacher_id, raw_text) VALUES (?, ?, ?, ?, ?)'
          ).run(entryId, g.groupNumber, gSubjId, gTeachId, g.rawText);
        }
        entriesImported++;
      }
    }

    db.prepare('UPDATE import_history SET snapshot_json = ? WHERE id = ?').run(
      JSON.stringify({ insertedClassIds, insertedEntryIds }),
      importId
    );
  });

  tx();
  return { importId, classesImported, entriesImported, skippedApproved };
}

export async function loadInitialRealPdfsIfNeeded(db: CompatDatabase) {
  const impCount = (db.prepare('SELECT COUNT(*) as c FROM import_history').get() as { c: number }).c;
  if (impCount > 0) return;

  const pdfDir = path.join(process.cwd(), 'data', 'source-pdfs');
  if (!fs.existsSync(pdfDir)) return;

  const files = fs
    .readdirSync(pdfDir)
    .filter(f => f.endsWith('.pdf'))
    .sort((a, b) => parseInt(a.match(/\d+/)?.[0] || '0', 10) - parseInt(b.match(/\d+/)?.[0] || '0', 10));

  if (files.length === 0) return;

  // Clear old fictional demo timetable data before loading real school PDFs
  db.transaction(() => {
    db.exec(`
      DELETE FROM lesson_groups;
      DELETE FROM timetable_entries;
      DELETE FROM lesson_periods;
      DELETE FROM individual_schedules;
      DELETE FROM classes;
      DELETE FROM subjects;
      DELETE FROM teachers;
    `);
  })();

  let totalClasses = 0;
  let totalEntries = 0;
  for (const f of files) {
    const extracted = await extractPdfFromPath(path.join(pdfDir, f));
    const res = importPdfResultToDb(db, extracted, { isInitialSeed: true, overwriteApproved: true });
    totalClasses += res.classesImported;
    totalEntries += res.entriesImported;
  }

  // Ensure shifts table populated
  db.prepare(`INSERT OR IGNORE INTO shifts (shift_number, name, start_time, end_time, auto_assigned, approved) VALUES (1, '1-смена (Эртең мененки)', '08:00', '13:50', 1, 1)`).run();
  db.prepare(`INSERT OR IGNORE INTO shifts (shift_number, name, start_time, end_time, auto_assigned, approved) VALUES (2, '2-смена (Түштөн кийинки)', '13:00', '18:40', 1, 1)`).run();
  db.prepare(`INSERT OR IGNORE INTO shifts (shift_number, name, start_time, end_time, auto_assigned, approved) VALUES (3, '3-смена (Кошумча)', '18:00', '21:30', 1, 1)`).run();

  // Ensure 7th bell period exists for shifts 1 and 2
  db.prepare(`INSERT OR IGNORE INTO bell_schedules (shift, lesson_number, start_time, end_time, enabled, approved) VALUES (1, 7, '13:05', '13:50', 1, 0)`).run();
  db.prepare(`INSERT OR IGNORE INTO bell_schedules (shift, lesson_number, start_time, end_time, enabled, approved) VALUES (2, 7, '17:55', '18:40', 1, 0)`).run();

  // Configure initial 3 displays per specification:
  // Display 1: all school classes with automatic grade-based pagination
  // Display 2: Grades 1-5 (primary school)
  // Display 3: Grades 5-11 (upper/middle grades: [11,10], [9,8], [7], [5])
  db.prepare(`UPDATE monitors SET display_mode = 'all', grade_min = 1, grade_max = 11, page_interval_sec = 10, classes_per_page = 12, grade_groups_json = '[[11,10],[9,8],[7],[5],[4,3],[2,1]]' WHERE monitor_number = 1`).run();
  db.prepare(`UPDATE monitors SET display_mode = 'grades', grade_min = 1, grade_max = 5, page_interval_sec = 10, classes_per_page = 12, grade_groups_json = '[[5],[4,3],[2,1]]' WHERE monitor_number = 2`).run();
  db.prepare(`UPDATE monitors SET display_mode = 'grades', grade_min = 5, grade_max = 11, page_interval_sec = 10, classes_per_page = 12, grade_groups_json = '[[11,10],[9,8],[7],[5]]' WHERE monitor_number = 3`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('shift_switch_time', '13:00')`).run();

  logActivity(db, 'info', 'pdf_import', `Чыныгы мектеп жадыбалы (10 PDF) ийгиликтүү жүктөлдү`, {
    files: files.length,
    totalClasses,
    totalEntries
  });
}
