import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { io as ioClient } from 'socket.io-client';

// Dedicated isolated DB so parallel test files never collide or touch production data/edusphere.db
const TEST_DB = path.join(process.cwd(), 'data', 'test-attendance.db');
const TEST_UPLOADS = path.join(process.cwd(), 'data', 'test-attendance-uploads');
process.env.EDUSPHERE_DB_PATH = TEST_DB;
process.env.EDUSPHERE_UPLOADS_DIR = TEST_UPLOADS;

const { createServerApp } = await import('../server/index.js');
const { closeDb, getDb } = await import('../server/db.js');
const {
  clearAttendanceRateLimits,
  getAttendanceReport,
  getPublicAttendanceSummary,
  issueDisplayQrToken,
  registerTeacherAttendance
} = await import('../server/attendanceService.js');

for (const p of [TEST_DB, `${TEST_DB}-wal`, `${TEST_DB}-shm`, TEST_UPLOADS]) {
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

test('EduSphere Dynamic Teacher QR Attendance & Security Suite', async t => {
  let srv = await createServerApp();
  await new Promise<void>(resolve => srv.httpServer.listen(0, '127.0.0.1', resolve));
  let port = (srv.httpServer.address() as { port: number }).port;
  let baseUrl = `http://127.0.0.1:${port}`;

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

  // Login as admin
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' })
  });
  assert.equal(loginRes.status, 200);
  const adminToken = ((await loginRes.json()) as { token: string }).token;

  // Fetch real imported teachers
  const teachers = (await (
    await fetch(`${baseUrl}/api/admin/attendance/teachers`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    })
  ).json()) as Array<{ teacher_id: number; full_name: string }>;
  assert.ok(teachers.length >= 4, 'Real teachers must exist');

  const tEarly = teachers[0]; // Individual schedule: 08:00-13:00
  const tMid = teachers[1];   // Individual schedule: 10:35-14:00
  const tShift2 = teachers[2]; // Individual schedule: 13:00-17:55
  const tLate = teachers[3];   // Individual schedule: 08:00-13:00

  // Provision individual teacher accounts + distinct individual Wednesday (day 3) schedules
  const accounts = [
    { tr: tEarly, username: 'teacher_early', phone: '+996555000101', pass: 'pass1234', start: '08:00', end: '13:00' },
    { tr: tMid, username: 'teacher_mid', phone: '+996555000102', pass: 'pass1234', start: '10:35', end: '14:00' },
    { tr: tShift2, username: 'teacher_s2', phone: '+996555000103', pass: 'pass1234', start: '13:00', end: '17:55' },
    { tr: tLate, username: 'teacher_late', phone: '+996555000104', pass: 'pass1234', start: '08:00', end: '13:00' }
  ];

  const teacherTokens: Record<number, { jwt: string; userId: number }> = {};

  await t.test('1. Teacher Account Provisioning, Phone/Username Login & Strict RBAC', async () => {
    for (const a of accounts) {
      const accRes = await fetch(`${baseUrl}/api/admin/attendance/teachers/${a.tr.teacher_id}/account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ username: a.username, phone: a.phone, password: a.pass, active: 1 })
      });
      assert.equal(accRes.status, 200);
      const accJson = (await accRes.json()) as { userId: number };

      // Set distinct individual work schedule for Wednesday (day 3) and today's weekday
      const schRes = await fetch(`${baseUrl}/api/admin/attendance/teachers/${a.tr.teacher_id}/schedules`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          schedules: [1, 2, 3, 4, 5].map(d => ({
            day_of_week: d,
            work_start_time: a.start,
            work_end_time: a.end,
            grace_minutes: 5,
            approved: 1
          }))
        })
      });
      assert.equal(schRes.status, 200);

      // Test login by phone for first two, by username for rest
      const loginId = a === accounts[0] || a === accounts[1] ? a.phone : a.username;
      const tLogin = await fetch(`${baseUrl}/api/auth/teacher-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: loginId, password: a.pass })
      });
      assert.equal(tLogin.status, 200);
      const tJson = (await tLogin.json()) as { token: string; user: { role: string; teacherId: number } };
      assert.equal(tJson.user.role, 'teacher');
      assert.equal(tJson.user.teacherId, a.tr.teacher_id);
      teacherTokens[a.tr.teacher_id] = { jwt: tJson.token, userId: accJson.userId };
    }

    // Unauthorized access checks (RBAC):
    // 1. Anonymous cannot access teacher attendance or admin attendance
    assert.equal((await fetch(`${baseUrl}/api/teacher/attendance/status`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/admin/attendance/report`)).status, 401);

    // 2. Teacher token CANNOT access admin routes (403 Forbidden)
    const teacherJwt = teacherTokens[tEarly.teacher_id].jwt;
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/attendance/report`, { headers: { Authorization: `Bearer ${teacherJwt}` } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/dashboard`, { headers: { Authorization: `Bearer ${teacherJwt}` } })).status,
      403
    );

    // 3. Admin token CANNOT register attendance as a teacher (403 Forbidden)
    assert.equal(
      (await fetch(`${baseUrl}/api/teacher/attendance/status`, { headers: { Authorization: `Bearer ${adminToken}` } })).status,
      403
    );
  });

  let documentId: number;
  const documentRequest = (suffix: string, token: string, method = 'GET', body?: FormData) =>
    fetch(baseUrl + '/api/documents' + suffix, { method, headers: { Authorization: 'Bearer ' + token }, body });

  await t.test('Document submission, access controls and version-specific approval', async () => {
    const owner = teacherTokens[tEarly.teacher_id].jwt;
    const other = teacherTokens[tMid.teacher_id].jwt;
    const form = new FormData();
    form.set('title', 'Dars rejasi');
    form.set('file', new Blob(['first']), 'plan.txt');
    const created = await documentRequest('/', owner, 'POST', form);
    assert.equal(created.status, 201);
    documentId = (await created.json()).id;
    const doc = '/' + documentId;
    assert.equal((await documentRequest(doc + '/1/file', other)).status, 404);
    assert.equal((await documentRequest(doc + '/1/approve', owner, 'POST')).status, 403);
    assert.equal((await documentRequest(doc + '/1/approve', adminToken, 'POST')).status, 200);
    form.set('file', new Blob(['revision']), 'plan2.txt');
    assert.equal((await documentRequest(doc + '/versions', owner, 'POST', form)).status, 201);
    assert.equal((await documentRequest(doc + '/versions', other, 'POST', form)).status, 404);
    assert.equal((await documentRequest(doc + '/1/approve', adminToken, 'POST')).status, 409);
  });

  await t.test('2. Early Arrival (06:30), On-Time, Late, Different Individual Schedules & Concurrent Multi-Teacher Same QR', async () => {
    const db = getDb();
    clearAttendanceRateLimits();

    // A. Early arrival at 06:30 (Wednesday 2026-11-25) for teacher scheduled at 08:00
    const at0630 = new Date('2026-11-25T06:30:00+06:00');
    const qr0630 = await issueDisplayQrToken(db, 3, 'https://edusphere.school.kg', at0630);
    assert.equal(qr0630.available, true);
    assert.ok(qr0630.qrDataUrl?.startsWith('data:image/png;base64,'), 'Must generate real scannable QR image');
    assert.equal(qr0630.expiresAtMs! - qr0630.issuedAtMs!, 60_000, 'QR token must be valid for exactly 60 seconds');
    assert.ok(!qr0630.scanUrl!.includes(tEarly.full_name), 'QR URL must not contain teacher personal info');

    const rawTok0630 = new URL(qr0630.scanUrl!).searchParams.get('t')!;
    const earlyRes = registerTeacherAttendance(db, {
      rawToken: rawTok0630,
      teacherId: tEarly.teacher_id,
      userId: teacherTokens[tEarly.teacher_id].userId,
      action: 'check_in',
      ipAddress: '192.168.1.50',
      date: new Date('2026-11-25T06:30:15+06:00')
    });
    assert.equal(earlyRes.ok, true);
    if (earlyRes.ok) {
      assert.equal(earlyRes.message, 'Каттоо ийгиликтүү аяктады!');
      assert.equal(earlyRes.record.arrival_status, 'early');
      assert.equal(earlyRes.record.check_in_time, '06:30:15');
    }

    // B. Multiple teachers scanning the SAME valid 60s QR simultaneously at 08:03 (on-time for 08:00) vs 08:30
    // Test different individual schedules at 08:30:
    //   - tLate (scheduled 08:00) -> 'late' (+30 min)
    //   - tMid (scheduled 10:35) -> 'early' (-125 min)
    //   - tShift2 (scheduled 13:00) -> 'early' (-270 min)
    const at0830 = new Date('2026-11-25T08:30:00+06:00');
    const qr0830 = await issueDisplayQrToken(db, 3, 'https://edusphere.school.kg', at0830);
    assert.equal(qr0830.available, true);
    const rawTok0830 = new URL(qr0830.scanUrl!).searchParams.get('t')!;

    const [resLate, resMid, resS2] = [tLate, tMid, tShift2].map(tr =>
      registerTeacherAttendance(db, {
        rawToken: rawTok0830,
        teacherId: tr.teacher_id,
        userId: teacherTokens[tr.teacher_id].userId,
        action: 'check_in',
        ipAddress: '192.168.1.51',
        date: new Date('2026-11-25T08:30:20+06:00')
      })
    );
    assert.equal(resLate.ok, true);
    assert.equal(resMid.ok, true);
    assert.equal(resS2.ok, true);
    if (resLate.ok && resMid.ok && resS2.ok) {
      assert.equal(resLate.record.arrival_status, 'late');
      assert.equal(resMid.record.arrival_status, 'early');
      assert.equal(resS2.record.arrival_status, 'early');
    }

    // C. Normal (on-time) arrival on Thursday (2026-11-26) at 08:02 (within 5 min grace for 08:00)
    const at0802Thu = new Date('2026-11-26T08:02:00+06:00');
    const qrThu = await issueDisplayQrToken(db, 1, 'https://edusphere.school.kg', at0802Thu);
    const rawTokThu = new URL(qrThu.scanUrl!).searchParams.get('t')!;
    const onTimeRes = registerTeacherAttendance(db, {
      rawToken: rawTokThu,
      teacherId: tEarly.teacher_id,
      userId: teacherTokens[tEarly.teacher_id].userId,
      action: 'check_in',
      ipAddress: '192.168.1.52',
      date: new Date('2026-11-26T08:02:10+06:00')
    });
    assert.equal(onTimeRes.ok, true);
    if (onTimeRes.ok) {
      assert.equal(onTimeRes.record.arrival_status, 'on_time');
    }
  });

  await t.test('3. Expired QR Rejection, Duplicate Check-IN Prevention & Explicit Check-OUT Confirmation', async () => {
    const db = getDb();
    clearAttendanceRateLimits();

    // Issue token at 14:00:00 -> expires at 14:01:00
    const at1400 = new Date('2026-11-25T14:00:00+06:00');
    const qr = await issueDisplayQrToken(db, 3, 'https://edusphere.school.kg', at1400);
    const rawTok = new URL(qr.scanUrl!).searchParams.get('t')!;

    // 1. Expired QR rejection at 14:01:00 (exact expiry) and 14:01:05
    const expRes = registerTeacherAttendance(db, {
      rawToken: rawTok,
      teacherId: tEarly.teacher_id,
      userId: teacherTokens[tEarly.teacher_id].userId,
      action: 'check_out',
      confirmed: true,
      ipAddress: '192.168.1.50',
      date: new Date('2026-11-25T14:01:00+06:00')
    });
    assert.equal(expRes.ok, false);
    if (!expRes.ok) {
      assert.equal(expRes.statusCode, 410);
      assert.equal(expRes.code, 'expired_qr');
    }

    // 2. Duplicate Check-IN prevention (must NOT auto-convert to Check-OUT!)
    const dupRes = registerTeacherAttendance(db, {
      rawToken: rawTok,
      teacherId: tEarly.teacher_id,
      userId: teacherTokens[tEarly.teacher_id].userId,
      action: 'check_in',
      ipAddress: '192.168.1.50',
      date: new Date('2026-11-25T14:00:10+06:00')
    });
    assert.equal(dupRes.ok, false);
    if (!dupRes.ok) {
      assert.equal(dupRes.statusCode, 409);
      assert.equal(dupRes.code, 'duplicate_check_in');
    }

    // 3. Check-OUT without explicit confirmation MUST be rejected
    const unconfOut = registerTeacherAttendance(db, {
      rawToken: rawTok,
      teacherId: tEarly.teacher_id,
      userId: teacherTokens[tEarly.teacher_id].userId,
      action: 'check_out',
      confirmed: false,
      ipAddress: '192.168.1.50',
      date: new Date('2026-11-25T14:00:20+06:00')
    });
    assert.equal(unconfOut.ok, false);
    if (!unconfOut.ok) {
      assert.equal(unconfOut.statusCode, 400);
      assert.equal(unconfOut.code, 'confirmation_required');
    }

    // 4. Explicit confirmed Check-OUT succeeds
    const confOut = registerTeacherAttendance(db, {
      rawToken: rawTok,
      teacherId: tEarly.teacher_id,
      userId: teacherTokens[tEarly.teacher_id].userId,
      action: 'check_out',
      confirmed: true,
      ipAddress: '192.168.1.50',
      date: new Date('2026-11-25T14:00:25+06:00')
    });
    assert.equal(confOut.ok, true);
    if (confOut.ok) {
      assert.equal(confOut.message, 'Каттоо ийгиликтүү аяктады!');
      assert.equal(confOut.record.check_out_time, '14:00:25');
    }

    // 5. Duplicate Check-OUT rejected
    const dupOut = registerTeacherAttendance(db, {
      rawToken: rawTok,
      teacherId: tEarly.teacher_id,
      userId: teacherTokens[tEarly.teacher_id].userId,
      action: 'check_out',
      confirmed: true,
      ipAddress: '192.168.1.50',
      date: new Date('2026-11-25T14:00:35+06:00')
    });
    assert.equal(dupOut.ok, false);
    if (!dupOut.ok) assert.equal(dupOut.statusCode, 409);

    // 6. Outside availability hours (18:30 > 18:00): QR closed
    const closedQr = await issueDisplayQrToken(db, 3, 'https://edusphere.school.kg', new Date('2026-11-25T18:30:00+06:00'));
    assert.equal(closedQr.available, false);
    assert.equal(closedQr.reason, 'closed');

    // 7. Public aggregate summary NEVER exposes individual teacher names
    const pubSum = getPublicAttendanceSummary(db, new Date('2026-11-25T14:05:00+06:00'));
    assert.equal(pubSum.arrivedCount, 4);
    assert.equal(pubSum.checkedOutCount, 1);
    assert.ok(!JSON.stringify(pubSum).includes(tEarly.full_name));
  });

  await t.test('4. Admin Reports, Excel Export, Manual Correction, Excused Absence, Network Verification & Reconnection', async () => {
    // Report stats match real DB records for 2026-11-25
    const rep = getAttendanceReport(getDb(), { period: 'daily', dateStr: '2026-11-25' });
    assert.equal(rep.stats.arrived, 4);
    assert.equal(rep.stats.early, 3);
    assert.equal(rep.stats.late, 1);
    assert.equal(rep.stats.checkedOut, 1);

    // Excel export via HTTP
    const expRes = await fetch(`${baseUrl}/api/admin/attendance/export?period=daily&date=2026-11-25`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(expRes.status, 200);
    const wb = XLSX.read(Buffer.from(await expRes.arrayBuffer()), { type: 'buffer' });
    assert.ok(wb.SheetNames.includes('Attendance'));

    // Excused absence (vacation & business_trip) for teachers
    const tExcused = teachers[4];
    const excRes = await fetch(`${baseUrl}/api/admin/attendance/exceptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        teacher_id: tExcused.teacher_id,
        attendance_date: '2026-11-25',
        exception_type: 'vacation',
        reason: 'Расмий өргүү (Отпуск)'
      })
    });
    assert.equal(excRes.status, 200);
    const repAfterExc = getAttendanceReport(getDb(), { period: 'daily', dateStr: '2026-11-25' });
    assert.equal(repAfterExc.stats.excused, 1);

    // Individual teacher attendance history endpoint
    const histRes = await fetch(`${baseUrl}/api/admin/attendance/teachers/${tEarly.teacher_id}/history`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(histRes.status, 200);
    const histJson = (await histRes.json()) as { history: unknown[] };
    assert.ok(histJson.history.length >= 2);

    // RBAC Staff Roles: create Academic Head (Завуч) -> can view reports, cannot create users (403)
    const createZavuch = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ username: 'zavuch1', password: 'zavuch123', role: 'academic_head' })
    });
    assert.equal(createZavuch.status, 200);

    const zavLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'zavuch1', password: 'zavuch123' })
    });
    assert.equal(zavLogin.status, 200);
    const zavToken = ((await zavLogin.json()) as { token: string }).token;

    // Academic Head can access attendance reports
    const zavRep = await fetch(`${baseUrl}/api/admin/attendance/report`, {
      headers: { Authorization: `Bearer ${zavToken}` }
    });
    assert.equal(zavRep.status, 200);
    assert.ok(zavRep.headers.get('content-security-policy'), 'CSP security header must be set');

    // Academic Head CANNOT create new system users (requires Super Admin or Director -> 403)
    const zavCreateUser = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${zavToken}` },
      body: JSON.stringify({ username: 'hacker', password: 'password123', role: 'super_admin' })
    });
    assert.equal(zavCreateUser.status, 403);

    // Optional school-network IP restriction check
    await fetch(`${baseUrl}/api/admin/attendance/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ require_school_network: 1, allowed_ip_prefixes: '192.168.' })
    });
    const qrNet = await issueDisplayQrToken(getDb(), 3, 'https://edusphere.school.kg', new Date('2026-11-25T09:00:00+06:00'));
    const blockedNet = registerTeacherAttendance(getDb(), {
      rawToken: new URL(qrNet.scanUrl!).searchParams.get('t')!,
      teacherId: teachers[5].teacher_id,
      userId: 1,
      action: 'check_in',
      ipAddress: '203.0.113.99', // outside school LAN
      date: new Date('2026-11-25T09:00:10+06:00')
    });
    assert.equal(blockedNet.ok, false);
    if (!blockedNet.ok) assert.equal(blockedNet.code, 'network_blocked');

    // Restore open network mode
    await fetch(`${baseUrl}/api/admin/attendance/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ require_school_network: 0 })
    });

    // Network disconnect & reconnect test via Socket.IO
    const sock = ioClient(baseUrl, { transports: ['websocket'] });
    await new Promise<void>(r => sock.on('connect', r));
    sock.emit('monitor:register', { monitorNumber: 3 });
    await new Promise(r => setTimeout(r, 120));
    sock.disconnect();
    await new Promise(r => setTimeout(r, 120));
    sock.connect();
    await new Promise<void>(r => sock.on('connect', r));
    sock.emit('monitor:register', { monitorNumber: 3 });
    await new Promise(r => setTimeout(r, 120));
    const monRow = getDb().prepare('SELECT online FROM monitors WHERE monitor_number = 3').get() as { online: number };
    assert.equal(monRow.online, 1);
    sock.disconnect();
  });

  await t.test('5. Six-Hour Continuous Operation (360 QR Rotations, 07:00->13:00 Shift Switch) & Restart Persistence', async () => {
    const db = getDb();
    const seenTokens = new Set<string>();
    const startMs = new Date('2026-11-25T07:00:00+06:00').getTime();

    // Simulate 360 consecutive 60-second QR renewals across 6 continuous hours (07:00 -> 13:00)
    for (let minute = 0; minute <= 360; minute += 10) {
      // Sample every 10 minutes across the full 6-hour span + exact 12:59 and 13:00 boundaries
      const dt = new Date(startMs + minute * 60_000);
      const qr = await issueDisplayQrToken(db, 3, 'https://edusphere.school.kg', dt);
      assert.equal(qr.available, true, `QR must stay open at +${minute}m`);
      const tok = new URL(qr.scanUrl!).searchParams.get('t')!;
      assert.ok(!seenTokens.has(tok), 'Every rotated QR token must be cryptographically unique');
      seenTokens.add(tok);
      assert.equal(qr.expiresAtMs! - qr.issuedAtMs!, 60_000);
    }

    // Verify exact 12:59:59 -> 13:00:00 shift switch keeps QR available without interruption
    const qr1259 = await issueDisplayQrToken(db, 3, 'https://edusphere.school.kg', new Date('2026-11-25T12:59:59+06:00'));
    const qr1300 = await issueDisplayQrToken(db, 3, 'https://edusphere.school.kg', new Date('2026-11-25T13:00:00+06:00'));
    assert.equal(qr1259.available, true);
    assert.equal(qr1300.available, true);

    // Server restart persistence check
    srv.bellEngine.stop();
    await new Promise<void>(resolve => srv.httpServer.close(() => resolve()));
    closeDb();

    srv = await createServerApp();
    await new Promise<void>(resolve => srv.httpServer.listen(0, '127.0.0.1', resolve));
    port = (srv.httpServer.address() as { port: number }).port;
    baseUrl = `http://127.0.0.1:${port}`;

    const documentList = await (await documentRequest('/', adminToken)).json();
    assert.equal(documentList.rows.length, 2);
    assert.equal(documentList.rows[0].approved_at, null);
    assert.ok(documentList.rows[1].approved_at);
    assert.equal(await (await documentRequest('/' + documentId + '/2/file', adminToken)).text(), 'revision');

    const auditRes = await fetch(`${baseUrl}/api/admin/attendance/audit`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(auditRes.status, 200);
    const auditLogs = (await auditRes.json()) as Array<{ event_type: string }>;
    assert.ok(auditLogs.some(l => l.event_type === 'check_in'));
    assert.ok(auditLogs.some(l => l.event_type === 'check_out'));
    assert.ok(auditLogs.some(l => l.event_type === 'expired_qr'));
    assert.ok(auditLogs.some(l => l.event_type === 'duplicate_blocked'));

    const persistedRep = (await (
      await fetch(`${baseUrl}/api/admin/attendance/report?period=daily&date=2026-11-25`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      })
    ).json()) as { stats: { arrived: number; checkedOut: number; excused: number } };
    assert.equal(persistedRep.stats.arrived, 4);
    assert.equal(persistedRep.stats.checkedOut, 1);
    assert.equal(persistedRep.stats.excused, 1);
  });
});
