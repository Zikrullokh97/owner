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
  currentLesson: number | null;
  currentLessonStart: string | null;
  currentLessonEnd: string | null;
  nextLesson: number | null;
  nextLessonStart: string | null;
  countdownLabel: string;
  nextSeconds: number | null;
  nextLabel: string;
}

export type CellHighlightState = 'active' | 'completed' | 'next_upcoming' | 'future' | 'empty' | 'cancelled' | 'substitution';

/**
 * Pure per-class lesson status calculator for lessons 1..6.
 * A lesson is active ONLY when: lessonStart <= currentTime < lessonEnd (and allowHighlights is true).
 * Distinguishes: completed (muted gray), active (#14553E + #4ADE80), next_upcoming (subtle blue), future (dark), empty (dark).
 */
export function computeClassRowLessonStates(params: {
  classId: number;
  nowSec: number;
  allowHighlights: boolean;
  entriesByLesson: Map<number, { subject_name?: string | null; start_time?: string; end_time?: string; status?: string }>;
  periodsByLesson: Map<number, { start_time: string; end_time: string }>;
}): Record<number, { state: CellHighlightState; startTime: string; endTime: string }> {
  const { nowSec, allowHighlights, entriesByLesson, periodsByLesson } = params;
  const result: Record<number, { state: CellHighlightState; startTime: string; endTime: string }> = {};

  // Find the single immediately next upcoming lesson for this class
  let nextUpcomingLesson: number | null = null;
  let nextUpcomingStartSec = Infinity;

  if (allowHighlights) {
    for (let l = 1; l <= 6; l++) {
      const entry = entriesByLesson.get(l);
      if (!entry || !entry.subject_name || entry.status === 'cancelled') continue;
      const period = periodsByLesson.get(l);
      const stStr = entry.start_time || period?.start_time || '';
      const etStr = entry.end_time || period?.end_time || '';
      const st = stStr ? timeToSeconds(stStr) : -1;
      const et = etStr ? timeToSeconds(etStr) : -1;
      if (st >= 0 && et > st && st > nowSec && st < nextUpcomingStartSec) {
        nextUpcomingStartSec = st;
        nextUpcomingLesson = l;
      }
    }
  }

  for (let l = 1; l <= 6; l++) {
    const entry = entriesByLesson.get(l);
    const period = periodsByLesson.get(l);
    const startTime = entry?.start_time || period?.start_time || '';
    const endTime = entry?.end_time || period?.end_time || '';

    if (!entry || !entry.subject_name) {
      result[l] = { state: 'empty', startTime, endTime };
      continue;
    }
    if (entry.status === 'cancelled') {
      result[l] = { state: 'cancelled', startTime, endTime };
      continue;
    }

    const st = startTime ? timeToSeconds(startTime) : -1;
    const et = endTime ? timeToSeconds(endTime) : -1;
    const hasValidTime = st >= 0 && et > st;

    if (!allowHighlights || !hasValidTime) {
      result[l] = {
        state: entry.status === 'substitution' ? 'substitution' : 'future',
        startTime,
        endTime
      };
      continue;
    }

    if (nowSec >= st && nowSec < et) {
      result[l] = { state: 'active', startTime, endTime };
    } else if (nowSec >= et) {
      result[l] = { state: 'completed', startTime, endTime };
    } else if (l === nextUpcomingLesson) {
      result[l] = { state: entry.status === 'substitution' ? 'substitution' : 'next_upcoming', startTime, endTime };
    } else {
      result[l] = { state: entry.status === 'substitution' ? 'substitution' : 'future', startTime, endTime };
    }
  }

  return result;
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

const CYRILLIC_ALPHABET = 'АБВГДЕЁЖЗИЙКЛМНОӨПРСТУҮФХЦЧШЩЪЫЬЭЮЯABCDEFGHIJKLMNOPQRSTUVWXYZ';

function extractClassLetterRank(name: string): number {
  const m = String(name || '').match(/^\d+\s*([А-ЯЁӨҮҢA-Z])/i);
  if (!m) return 999;
  const ch = m[1].toUpperCase();
  const idx = CYRILLIC_ALPHABET.indexOf(ch);
  return idx >= 0 ? idx : 900;
}

/**
 * Sorts classes strictly by descending grade (e.g. 11 then 10; 9 then 8)
 * and then by ascending Kyrgyz/Cyrillic class letter (А, Б, В, Г, Д, Е, Ё, Ж, З).
 */
export function compareClassesByGradeDescLetterAsc<T extends { grade: number; name: string; is_individual?: number }>(
  a: T,
  b: T
): number {
  if (b.grade !== a.grade) return b.grade - a.grade;
  const indA = a.is_individual ? 1 : 0;
  const indB = b.is_individual ? 1 : 0;
  if (indA !== indB) return indA - indB;
  const rankA = extractClassLetterRank(a.name);
  const rankB = extractClassLetterRank(b.name);
  if (rankA !== rankB) return rankA - rankB;
  return a.name.localeCompare(b.name, 'ru');
}

export function parseGradeGroupsConfig(rawJson: unknown): number[][] {
  const defaultGroups: number[][] = [[11, 10], [9], [8], [7], [5], [4], [3], [2], [1]];
  try {
    const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    if (Array.isArray(parsed) && parsed.length > 0) {
      const clean = parsed
        .map(g => (Array.isArray(g) ? g.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 12) : []))
        .filter(g => g.length > 0);
      if (clean.length > 0) return clean;
    }
  } catch {
    // fallback
  }
  return defaultGroups;
}

export function formatGradeGroupLabel(grades: number[]): string {
  const sorted = [...grades].sort((a, b) => b - a);
  if (sorted.length === 0) return '';
  if (sorted.length === 1) return `${sorted[0]}-класстар`;
  return `${sorted[0]}–${sorted[sorted.length - 1]}-класстар`;
}

export interface GradeGroupPage<T> {
  pageIndex: number;
  groupKey: string;
  groupLabel: string;
  grades: number[];
  subPage: number;
  totalSubPages: number;
  classes: T[];
}

/**
 * Builds strict grade-based pages in the configured order (e.g. [11,10], [9,8], [7], [5]),
 * never mixing different grade groups on the same page, skipping empty groups for the active shift,
 * and splitting oversized groups into subpages without clipping.
 */
export function buildGradeGroupPages<T extends { id: number; name: string; grade: number; shift: number; is_individual?: number }>(
  classes: T[],
  configuredGroups: number[][],
  maxRowsPerPage = 10
): GradeGroupPage<T>[] {
  const safeMax = Math.max(3, maxRowsPerPage);
  const coveredGrades = new Set<number>();
  const orderedGroups: number[][] = [];

  for (const grp of configuredGroups) {
    const unique = [...new Set(grp)].sort((a, b) => b - a);
    if (unique.length > 0) {
      orderedGroups.push(unique);
      unique.forEach(g => coveredGrades.add(g));
    }
  }

  // If any class belongs to a grade not explicitly in configuredGroups (e.g. Grade 6 uploaded later, or primary grades),
  // insert each uncovered grade as its own group in proper descending grade position so it is never lost or mixed.
  const uncoveredGrades = [...new Set(classes.map(c => c.grade))]
    .filter(g => !coveredGrades.has(g))
    .sort((a, b) => b - a);

  for (const ug of uncoveredGrades) {
    let inserted = false;
    for (let i = 0; i < orderedGroups.length; i++) {
      const minInGroup = Math.min(...orderedGroups[i]);
      if (ug > minInGroup) {
        orderedGroups.splice(i, 0, [ug]);
        inserted = true;
        break;
      }
    }
    if (!inserted) orderedGroups.push([ug]);
  }

  const pages: GradeGroupPage<T>[] = [];

  for (const grades of orderedGroups) {
    const groupClasses = classes
      .filter(c => grades.includes(c.grade))
      .sort(compareClassesByGradeDescLetterAsc);

    if (groupClasses.length === 0) continue; // Skip empty groups for selected shift

    const baseLabel = formatGradeGroupLabel(grades);
    const totalSubPages = Math.max(1, Math.ceil(groupClasses.length / safeMax));
    const baseSize = Math.floor(groupClasses.length / totalSubPages);
    const remainder = groupClasses.length % totalSubPages;
    let offset = 0;

    for (let s = 0; s < totalSubPages; s++) {
      const count = baseSize + (s < remainder ? 1 : 0);
      const slice = groupClasses.slice(offset, offset + count);
      offset += count;
      const label = totalSubPages > 1 ? `${baseLabel} (${s + 1}/${totalSubPages})` : baseLabel;
      pages.push({
        pageIndex: pages.length,
        groupKey: `${grades.join('-')}_p${s + 1}`,
        groupLabel: label,
        grades,
        subPage: s + 1,
        totalSubPages,
        classes: slice
      });
    }
  }

  return pages;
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
      currentLesson: null,
      currentLessonStart: null,
      currentLessonEnd: null,
      nextLesson: null,
      nextLessonStart: null,
      countdownLabel: '',
      nextSeconds: null,
      nextLabel: ''
    };
  }

  // Collect actual lesson time intervals (lessons 1..6) for the displayed active-shift classes
  const windows: Array<{ st: number; et: number; lessonNumber: number; stStr: string; etStr: string }> = [];
  const seenKey = new Set<string>();

  // Use approved Lesson Regulation (bell_schedules) for this shift as the authoritative school-wide timer source
  for (const b of fallbackBellSchedules) {
    if (b.shift !== activeShift || b.lesson_number < 1 || b.lesson_number > 6) continue;
    const st = timeToSeconds(b.start_time);
    const et = timeToSeconds(b.end_time);
    if (st > 0 && et > st) {
      windows.push({ st, et, lessonNumber: b.lesson_number, stStr: b.start_time, etStr: b.end_time });
    }
  }

  // Fallback to class-level entries / periods only if no regulation rows exist for this shift
  if (windows.length === 0) {
    for (const e of entries) {
      if (e.lesson_number < 1 || e.lesson_number > 6) continue;
      if (e.status === 'cancelled') continue;
      if (activeClassIds.size > 0 && !activeClassIds.has(e.class_id)) continue;
      if (e.start_time && e.end_time) {
        const st = timeToSeconds(e.start_time);
        const et = timeToSeconds(e.end_time);
        if (st > 0 && et > st) {
          windows.push({ st, et, lessonNumber: e.lesson_number, stStr: e.start_time, etStr: e.end_time });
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
          windows.push({ st, et, lessonNumber: p.lesson_number, stStr: p.start_time, etStr: p.end_time });
        }
      }
    }
  }

  if (windows.length === 0) {
    return {
      phase: 'finished',
      label: 'Бүгүнкү сабактар аяктады',
      shiftLabel,
      showActiveHighlights: false,
      showCountdown: false,
      currentLesson: null,
      currentLessonStart: null,
      currentLessonEnd: null,
      nextLesson: null,
      nextLessonStart: null,
      countdownLabel: '',
      nextSeconds: null,
      nextLabel: ''
    };
  }

  let firstStart = Infinity;
  let firstStartStr = '08:00';
  let lastEnd = -1;
  let activeEndSoonest = Infinity;
  let activeLessonNum: number | null = null;
  let activeStartStr: string | null = null;
  let activeEndStr: string | null = null;
  let nextStartSoonest = Infinity;
  let nextStartLessonNum: number | null = null;
  let nextStartStr: string | null = null;

  for (const w of windows) {
    if (w.st < firstStart) {
      firstStart = w.st;
      firstStartStr = w.stStr;
    }
    if (w.et > lastEnd) lastEnd = w.et;
    if (nowSec >= w.st && nowSec < w.et) {
      if (w.et < activeEndSoonest) {
        activeEndSoonest = w.et;
        activeLessonNum = w.lessonNumber;
        activeStartStr = w.stStr;
        activeEndStr = w.etStr;
      }
    } else if (nowSec < w.st) {
      if (w.st < nextStartSoonest) {
        nextStartSoonest = w.st;
        nextStartLessonNum = w.lessonNumber;
        nextStartStr = w.stStr;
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
      currentLesson: null,
      currentLessonStart: null,
      currentLessonEnd: null,
      nextLesson: 1,
      nextLessonStart: firstStartStr,
      countdownLabel: 'Кийинки сабакка',
      nextSeconds: Math.max(0, firstStart - nowSec),
      nextLabel: `Кийинки сабакка (${firstStartStr})`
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
      currentLesson: null,
      currentLessonStart: null,
      currentLessonEnd: null,
      nextLesson: null,
      nextLessonStart: null,
      countdownLabel: '',
      nextSeconds: null,
      nextLabel: ''
    };
  }

  // 3. Inside an active lesson
  if (activeLessonNum !== null && activeEndSoonest < Infinity) {
    return {
      phase: 'in_lesson',
      label: 'Сабак жүрүп жатат',
      shiftLabel,
      showActiveHighlights: true,
      showCountdown: true,
      currentLesson: activeLessonNum,
      currentLessonStart: activeStartStr,
      currentLessonEnd: activeEndStr,
      nextLesson: nextStartLessonNum,
      nextLessonStart: nextStartStr,
      countdownLabel: 'Сабактын бүтүшүнө',
      nextSeconds: Math.max(0, activeEndSoonest - nowSec),
      nextLabel: `Сабактын бүтүшүнө (${activeLessonNum}-сабак: ${activeStartStr}–${activeEndStr})`
    };
  }

  // 4. Break (between lessons or waiting between Shift 1 end and Shift 2 switch/start)
  return {
    phase: 'break',
    label: 'Тыныгуу',
    shiftLabel,
    showActiveHighlights: true,
    showCountdown: nextStartSoonest < Infinity,
    currentLesson: null,
    currentLessonStart: null,
    currentLessonEnd: null,
    nextLesson: nextStartLessonNum,
    nextLessonStart: nextStartStr,
    countdownLabel: 'Кийинки сабакка',
    nextSeconds: nextStartSoonest < Infinity ? Math.max(0, nextStartSoonest - nowSec) : null,
    nextLabel:
      nextStartLessonNum !== null
        ? `Кийинки сабакка (${nextStartLessonNum}-сабак: ${nextStartStr})`
        : 'Кийинки сабакка'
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

const displayPayloadCache = new Map<string, { expiresAt: number; payload: ReturnType<typeof computeMonitorDisplayPayload> }>();

export function invalidateDisplayCache() {
  displayPayloadCache.clear();
}

export function buildMonitorDisplayPayload(db: CompatDatabase, monitorNumber: number, date = new Date(), useCache = false) {
  const nowCheck = getBishkekNow(date);
  const cacheKey = `${monitorNumber}_${nowCheck.dateStr}_${nowCheck.hhmm}`;
  if (useCache) {
    const hit = displayPayloadCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) {
      return hit.payload;
    }
  }
  const payload = computeMonitorDisplayPayload(db, monitorNumber, date);
  if (useCache && payload) {
    displayPayloadCache.set(cacheKey, { expiresAt: Date.now() + 4000, payload });
  }
  return payload;
}

function computeMonitorDisplayPayload(db: CompatDatabase, monitorNumber: number, date = new Date()) {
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

  // Query approved regular school classes for public Smart TV display (never expose individual student names/schedules on public TVs!)
  let monitorClasses = db
    .prepare(
      `SELECT id,
              CASE WHEN is_individual = 1 AND display_name != '' THEN display_name ELSE name END AS name,
              grade, shift, curriculum_type, is_individual, display_order
       FROM classes
       WHERE approved = 1 AND is_individual = 0
       ORDER BY grade DESC, display_order ASC, name ASC`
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

  // Sort strictly by descending grade, then ascending class letter
  monitorClasses.sort(compareClassesByGradeDescLetterAsc);

  // Strictly filter by active shift (NEVER mix Shift 1 and Shift 2 unless shiftMode === 'all')
  const classes = (shiftMode === 'all' ? monitorClasses : monitorClasses.filter(c => c.shift === activeShift)).sort(
    compareClassesByGradeDescLetterAsc
  );

  const gradeGroups = parseGradeGroupsConfig(monitor.grade_groups_json);
  const maxRowsPerPage = Number(monitor.classes_per_page || 10);
  const gradePages = buildGradeGroupPages(classes, gradeGroups, maxRowsPerPage);

  const dayOfWeek =
    now.dayOfWeek >= 1 && now.dayOfWeek <= 5
      ? now.dayOfWeek
      : now.dayOfWeek === 6 && !restCheck.isWeekend
      ? 6
      : 1;

  const monitorClassIds = monitorClasses.map(c => c.id);
  const idPlaceholders = monitorClassIds.length > 0 ? monitorClassIds.map(() => '?').join(',') : '-1';

  // Fetch lessons 1..6 only for classes on this monitor (eliminates unused school-wide rows)
  const entries = db
    .prepare(
      `SELECT t.id, t.class_id, t.day_of_week, t.shift, t.lesson_number, t.start_time, t.end_time,
              t.status, t.is_flagged,
              s.name AS subject_name, s.short_name AS subject_short, s.color AS subject_color,
              tr.short_name AS teacher_short,
              str.short_name AS sub_teacher_short
       FROM timetable_entries t
       LEFT JOIN subjects s ON s.id = t.subject_id
       LEFT JOIN teachers tr ON tr.id = t.teacher_id
       LEFT JOIN teachers str ON str.id = t.substitute_teacher_id
       WHERE t.day_of_week = ? AND t.lesson_number BETWEEN 1 AND 6 AND t.class_id IN (${idPlaceholders})`
    )
    .all(dayOfWeek, ...monitorClassIds) as Array<Record<string, unknown>>;

  const entryIds = entries.map(e => Number(e.id));
  const entryPlaceholders = entryIds.length > 0 ? entryIds.map(() => '?').join(',') : '-1';
  const groupRows = db
    .prepare(
      `SELECT lg.timetable_entry_id, lg.group_number,
              s.name AS subject_name, s.short_name AS subject_short,
              tr.short_name AS teacher_short
       FROM lesson_groups lg
       LEFT JOIN subjects s ON s.id = lg.subject_id
       LEFT JOIN teachers tr ON tr.id = lg.teacher_id
       WHERE lg.timetable_entry_id IN (${entryPlaceholders})
       ORDER BY lg.group_number ASC, lg.id ASC`
    )
    .all(...entryIds) as Array<{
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
    .prepare(
      `SELECT class_id, lesson_number, start_time, end_time
       FROM lesson_periods
       WHERE lesson_number BETWEEN 1 AND 6 AND class_id IN (${idPlaceholders})`
    )
    .all(...monitorClassIds) as SimplePeriod[];

  const allBellSchedules = getBellSchedulesWithFiles(db);
  const bellSchedules = allBellSchedules.filter(b => b.lesson_number <= 6 && b.enabled !== 0);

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

  const exitMusicId = getSetting(db, 'exit_music_file_id', '');
  const entryMusicId = getSetting(db, 'entry_music_file_id', '');
  const anthemFileId = getSetting(db, 'anthem_file_id', '');
  const resolveUrlById = (idRaw: string, fallbackFile: string) => {
    if (idRaw && Number(idRaw) > 0) {
      const f = db.prepare('SELECT filename FROM audio_files WHERE id = ?').get(Number(idRaw)) as { filename: string } | undefined;
      if (f?.filename) return `/uploads/${f.filename}`;
    }
    return `/uploads/${fallbackFile}`;
  };

  return {
    schoolName: getSetting(db, 'school_name', 'Гафур Гулям атындагы жалпы орто билим берүү мектеби'),
    defaultLanguage: getSetting(db, 'default_language', 'ky'),
    shiftSwitchTime,
    audioConfig: {
      bellPlaybackDevice: getSetting(db, 'bell_playback_device', 'display_1'),
      musicVolume: Number(getSetting(db, 'music_volume', '85')),
      breakMusicEnabled: getSetting(db, 'break_music_enabled', '1') === '1',
      anthemEnabled: getSetting(db, 'anthem_enabled', '1') === '1',
      anthemTime: getSetting(db, 'anthem_time', '07:55'),
      exitMusicUrl: resolveUrlById(exitMusicId, 'bell-exit-60s.mp3'),
      entryMusicUrl: resolveUrlById(entryMusicId, 'bell-entry-60s.mp3'),
      anthemUrl: resolveUrlById(anthemFileId, 'kyrgyzstan-anthem.mp3')
    },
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
    gradeGroups,
    gradePages,
    classes,
    allMonitorClasses: monitorClasses,
    entries,
    lessonPeriods,
    bellSchedules,
    serverEpochMs: date.getTime()
  };
}
