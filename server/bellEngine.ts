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

function subtractOneMinute(hhmm: string): string {
  const [hStr, mStr] = (hhmm || '').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return '';
  const total = (h * 60 + m - 1 + 1440) % 1440;
  const nh = Math.floor(total / 60);
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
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
  public selectTargetDevicesForZones(targetZones?: number[], playbackReadyOnly = false): AudioDeviceRow[] {
    const allEnabled = this.db
      .prepare('SELECT * FROM audio_devices WHERE enabled = 1 ORDER BY zone_id ASC, is_primary DESC, online DESC, device_number ASC')
      .all() as AudioDeviceRow[];

    const byZone = new Map<number, AudioDeviceRow[]>();
    for (const dev of allEnabled) {
      if (playbackReadyOnly && (!dev.online || !dev.audio_unlocked)) continue;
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

  private resolveAudioFile(fileIdRaw: string, fallbackId: number | null, fallbackFilename: string | null) {
    if (fileIdRaw && Number(fileIdRaw) > 0) {
      const row = this.db
        .prepare('SELECT id, filename FROM audio_files WHERE id = ?')
        .get(Number(fileIdRaw)) as { id: number; filename: string } | undefined;
      if (row) return { id: row.id, filename: row.filename };
    }
    return { id: fallbackId, filename: fallbackFilename };
  }

  private emitToDesignatedBellListener(event: string, payload: unknown) {
    const designated = getSetting(this.db, 'bell_playback_device', 'display_1');
    if (designated === 'all') {
      this.io.to('bell_listeners').emit(event, payload);
      return;
    }
    const room = this.io.sockets?.adapter?.rooms?.get('bell_listeners');
    if (!room || room.size === 0) return;

    const socketsMap = this.io.sockets?.sockets;
    if (!socketsMap) {
      this.io.to('bell_listeners').emit(event, payload);
      return;
    }

    let chosenSocketId: string | null = null;
    let adminFallbackId: string | null = null;
    let firstFallbackId: string | null = null;

    for (const sid of room) {
      const s = socketsMap.get(sid);
      if (!s) continue;
      if (!firstFallbackId) firstFallbackId = sid;
      const dKey = String(s.data?.deviceKey || '');
      if (dKey === designated) {
        chosenSocketId = sid;
        break;
      }
      if (!adminFallbackId && dKey === 'admin') {
        adminFallbackId = sid;
      }
    }

    const targetSid = chosenSocketId || adminFallbackId || firstFallbackId;
    if (targetSid) {
      this.io.to(targetSid).emit(event, payload);
    }
  }

  /**
   * Evaluates approved bell schedules for a given instant (independent of display shift switching!).
   * Supports 60-second exit music at break start, 60-second entry music before next lesson, and stopping on lesson start.
   * Returns the count of bells/music triggers fired.
   */
  public evaluateTick(date = new Date()): number {
    let firedCount = 0;
    try {
      if (getSetting(this.db, 'bells_enabled', '1') !== '1') return 0;

      const now = getBishkekNow(date);
      // Allow a late timer tick without replaying a stale bell.
      if (now.seconds > 15) return 0;

      const breakMusicEnabled = getSetting(this.db, 'break_music_enabled', '1') === '1';
      const exitMusicSettingId = getSetting(this.db, 'exit_music_file_id', '');
      const entryMusicSettingId = getSetting(this.db, 'entry_music_file_id', '');
      const anthemEnabled = getSetting(this.db, 'anthem_enabled', '1') === '1';
      const anthemTime = getSetting(this.db, 'anthem_time', '07:55');
      const anthemFileSettingId = getSetting(this.db, 'anthem_file_id', '');

      // 0. Morning National Anthem at 07:55 on school days
      if (anthemEnabled && anthemTime && now.hhmm === anthemTime) {
        const holiday = isHolidayForShift(this.db, now.dateStr, now.dayOfWeek, 1);
        if (!holiday.holiday) {
          const anthemAudio = this.resolveAudioFile(
            anthemFileSettingId,
            null,
            'kyrgyzstan-anthem.mp3'
          );
          if (
            this.fireScheduledBell(
              now.dateStr,
              1,
              0,
              'start',
              anthemTime,
              anthemAudio.id,
              anthemAudio.filename,
              { durationSec: 180, musicPhase: 'anthem', execKeySuffix: 'anthem' }
            )
          ) {
            firedCount++;
          }
        }
      }

      const schedules = getBellSchedulesWithFiles(this.db);
      const activeRows = schedules.filter(row => {
        if (!row.enabled || row.approved === 0) return false;
        const holiday = isHolidayForShift(this.db, now.dateStr, now.dayOfWeek, row.shift);
        return !holiday.holiday;
      });

      // 1. Lesson start pass (runs first so 13:00 Shift 2 start takes priority over 13:00 Shift 1 end without overlap)
      for (const row of activeRows) {
        if (row.start_time === now.hhmm) {
          this.io.to('bell_listeners').emit('bell:stop_entry_music', {
            shift: row.shift,
            lessonNumber: row.lesson_number,
            timestamp: now.iso
          });
          if (
            this.fireScheduledBell(
              now.dateStr,
              row.shift,
              row.lesson_number,
              'start',
              row.start_time,
              row.start_sound_id,
              row.start_filename || null,
              { musicPhase: 'start' }
            )
          ) {
            firedCount++;
          }
        }
      }

      // 2. 60 seconds before lesson start -> play 60-second Entry Music
      if (breakMusicEnabled) {
        for (const row of activeRows) {
          const preStart = subtractOneMinute(row.start_time);
          if (preStart && preStart === now.hhmm) {
            const entryAudio = this.resolveAudioFile(
              entryMusicSettingId,
              row.start_sound_id,
              row.start_filename || null
            );
            if (
              this.fireScheduledBell(
                now.dateStr,
                row.shift,
                row.lesson_number,
                'start',
                preStart,
                entryAudio.id,
                entryAudio.filename,
                { durationSec: 60, musicPhase: 'entry_music', execKeySuffix: 'entry_music' }
              )
            ) {
              firedCount++;
            }
          }
        }
      }

      // 3. Lesson end (break start) -> play 60-second Exit Music (or regular end bell)
      for (const row of activeRows) {
        if (row.end_time === now.hhmm) {
          const exitAudio = breakMusicEnabled
            ? this.resolveAudioFile(exitMusicSettingId, row.end_sound_id, row.end_filename || null)
            : { id: row.end_sound_id, filename: row.end_filename || null };
          if (
            this.fireScheduledBell(
              now.dateStr,
              row.shift,
              row.lesson_number,
              'end',
              row.end_time,
              exitAudio.id,
              exitAudio.filename,
              breakMusicEnabled ? { durationSec: 60, musicPhase: 'exit_music' } : { musicPhase: 'end' }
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
    filename: string | null,
    opts?: { durationSec?: number; musicPhase?: 'start' | 'end' | 'exit_music' | 'entry_music' | 'anthem'; execKeySuffix?: string }
  ): boolean {
    const suffix = opts?.execKeySuffix || bellType;
    const execKey = `${dateStr}_shift${shift}_lesson${lessonNumber}_${suffix}`;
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

    const targets = this.selectTargetDevicesForZones(undefined, true);
    const zones = targets.map(t => t.zone_id);
    const nowIso = getBishkekNow().iso;
    const listenerCount = this.io.sockets?.adapter?.rooms?.get('bell_listeners')?.size ?? 0;

    const info = this.db
      .prepare(
        `INSERT OR IGNORE INTO bell_history
         (exec_key, shift, lesson_number, bell_type, scheduled_time, executed_at, status, zones_json, audio_file_id, triggered_by, target_devices_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduler', ?)`
      )
      .run(
        execKey,
        shift,
        lessonNumber,
        bellType,
        scheduledTime,
        nowIso,
        targets.length > 0 || listenerCount > 0 ? 'sent' : 'skipped',
        JSON.stringify(zones),
        audioFileId,
        JSON.stringify(targets.map(d => d.device_number))
      );

    this.executedKeys.add(execKey);
    this.executedTimeKeys.add(timeKey);
    if (info.changes === 0) {
      // Already executed in DB
      return false;
    }

    const isMusicPhase =
      opts?.musicPhase === 'exit_music' ||
      opts?.musicPhase === 'entry_music' ||
      opts?.musicPhase === 'anthem';
    const globalVol = Number(getSetting(this.db, isMusicPhase ? 'music_volume' : 'bell_volume', '85'));
    const globalDur = opts?.durationSec ?? Number(getSetting(this.db, 'bell_max_duration_sec', '10'));
    const soundUrl = filename ? `/uploads/${filename}` : `/uploads/default-bell-${bellType}.wav`;
    const musicPhase = opts?.musicPhase || bellType;

    for (const dev of targets) {
      this.io.to(`audio:${dev.device_number}`).emit('bell:trigger', {
        execKey,
        shift,
        lessonNumber,
        bellType,
        musicPhase,
        soundUrl,
        volume: isMusicPhase ? globalVol : (dev.volume ?? globalVol),
        maxDurationSec: opts?.durationSec ?? (isMusicPhase ? 60 : (dev.max_duration_sec ?? globalDur)),
        triggeredBy: 'scheduler',
        timestamp: nowIso
      });
    }

    // Broadcast to ONE designated bell listener device (preventing duplicate playback across multiple monitors)
    this.emitToDesignatedBellListener('bell:trigger', {
      execKey,
      shift,
      lessonNumber,
      bellType,
      musicPhase,
      soundUrl,
      volume: globalVol,
      maxDurationSec: globalDur,
      triggeredBy: 'scheduler',
      timestamp: nowIso
    });

    this.io.to('admin').emit('bell:history_updated');
    logActivity(
      this.db,
      'info',
      'bell',
      `${shift}-смена, ${lessonNumber}-сабак (${bellType === 'start' ? 'Башталышы' : 'Аягы'}) коңгуроо: ${targets.length} түзмөккө жөнөтүлдү`,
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

    this.io.to('bell_listeners').emit('bell:trigger', {
      execKey,
      shift: 0,
      lessonNumber: 0,
      bellType: mode,
      soundUrl,
      volume: globalVol,
      maxDurationSec: mode === 'test' ? 4 : globalDur,
      triggeredBy,
      timestamp: now.iso
    });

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
