import { Router } from 'express';
import type { CompatDatabase } from '../sqliteCompat.js';
import { getSetting } from '../db.js';
import {
  buildMonitorDisplayPayload,
  computeShiftStatus,
  getBellSchedulesWithFiles,
  normalizeSwitchTime
} from '../scheduleHelper.js';
import { getPublicAttendanceSummary, issueDisplayQrToken } from '../attendanceService.js';
import { getBishkekNow } from '../timeUtils.js';

export function createPublicRouter(db: CompatDatabase): Router {
  const router = Router();

  router.get('/time', (_req, res) => {
    const now = getBishkekNow();
    res.json({
      epochMs: Date.now(),
      timezone: 'Asia/Bishkek',
      now
    });
  });

  router.get('/settings', (_req, res) => {
    res.json({
      school_name: getSetting(db, 'school_name', 'Гафур Гулям атындагы жалпы орто билим берүү мектеби'),
      timezone: getSetting(db, 'timezone', 'Asia/Bishkek'),
      default_language: getSetting(db, 'default_language', 'ky'),
      shift_switch_time: normalizeSwitchTime(getSetting(db, 'shift_switch_time', '13:00'))
    });
  });

  // Read-only public display endpoint for /display/1, /display/2, /display/3
  router.get('/display/:monitorNumber', (req, res) => {
    const monitorNumber = Number(req.params.monitorNumber);
    if (!Number.isInteger(monitorNumber) || monitorNumber < 1) {
      res.status(400).json({ error: 'Invalid monitor number' });
      return;
    }

    let targetDate = new Date();
    if (typeof req.query.at === 'string' && req.query.at.trim()) {
      const parsed = new Date(req.query.at.trim());
      if (!Number.isNaN(parsed.getTime())) {
        targetDate = parsed;
      }
    }

    const payload = buildMonitorDisplayPayload(db, monitorNumber, targetDate);
    if (!payload) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    res.json(payload);
  });

  // Dynamic 60-second Teacher Attendance QR endpoint for Smart TV display (NO teacher PII!)
  router.get('/display/:monitorNumber/qr', async (req, res) => {
    const monitorNumber = Number(req.params.monitorNumber);
    if (!Number.isInteger(monitorNumber) || monitorNumber < 1) {
      res.status(400).json({ error: 'Invalid monitor number' });
      return;
    }

    const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http';
    const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
    const origin = `${proto}://${host}`;

    try {
      const qr = await issueDisplayQrToken(db, monitorNumber, origin);
      res.json(qr);
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Aggregate teacher attendance summary only (no individual names/PII)
  router.get('/display/:monitorNumber/attendance-summary', (req, res) => {
    const monitorNumber = Number(req.params.monitorNumber);
    if (!Number.isInteger(monitorNumber) || monitorNumber < 1) {
      res.status(400).json({ error: 'Invalid monitor number' });
      return;
    }
    res.json({
      serverEpochMs: Date.now(),
      summary: getPublicAttendanceSummary(db)
    });
  });

  // Read-only public audio client endpoint for /audio/1, /audio/2
  router.get('/audio/:deviceNumber', (req, res) => {
    const deviceNumber = Number(req.params.deviceNumber);
    if (!Number.isInteger(deviceNumber) || deviceNumber < 1) {
      res.status(400).json({ error: 'Invalid device number' });
      return;
    }

    const device = db
      .prepare('SELECT * FROM audio_devices WHERE device_number = ?')
      .get(deviceNumber) as Record<string, unknown> | undefined;

    if (!device) {
      res.status(404).json({ error: 'Audio device not found' });
      return;
    }

    const zoneDevices = db
      .prepare('SELECT device_number, name, is_primary, enabled, online FROM audio_devices WHERE zone_id = ?')
      .all(device.zone_id);

    const schedules = getBellSchedulesWithFiles(db);
    const holidays = db.prepare('SELECT * FROM holiday_exceptions ORDER BY date ASC').all();
    const audioFiles = db.prepare('SELECT id, name, filename, mime_type, category FROM audio_files').all();
    const status = computeShiftStatus(db);

    res.json({
      schoolName: getSetting(db, 'school_name', 'Гафур Гулям атындагы жалпы орто билим берүү мектеби'),
      bellsEnabled: getSetting(db, 'bells_enabled', '1') === '1',
      device,
      zoneDevices,
      schedules,
      holidays,
      audioFiles,
      shiftStatus: status,
      serverEpochMs: Date.now()
    });
  });

  return router;
}
