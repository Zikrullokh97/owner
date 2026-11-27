import type { Server as SocketIOServer } from 'socket.io';
import type { CompatDatabase } from './sqliteCompat.js';
import { getSetting, logActivity } from './db.js';
import { getBishkekNow } from './timeUtils.js';
import { getBellSchedulesWithFiles, isHolidayForShift } from './scheduleHelper.js';

export interface AudioDeviceRow {
  id: number;
  device_number: number;
  name: string;
  zone_id: number;
  zone_name: string;
  device_type: 'central' | 'android_box';
  is_primary: number;
  enabled: number;
  volume: number;
  max_duration_sec: number;
  last_seen_at: string | null;
  online: number;
  audio_unlocked: number;
}

export class BellEngine {
  private timer: NodeJS.Timeout | null = null;
  private executedKeys = new Set<string>();
  private executedTimeKeys = new Set<string>();

  constructor(private db: CompatDatabase, private io: SocketIOServer) {}

  start() {
    if (this.timer) return;
    // Preload today's executed keys from DB so server restart never duplicates bells
    const today = getBishkekNow().dateStr;
    const rows = this.db
      .prepare("SELECT exec_key, scheduled_time FROM bell_history WHERE exec_key LIKE ? AND triggered_by = 'scheduler'")
      .all(`${today}_%`) as Array<{ exec_key: string; scheduled_time: string }>;
    for (const r of rows) {
      if (r.exec_key) this.executedKeys.add(r.exec_key);
      if (r.scheduled_time) this.executedTimeKeys.add(`${today}_${r.scheduled_time}`);
    }

    this.timer = setInterval(() => this.tick(), 1000);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Selects at most ONE enabled device per zone to prevent duplicate bells in the same audio zone.
   * Prefers online primary device; if primary is offline, fails over to another online enabled device in that zone.
   */
  public selectTargetDevicesForZones(targetZones?: number[]): AudioDeviceRow[] {
    const allEnabled = this.db
      .prepare('SELECT * FROM audio_devices WHERE enabled = 1 ORDER BY zone_id ASC, is_primary DESC, online DESC, device_number ASC')
      .all() as AudioDeviceRow[];

    const byZone = new Map<number, AudioDeviceRow[]>();
    for (const dev of allEnabled) {
      if (targetZones && targetZones.length > 0 && !targetZones.includes(dev.zone_id)) continue;
      const list = byZone.get(dev.zone_id) || [];
      list.push(dev);
      byZone.set(dev.zone_id, list);
    }

    const selected: AudioDeviceRow[] = [];
    for (const [, list] of byZone) {
      // Pick first online primary, else first online, else first enabled primary
      const onlinePrimary = list.find(d => d.online === 1 && d.is_primary === 1);
      const anyOnline = list.find(d => d.online === 1);
      const fallback = list[0];
      const chosen = onlinePrimary || anyOnline || fallback;
      if (chosen) selected.push(chosen);
    }
    return selected;
  }

  private tick() {
    this.evaluateTick(new Date());
  }

  /**
   * Evaluates approved bell schedules for a given instant (independent of display shift switching!).
   * Returns the count of bells triggered.
   */
  public evaluateTick(date = new Date()): number {
    let firedCount = 0;
    try {
      if (getSetting(this.db, 'bells_enabled', '1') !== '1') return 0;

      const now = getBishkekNow(date);
      // Only fire within the first 2 seconds of the minute
      if (now.seconds > 2) return 0;

      const schedules = getBellSchedulesWithFiles(this.db);
      for (const row of schedules) {
        if (!row.enabled || row.approved === 0) continue;
        const holiday = isHolidayForShift(this.db, now.dateStr, now.dayOfWeek, row.shift);
        if (holiday.holiday) continue;

        if (row.start_time === now.hhmm) {
          if (
            this.fireScheduledBell(
              now.dateStr,
              row.shift,
              row.lesson_number,
              'start',
              row.start_time,
              row.start_sound_id,
              row.start_filename || null
            )
          ) {
            firedCount++;
          }
        }
        if (row.end_time === now.hhmm) {
          if (
            this.fireScheduledBell(
              now.dateStr,
              row.shift,
              row.lesson_number,
              'end',
              row.end_time,
              row.end_sound_id,
              row.end_filename || null
            )
          ) {
            firedCount++;
          }
        }
      }
    } catch (err) {
      console.error('BellEngine tick error:', err);
    }
    return firedCount;
  }

  public fireScheduledBell(
    dateStr: string,
    shift: number,
    lessonNumber: number,
    bellType: 'start' | 'end',
    scheduledTime: string,
    audioFileId: number | null,
    filename: string | null
  ): boolean {
    const execKey = `${dateStr}_shift${shift}_lesson${lessonNumber}_${bellType}`;
    const timeKey = `${dateStr}_${scheduledTime}`;
    if (this.executedKeys.has(execKey) || this.executedTimeKeys.has(timeKey)) return false;

    // Also verify DB doesn't already have a scheduler bell for this exact date+time (survives restarts)
    const alreadyAtTime = this.db
      .prepare(
        `SELECT id FROM bell_history
         WHERE triggered_by = 'scheduler' AND exec_key LIKE ? AND scheduled_time = ?
         LIMIT 1`
      )
      .get(`${dateStr}_%`, scheduledTime);
    if (alreadyAtTime) {
      this.executedKeys.add(execKey);
      this.executedTimeKeys.add(timeKey);
      return false;
    }

    this.executedKeys.add(execKey);
    this.executedTimeKeys.add(timeKey);

    const targets = this.selectTargetDevicesForZones();
    const zones = targets.map(t => t.zone_id);
    const nowIso = getBishkekNow().iso;

    const info = this.db
      .prepare(
        `INSERT OR IGNORE INTO bell_history
         (exec_key, shift, lesson_number, bell_type, scheduled_time, executed_at, status, zones_json, audio_file_id, triggered_by)
         VALUES (?, ?, ?, ?, ?, ?, 'played', ?, ?, 'scheduler')`
      )
      .run(execKey, shift, lessonNumber, bellType, scheduledTime, nowIso, JSON.stringify(zones), audioFileId);

    if (info.changes === 0) {
      // Already executed in DB
      return false;
    }

    const globalVol = Number(getSetting(this.db, 'bell_volume', '85'));
    const globalDur = Number(getSetting(this.db, 'bell_max_duration_sec', '10'));
    const soundUrl = filename ? `/uploads/${filename}` : `/uploads/default-bell-${bellType}.wav`;

    for (const dev of targets) {
      this.io.to(`audio:${dev.device_number}`).emit('bell:trigger', {
        execKey,
        shift,
        lessonNumber,
        bellType,
        soundUrl,
        volume: dev.volume ?? globalVol,
        maxDurationSec: dev.max_duration_sec ?? globalDur,
        triggeredBy: 'scheduler',
        timestamp: nowIso
      });
    }

    this.io.to('admin').emit('bell:history_updated');
    logActivity(
      this.db,
      'info',
      'bell',
      `${shift}-смена, ${lessonNumber}-сабак (${bellType === 'start' ? 'Башталышы' : 'Аягы'}) коңгуроо кагылды`,
      { execKey, zones, devices: targets.map(d => d.device_number) }
    );
    return true;
  }

  public triggerManualOrTest(
    mode: 'manual' | 'test',
    bellType: 'start' | 'end' = 'start',
    targetZones?: number[],
    audioFileId?: number | null,
    triggeredBy = 'admin'
  ) {
    const now = getBishkekNow();
    let filename: string | null = null;
    if (audioFileId) {
      const f = this.db.prepare('SELECT filename FROM audio_files WHERE id = ?').get(audioFileId) as
        | { filename: string }
        | undefined;
      if (f) filename = f.filename;
    }
    const soundUrl = filename ? `/uploads/${filename}` : `/uploads/default-bell-${bellType}.wav`;
    const targets = this.selectTargetDevicesForZones(targetZones);
    const zones = targets.map(t => t.zone_id);
    const globalVol = Number(getSetting(this.db, 'bell_volume', '85'));
    const globalDur = Number(getSetting(this.db, 'bell_max_duration_sec', '10'));

    const execKey = `${mode}_${now.iso}_${Math.random().toString(36).slice(2, 8)}`;
    this.db
      .prepare(
        `INSERT INTO bell_history
         (exec_key, shift, lesson_number, bell_type, scheduled_time, executed_at, status, zones_json, audio_file_id, triggered_by)
         VALUES (?, 0, 0, ?, ?, ?, 'played', ?, ?, ?)`
      )
      .run(execKey, mode, now.hhmm, now.iso, JSON.stringify(zones), audioFileId ?? null, triggeredBy);

    for (const dev of targets) {
      this.io.to(`audio:${dev.device_number}`).emit('bell:trigger', {
        execKey,
        shift: 0,
        lessonNumber: 0,
        bellType: mode,
        soundUrl,
        volume: dev.volume ?? globalVol,
        maxDurationSec: mode === 'test' ? Math.min(4, dev.max_duration_sec ?? globalDur) : dev.max_duration_sec ?? globalDur,
        triggeredBy,
        timestamp: now.iso
      });
    }

    this.io.to('admin').emit('bell:history_updated');
    logActivity(this.db, 'info', 'bell', mode === 'manual' ? 'Кол менен коңгуроо кагылды' : 'Тесттик үн ойнотулду', {
      zones,
      soundUrl
    });

    return { execKey, targets: targets.map(t => t.device_number), soundUrl };
  }

  public emergencyStop(triggeredBy = 'admin') {
    const now = getBishkekNow();
    this.io.emit('bell:stop', { timestamp: now.iso, triggeredBy });
    this.db
      .prepare(
        `INSERT INTO bell_history
         (exec_key, shift, lesson_number, bell_type, scheduled_time, executed_at, status, zones_json, audio_file_id, triggered_by)
         VALUES (?, 0, 0, 'manual', ?, ?, 'stopped', '[]', NULL, ?)`
      )
      .run(`stop_${now.iso}_${Math.random().toString(36).slice(2, 7)}`, now.hhmm, now.iso, triggeredBy);
    this.io.to('admin').emit('bell:history_updated');
    logActivity(this.db, 'warn', 'bell', 'Авариялык токтотуу (Emergency Stop) иштетилди', { triggeredBy });
  }
}
