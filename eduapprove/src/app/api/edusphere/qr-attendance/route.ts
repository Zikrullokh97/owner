import { NextRequest, NextResponse } from 'next/server';

const EDUSPHERE_BASE_URL =
  process.env.EDUSPHERE_API_URL ||
  (process.env.NODE_ENV === 'production'
    ? 'https://edusphere-production-8ffbf62a.up.railway.app'
    : 'http://127.0.0.1:3000');
const EDUSPHERE_ADMIN_USER = process.env.EDUSPHERE_ADMIN_USER || 'admin';
const EDUSPHERE_ADMIN_PASS = process.env.EDUSPHERE_ADMIN_PASS || 'admin123';

let cachedAdminToken: string | null = null;
let cachedAdminTokenExpiresAt = 0;

async function getEduSphereAdminToken(): Promise<string> {
  if (cachedAdminToken && Date.now() < cachedAdminTokenExpiresAt) {
    return cachedAdminToken;
  }

  const res = await fetch(`${EDUSPHERE_BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: EDUSPHERE_ADMIN_USER,
      password: EDUSPHERE_ADMIN_PASS
    }),
    cache: 'no-store'
  });

  if (!res.ok) {
    throw new Error(`EduSphere auth failed (${res.status})`);
  }

  const json = (await res.json()) as { token: string };
  cachedAdminToken = json.token;
  cachedAdminTokenExpiresAt = Date.now() + 25 * 60 * 1000;
  return json.token;
}

/**
 * Ensures key teachers have active QR Attendance accounts in EduSphere
 * so 1-click QR Check-IN / Check-OUT works seamlessly across both platforms.
 */
async function ensureDemoTeacherAccounts(adminToken: string, teachers: Array<Record<string, unknown>>) {
  const targets = [
    { match: 'Маматкодирова', username: 'a.mamatkodirova', phone: '+996555214890' },
    { match: 'Мирталифов', username: 'z.mirtalifov', phone: '+996550812345' },
    { match: 'Нурдинов', username: 'a.nurdinov', phone: '+996772341908' },
    { match: 'Имамова', username: 'g.imamova', phone: '+996700129440' },
    { match: 'Сулайманкулова', username: 'f.sulaymankulova', phone: '+996557901122' }
  ];

  for (const t of targets) {
    const found = teachers.find(r => String(r.full_name || '').includes(t.match));
    if (found && !found.has_account) {
      await fetch(`${EDUSPHERE_BASE_URL}/api/admin/attendance/teachers/${found.teacher_id}/account`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          username: t.username,
          phone: t.phone,
          password: 'teacher123',
          department: 'EduApprove Sync',
          active: 1
        })
      }).catch(() => {});
    }
  }
}

export async function GET(req: NextRequest) {
  try {
    const monitorNumber = Number(req.nextUrl.searchParams.get('monitor') || '1') || 1;
    const adminToken = await getEduSphereAdminToken();

    // 1. Fetch live 60-second QR token & public summary from EduSphere Monitor
    const [qrRes, teachersRes, reportRes] = await Promise.all([
      fetch(`${EDUSPHERE_BASE_URL}/api/public/display/${monitorNumber}/qr`, { cache: 'no-store' }),
      fetch(`${EDUSPHERE_BASE_URL}/api/admin/attendance/teachers`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store'
      }),
      fetch(`${EDUSPHERE_BASE_URL}/api/admin/attendance/report?period=daily`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store'
      })
    ]);

    const qrData = qrRes.ok ? ((await qrRes.json()) as Record<string, unknown>) : null;
    let teachers = teachersRes.ok ? ((await teachersRes.json()) as Array<Record<string, unknown>>) : [];
    const report = reportRes.ok ? ((await reportRes.json()) as Record<string, unknown>) : null;

    // Auto-provision the linked teacher accounts if not yet provisioned
    if (teachers.length > 0 && !teachers.some(t => t.has_account)) {
      await ensureDemoTeacherAccounts(adminToken, teachers);
      const refreshed = await fetch(`${EDUSPHERE_BASE_URL}/api/admin/attendance/teachers`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store'
      });
      if (refreshed.ok) {
        teachers = (await refreshed.json()) as Array<Record<string, unknown>>;
      }
    }

    // Extract raw token `t` from scanUrl so teachers can Check-IN/Check-OUT directly via the synced QR
    let rawQrToken = '';
    if (qrData && typeof qrData.scanUrl === 'string') {
      try {
        const u = new URL(qrData.scanUrl);
        rawQrToken = u.searchParams.get('t') || '';
      } catch {
        const m = String(qrData.scanUrl).match(/[?&]t=([^&]+)/);
        if (m) rawQrToken = decodeURIComponent(m[1]);
      }
    }

    return NextResponse.json({
      connected: true,
      edusphereUrl: EDUSPHERE_BASE_URL,
      monitorNumber,
      rawQrToken,
      qr: qrData,
      report,
      teachers: teachers.slice(0, 25)
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        connected: false,
        edusphereUrl: EDUSPHERE_BASE_URL,
        error: (err as Error).message
      },
      { status: 200 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action: 'qr_scan' | 'manual_override' | 'provision_account';
      scanType?: 'check_in' | 'check_out';
      username?: string;
      password?: string;
      rawQrToken?: string;
      teacherId?: number;
      monitorNumber?: number;
      arrivalStatus?: string;
      checkInTime?: string;
      checkOutTime?: string;
    };

    const monitorNumber = body.monitorNumber || 1;

    // A. Real QR Token Check-IN / Check-OUT using teacher credentials + live 60-second QR token
    if (body.action === 'qr_scan') {
      const adminToken = await getEduSphereAdminToken();

      // Ensure teacher has an active account with known credentials
      if (body.teacherId) {
        await fetch(`${EDUSPHERE_BASE_URL}/api/admin/attendance/teachers/${body.teacherId}/account`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
          },
          body: JSON.stringify({
            username: body.username || `teacher_${body.teacherId}`,
            phone: '',
            password: body.password || 'teacher123',
            department: 'EduApprove QR Sync',
            active: 1
          })
        });
      }

      // 1. Authenticate as teacher on EduSphere
      const loginRes = await fetch(`${EDUSPHERE_BASE_URL}/api/auth/teacher-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: body.username,
          password: body.password || 'teacher123'
        })
      });

      const loginJson = (await loginRes.json()) as { token?: string; error?: string };
      if (!loginRes.ok || !loginJson.token) {
        return NextResponse.json(
          { ok: false, error: loginJson.error || 'Мугалимдин аккаунтуна кирүү мүмкүн болгон жок' },
          { status: 400 }
        );
      }

      // 2. If no rawQrToken passed, fetch the latest live QR token from the Smart TV monitor
      let activeQrToken = body.rawQrToken || '';
      if (!activeQrToken) {
        const qrRes = await fetch(`${EDUSPHERE_BASE_URL}/api/public/display/${monitorNumber}/qr`, {
          cache: 'no-store'
        });
        const qrJson = (await qrRes.json()) as { scanUrl?: string };
        if (qrJson?.scanUrl) {
          const m = String(qrJson.scanUrl).match(/[?&]t=([^&]+)/);
          if (m) activeQrToken = decodeURIComponent(m[1]);
        }
      }

      // 3. Submit real cryptographic QR Check-IN or Check-OUT to EduSphere
      const endpoint =
        body.scanType === 'check_out'
          ? `${EDUSPHERE_BASE_URL}/api/teacher/attendance/check-out`
          : `${EDUSPHERE_BASE_URL}/api/teacher/attendance/check-in`;

      const scanRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${loginJson.token}`
        },
        body: JSON.stringify({
          token: activeQrToken,
          confirmed: body.scanType === 'check_out'
        })
      });

      const scanJson = (await scanRes.json()) as Record<string, unknown>;
      return NextResponse.json(scanJson, { status: scanRes.status });
    }

    // B. Admin/Deputy Manual Attendance Sync
    if (body.action === 'manual_override' && body.teacherId) {
      const adminToken = await getEduSphereAdminToken();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bishkek',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date());

      const res = await fetch(`${EDUSPHERE_BASE_URL}/api/admin/attendance/manual`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          teacher_id: body.teacherId,
          attendance_date: today,
          check_in_time: body.checkInTime || '07:50',
          check_out_time: body.checkOutTime || null,
          arrival_status: body.arrivalStatus || 'on_time',
          note: 'EduApprove платформасы аркылуу синхрондоштурулду'
        })
      });

      const json = (await res.json()) as Record<string, unknown>;
      return NextResponse.json(json, { status: res.status });
    }

    return NextResponse.json({ ok: false, error: 'Unknown action' }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
