import type { CompatDatabase } from './sqliteCompat.js';
import { getSetting } from './db.js';
import { getBishkekNow, secondsFromBishkekNow, timeToSeconds, type BishkekDateTime } from './timeUtils.js';

export interface BellScheduleRow {
  id: number;
  shift: number;
  lesson_number: number;
  start_time: string;
  end_time: string;
  start_sound_id: number | null;
  end_sound_id: number | null;
  enabled: number;
  approved?: number;
  start_filename?: string | null;
  end_filename?: string | null;
}

export interface HolidayRow {
  id: number;
  date: string;
  title: string;
  shift: number;
  is_working_day: number;
}

export type SchoolDayPhase = 'before_lessons' | 'in_lesson' | 'break' | 'finished' | 'holiday' | 'weekend';

export interface SchoolDayStatus {
  phase: SchoolDayPhase;
  label: string;
  shiftLabel: string;
  showActiveHighlights: boolean;
  showCountdown: boolean;
  nextSeconds: number | null;
  nextLabel: string;
}

export interface ShiftStatus {
  now: BishkekDateTime;
  isHoliday: boolean;
  isWeekend: boolean;
  holidayTitle: string | null;
  activeShift: number; // 1, 2, or 3
  currentLesson: number | null; // 1..6 if currently inside a lesson, else null
  inBreak: boolean;
  shiftSwitchTime: string;
  schoolDayStatus: SchoolDayStatus;
  nextBell: {
    shift: number;
    lessonNumber: number;
    bellType: 'start' | 'end';
    time: string;
    secondsRemaining: number;
  } | null;
}

export function normalizeSwitchTime(raw: string | undefined | null): string {
  const s = String(raw || '').trim();
  if (/^\d{1,2}:\d{2}$/.test(s)) {
    const [h, m] = s.split(':').map(Number);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  return '13:00';
}

/**
 * Pure automatic shift determination using Asia/Bishkek local time and configurable switch time (default 13:00).
 * Before switch time (e.g. 12:59:59) -> Shift 1.
 * At or after switch time (e.g. 13:00:00+) -> Shift 2.
 */
export function getAutoDisplayShift(nowSec: number, switchTimeStr = '13:00'): 1 | 2 {
  const switchSec = timeToSeconds(normalizeSwitchTime(switchTimeStr));
  return nowSec < switchSec ? 1 : 2;
}

export function isHolidayForShift(
  db: CompatDatabase,
  dateStr: string,
  dayOfWeek: number,
  shift: number
): { holiday: boolean; isWeekend: boolean; title: string | null } {
  const exc = db
    .prepare('SELECT * FROM holiday_exceptions WHERE date = ? AND (shift = 0 OR shift = ?) ORDER BY shift DESC LIMIT 1')
    .get(dateStr, shift) as HolidayRow | undefined;

  if (exc) {
    if (exc.is_working_day === 1) return { holiday: false, isWeekend: false, title: null };
    return { holiday: true, isWeekend: false, title: exc.title };
  }
  if (dayOfWeek === 0) {
    return { holiday: true, isWeekend: true, title: 'Жекшемби (Дем алыш)' };
  }
  return { holiday: false, isWeekend: false, title: null };
}

export function isDisplayRestDay(
  db: CompatDatabase,
  dateStr: string,
  dayOfWeek: number,
  shift: number
): { holiday: boolean; isWeekend: boolean; title: string | null } {
  const exc = db
    .prepare('SELECT * FROM holiday_exceptions WHERE date = ? AND (shift = 0 OR shift = ?) ORDER BY shift DESC LIMIT 1')
    .get(dateStr, shift) as HolidayRow | undefined;

  if (exc) {
    if (exc.is_working_day === 1) return { holiday: false, isWeekend: false, title: null };
    return { holiday: true, isWeekend: false, title: exc.title };
  }
  if (dayOfWeek === 0) {
    return { holiday: true, isWeekend: true, title: 'Жекшемби (Дем алыш)' };
  }
  if (dayOfWeek === 6) {
    const satCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM timetable_entries WHERE day_of_week = 6 AND lesson_number <= 6 AND status != 'cancelled'")
        .get() as { c: number }
    ).c;
    if (satCount === 0) {
      return { holiday: true, isWeekend: true, title: 'Ишемби (Дем алыш)' };
    }
  }
  return { holiday: false, isWeekend: false, title: null };
}

export function getBellSchedulesWithFiles(db: CompatDatabase): BellScheduleRow[] {
  return db
    .prepare(
      `SELECT b.*, sf.filename AS start_filename, ef.filename AS end_filename
       FROM bell_schedules b
       LEFT JOIN audio_files sf ON sf.id = b.start_sound_id
       LEFT JOIN audio_files ef ON ef.id = b.end_sound_id
       ORDER BY b.shift ASC, b.lesson_number ASC`
    )
    .all() as BellScheduleRow[];
}

export interface SimplePeriod {
  class_id: number;
  lesson_number: number;
  start_time: string;
  end_time: string;
  status?: string;
}

export function computeSchoolDayStatus(params: {
  nowSec: number;
  isHoliday: boolean;
  isWeekend: boolean;
  holidayTitle: string | null;
  activeShift: number;
  shiftMode: string;
  activeClassIds: Set<number>;
  entries: SimplePeriod[];
  lessonPeriods: SimplePeriod[];
  fallbackBellSchedules: Array<{ shift: number; lesson_number: number; start_time: string; end_time: string }>;
  allShiftFirstStartSec?: number;
}): SchoolDayStatus {
  const {
    nowSec,
    isHoliday,
    isWeekend,
    holidayTitle,
    activeShift,
    shiftMode,
    activeClassIds,
    entries,
    lessonPeriods,
    fallbackBellSchedules,
    allShiftFirstStartSec
  } = params;

  const shiftLabel = `${activeShift}-смена`;

  if (isHoliday) {
    return {
      phase: isWeekend ? 'weekend' : 'holiday',
      label: holidayTitle || 'Дем алыш күнү',
      shiftLabel,
      showActiveHighlights: false,
      showCountdown: false,
      nextSeconds: null,
      nextLabel: ''
    };
  }

  // Collect actual lesson time intervals (lessons 1..6) for the displayed active-shift classes
  const windows: Array<{ st: number; et: number; lessonNumber: number }> = [];
  const seenKey = new Set<string>();

  for (const e of entries) {
    if (e.lesson_number < 1 || e.lesson_number > 6) continue;
    if (e.status === 'cancelled') continue;
    if (activeClassIds.size > 0 && !activeClassIds.has(e.class_id)) continue;
    if (e.start_time && e.end_time) {
      const st = timeToSeconds(e.start_time);
      const et = timeToSeconds(e.end_time);
      if (st > 0 && et > st) {
        windows.push({ st, et, lessonNumber: e.lesson_number });
        seenKey.add(`${e.class_id}_${e.lesson_number}`);
      }
    }
  }

  for (const p of lessonPeriods) {
    if (p.lesson_number < 1 || p.lesson_number > 6) continue;
    if (activeClassIds.size > 0 && !activeClassIds.has(p.class_id)) continue;
    const key = `${p.class_id}_${p.lesson_number}`;
    if (seenKey.has(key)) continue;
    if (p.start_time && p.end_time) {
      const st = timeToSeconds(p.start_time);
      const et = timeToSeconds(p.end_time);
      if (st > 0 && et > st) {
        windows.push({ st, et, lessonNumber: p.lesson_number });
      }
    }
  }

  // Fallback to bell schedules for this shift if no class-level periods exist
  if (windows.length === 0) {
    for (const b of fallbackBellSchedules) {
      if (b.shift !== activeShift || b.lesson_number > 6) continue;
      const st = timeToSeconds(b.start_time);
      const et = timeToSeconds(b.end_time);
      if (st > 0 && et > st) windows.push({ st, et, lessonNumber: b.lesson_number });
    }
  }

  if (windows.length === 0) {
    return {
      phase: 'finished',
      label: 'Бүгүнкү сабактар аяктады',
      shiftLabel,
      showActiveHighlights: false,
      showCountdown: false,
      nextSeconds: null,
      nextLabel: ''
    };
  }

  let firstStart = Infinity;
  let lastEnd = -1;
  let activeEndSoonest = Infinity;
  let activeLessonNum: number | null = null;
  let nextStartSoonest = Infinity;
  let nextStartLessonNum: number | null = null;

  for (const w of windows) {
    if (w.st < firstStart) firstStart = w.st;
    if (w.et > lastEnd) lastEnd = w.et;
    if (nowSec >= w.st && nowSec < w.et) {
      if (w.et < activeEndSoonest) {
        activeEndSoonest = w.et;
        activeLessonNum = w.lessonNumber;
      }
    } else if (nowSec < w.st) {
      if (w.st < nextStartSoonest) {
        nextStartSoonest = w.st;
        nextStartLessonNum = w.lessonNumber;
      }
    }
  }

  const dayStartThreshold =
    activeShift === 1 || shiftMode === '1' || shiftMode === '2' || shiftMode === '3'
      ? firstStart
      : Math.min(firstStart, allShiftFirstStartSec ?? firstStart);

  // 1. Before lessons start
  if (nowSec < dayStartThreshold) {
    return {
      phase: 'before_lessons',
      label: 'Сабактар баштала элек',
      shiftLabel,
      showActiveHighlights: false,
      showCountdown: true,
      nextSeconds: Math.max(0, firstStart - nowSec),
      nextLabel: '1-сабак башталышы'
    };
  }

  // 2. After the final lesson of the day (for Shift 2/3 or fixed-shift monitors after their last lesson)
  const isEndOfDay =
    nowSec >= lastEnd && (activeShift >= 2 || shiftMode === '1' || shiftMode === '2' || shiftMode === '3');
  if (isEndOfDay) {
    return {
      phase: 'finished',
      label: 'Бүгүнкү сабактар аяктады',
      shiftLabel,
      showActiveHighlights: false,
      showCountdown: false,
      nextSeconds: null,
      nextLabel: ''
    };
  }

  // 3. Inside an active lesson
  if (activeLessonNum !== null && activeEndSoonest < Infinity) {
    return {
      phase: 'in_lesson',
      label: shiftLabel,
      shiftLabel,
      showActiveHighlights: true,
      showCountdown: true,
      nextSeconds: Math.max(0, activeEndSoonest - nowSec),
      nextLabel: `${activeLessonNum}-сабак аягы`
    };
  }

  // 4. Break (between lessons or waiting between Shift 1 end and Shift 2 switch/start)
  return {
    phase: 'break',
    label: 'Тыныгуу',
    shiftLabel,
    showActiveHighlights: true,
    showCountdown: nextStartSoonest < Infinity,
    nextSeconds: nextStartSoonest < Infinity ? Math.max(0, nextStartSoonest - nowSec) : null,
    nextLabel: nextStartLessonNum !== null ? `${nextStartLessonNum}-сабак башталышы` : ''
  };
}

export function computeShiftStatus(db: CompatDatabase, date = new Date()): ShiftStatus {
  const now = getBishkekNow(date);
  const nowSec = secondsFromBishkekNow(now);
  const schedules = getBellSchedulesWithFiles(db);
  const shiftSwitchTime = normalizeSwitchTime(getSetting(db, 'shift_switch_time', '13:00'));

  // Determine active shift strictly using configurable switch time (default 13:00)
  const activeShift = getAutoDisplayShift(nowSec, shiftSwitchTime);

  const restCheck = isDisplayRestDay(db, now.dateStr, now.dayOfWeek, activeShift);

  let currentLesson: number | null = null;
  let inBreak = false;

  if (!restCheck.holiday) {
    const shiftRows = schedules.filter(r => r.shift === activeShift && r.lesson_number <= 6);
    if (shiftRows.length > 0) {
      const firstStart = timeToSeconds(shiftRows[0].start_time);
      const lastEnd = timeToSeconds(shiftRows[shiftRows.length - 1].end_time);
      if (nowSec >= firstStart && nowSec < lastEnd) {
        for (const row of shiftRows) {
          const st = timeToSeconds(row.start_time);
          const et = timeToSeconds(row.end_time);
          if (nowSec >= st && nowSec < et) {
            currentLesson = row.lesson_number;
            break;
          }
        }
        if (currentLesson === null) inBreak = true;
      }
    }
  }

  // Find next scheduled approved bell today (independent of display switch time!)
  let nextBell: ShiftStatus['nextBell'] = null;
  let minDiff = Infinity;

  if (!restCheck.holiday) {
    for (const row of schedules) {
      if (!row.enabled || row.approved === 0) continue;
      const st = timeToSeconds(row.start_time);
      const et = timeToSeconds(row.end_time);
      if (st > nowSec && st - nowSec < minDiff) {
        minDiff = st - nowSec;
        nextBell = {
          shift: row.shift,
          lessonNumber: row.lesson_number,
          bellType: 'start',
          time: row.start_time,
          secondsRemaining: st - nowSec
        };
      }
      if (et > nowSec && et - nowSec < minDiff) {
        minDiff = et - nowSec;
        nextBell = {
          shift: row.shift,
          lessonNumber: row.lesson_number,
          bellType: 'end',
          time: row.end_time,
          secondsRemaining: et - nowSec
        };
      }
    }
  }

  const schoolDayStatus = computeSchoolDayStatus({
    nowSec,
    isHoliday: restCheck.holiday,
    isWeekend: restCheck.isWeekend,
    holidayTitle: restCheck.title,
    activeShift,
    shiftMode: 'auto',
    activeClassIds: new Set<number>(),
    entries: [],
    lessonPeriods: [],
    fallbackBellSchedules: schedules
  });

  return {
    now,
    isHoliday: restCheck.holiday,
    isWeekend: restCheck.isWeekend,
    holidayTitle: restCheck.title,
    activeShift,
    currentLesson,
    inBreak,
    shiftSwitchTime,
    schoolDayStatus,
    nextBell
  };
}

export function buildMonitorDisplayPayload(db: CompatDatabase, monitorNumber: number, date = new Date()) {
  const monitor = db
    .prepare('SELECT * FROM monitors WHERE monitor_number = ?')
    .get(monitorNumber) as Record<string, unknown> | undefined;

  if (!monitor) return null;

  const now = getBishkekNow(date);
  const nowSec = secondsFromBishkekNow(now);
  const shiftSwitchTime = normalizeSwitchTime(getSetting(db, 'shift_switch_time', '13:00'));
  const shiftMode = String(monitor.shift_mode || 'auto');

  const activeShift =
    shiftMode === '1' || shiftMode === '2' || shiftMode === '3'
      ? Number(shiftMode)
      : getAutoDisplayShift(nowSec, shiftSwitchTime);

  const restCheck = isDisplayRestDay(db, now.dateStr, now.dayOfWeek, activeShift);

  let classIds: number[] = [];
  try {
    classIds = JSON.parse(String(monitor.class_ids_json || '[]'));
  } catch {
    classIds = [];
  }

  const displayMode = String(monitor.display_mode || 'all');
  const gradeMin = Number(monitor.grade_min || 1);
  const gradeMax = Number(monitor.grade_max || 11);

  // Query approved classes ONLY — NEVER expose individual student_name on public Smart TV!
  let monitorClasses = db
    .prepare(
      `SELECT id,
              CASE WHEN is_individual = 1 AND display_name != '' THEN display_name ELSE name END AS name,
              grade, shift, curriculum_type, is_individual, display_order
       FROM classes
       WHERE approved = 1
       ORDER BY grade ASC, display_order ASC, name ASC`
    )
    .all() as Array<{
    id: number;
    name: string;
    grade: number;
    shift: number;
    curriculum_type: string;
    is_individual: number;
  }>;

  // Apply monitor's grade / class selection filter
  if (displayMode === 'grades') {
    monitorClasses = monitorClasses.filter(c => c.grade >= gradeMin && c.grade <= gradeMax);
  } else if (displayMode === 'classes' && classIds.length > 0) {
    monitorClasses = monitorClasses.filter(c => classIds.includes(c.id));
  }

  // Strictly filter by active shift (NEVER mix Shift 1 and Shift 2 unless shiftMode === 'all')
  const classes = shiftMode === 'all' ? monitorClasses : monitorClasses.filter(c => c.shift === activeShift);

  const dayOfWeek =
    now.dayOfWeek >= 1 && now.dayOfWeek <= 5
      ? now.dayOfWeek
      : now.dayOfWeek === 6 && !restCheck.isWeekend
      ? 6
      : 1;

  // Fetch lessons 1..6 only for standard display (7th lesson records stay untouched in SQLite!)
  const entries = db
    .prepare(
      `SELECT t.id, t.class_id, t.day_of_week, t.shift, t.lesson_number, t.start_time, t.end_time,
              t.status, t.note, t.is_flagged,
              s.name AS subject_name, s.short_name AS subject_short, s.color AS subject_color,
              tr.short_name AS teacher_short, tr.full_name AS teacher_name,
              str.short_name AS sub_teacher_short, str.full_name AS sub_teacher_name,
              r.name AS room_name
       FROM timetable_entries t
       LEFT JOIN subjects s ON s.id = t.subject_id
       LEFT JOIN teachers tr ON tr.id = t.teacher_id
       LEFT JOIN teachers str ON str.id = t.substitute_teacher_id
       LEFT JOIN classrooms r ON r.id = t.classroom_id
       WHERE t.day_of_week = ? AND t.lesson_number BETWEEN 1 AND 6`
    )
    .all(dayOfWeek) as Array<Record<string, unknown>>;

  const groupRows = db
    .prepare(
      `SELECT lg.timetable_entry_id, lg.group_number,
              s.name AS subject_name, s.short_name AS subject_short,
              tr.short_name AS teacher_short
       FROM lesson_groups lg
       LEFT JOIN subjects s ON s.id = lg.subject_id
       LEFT JOIN teachers tr ON tr.id = lg.teacher_id
       ORDER BY lg.group_number ASC, lg.id ASC`
    )
    .all() as Array<{
    timetable_entry_id: number;
    group_number: number;
    subject_name: string | null;
    subject_short: string | null;
    teacher_short: string | null;
  }>;

  const groupsByEntry = new Map<number, typeof groupRows>();
  for (const g of groupRows) {
    const list = groupsByEntry.get(g.timetable_entry_id) || [];
    list.push(g);
    groupsByEntry.set(g.timetable_entry_id, list);
  }
  for (const e of entries) {
    e.groups = groupsByEntry.get(Number(e.id)) || [];
  }

  const lessonPeriods = db
    .prepare('SELECT class_id, lesson_number, start_time, end_time FROM lesson_periods WHERE lesson_number BETWEEN 1 AND 6')
    .all() as SimplePeriod[];

  const allBellSchedules = getBellSchedulesWithFiles(db);
  const bellSchedules = allBellSchedules.filter(b => b.shift === activeShift && b.lesson_number <= 6);

  // Compute earliest start across Shift 1 of this monitor so Shift 2 knows the school day already started
  const shift1Ids = new Set(monitorClasses.filter(c => c.shift === 1).map(c => c.id));
  let shift1FirstStartSec = Infinity;
  for (const p of lessonPeriods) {
    if (shift1Ids.has(p.class_id) && p.start_time) {
      const st = timeToSeconds(p.start_time);
      if (st > 0 && st < shift1FirstStartSec) shift1FirstStartSec = st;
    }
  }
  if (shift1FirstStartSec === Infinity) shift1FirstStartSec = timeToSeconds('08:00');

  // Prefer regular (non-individual) classes for school-wide header status/breaks when present;
  // each individual class row still highlights its own exact lesson times independently.
  const regularClasses = classes.filter(c => c.is_individual !== 1);
  const statusClasses = regularClasses.length > 0 ? regularClasses : classes;
  const activeClassIds = new Set(statusClasses.map(c => c.id));
  const schoolDayStatus = computeSchoolDayStatus({
    nowSec,
    isHoliday: restCheck.holiday,
    isWeekend: restCheck.isWeekend,
    holidayTitle: restCheck.title,
    activeShift,
    shiftMode,
    activeClassIds,
    entries: entries as unknown as SimplePeriod[],
    lessonPeriods,
    fallbackBellSchedules: allBellSchedules,
    allShiftFirstStartSec: shift1FirstStartSec
  });

  const baseStatus = computeShiftStatus(db, date);

  const nowIso = now.iso.slice(0, 16);
  const announcements = (
    db
      .prepare(
        `SELECT a.*, af.filename AS audio_filename
         FROM announcements a
         LEFT JOIN audio_files af ON af.id = a.audio_file_id
         WHERE a.active = 1 AND a.start_at <= ? AND a.end_at >= ?
         ORDER BY CASE WHEN a.priority = 'high' THEN 0 ELSE 1 END, a.created_at DESC`
      )
      .all(nowIso, nowIso) as Array<Record<string, unknown>>
  ).filter(a => {
    try {
      const targets = JSON.parse(String(a.target_monitors_json || '[]')) as number[];
      return targets.length === 0 || targets.includes(monitorNumber);
    } catch {
      return true;
    }
  });

  return {
    schoolName: getSetting(db, 'school_name', 'Гафур Гулям атындагы жалпы орто билим берүү мектеби'),
    defaultLanguage: getSetting(db, 'default_language', 'ky'),
    shiftSwitchTime,
    monitor,
    shiftStatus: {
      ...baseStatus,
      isHoliday: restCheck.holiday,
      isWeekend: restCheck.isWeekend,
      holidayTitle: restCheck.title,
      activeShift,
      inBreak: schoolDayStatus.phase === 'break',
      schoolDayStatus
    },
    dayOfWeek,
    classes,
    allMonitorClasses: monitorClasses,
    entries,
    lessonPeriods,
    bellSchedules,
    announcements,
    serverEpochMs: date.getTime()
  };
}
