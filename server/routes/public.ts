import { Router } from 'express';
import type { CompatDatabase } from '../sqliteCompat.js';
import { getSetting } from '../db.js';
import {
  buildMonitorDisplayPayload,
  computeShiftStatus,
  getBellSchedulesWithFiles,
  normalizeSwitchTime
} from '../scheduleHelper.js';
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

    const hasCustomAt = typeof req.query.at === 'string' && req.query.at.trim().length > 0;
    const payload = buildMonitorDisplayPayload(db, monitorNumber, targetDate, !hasCustomAt);
    if (!payload) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    res.json(payload);
  });

  // Android APK pairing & telemetry endpoints
  router.post('/display/:monitorNumber/pair', (req, res) => {
    const monitorNumber = Number(req.params.monitorNumber);
    if (!Number.isInteger(monitorNumber) || monitorNumber < 1) {
      res.status(400).json({ error: 'Invalid monitor number' });
      return;
    }
    const {
      monitorName,
      location,
      pairingCode = '',
      deviceName = '',
      apkVersion = '1.0.0',
      androidVersion = '',
      themeMode = 'auto',
      volume = 85
    } = req.body || {};

    const existing = db
      .prepare('SELECT id, pairing_code FROM monitors WHERE monitor_number = ?')
      .get(monitorNumber) as { id: number; pairing_code: string } | undefined;

    if (existing) {
      if (existing.pairing_code && pairingCode && existing.pairing_code !== String(pairingCode)) {
        res.status(403).json({ error: 'Invalid pairing code' });
        return;
      }
      db.prepare(
        `UPDATE monitors
         SET name = COALESCE(NULLIF(?, ''), name),
             location = COALESCE(NULLIF(?, ''), location),
             device_name = ?,
             apk_version = ?,
             android_version = ?,
             theme_mode = ?,
             volume = ?,
             online = 1,
             last_seen_at = ?
         WHERE monitor_number = ?`
      ).run(
        String(monitorName || ''),
        String(location || ''),
        String(deviceName),
        String(apkVersion),
        String(androidVersion),
        String(themeMode),
        Math.max(0, Math.min(100, Number(volume) || 85)),
        getBishkekNow().iso,
        monitorNumber
      );
    } else {
      db.prepare(
        `INSERT INTO monitors
         (monitor_number, name, location, resolution, classes_per_page, page_interval_sec, shift_mode, display_mode, grade_min, grade_max, font_size, show_teacher, show_time, enabled, online, last_seen_at, pairing_code, device_name, apk_version, android_version, theme_mode, volume, approved)
         VALUES (?, ?, ?, '1920x1080', 12, 8, 'auto', 'all', 1, 11, 'md', 1, 1, 1, 1, ?, ?, ?, ?, ?, ?, ?, 0)`
      ).run(
        monitorNumber,
        String(monitorName || `Монитор №${monitorNumber}`),
        String(location || ''),
        getBishkekNow().iso,
        String(pairingCode),
        String(deviceName),
        String(apkVersion),
        String(androidVersion),
        String(themeMode),
        Math.max(0, Math.min(100, Number(volume) || 85))
      );
    }
    res.json({ ok: true, monitorNumber, latestApkVersion: '1.0.0' });
  });

  router.post('/display/:monitorNumber/heartbeat', (req, res) => {
    const monitorNumber = Number(req.params.monitorNumber);
    if (!Number.isInteger(monitorNumber) || monitorNumber < 1) {
      res.status(400).json({ error: 'Invalid monitor number' });
      return;
    }
    const { apkVersion = '', androidVersion = '', deviceName = '' } = req.body || {};
    db.prepare(
      `UPDATE monitors
       SET online = 1,
           last_seen_at = ?,
           apk_version = COALESCE(NULLIF(?, ''), apk_version),
           android_version = COALESCE(NULLIF(?, ''), android_version),
           device_name = COALESCE(NULLIF(?, ''), device_name)
       WHERE monitor_number = ?`
    ).run(getBishkekNow().iso, String(apkVersion), String(androidVersion), String(deviceName), monitorNumber);

    const mon = db
      .prepare('SELECT theme_mode, volume, page_interval_sec, shift_mode, is_bell_speaker, approved FROM monitors WHERE monitor_number = ?')
      .get(monitorNumber) as Record<string, unknown> | undefined;

    res.json({
      ok: true,
      serverEpochMs: Date.now(),
      latestApkVersion: '1.0.0',
      monitor: mon || null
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
