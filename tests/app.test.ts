import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { io as ioClient } from 'socket.io-client';

// Isolate test database & uploads so production data/edusphere.db is never deleted or modified
const TEST_DB = path.join(process.cwd(), 'data', 'test-edusphere.db');
const TEST_UPLOADS = path.join(process.cwd(), 'data', 'test-uploads');
process.env.EDUSPHERE_DB_PATH = TEST_DB;
process.env.EDUSPHERE_UPLOADS_DIR = TEST_UPLOADS;

const { createServerApp } = await import('../server/index.js');
const { closeDb, getDb } = await import('../server/db.js');

// Clean isolated test DB & uploads before suite (production DB and data/source-pdfs remain untouched!)
for (const p of [TEST_DB, `${TEST_DB}-wal`, `${TEST_DB}-shm`, TEST_UPLOADS]) {
  if (fs.existsSync(p)) {
    fs.rmSync(p, { recursive: true, force: true });
  }
}

test('EduSphere End-to-End Integration Suite', async t => {
  let srv = await createServerApp();
  await new Promise<void>(resolve => srv.httpServer.listen(0, '127.0.0.1', resolve));
  let port = (srv.httpServer.address() as { port: number }).port;
  let baseUrl = `http://127.0.0.1:${port}`;
  let adminToken = '';

  t.after(async () => {
    try {
      srv.bellEngine.stop();
      await new Promise<void>(resolve => srv.httpServer.close(() => resolve()));
    } catch {
      // ignore
    }
    closeDb();
    for (const p of [TEST_DB, `${TEST_DB}-wal`, `${TEST_DB}-shm`, TEST_UPLOADS]) {
      if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
    }
  });

  await t.test('1. Health & Demo Data Seeding', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean };
    assert.equal(body.ok, true);

    const pubRes = await fetch(`${baseUrl}/api/public/display/1`);
    assert.equal(pubRes.status, 200);
    const pub = (await pubRes.json()) as { schoolName: string; classes: unknown[] };
    assert.match(pub.schoolName, /Гафур Гулям/);
    assert.ok(pub.classes.length > 0);
  });

  await t.test('2. Admin Authentication', async () => {
    const badRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' })
    });
    assert.equal(badRes.status, 401);

    const okRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123' })
    });
    assert.equal(okRes.status, 200);
    const data = (await okRes.json()) as { token: string };
    assert.ok(data.token.length > 20);
    adminToken = data.token;
  });

  await t.test('Retired modules are inaccessible', async () => {
    for (const path of ['/attend', '/documents', '/api/documents', '/api/admin/attendance/report',
      '/api/public/display/1/qr', '/api/public/display/1/attendance-summary', '/api/admin/announcements']) {
      const response = await fetch(baseUrl + path, { headers: { Authorization: 'Bearer ' + adminToken } });
      assert.ok([404, 410].includes(response.status), path);
    }
  });

  await t.test('3. Timetable Conflict Validation (Teacher & Classroom)', async () => {
    const classes = (await (
      await fetch(`${baseUrl}/api/admin/classes`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json()) as Array<{ id: number; shift: number }>;
    const shift1Classes = classes.filter(c => c.shift === 1);
    assert.ok(shift1Classes.length >= 2);

    const tt = (await (
      await fetch(`${baseUrl}/api/admin/timetable?shift=1&day=1`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      })
    ).json()) as Array<{ class_id: number; lesson_number: number; teacher_id: number; classroom_id: number; subject_id: number }>;

    const firstCell = tt.find(e => e.lesson_number === 1 && e.teacher_id)!;
    assert.ok(firstCell);
    const otherClass = shift1Classes.find(c => c.id !== firstCell.class_id)!;

    // Attempt to assign same teacher to second class at same shift+day+lesson -> 409
    const conflictRes = await fetch(`${baseUrl}/api/admin/timetable`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        class_id: otherClass.id,
        day_of_week: 1,
        shift: 1,
        lesson_number: 1,
        subject_id: firstCell.subject_id,
        teacher_id: firstCell.teacher_id,
        classroom_id: null,
        status: 'normal'
      })
    });
    assert.equal(conflictRes.status, 409);
  });

  await t.test('4. Timetable Excel Export & Import (SheetJS)', async () => {
    const expRes = await fetch(`${baseUrl}/api/admin/timetable/export`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(expRes.status, 200);
    const buf = Buffer.from(await expRes.arrayBuffer());
    const wb = XLSX.read(buf, { type: 'buffer' });
    assert.ok(wb.SheetNames.includes('Timetable'));

    // Build small import workbook
    const importWb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet([
      {
        Class: '1А',
        Shift: 1,
        Day: 1,
        Lesson: 6,
        Subject: 'Музыка',
        Teacher: 'Абдуллаева Гүлнара',
        Classroom: '101',
        Status: 'normal'
      }
    ]);
    XLSX.utils.book_append_sheet(importWb, ws, 'Timetable');
    const importBuf = XLSX.write(importWb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const form = new FormData();
    form.append('file', new Blob([importBuf]), 'import.xlsx');
    const impRes = await fetch(`${baseUrl}/api/admin/timetable/import`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form
    });
    assert.equal(impRes.status, 200);
    const impData = (await impRes.json()) as { imported: number };
    assert.equal(impData.imported, 1);
  });

  await t.test('5. Display Synchronization via Socket.IO', async () => {
    const sock = ioClient(baseUrl, { transports: ['websocket'] });
    await new Promise<void>(resolve => sock.on('connect', resolve));
    sock.emit('monitor:register', { monitorNumber: 1 });
    await new Promise(r => setTimeout(r, 150));

    const dash = (await (
      await fetch(`${baseUrl}/api/admin/dashboard`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json()) as { connectedMonitors: number };
    assert.equal(dash.connectedMonitors, 1);

    let refreshed = false;
    sock.on('display:refresh', () => {
      refreshed = true;
    });

    await fetch(`${baseUrl}/api/admin/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ bell_volume: '88' })
    });
    await new Promise(r => setTimeout(r, 150));
    assert.equal(refreshed, true);
    sock.disconnect();
  });

  await t.test('6. Bell Duplicate Prevention & Zone Leader Failover', async () => {
    const firstFire = srv.bellEngine.fireScheduledBell('2026-11-25', 1, 1, 'start', '08:00', null, null);
    const secondFire = srv.bellEngine.fireScheduledBell('2026-11-25', 1, 1, 'start', '08:00', null, null);
    assert.equal(firstFire, true);
    assert.equal(secondFire, false);

    // Add a second device in Zone 1 (non-primary) and verify only ONE device per zone is selected
    await fetch(`${baseUrl}/api/admin/audio/devices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        device_number: 99,
        name: 'Zone 1 Backup',
        zone_id: 1,
        zone_name: 'Zone 1',
        device_type: 'android_box',
        is_primary: 0
      })
    });

    const targets = srv.bellEngine.selectTargetDevicesForZones([1]);
    assert.equal(targets.length, 1);
    assert.equal(targets[0].device_number, 1);
  });

  await t.test('7. Server Restart Recovery & Persistence', async () => {
    // Verify Display 2 (Grades 1-5) and Display 3 (Grades 6-11) & privacy (no individual student names)
    const d1 = (await (await fetch(`${baseUrl}/api/public/display/1`)).json()) as {
      classes: Array<{ name: string; grade: number }>;
    };
    const d2 = (await (await fetch(`${baseUrl}/api/public/display/2`)).json()) as {
      classes: Array<{ name: string; grade: number }>;
    };
    const d3 = (await (await fetch(`${baseUrl}/api/public/display/3`)).json()) as {
      classes: Array<{ name: string; grade: number }>;
    };
    assert.ok(d1.classes.length > 0);
    assert.ok(d2.classes.every(c => c.grade >= 1 && c.grade <= 5));
    assert.ok(d3.classes.every(c => c.grade >= 5 && c.grade <= 11));
    assert.ok(!d1.classes.some(c => c.name.includes('Назарова Розияхон')));

    // Verify Reports endpoint (missing Grade 6, 10 PDFs)
    const rep = (await (
      await fetch(`${baseUrl}/api/admin/reports`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json()) as { perFile: unknown[]; missingGrades: number[] };
    assert.equal(rep.perFile.length, 10);
    assert.deepEqual(rep.missingGrades, [6]);

    // Verify Shifts suggest, Bells suggest, Substitutions, JSON export
    const shiftsSug = (await (
      await fetch(`${baseUrl}/api/admin/shifts/suggest`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` }
      })
    ).json()) as { suggestions: unknown[] };
    assert.ok(shiftsSug.suggestions.length >= 56);

    const bellsSug = (await (
      await fetch(`${baseUrl}/api/admin/bells/schedules/suggest`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` }
      })
    ).json()) as { suggestions: unknown[] };
    assert.ok(bellsSug.suggestions.length >= 6);

    const subsRes = await fetch(`${baseUrl}/api/admin/substitutions`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(subsRes.status, 200);

    // Verify PDF Preview + Safe Re-import (no duplicate overwrite when overwriteApproved=false) + Rollback
    const pdfBuf = fs.readFileSync(path.join(process.cwd(), 'data', 'source-pdfs', 'grade-9-schedules.pdf'));
    const pdfForm = new FormData();
    pdfForm.append('files', new Blob([pdfBuf], { type: 'application/pdf' }), 'grade-9-schedules.pdf');
    const prevRes = await fetch(`${baseUrl}/api/admin/pdf/preview`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: pdfForm
    });
    assert.equal(prevRes.status, 200);
    const prevData = (await prevRes.json()) as {
      previews: Array<{ filename: string; duplicateCount: number; classes: unknown[]; totalEntries: number }>;
    };
    assert.equal(prevData.previews.length, 1);
    assert.ok(prevData.previews[0].duplicateCount > 0);

    const confRes = await fetch(`${baseUrl}/api/admin/pdf/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ previews: prevData.previews, overwriteApproved: false })
    });
    assert.equal(confRes.status, 200);
    const confData = (await confRes.json()) as {
      ok: boolean;
      summary: Array<{ importId: number; skippedApproved: number; entriesImported: number }>;
    };
    assert.equal(confData.ok, true);
    assert.ok(confData.summary[0].skippedApproved > 0);
    assert.equal(confData.summary[0].entriesImported, 0);

    const rbRes = await fetch(`${baseUrl}/api/admin/pdf/rollback/${confData.summary[0].importId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(rbRes.status, 200);

    srv.bellEngine.stop();
    await new Promise<void>(resolve => srv.httpServer.close(() => resolve()));
    closeDb();

    // Boot fresh server instance against same SQLite DB
    srv = await createServerApp();
    await new Promise<void>(resolve => srv.httpServer.listen(0, '127.0.0.1', resolve));
    port = (srv.httpServer.address() as { port: number }).port;
    baseUrl = `http://127.0.0.1:${port}`;

    // Verify bell already fired for 2026-11-25 shift 1 lesson 1 start is STILL prevented after restart!
    const dupAfterRestart = srv.bellEngine.fireScheduledBell('2026-11-25', 1, 1, 'start', '08:00', null, null);
    assert.equal(dupAfterRestart, false);

    // Verify setting persisted across restart
    const settings = (await (
      await fetch(`${baseUrl}/api/admin/settings`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json()) as { bell_volume: string };
    assert.equal(settings.bell_volume, '88');
  });

  await t.test('8. Automatic Shift Switching (12:59:59 -> 13:00:00), 6-Lesson Layout, Statuses, Pagination, Weekends, Holidays & Bell Independence', async () => {
    interface DisplayRes {
      shiftSwitchTime: string;
      monitor: { monitor_number: number; classes_per_page: number; page_interval_sec: number; shift_mode: string };
      shiftStatus: {
        isHoliday: boolean;
        isWeekend: boolean;
        holidayTitle: string | null;
        activeShift: number;
        schoolDayStatus: {
          phase: string;
          label: string;
          shiftLabel: string;
          showActiveHighlights: boolean;
          showCountdown: boolean;
          currentLesson?: number | null;
          currentLessonStart?: string | null;
          currentLessonEnd?: string | null;
          nextLesson?: number | null;
          nextLessonStart?: string | null;
          countdownLabel?: string;
          nextSeconds: number | null;
        };
      };
      classes: Array<{ id: number; name: string; grade: number; shift: number }>;
      allMonitorClasses: Array<{ id: number; name: string; grade: number; shift: number }>;
      gradeGroups: number[][];
      gradePages: Array<{
        pageIndex: number;
        groupKey: string;
        groupLabel: string;
        grades: number[];
        subPage: number;
        totalSubPages: number;
        classes: Array<{ id: number; name: string; grade: number; shift: number }>;
      }>;
      entries: Array<{ lesson_number: number; subject_name: string | null }>;
    }

    const fetchDisplayAt = async (mon: number, iso: string): Promise<DisplayRes> => {
      const r = await fetch(`${baseUrl}/api/public/display/${mon}?at=${encodeURIComponent(iso)}`);
      assert.equal(r.status, 200);
      return (await r.json()) as DisplayRes;
    };

    // A. Before lessons (Wednesday 07:30 Asia/Bishkek)
    const before = await fetchDisplayAt(3, '2026-11-25T07:30:00+06:00');
    assert.equal(before.shiftSwitchTime, '13:00');
    assert.equal(before.shiftStatus.activeShift, 1);
    assert.equal(before.shiftStatus.schoolDayStatus.phase, 'before_lessons');
    assert.equal(before.shiftStatus.schoolDayStatus.label, 'Сабактар баштала элек');
    assert.equal(before.shiftStatus.schoolDayStatus.showActiveHighlights, false);
    assert.ok(before.classes.length > 0);
    assert.ok(before.classes.every(c => c.shift === 1 && c.grade >= 5 && c.grade <= 11));
    // Standard display shows max 6 lessons while 7th lesson records remain preserved in DB
    assert.ok(before.entries.every(e => e.lesson_number >= 1 && e.lesson_number <= 6));
    const lesson7Count = (
      getDb().prepare('SELECT COUNT(*) as c FROM timetable_entries WHERE lesson_number = 7').get() as { c: number }
    ).c;
    assert.ok(lesson7Count > 0, '7th lesson records must remain intact in SQLite');

    // B. During break in Shift 1 (08:47 — between Lesson 1 ending 08:45 and Lesson 2 starting 08:50)
    const brk = await fetchDisplayAt(3, '2026-11-25T08:47:00+06:00');
    assert.equal(brk.shiftStatus.activeShift, 1);
    assert.equal(brk.shiftStatus.schoolDayStatus.phase, 'break');
    assert.equal(brk.shiftStatus.schoolDayStatus.label, 'Тыныгуу');
    assert.equal(brk.shiftStatus.schoolDayStatus.countdownLabel, 'Кийинки сабакка');
    assert.equal(brk.shiftStatus.schoolDayStatus.nextLesson, 2);
    assert.equal(brk.shiftStatus.schoolDayStatus.nextLessonStart, '08:50');
    assert.equal(brk.shiftStatus.schoolDayStatus.nextSeconds, 180);

    // C. Exact 12:59:59 -> Shift 1 across all 3 displays (no mixing!)
    const [d1Before, d2Before, d3Before] = await Promise.all([
      fetchDisplayAt(1, '2026-11-25T12:59:59+06:00'),
      fetchDisplayAt(2, '2026-11-25T12:59:59+06:00'),
      fetchDisplayAt(3, '2026-11-25T12:59:59+06:00')
    ]);
    assert.equal(d1Before.shiftStatus.activeShift, 1);
    assert.equal(d2Before.shiftStatus.activeShift, 1);
    assert.equal(d3Before.shiftStatus.activeShift, 1);
    assert.ok(d1Before.classes.every(c => c.shift === 1));
    assert.ok(d2Before.classes.every(c => c.shift === 1 && c.grade >= 1 && c.grade <= 5));
    assert.ok(d3Before.classes.every(c => c.shift === 1 && c.grade >= 5 && c.grade <= 11));
    assert.equal(d3Before.shiftStatus.schoolDayStatus.phase, 'in_lesson');
    assert.equal(d3Before.shiftStatus.schoolDayStatus.label, 'Сабак жүрүп жатат');
    assert.equal(d3Before.shiftStatus.schoolDayStatus.shiftLabel, '1-смена');
    assert.equal(d3Before.shiftStatus.schoolDayStatus.countdownLabel, 'Сабактын бүтүшүнө');
    assert.equal(d3Before.shiftStatus.schoolDayStatus.currentLesson, 6);
    assert.equal(d3Before.shiftStatus.schoolDayStatus.currentLessonStart, '12:15');
    assert.equal(d3Before.shiftStatus.schoolDayStatus.currentLessonEnd, '13:00');
    assert.equal(d3Before.shiftStatus.schoolDayStatus.nextSeconds, 1);
    assert.equal(d3Before.shiftStatus.schoolDayStatus.showActiveHighlights, true);

    // Verify Shift 1 strict grade-based pages on Display 3:
    // Page 1 = Grades 11 & 10 (11А, 11Б, 10А, 10Б); Page 2 = Grade 9 (9А..9Г); Page 3 = Grade 8 (8А..8Г)
    assert.equal(d3Before.gradePages.length, 3);
    assert.deepEqual(d3Before.gradePages[0].grades, [11, 10]);
    assert.deepEqual(
      d3Before.gradePages[0].classes.map(c => c.name),
      ['11А', '11Б', '10А', '10Б']
    );
    assert.deepEqual(d3Before.gradePages[1].grades, [9]);
    assert.deepEqual(
      d3Before.gradePages[1].classes.map(c => c.name),
      ['9А', '9Б', '9В', '9Г']
    );
    assert.deepEqual(d3Before.gradePages[2].grades, [8]);
    assert.deepEqual(
      d3Before.gradePages[2].classes.map(c => c.name),
      ['8А', '8Б', '8В', '8Г']
    );

    // D. Exact 13:00:00 -> Shift 2 across all 3 displays (no mixing, zero refresh payload includes both shifts!)
    const [d1After, d2After, d3After] = await Promise.all([
      fetchDisplayAt(1, '2026-11-25T13:00:00+06:00'),
      fetchDisplayAt(2, '2026-11-25T13:00:00+06:00'),
      fetchDisplayAt(3, '2026-11-25T13:00:00+06:00')
    ]);
    assert.equal(d1After.shiftStatus.activeShift, 2);
    assert.equal(d2After.shiftStatus.activeShift, 2);
    assert.equal(d3After.shiftStatus.activeShift, 2);
    assert.ok(d1After.classes.every(c => c.shift === 2));
    assert.ok(d2After.classes.every(c => c.shift === 2 && c.grade >= 1 && c.grade <= 5));
    assert.ok(d3After.classes.every(c => c.shift === 2 && c.grade >= 5 && c.grade <= 11));
    assert.equal(d3After.shiftStatus.schoolDayStatus.phase, 'in_lesson');
    assert.equal(d3After.shiftStatus.schoolDayStatus.label, 'Сабак жүрүп жатат');
    assert.equal(d3After.shiftStatus.schoolDayStatus.shiftLabel, '2-смена');
    assert.equal(d3After.shiftStatus.schoolDayStatus.countdownLabel, 'Сабактын бүтүшүнө');
    assert.equal(d3After.shiftStatus.schoolDayStatus.currentLesson, 1);
    assert.ok(d3After.allMonitorClasses.some(c => c.shift === 1) && d3After.allMonitorClasses.some(c => c.shift === 2));

    // Verify Shift 2 strict grade-based pages on Display 3:
    // Empty Shift-2 groups [11,10] and [9,8] are skipped; Page 1 = Grade 7 (7А..7Е, 7Ё, 7Ж, 7З), Page 2 = Grade 5 (5А..5Е)
    assert.equal(d3After.gradePages.length, 2);
    assert.deepEqual(d3After.gradePages[0].grades, [7]);
    assert.deepEqual(
      d3After.gradePages[0].classes.map(c => c.name),
      ['7А(12)', '7Б(12)', '7В(12)', '7Г(12)', '7Д(12)', '7Е(12)', '7Ё(12)', '7Ж(12)', '7З(12)']
    );
    assert.deepEqual(d3After.gradePages[1].grades, [5]);
    assert.deepEqual(
      d3After.gradePages[1].classes.map(c => c.name),
      ['5А', '5Б', '5В', '5Г', '5Д', '5Е']
    );

    // Verify full 4-page order [11,10] -> [9,8] -> [7] -> [5] and subpage splitting without mixing grade groups
    const { buildGradeGroupPages, computeClassRowLessonStates } = await import('../server/scheduleHelper.js');
    const all4Pages = buildGradeGroupPages(d3After.allMonitorClasses, [[11, 10], [9, 8], [7], [5]], 12);
    assert.equal(all4Pages.length, 4);
    assert.deepEqual(all4Pages.map(p => p.grades), [[11, 10], [9, 8], [7], [5]]);

    // Verify independent per-class lesson status calculation (completed, active, next_upcoming, future, empty)
    // and handling of different lesson times for different classes & missing times
    const entriesA = new Map([
      [1, { subject_name: 'Алгебра', start_time: '08:00', end_time: '08:45', status: 'normal' }],
      [2, { subject_name: 'Физика', start_time: '08:50', end_time: '09:35', status: 'normal' }],
      [3, { subject_name: 'Тарых', start_time: '09:40', end_time: '10:25', status: 'normal' }],
      [4, { subject_name: 'Химия', start_time: '10:35', end_time: '11:20', status: 'normal' }]
    ]);
    const entriesB = new Map([
      // Class B starts later at 09:40 (e.g. primary 1А(12) starts at 11:20) and has missing time on lesson 5
      [1, { subject_name: 'Математика', start_time: '09:40', end_time: '10:25', status: 'normal' }],
      [2, { subject_name: 'Окуу', start_time: '10:35', end_time: '11:20', status: 'normal' }],
      [5, { subject_name: 'Сүрөт', start_time: '', end_time: '', status: 'normal' }]
    ]);

    // At 09:00:00 (32400s):
    // Class A: lesson 1 completed, lesson 2 active (08:50<=09:00<09:35), lesson 3 next_upcoming, lesson 4 future, lesson 5&6 empty
    const statesA = computeClassRowLessonStates({
      classId: 1,
      nowSec: 9 * 3600,
      allowHighlights: true,
      entriesByLesson: entriesA,
      periodsByLesson: new Map()
    });
    assert.equal(statesA[1].state, 'completed');
    assert.equal(statesA[2].state, 'active');
    assert.equal(statesA[3].state, 'next_upcoming');
    assert.equal(statesA[4].state, 'future');
    assert.equal(statesA[5].state, 'empty');

    // At the exact same time 09:00:00:
    // Class B: lesson 1 (09:40) is next_upcoming (NOT active!), lesson 2 is future, lesson 5 (missing time) is future (safe)
    const statesB = computeClassRowLessonStates({
      classId: 2,
      nowSec: 9 * 3600,
      allowHighlights: true,
      entriesByLesson: entriesB,
      periodsByLesson: new Map()
    });
    assert.equal(statesB[1].state, 'next_upcoming');
    assert.equal(statesB[2].state, 'future');
    assert.equal(statesB[5].state, 'future');

    // Exact lessonEnd boundary 09:35:00 (34500s): lesson 2 is completed (lessonStart <= currentTime < lessonEnd)
    const statesAtEnd = computeClassRowLessonStates({
      classId: 1,
      nowSec: 9 * 3600 + 35 * 60,
      allowHighlights: true,
      entriesByLesson: entriesA,
      periodsByLesson: new Map()
    });
    assert.equal(statesAtEnd[2].state, 'completed');
    assert.equal(statesAtEnd[3].state, 'next_upcoming');

    // When allowHighlights is false (weekend, holiday, after school hours): no lesson is active or completed
    const statesHoliday = computeClassRowLessonStates({
      classId: 1,
      nowSec: 9 * 3600,
      allowHighlights: false,
      entriesByLesson: entriesA,
      periodsByLesson: new Map()
    });
    assert.equal(statesHoliday[1].state, 'future');
    assert.equal(statesHoliday[2].state, 'future');

    const splitSubpages = buildGradeGroupPages(d3After.allMonitorClasses, [[11, 10], [9, 8], [7], [5]], 5);
    // [11,10]=4 (1p), [9,8]=8 (2p), [7]=9 (2p), [5]=6 (2p) -> 7 subpages, never mixing grade groups!
    assert.equal(splitSubpages.length, 7);
    for (const sp of splitSubpages) {
      assert.ok(sp.classes.length <= 5);
      assert.ok(sp.classes.every(c => sp.grades.includes(c.grade)), 'Never mix different grade groups on a page');
    }

    // Verify long subject names are preserved in full without truncation
    const longSubj = d2Before.entries.find(e => (e.subject_name || '').length >= 18);
    assert.ok(longSubj, 'Long multi-word subject names must exist in display payload');
    assert.ok(
      d2Before.entries.every(e => !(e.subject_name || '').includes('…')),
      'Subject names must never be truncated with ellipsis'
    );

    // E. Pagination config: 8-second rotation and strict descending grade order on Display 1
    assert.equal(d1Before.monitor.page_interval_sec, 8);
    assert.ok(d1Before.gradePages.length > 1, 'Display 1 Shift 1 rotates across multiple grade groups');
    assert.deepEqual(d1Before.gradePages[0].grades, [11, 10]);
    assert.deepEqual(d1Before.gradePages[1].grades, [9]);
    assert.deepEqual(d1Before.gradePages[2].grades, [8]);

    // F. Bell engine at 13:00:00: Shift 2 Lesson 1 officially starts at 13:00 while Shift 1 Lesson 6 ends at 13:00.
    // Must fire at most 1 non-overlapping bell (start of Shift 2 Lesson 1), never 2 simultaneous bells!
    const bellsAtSwitch = srv.bellEngine.evaluateTick(new Date('2026-11-25T13:00:00+06:00'));
    assert.ok(bellsAtSwitch <= 1, 'At 13:00, Shift 1 end and Shift 2 start must NEVER overlap into 2 bells');
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-25T13:00:01+06:00')), 0);

    // G. Configurable switch time in admin panel (change to 13:30 and verify)
    await fetch(`${baseUrl}/api/admin/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ shift_switch_time: '13:30' })
    });
    const d3At1315 = await fetchDisplayAt(3, '2026-11-25T13:15:00+06:00');
    const d3At1330 = await fetchDisplayAt(3, '2026-11-25T13:30:00+06:00');
    assert.equal(d3At1315.shiftStatus.activeShift, 1);
    assert.equal(d3At1330.shiftStatus.activeShift, 2);
    // Restore default 13:00
    await fetch(`${baseUrl}/api/admin/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ shift_switch_time: '13:00' })
    });

    // H. Primary-school fixed shift configuration preservation (Display 2 pinned to Shift 1)
    const monitors = (await (
      await fetch(`${baseUrl}/api/admin/monitors`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json()) as Array<Record<string, unknown>>;
    const mon2 = monitors.find(m => m.monitor_number === 2)!;
    await fetch(`${baseUrl}/api/admin/monitors/${mon2.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ ...mon2, shift_mode: '1' })
    });
    const d2Pinned = await fetchDisplayAt(2, '2026-11-25T13:30:00+06:00');
    assert.equal(d2Pinned.shiftStatus.activeShift, 1);
    assert.ok(d2Pinned.classes.every(c => c.shift === 1 && c.grade <= 5));
    // Restore auto
    await fetch(`${baseUrl}/api/admin/monitors/${mon2.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ ...mon2, shift_mode: 'auto' })
    });

    // I. School closing time (18:00 — after final 17:55 lesson): keep Shift 2 visible, remove highlights & countdown
    const closed = await fetchDisplayAt(3, '2026-11-25T18:00:00+06:00');
    assert.equal(closed.shiftStatus.activeShift, 2);
    assert.ok(closed.classes.length > 0 && closed.classes.every(c => c.shift === 2));
    assert.equal(closed.shiftStatus.schoolDayStatus.phase, 'finished');
    assert.equal(closed.shiftStatus.schoolDayStatus.label, 'Бүгүнкү сабактар аяктады');
    assert.equal(closed.shiftStatus.schoolDayStatus.showActiveHighlights, false);
    assert.equal(closed.shiftStatus.schoolDayStatus.showCountdown, false);
    assert.equal(closed.shiftStatus.schoolDayStatus.nextSeconds, null);

    // J. Weekends (Saturday & Sunday) — no active highlights, no countdown, no bells on Sunday
    const sat = await fetchDisplayAt(3, '2026-11-28T10:00:00+06:00');
    assert.equal(sat.shiftStatus.isHoliday, true);
    assert.equal(sat.shiftStatus.isWeekend, true);
    assert.equal(sat.shiftStatus.schoolDayStatus.showActiveHighlights, false);
    assert.equal(sat.shiftStatus.schoolDayStatus.showCountdown, false);

    const sun = await fetchDisplayAt(3, '2026-11-29T10:00:00+06:00');
    assert.equal(sun.shiftStatus.isHoliday, true);
    assert.equal(sun.shiftStatus.isWeekend, true);
    assert.equal(sun.shiftStatus.schoolDayStatus.showActiveHighlights, false);
    assert.equal(sun.shiftStatus.schoolDayStatus.showCountdown, false);
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-29T08:00:00+06:00')), 0);

    // K. Holiday (2026-03-21 Нооруз майрамы) — no highlights, no countdown, no bells
    const hol = await fetchDisplayAt(3, '2026-03-21T10:00:00+06:00');
    assert.equal(hol.shiftStatus.isHoliday, true);
    assert.equal(hol.shiftStatus.holidayTitle, 'Нооруз майрамы');
    assert.equal(hol.shiftStatus.schoolDayStatus.showActiveHighlights, false);
    assert.equal(hol.shiftStatus.schoolDayStatus.showCountdown, false);
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-03-21T08:00:00+06:00')), 0);
  });

  await t.test('9. Lesson <-> Break Transitions, Single Bell Per Scheduled Time & Attendance Preservation', async () => {
    const fetchDisplayAt = async (mon: number, iso: string) => {
      const r = await fetch(`${baseUrl}/api/public/display/${mon}?at=${encodeURIComponent(iso)}`);
      assert.equal(r.status, 200);
      return (await r.json()) as {
        shiftStatus: {
          schoolDayStatus: {
            phase: string;
            label: string;
            currentLesson: number | null;
            currentLessonStart: string | null;
            currentLessonEnd: string | null;
            nextLesson: number | null;
            nextLessonStart: string | null;
            nextSeconds: number | null;
          };
        };
      };
    };

    // 1. Preserve previous attendance records in SQLite while attendance endpoints remain disabled
    const db = getDb();
    const firstTeacher = db.prepare('SELECT id FROM teachers ORDER BY id ASC LIMIT 1').get() as { id: number };
    db.prepare(
      `INSERT OR IGNORE INTO teacher_attendance (teacher_id, attendance_date, check_in_time, arrival_status, created_at, updated_at)
       VALUES (?, '2026-11-20', '07:55:00', 'on_time', '2026-11-20T07:55:00+06:00', '2026-11-20T07:55:00+06:00')`
    ).run(firstTeacher.id);
    const savedRow = db
      .prepare("SELECT check_in_time FROM teacher_attendance WHERE teacher_id = ? AND attendance_date = '2026-11-20'")
      .get(firstTeacher.id) as { check_in_time: string } | undefined;
    assert.equal(savedRow?.check_in_time, '07:55:00');

    // 2. Lesson 1 -> Break transition (08:44:59 -> 08:45:00 on Thursday 2026-11-26)
    const beforeBreak = await fetchDisplayAt(3, '2026-11-26T08:44:59+06:00');
    assert.equal(beforeBreak.shiftStatus.schoolDayStatus.phase, 'in_lesson');
    assert.equal(beforeBreak.shiftStatus.schoolDayStatus.label, 'Сабак жүрүп жатат');
    assert.equal(beforeBreak.shiftStatus.schoolDayStatus.currentLesson, 1);
    assert.equal(beforeBreak.shiftStatus.schoolDayStatus.nextSeconds, 1);

    const atBreak = await fetchDisplayAt(3, '2026-11-26T08:45:00+06:00');
    assert.equal(atBreak.shiftStatus.schoolDayStatus.phase, 'break');
    assert.equal(atBreak.shiftStatus.schoolDayStatus.label, 'Тыныгуу');
    assert.equal(atBreak.shiftStatus.schoolDayStatus.nextLesson, 2);
    assert.equal(atBreak.shiftStatus.schoolDayStatus.nextLessonStart, '08:50');
    assert.equal(atBreak.shiftStatus.schoolDayStatus.nextSeconds, 300);

    // Bell fires ONCE at 08:45:00 (end of Lesson 1), never twice on 08:45:01 / 08:45:02
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-26T08:45:00+06:00')), 1);
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-26T08:45:01+06:00')), 0);
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-26T08:45:02+06:00')), 0);

    // 3. Break -> Lesson 2 transition (08:49:59 -> 08:50:00)
    const endOfBreak = await fetchDisplayAt(3, '2026-11-26T08:49:59+06:00');
    assert.equal(endOfBreak.shiftStatus.schoolDayStatus.phase, 'break');
    assert.equal(endOfBreak.shiftStatus.schoolDayStatus.nextSeconds, 1);

    const atLesson2 = await fetchDisplayAt(3, '2026-11-26T08:50:00+06:00');
    assert.equal(atLesson2.shiftStatus.schoolDayStatus.phase, 'in_lesson');
    assert.equal(atLesson2.shiftStatus.schoolDayStatus.label, 'Сабак жүрүп жатат');
    assert.equal(atLesson2.shiftStatus.schoolDayStatus.currentLesson, 2);
    assert.equal(atLesson2.shiftStatus.schoolDayStatus.currentLessonStart, '08:50');
    assert.equal(atLesson2.shiftStatus.schoolDayStatus.currentLessonEnd, '09:35');

    // Bell fires ONCE at 08:50:00 (start of Lesson 2) and broadcasts to bell_listeners (laptops/phones/TVs), never twice
    const bellSock = ioClient(baseUrl, { transports: ['websocket'] });
    await new Promise<void>(resolve => bellSock.on('connect', resolve));
    bellSock.emit('bell:listen');
    await new Promise(r => setTimeout(r, 80));
    let receivedBellSoundUrl = '';
    bellSock.on('bell:trigger', (p: { soundUrl?: string }) => {
      receivedBellSoundUrl = p.soundUrl || '';
    });

    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-26T08:50:00+06:00')), 1);
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-26T08:50:01+06:00')), 0);
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-26T08:50:02+06:00')), 0);
    await new Promise(r => setTimeout(r, 120));
    assert.ok(receivedBellSoundUrl.startsWith('/uploads/'));
    bellSock.disconnect();
  });

  await t.test('10. 60s Break Exit Music, 60s Pre-Lesson Entry Music, Stop on Start & Single-Device Targeting', async () => {
    const db = getDb();
    // Configure distinct exit & entry music settings + single designated device display_1
    await fetch(`${baseUrl}/api/admin/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        break_music_enabled: '1',
        music_volume: '80',
        bell_playback_device: 'display_1'
      })
    });

    const sockD1 = ioClient(baseUrl, { transports: ['websocket'] });
    const sockD2 = ioClient(baseUrl, { transports: ['websocket'] });
    await Promise.all([
      new Promise<void>(resolve => sockD1.on('connect', resolve)),
      new Promise<void>(resolve => sockD2.on('connect', resolve))
    ]);

    sockD1.emit('bell:listen', { deviceKey: 'display_1' });
    sockD2.emit('bell:listen', { deviceKey: 'display_2' });
    await new Promise(r => setTimeout(r, 80));

    const d1Events: Array<{ musicPhase?: string; maxDurationSec?: number }> = [];
    const d2Events: Array<{ musicPhase?: string; maxDurationSec?: number }> = [];
    let d1StoppedEntry = false;

    sockD1.on('bell:trigger', (p: { musicPhase?: string; maxDurationSec?: number }) => d1Events.push(p));
    sockD2.on('bell:trigger', (p: { musicPhase?: string; maxDurationSec?: number }) => d2Events.push(p));
    sockD1.on('bell:stop_entry_music', () => {
      d1StoppedEntry = true;
    });

    // 0. Morning National Anthem at 07:55:00 -> plays once on designated display_1
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-27T07:55:00+06:00')), 1);
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-27T07:55:05+06:00')), 0);
    await new Promise(r => setTimeout(r, 80));
    assert.equal(d1Events.length, 1);
    assert.equal(d1Events[0].musicPhase, 'anthem');
    assert.equal(d2Events.length, 0);

    // 1. Lesson 2 ends at 09:35:00 on Friday 2026-11-27 -> 60s Exit Music on designated display_1 ONLY
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-27T09:35:00+06:00')), 1);
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-27T09:35:05+06:00')), 0);
    await new Promise(r => setTimeout(r, 80));
    assert.equal(d1Events.length, 2);
    assert.equal(d1Events[1].musicPhase, 'exit_music');
    assert.equal(d1Events[1].maxDurationSec, 60);
    assert.equal(d2Events.length, 0, 'Non-designated display_2 must NOT play duplicate music');

    // 2. 60s before Lesson 3 starts (09:39:00 for 09:40:00 under official regulation) -> 60s Entry Music on display_1 ONLY
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-27T09:39:00+06:00')), 1);
    await new Promise(r => setTimeout(r, 80));
    assert.equal(d1Events.length, 3);
    assert.equal(d1Events[2].musicPhase, 'entry_music');
    assert.equal(d1Events[2].maxDurationSec, 60);
    assert.equal(d2Events.length, 0);

    // 3. Lesson 3 starts at 09:40:00 -> stops entry_music immediately
    assert.equal(srv.bellEngine.evaluateTick(new Date('2026-11-27T09:40:00+06:00')), 1);
    await new Promise(r => setTimeout(r, 80));
    assert.equal(d1StoppedEntry, true, 'Entry music must stop when lesson starts');

    sockD1.disconnect();
    sockD2.disconnect();
    assert.ok(db);
  });
});
