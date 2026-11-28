import React, { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Maximize2, Minimize2, Wifi, WifiOff, Clock, Megaphone, ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import { formatCountdown, getBishkekClientClock } from '../api';
import { getDayName, t, type Lang } from '../i18n';
import { QrAttendancePanel } from '../components/display/QrAttendancePanel';

interface LessonGroup {
  timetable_entry_id: number;
  group_number: number;
  subject_name: string | null;
  subject_short: string | null;
  teacher_short: string | null;
}

interface DisplayClass {
  id: number;
  name: string;
  grade: number;
  shift: number;
  is_individual?: number;
}

interface SchoolDayStatus {
  phase: 'before_lessons' | 'in_lesson' | 'break' | 'finished' | 'holiday' | 'weekend';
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
  nextLabel: string;
}

interface GradeGroupPage {
  pageIndex: number;
  groupKey: string;
  groupLabel: string;
  grades: number[];
  subPage: number;
  totalSubPages: number;
  classes: DisplayClass[];
}

interface DisplayPayload {
  schoolName: string;
  defaultLanguage: Lang;
  shiftSwitchTime?: string;
  gradeGroups?: number[][];
  gradePages?: GradeGroupPage[];
  monitor: {
    monitor_number: number;
    name: string;
    location: string;
    resolution: string;
    classes_per_page: number;
    page_interval_sec: number;
    shift_mode: string;
    display_mode: string;
    grade_min: number;
    grade_max: number;
    font_size: 'sm' | 'md' | 'lg';
    show_teacher: number;
    show_time: number;
    grade_groups_json?: string;
    enabled: number;
  };
  shiftStatus: {
    isHoliday: boolean;
    isWeekend?: boolean;
    holidayTitle: string | null;
    activeShift: number;
    currentLesson: number | null;
    inBreak: boolean;
    shiftSwitchTime?: string;
    schoolDayStatus?: SchoolDayStatus;
  };
  dayOfWeek: number;
  classes: DisplayClass[];
  allMonitorClasses?: DisplayClass[];
  entries: Array<{
    id: number;
    class_id: number;
    lesson_number: number;
    start_time: string;
    end_time: string;
    subject_name: string | null;
    subject_short: string | null;
    subject_color: string | null;
    teacher_short: string | null;
    sub_teacher_short: string | null;
    room_name: string | null;
    status: 'normal' | 'substitution' | 'cancelled';
    note: string;
    groups?: LessonGroup[];
  }>;
  lessonPeriods?: Array<{
    class_id: number;
    lesson_number: number;
    start_time: string;
    end_time: string;
  }>;
  bellSchedules: Array<{
    lesson_number: number;
    start_time: string;
    end_time: string;
  }>;
  announcements: Array<{
    id: number;
    title: string;
    message: string;
    priority: 'normal' | 'high';
  }>;
  serverEpochMs: number;
}

const SIX_LESSONS = [1, 2, 3, 4, 5, 6] as const;
const CYRILLIC_ALPHABET = 'АБВГДЕЁЖЗИЙКЛМНОӨПРСТУҮФХЦЧШЩЪЫЬЭЮЯABCDEFGHIJKLMNOPQRSTUVWXYZ';

function extractClassLetterRank(name: string): number {
  const m = String(name || '').match(/^\d+\s*([А-ЯЁӨҮҢA-Z])/i);
  if (!m) return 999;
  const ch = m[1].toUpperCase();
  const idx = CYRILLIC_ALPHABET.indexOf(ch);
  return idx >= 0 ? idx : 900;
}

function compareClassesByGradeDescLetterAsc(a: DisplayClass, b: DisplayClass): number {
  if (b.grade !== a.grade) return b.grade - a.grade;
  const indA = a.is_individual ? 1 : 0;
  const indB = b.is_individual ? 1 : 0;
  if (indA !== indB) return indA - indB;
  const rankA = extractClassLetterRank(a.name);
  const rankB = extractClassLetterRank(b.name);
  if (rankA !== rankB) return rankA - rankB;
  return a.name.localeCompare(b.name, 'ru');
}

function parseGradeGroups(raw: unknown): number[][] {
  const fallback: number[][] = [[11, 10], [9, 8], [7], [5]];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed) && parsed.length > 0) {
      const clean = parsed
        .map(g => (Array.isArray(g) ? g.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 12) : []))
        .filter(g => g.length > 0);
      if (clean.length > 0) return clean;
    }
  } catch {
    // ignore
  }
  return fallback;
}

function formatGradeGroupLabel(grades: number[]): string {
  const sorted = [...grades].sort((a, b) => b - a);
  if (sorted.length === 0) return '';
  if (sorted.length === 1) return `${sorted[0]}-класстар`;
  return `${sorted[0]}–${sorted[sorted.length - 1]}-класстар`;
}

function buildClientGradePages(
  classes: DisplayClass[],
  configuredGroups: number[][],
  maxRowsPerPage: number
): GradeGroupPage[] {
  const safeMax = Math.max(3, maxRowsPerPage);
  const covered = new Set<number>();
  const orderedGroups: number[][] = [];

  for (const grp of configuredGroups) {
    const unique = [...new Set(grp)].sort((a, b) => b - a);
    if (unique.length > 0) {
      orderedGroups.push(unique);
      unique.forEach(g => covered.add(g));
    }
  }

  const uncovered = [...new Set(classes.map(c => c.grade))]
    .filter(g => !covered.has(g))
    .sort((a, b) => b - a);

  for (const ug of uncovered) {
    let inserted = false;
    for (let i = 0; i < orderedGroups.length; i++) {
      if (ug > Math.min(...orderedGroups[i])) {
        orderedGroups.splice(i, 0, [ug]);
        inserted = true;
        break;
      }
    }
    if (!inserted) orderedGroups.push([ug]);
  }

  const pages: GradeGroupPage[] = [];
  for (const grades of orderedGroups) {
    const groupClasses = classes
      .filter(c => grades.includes(c.grade))
      .sort(compareClassesByGradeDescLetterAsc);

    if (groupClasses.length === 0) continue;

    const baseLabel = formatGradeGroupLabel(grades);
    const totalSubPages = Math.max(1, Math.ceil(groupClasses.length / safeMax));
    for (let s = 0; s < totalSubPages; s++) {
      const slice = groupClasses.slice(s * safeMax, (s + 1) * safeMax);
      pages.push({
        pageIndex: pages.length,
        groupKey: `${grades.join('-')}_p${s + 1}`,
        groupLabel: totalSubPages > 1 ? `${baseLabel} (${s + 1}/${totalSubPages})` : baseLabel,
        grades,
        subPage: s + 1,
        totalSubPages,
        classes: slice
      });
    }
  }
  return pages;
}

function toSec(hhmm: string): number {
  if (!hhmm || !hhmm.includes(':')) return -1;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 3600 + m * 60;
}

export const DisplayPage: React.FC<{ monitorNumber: number }> = ({ monitorNumber }) => {
  const cacheKey = `edusphere_display_cache_${monitorNumber}`;
  const [data, setData] = useState<DisplayPayload | null>(() => {
    try {
      const raw = localStorage.getItem(cacheKey);
      return raw ? (JSON.parse(raw) as DisplayPayload) : null;
    } catch {
      return null;
    }
  });
  const [connected, setConnected] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [clock, setClock] = useState(() => getBishkekClientClock(0));
  const [pageIdx, setPageIdx] = useState(0);
  const [manualSelectEpoch, setManualSelectEpoch] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [attendanceTick, setAttendanceTick] = useState(0);
  const [forceLiveHighlight, setForceLiveHighlight] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('preview') === '1' || params.get('highlight') === '1';
  });

  const tableBodyRef = useRef<HTMLDivElement | null>(null);
  const [bodyHeight, setBodyHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(400, window.innerHeight - 130) : 640
  );
  const [viewportHeight, setViewportHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 768
  );

  const fetchDisplayData = async () => {
    try {
      const query = typeof window !== 'undefined' ? window.location.search : '';
      const res = await fetch(`/api/public/display/${monitorNumber}${query}`);
      if (!res.ok) return;
      const json = (await res.json()) as DisplayPayload;
      setData(json);
      const offset = json.serverEpochMs - Date.now();
      setClockOffsetMs(offset);
      setClock(getBishkekClientClock(offset));
      localStorage.setItem(cacheKey, JSON.stringify(json));
    } catch {
      // Keep cached data during network outage
    }
  };

  useEffect(() => {
    fetchDisplayData();

    const socket = io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000
    });

    socket.on('connect', () => {
      setConnected(true);
      socket.emit('monitor:register', { monitorNumber });
      fetchDisplayData();
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('display:refresh', () => {
      fetchDisplayData();
    });

    socket.on('attendance:updated', () => {
      setAttendanceTick(n => n + 1);
    });

    const poll = setInterval(fetchDisplayData, 30000);
    return () => {
      clearInterval(poll);
      socket.disconnect();
    };
  }, [monitorNumber]);

  // Real-time 1-second server-synchronized Asia/Bishkek clock
  useEffect(() => {
    const timer = setInterval(() => {
      setClock(getBishkekClientClock(clockOffsetMs));
    }, 1000);
    return () => clearInterval(timer);
  }, [clockOffsetMs]);

  // Measure exact available table body height so no row is ever clipped or partially visible
  useEffect(() => {
    const updateSizes = () => {
      setViewportHeight(window.innerHeight);
      if (tableBodyRef.current) {
        setBodyHeight(tableBodyRef.current.clientHeight);
      }
    };
    updateSizes();
    window.addEventListener('resize', updateSizes);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSizes) : null;
    if (ro && tableBodyRef.current) {
      ro.observe(tableBodyRef.current);
    }
    return () => {
      window.removeEventListener('resize', updateSizes);
      ro?.disconnect();
    };
  }, [data?.announcements?.length]);

  const lang: Lang = data?.defaultLanguage || 'ky';
  const shiftMode = data?.monitor?.shift_mode || 'auto';
  const shiftSwitchTime = data?.shiftSwitchTime || data?.shiftStatus?.shiftSwitchTime || '13:00';
  const switchSec = toSec(shiftSwitchTime);

  // Automatic shift switching at 13:00:00 (Asia/Bishkek) without browser refresh
  const liveActiveShift = useMemo(() => {
    if (shiftMode === '1' || shiftMode === '2' || shiftMode === '3') {
      return Number(shiftMode);
    }
    const cutoff = switchSec >= 0 ? switchSec : 13 * 3600;
    return clock.secondsOfDay < cutoff ? 1 : 2;
  }, [shiftMode, switchSec, clock.secondsOfDay]);

  // Automatically reset to the first available grade group when the shift changes
  const prevShiftRef = useRef<number>(liveActiveShift);
  useEffect(() => {
    if (prevShiftRef.current !== liveActiveShift) {
      prevShiftRef.current = liveActiveShift;
      setPageIdx(0);
      fetchDisplayData();
    }
  }, [liveActiveShift]);

  // Filter classes strictly for the active shift (never mix Shift 1 and Shift 2)
  const activeShiftClasses = useMemo(() => {
    const pool = (data?.allMonitorClasses ?? data?.classes ?? []).filter(c => c.is_individual !== 1);
    const filtered = shiftMode === 'all' ? pool : pool.filter(c => c.shift === liveActiveShift);
    return [...filtered].sort(compareClassesByGradeDescLetterAsc);
  }, [data?.allMonitorClasses, data?.classes, shiftMode, liveActiveShift]);

  const showTeacher = data?.monitor?.show_teacher !== 0;
  const showTime = data?.monitor?.show_time !== 0;
  const fontSize = data?.monitor?.font_size || 'md';

  // Safe max rows per page for 3-line cells (Subject + Time + Teacher with natural multiline wrapping)
  const effectiveMaxRowsPerPage = useMemo(() => {
    const isFullHd = viewportHeight >= 900;
    const extraLines = (showTime ? 1 : 0) + (showTeacher ? 1 : 0);
    const baseMinRow = isFullHd
      ? 56 + extraLines * 11
      : 48 + extraLines * 9;
    const fontDelta = fontSize === 'lg' ? 8 : fontSize === 'sm' ? -6 : 0;
    const minRowHeight = Math.max(46, baseMinRow + fontDelta);
    const maxFitting = Math.max(4, Math.floor(bodyHeight / minRowHeight));
    const configured = Math.max(4, Math.min(20, data?.monitor?.classes_per_page || 12));
    return Math.min(configured, maxFitting);
  }, [bodyHeight, viewportHeight, showTeacher, showTime, fontSize, data?.monitor?.classes_per_page]);

  const configuredGradeGroups = useMemo(
    () => data?.gradeGroups || parseGradeGroups(data?.monitor?.grade_groups_json),
    [data?.gradeGroups, data?.monitor?.grade_groups_json]
  );

  // Strict grade-based pages (Page 1: 11–10, Page 2: 9–8, Page 3: 7, Page 4: 5; skipping empty groups for active shift)
  const gradePages = useMemo(
    () => buildClientGradePages(activeShiftClasses, configuredGradeGroups, effectiveMaxRowsPerPage),
    [activeShiftClasses, configuredGradeGroups, effectiveMaxRowsPerPage]
  );

  const totalPages = Math.max(1, gradePages.length);
  const safePageIdx = pageIdx >= totalPages ? 0 : pageIdx;
  const currentPage = gradePages[safePageIdx] || null;
  const visibleClasses = currentPage?.classes || [];
  const intervalSec = Math.max(5, data?.monitor?.page_interval_sec || 10);

  // Rotate grade groups every 10 seconds (configurable); resets timer on manual page selection
  useEffect(() => {
    setPageIdx(p => (p >= totalPages ? 0 : p));
    if (totalPages <= 1) return;
    const tmr = setInterval(() => {
      setPageIdx(prev => (prev + 1) % totalPages);
    }, intervalSec * 1000);
    return () => clearInterval(tmr);
  }, [totalPages, intervalSec, manualSelectEpoch]);

  const selectPageManually = (idx: number) => {
    const normalized = ((idx % totalPages) + totalPages) % totalPages;
    setPageIdx(normalized);
    setManualSelectEpoch(n => n + 1);
  };

  const entryMap = useMemo(() => {
    const map = new Map<string, DisplayPayload['entries'][number]>();
    for (const e of data?.entries || []) {
      if (e.lesson_number >= 1 && e.lesson_number <= 6) {
        map.set(`${e.class_id}_${e.lesson_number}`, e);
      }
    }
    return map;
  }, [data?.entries]);

  const periodMap = useMemo(() => {
    const map = new Map<string, { start_time: string; end_time: string }>();
    for (const p of data?.lessonPeriods || []) {
      if (p.lesson_number >= 1 && p.lesson_number <= 6) {
        map.set(`${p.class_id}_${p.lesson_number}`, p);
      }
    }
    return map;
  }, [data?.lessonPeriods]);

  // Real-time school day status computed every second from actual class lesson times
  const liveDayStatus = useMemo<SchoolDayStatus>(() => {
    const shiftLabel = `${liveActiveShift}-смена`;
    const isHoliday = Boolean(data?.shiftStatus?.isHoliday);
    const isWeekend = Boolean(data?.shiftStatus?.isWeekend);
    // Edge case: if a future school day's timetable is displayed (e.g. Monday preview on a weekend),
    // do not highlight as active unless the user explicitly toggled live preview highlighting.
    const isFutureDayPreview = Boolean(data?.dayOfWeek && clock.dayOfWeek !== data.dayOfWeek);

    if ((isHoliday || isFutureDayPreview) && !forceLiveHighlight) {
      return {
        phase: isWeekend ? 'weekend' : 'holiday',
        label: data?.shiftStatus?.holidayTitle || t(lang, 'holiday'),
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

    const nowSec = clock.secondsOfDay;
    const activeIds = new Set(activeShiftClasses.map(c => c.id));
    const windows: Array<{ st: number; et: number; lessonNumber: number; stStr: string; etStr: string }> = [];
    const seen = new Set<string>();

    for (const e of data?.entries || []) {
      if (e.lesson_number < 1 || e.lesson_number > 6 || e.status === 'cancelled') continue;
      if (activeIds.size > 0 && !activeIds.has(e.class_id)) continue;
      const st = toSec(e.start_time);
      const et = toSec(e.end_time);
      if (st > 0 && et > st) {
        windows.push({ st, et, lessonNumber: e.lesson_number, stStr: e.start_time, etStr: e.end_time });
        seen.add(`${e.class_id}_${e.lesson_number}`);
      }
    }

    for (const p of data?.lessonPeriods || []) {
      if (p.lesson_number < 1 || p.lesson_number > 6) continue;
      if (activeIds.size > 0 && !activeIds.has(p.class_id)) continue;
      const key = `${p.class_id}_${p.lesson_number}`;
      if (seen.has(key)) continue;
      const st = toSec(p.start_time);
      const et = toSec(p.end_time);
      if (st > 0 && et > st) {
        windows.push({ st, et, lessonNumber: p.lesson_number, stStr: p.start_time, etStr: p.end_time });
      }
    }

    if (windows.length === 0) {
      for (const b of data?.bellSchedules || []) {
        if (b.lesson_number < 1 || b.lesson_number > 6) continue;
        const st = toSec(b.start_time);
        const et = toSec(b.end_time);
        if (st > 0 && et > st) {
          windows.push({ st, et, lessonNumber: b.lesson_number, stStr: b.start_time, etStr: b.end_time });
        }
      }
    }

    if (windows.length === 0) {
      return (
        data?.shiftStatus?.schoolDayStatus || {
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
        }
      );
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

    let shift1Start = firstStart;
    if (liveActiveShift >= 2 && shiftMode === 'auto') {
      const s1Ids = new Set((data?.allMonitorClasses || []).filter(c => c.shift === 1).map(c => c.id));
      let minS1 = Infinity;
      for (const p of data?.lessonPeriods || []) {
        if (s1Ids.has(p.class_id)) {
          const st = toSec(p.start_time);
          if (st > 0 && st < minS1) minS1 = st;
        }
      }
      shift1Start = minS1 < Infinity ? Math.min(firstStart, minS1) : Math.min(firstStart, 8 * 3600);
    }

    // 1. Before lessons: «Сабактар баштала элек»
    if (nowSec < shift1Start) {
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

    // 2. After final lesson: «Бүгүнкү сабактар аяктады» (stop active lesson highlighting after school hours)
    const isEndOfDay =
      nowSec >= lastEnd && (liveActiveShift >= 2 || shiftMode === '1' || shiftMode === '2' || shiftMode === '3');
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

    // 3. Active lesson: «Сабак жүрүп жатат» + «Сабактын бүтүшүнө»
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
        nextLabel: `${activeLessonNum}-сабак (${activeStartStr}–${activeEndStr})`
      };
    }

    // 4. Break: «Тыныгуу» + «Кийинки сабакка»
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
      nextLabel: nextStartLessonNum !== null ? `${nextStartLessonNum}-сабак (${nextStartStr})` : ''
    };
  }, [data, activeShiftClasses, clock.secondsOfDay, clock.dayOfWeek, liveActiveShift, shiftMode, lang, forceLiveHighlight]);

  // Only highlight a column header if EVERY visible class on the current page is actively attending that lesson
  const activeColumnHeaders = useMemo(() => {
    const map: Record<number, boolean> = {};
    if (!liveDayStatus.showActiveHighlights || visibleClasses.length === 0) return map;
    const nowSec = clock.secondsOfDay;

    for (const lessonNum of SIX_LESSONS) {
      const allAttending = visibleClasses.every(cls => {
        const entry = entryMap.get(`${cls.id}_${lessonNum}`);
        if (!entry || !entry.subject_name || entry.status === 'cancelled') return false;
        const period = periodMap.get(`${cls.id}_${lessonNum}`);
        const st = toSec(entry.start_time || period?.start_time || '');
        const et = toSec(entry.end_time || period?.end_time || '');
        return st >= 0 && et > st && nowSec >= st && nowSec < et;
      });
      map[lessonNum] = allAttending;
    }
    return map;
  }, [liveDayStatus.showActiveHighlights, visibleClasses, clock.secondsOfDay, entryMap, periodMap]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const priorityAnnouncements = (data?.announcements || []).filter(a => a.priority === 'high');
  const normalAnnouncements = (data?.announcements || []).filter(a => a.priority !== 'high');

  // Increase font sizes dynamically when fewer classes are displayed on the current grade-group page
  const rowCount = visibleClasses.length;
  const isSpaciousPage = rowCount > 0 && rowCount <= 4;
  const isMediumPage = rowCount >= 5 && rowCount <= 6;

  const classColSizeCls = isSpaciousPage
    ? 'text-sm xl:text-xl'
    : isMediumPage
    ? 'text-xs xl:text-lg'
    : 'text-xs xl:text-base';

  const subjSizeCls =
    fontSize === 'lg'
      ? isSpaciousPage
        ? 'text-sm xl:text-lg'
        : isMediumPage
        ? 'text-[13px] xl:text-base'
        : 'text-xs xl:text-[15px]'
      : fontSize === 'sm'
      ? isSpaciousPage
        ? 'text-xs xl:text-sm'
        : 'text-[11px] xl:text-xs'
      : isSpaciousPage
      ? 'text-[13px] xl:text-base'
      : isMediumPage
      ? 'text-xs xl:text-[15px]'
      : 'text-[11px] xl:text-[13.5px]';

  const metaLineCls = isSpaciousPage
    ? 'text-[11px] xl:text-xs'
    : isMediumPage
    ? 'text-[10px] xl:text-xs'
    : 'text-[9.5px] xl:text-[11px]';

  const statusBadgeCls =
    liveDayStatus.phase === 'in_lesson'
      ? 'bg-[#14553E] border-[#4ADE80] text-[#86EFAC]'
      : liveDayStatus.phase === 'break'
      ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
      : liveDayStatus.phase === 'holiday' || liveDayStatus.phase === 'weekend'
      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
      : 'bg-slate-700/60 border-slate-500/50 text-slate-200';

  return (
    <div className="h-screen w-screen flex flex-col bg-[#060D1F] text-slate-100 select-none overflow-hidden">
      {/* Top Smart TV Kiosk Header */}
      <header className="flex items-center justify-between px-3 xl:px-5 py-2 bg-[#0B1633] border-b border-slate-800/90 shrink-0 gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 xl:w-9 xl:h-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-sm xl:text-base text-white shrink-0">
            #{monitorNumber}
          </div>
          <div className="min-w-0">
            <h1 className="text-sm xl:text-lg font-bold tracking-tight text-white truncate leading-tight">
              {data?.schoolName || 'Гафур Гулям атындагы жалпы орто билим берүү мектеби'}
            </h1>
            <div className="flex items-center gap-2 text-[11px] xl:text-xs text-slate-300 mt-0.5 flex-wrap">
              <span className="font-medium text-indigo-300 truncate max-w-[180px] xl:max-w-[260px]">
                {data?.monitor?.name || `Монитор ${monitorNumber}`}
              </span>
              <span>•</span>
              <span className="px-2 py-0.5 rounded bg-indigo-500/25 text-indigo-100 font-bold">
                {liveDayStatus.shiftLabel}
              </span>

              {/* Live Status Badge: Сабак жүрүп жатат / Тыныгуу / Сабактар баштала элек / Бүгүнкү сабактар аяктады */}
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border font-bold ${statusBadgeCls}`}>
                {liveDayStatus.phase === 'in_lesson' && (
                  <span className="w-2 h-2 rounded-full bg-[#4ADE80] shrink-0" />
                )}
                {liveDayStatus.label}
                {liveDayStatus.phase === 'in_lesson' && liveDayStatus.currentLesson && (
                  <span className="font-mono font-extrabold">
                    • {liveDayStatus.currentLesson}-сабак ({liveDayStatus.currentLessonStart}–{liveDayStatus.currentLessonEnd})
                  </span>
                )}
              </span>

              <span>•</span>
              <span className="font-semibold text-slate-200">
                {getDayName(lang, data?.dayOfWeek || clock.dayOfWeek || 1)}
              </span>

              {/* On weekends/holidays, allow 1-click live lesson highlight preview at current time */}
              {(Boolean(data?.shiftStatus?.isHoliday) || Boolean(data?.dayOfWeek && clock.dayOfWeek !== data.dayOfWeek)) && (
                <button
                  type="button"
                  onClick={() => setForceLiveHighlight(v => !v)}
                  title="Учурдагы саат боюнча өтүлүп жаткан сабакты түс менен белгилеп көрсөтүү"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-[11px] font-bold transition cursor-pointer ${
                    forceLiveHighlight
                      ? 'bg-[#14553E] border-[#4ADE80] text-[#86EFAC]'
                      : 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/25'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-[#4ADE80]" />
                  {forceLiveHighlight ? 'Дем алыш режими' : 'Сабакты түс менен көрүү'}
                </button>
              )}

              {/* Active Grade Group Badge */}
              {currentPage && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-blue-500/25 border border-blue-400/40 text-blue-100 font-extrabold">
                    <Layers className="w-3 h-3 text-blue-300" />
                    {currentPage.groupLabel}
                  </span>
                </>
              )}

              {/* Page Counter & Manual Grade-Group Page Selector */}
              {gradePages.length > 0 && (
                <>
                  <span>•</span>
                  <div className="inline-flex items-center gap-1 bg-slate-900/90 border border-slate-700/80 rounded-lg px-1.5 py-0.5">
                    {totalPages > 1 && (
                      <button
                        type="button"
                        onClick={() => selectPageManually(safePageIdx - 1)}
                        title="Мурунку бет"
                        className="p-0.5 rounded hover:bg-slate-700 text-slate-300 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span className="px-1.5 font-mono font-bold text-slate-100">
                      {safePageIdx + 1} / {totalPages}
                    </span>
                    {totalPages > 1 &&
                      gradePages.map((gp, idx) => (
                        <button
                          key={gp.groupKey}
                          type="button"
                          onClick={() => selectPageManually(idx)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                            idx === safePageIdx
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                          }`}
                        >
                          {gp.grades.join('–')}
                          {gp.totalSubPages > 1 ? `.${gp.subPage}` : ''}
                        </button>
                      ))}
                    {totalPages > 1 && (
                      <button
                        type="button"
                        onClick={() => selectPageManually(safePageIdx + 1)}
                        title="Кийинки бет"
                        className="p-0.5 rounded hover:bg-slate-700 text-slate-300 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Live Countdown (Сабактын бүтүшүнө / Кийинки сабакка) + Bishkek Clock + Network Status */}
        <div className="flex items-center gap-3 xl:gap-4 shrink-0">
          {liveDayStatus.showCountdown && liveDayStatus.nextSeconds !== null && (
            <div
              className={`flex items-center gap-2.5 px-3 py-1 rounded-xl border ${
                liveDayStatus.phase === 'in_lesson'
                  ? 'bg-[#14553E]/80 border-[#4ADE80]'
                  : liveDayStatus.phase === 'break'
                  ? 'bg-amber-500/15 border-amber-400/60'
                  : 'bg-slate-900/90 border-slate-700/80'
              }`}
            >
              <Clock
                className={`w-4 h-4 shrink-0 ${
                  liveDayStatus.phase === 'in_lesson'
                    ? 'text-[#86EFAC]'
                    : liveDayStatus.phase === 'break'
                    ? 'text-amber-300'
                    : 'text-sky-300'
                }`}
              />
              <div className="text-right">
                <div className="text-[10px] font-bold tracking-wide text-slate-200 leading-none">
                  {liveDayStatus.countdownLabel || 'Сабактын бүтүшүнө'}
                  {liveDayStatus.nextLessonStart && liveDayStatus.phase !== 'in_lesson' && (
                    <span className="ml-1 font-mono text-amber-200">({liveDayStatus.nextLessonStart})</span>
                  )}
                </div>
                <div
                  className={`text-base xl:text-xl font-mono font-extrabold leading-tight ${
                    liveDayStatus.phase === 'in_lesson'
                      ? 'text-[#86EFAC]'
                      : liveDayStatus.phase === 'break'
                      ? 'text-amber-300'
                      : 'text-sky-300'
                  }`}
                >
                  {formatCountdown(liveDayStatus.nextSeconds)}
                </div>
              </div>
            </div>
          )}

          <div className="text-right">
            <div className="text-xl xl:text-3xl font-mono font-extrabold text-white tracking-wider leading-none">
              {clock.timeStr}
            </div>
            <div className="text-[10px] xl:text-xs text-slate-400 font-mono mt-0.5">{clock.dateStr}</div>
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] xl:text-[11px] font-medium ${
                connected ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {connected ? t(lang, 'liveMode') : t(lang, 'cachedMode')}
            </span>
            <button
              onClick={toggleFullscreen}
              title={t(lang, 'fullscreen')}
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Priority Announcement Banner */}
      {priorityAnnouncements.length > 0 && (
        <div className="px-3 xl:px-5 py-1 bg-amber-500/20 border-b border-amber-400/50 flex items-center gap-2 shrink-0">
          <Megaphone className="w-4 h-4 text-amber-300 shrink-0" />
          <div className="text-xs xl:text-sm font-semibold text-amber-100 truncate">
            <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-bold text-[10px] mr-2">
              {t(lang, 'priorityHigh')}
            </span>
            {priorityAnnouncements[0].title}: {priorityAnnouncements[0].message}
          </div>
        </div>
      )}

      {/* Main Split Layout — 80% Daily 6-Lesson Timetable + 20% Persistent Teacher QR Attendance Panel */}
      <main className="flex-1 min-h-0 p-1.5 xl:p-2.5 overflow-hidden grid grid-cols-[minmax(0,4fr)_minmax(0,1fr)] gap-1.5 xl:gap-2.5">
        <div className="min-w-0 min-h-0 rounded-xl border border-slate-800 bg-[#0A1329] overflow-hidden flex flex-col">
          {/* Table Header: Класс | 1-сабак | 2-сабак | 3-сабак | 4-сабак | 5-сабак | 6-сабак */}
          <div className="grid grid-cols-[84px_repeat(6,minmax(0,1fr))] xl:grid-cols-[106px_repeat(6,minmax(0,1fr))] bg-[#101D3D] border-b border-slate-700/80 shrink-0">
            <div className="px-1.5 py-1.5 xl:py-2 text-center font-bold text-xs xl:text-sm text-slate-200 border-r border-slate-800 flex items-center justify-center">
              {t(lang, 'classCol')}
            </div>
            {SIX_LESSONS.map(lessonNum => {
              const colAllActive = Boolean(activeColumnHeaders[lessonNum]);
              return (
                <div
                  key={lessonNum}
                  className={`px-1.5 py-1.5 xl:py-2 text-center border-r last:border-r-0 border-slate-800 ${
                    colAllActive ? 'bg-[#14553E] ring-1 ring-inset ring-[#4ADE80]' : ''
                  }`}
                >
                  <div
                    className={`text-xs xl:text-sm font-bold flex items-center justify-center gap-1.5 ${
                      colAllActive ? 'text-[#86EFAC]' : 'text-white'
                    }`}
                  >
                    {colAllActive && <span className="w-2 h-2 rounded-full bg-[#4ADE80] shrink-0" />}
                    <span>
                      {lessonNum}-{t(lang, 'lesson')}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Class Rows — Per-class independent lesson status highlighting & 3-line cells */}
          <div ref={tableBodyRef} className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {visibleClasses.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
                Бул смена үчүн бекитилген жадыбал маалыматтары жок
              </div>
            ) : (
              <div
                key={currentPage?.groupKey || 'page'}
                className="flex-1 min-h-0 grid divide-y divide-slate-800/80 transition-opacity duration-200"
                style={{ gridTemplateRows: `repeat(${visibleClasses.length}, minmax(0, 1fr))` }}
              >
                {visibleClasses.map(cls => {
                  const nowSec = clock.secondsOfDay;
                  const allowHighlights = liveDayStatus.showActiveHighlights;

                  // Find the single immediately next upcoming lesson for this specific class
                  let nextUpcomingLessonNum: number | null = null;
                  let nextUpcomingStartSec = Infinity;

                  if (allowHighlights) {
                    for (const l of SIX_LESSONS) {
                      const ent = entryMap.get(`${cls.id}_${l}`);
                      if (!ent || !ent.subject_name || ent.status === 'cancelled') continue;
                      const per = periodMap.get(`${cls.id}_${l}`);
                      const st = toSec(ent.start_time || per?.start_time || '');
                      const et = toSec(ent.end_time || per?.end_time || '');
                      if (st >= 0 && et > st && st > nowSec && st < nextUpcomingStartSec) {
                        nextUpcomingStartSec = st;
                        nextUpcomingLessonNum = l;
                      }
                    }
                  }

                  return (
                    <div
                      key={cls.id}
                      className="grid grid-cols-[84px_repeat(6,minmax(0,1fr))] xl:grid-cols-[106px_repeat(6,minmax(0,1fr))] min-h-0 overflow-hidden"
                    >
                      <div
                        className={`px-1.5 flex items-center justify-center text-center font-extrabold text-indigo-200 bg-[#0D1834] border-r border-slate-800 leading-tight break-words ${classColSizeCls}`}
                      >
                        {cls.name}
                      </div>

                      {SIX_LESSONS.map(lessonNum => {
                        const entry = entryMap.get(`${cls.id}_${lessonNum}`);
                        const period = periodMap.get(`${cls.id}_${lessonNum}`);
                        const startTime = entry?.start_time || period?.start_time || '';
                        const endTime = entry?.end_time || period?.end_time || '';

                        // Determine lesson status independently for this class: lessonStart <= currentTime < lessonEnd
                        const stSec = toSec(startTime);
                        const etSec = toSec(endTime);
                        const hasTime = stSec >= 0 && etSec > stSec;

                        const isActive =
                          allowHighlights &&
                          Boolean(entry?.subject_name) &&
                          entry?.status !== 'cancelled' &&
                          hasTime &&
                          nowSec >= stSec &&
                          nowSec < etSec;

                        const isCompleted =
                          allowHighlights &&
                          Boolean(entry?.subject_name) &&
                          entry?.status !== 'cancelled' &&
                          hasTime &&
                          nowSec >= etSec;

                        const isNextUpcoming =
                          allowHighlights &&
                          Boolean(entry?.subject_name) &&
                          entry?.status !== 'cancelled' &&
                          hasTime &&
                          lessonNum === nextUpcomingLessonNum;

                        // Color scheme using inset rings so cell dimensions NEVER change when status changes
                        let cellClass = 'bg-transparent';
                        if (entry && entry.subject_name) {
                          if (entry.status === 'cancelled') {
                            cellClass = 'bg-rose-500/20 ring-1 ring-inset ring-rose-500/50';
                          } else if (isActive) {
                            cellClass = 'bg-[#14553E] ring-2 ring-inset ring-[#4ADE80]';
                          } else if (entry.status === 'substitution') {
                            cellClass = 'bg-amber-500/20 ring-1 ring-inset ring-amber-400/50';
                          } else if (isCompleted) {
                            cellClass = 'bg-slate-800/45 opacity-70';
                          } else if (isNextUpcoming) {
                            cellClass = 'bg-blue-500/15 ring-1 ring-inset ring-blue-400/35';
                          } else {
                            // Future lessons (and unhighlighted mode): existing dark background
                            cellClass = 'bg-transparent';
                          }
                        }

                        const groups = entry?.groups || [];
                        const hasGroups = groups.length > 1;
                        const fullSubject = entry?.subject_name || '';

                        return (
                          <div
                            key={lessonNum}
                            className={`px-2 py-1 border-r last:border-r-0 border-slate-800/70 flex flex-col justify-center gap-0.5 min-w-0 min-h-0 overflow-hidden ${cellClass}`}
                          >
                            {entry && fullSubject ? (
                              <>
                                {/* Line 1: Full Subject Name + Small Active Lesson Indicator */}
                                <div className="flex items-start justify-between gap-1 min-w-0">
                                  <div
                                    className={`font-bold whitespace-normal break-words leading-[1.15] ${subjSizeCls} ${
                                      entry.status === 'cancelled'
                                        ? 'line-through text-rose-200'
                                        : isActive
                                        ? 'text-[#86EFAC]'
                                        : entry.status === 'substitution'
                                        ? 'text-amber-200'
                                        : isCompleted
                                        ? 'text-slate-400'
                                        : isNextUpcoming
                                        ? 'text-sky-100'
                                        : 'text-white'
                                    }`}
                                  >
                                    {fullSubject}
                                  </div>
                                  {isActive && (
                                    <span
                                      title="Сабак жүрүп жатат"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0D3B2A] border border-[#4ADE80]/70 text-[#86EFAC] text-[9px] xl:text-[10px] font-extrabold shrink-0 leading-none"
                                    >
                                      <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80]" />
                                      Азыр
                                    </span>
                                  )}
                                </div>

                                {/* Line 2: Lesson Time on its own separate line */}
                                {showTime && startTime && (
                                  <div
                                    className={`font-mono leading-tight ${metaLineCls} ${
                                      isActive
                                        ? 'text-[#86EFAC] font-bold'
                                        : isCompleted
                                        ? 'text-slate-500'
                                        : 'text-indigo-200/80'
                                    }`}
                                  >
                                    {startTime}
                                    {endTime ? `–${endTime}` : ''}
                                  </div>
                                )}

                                {/* Line 3: Teacher Name on its own separate line */}
                                {hasGroups ? (
                                  showTeacher ? (
                                    <div
                                      className={`leading-tight whitespace-normal break-words ${metaLineCls} ${
                                        isActive
                                          ? 'text-[#86EFAC]/95 font-medium'
                                          : isCompleted
                                          ? 'text-slate-500'
                                          : 'text-slate-300'
                                      }`}
                                    >
                                      {groups
                                        .map(g => `${g.group_number ? `${g.group_number}-топ: ` : ''}${g.teacher_short || ''}`)
                                        .filter(Boolean)
                                        .join(' • ')}
                                    </div>
                                  ) : (
                                    <div className={`text-slate-300/80 leading-tight ${metaLineCls}`}>
                                      {groups
                                        .map(g => (g.group_number ? `${g.group_number}-топ` : ''))
                                        .filter(Boolean)
                                        .join(' / ')}
                                    </div>
                                  )
                                ) : (
                                  showTeacher && (
                                    <div
                                      className={`leading-tight whitespace-normal break-words ${metaLineCls} ${
                                        isActive
                                          ? 'text-[#86EFAC]/95 font-medium'
                                          : isCompleted
                                          ? 'text-slate-500'
                                          : 'text-slate-300/95'
                                      }`}
                                    >
                                      {entry.status === 'cancelled' ? (
                                        <span className="text-rose-300 font-semibold">{t(lang, 'cancelled')}</span>
                                      ) : entry.status === 'substitution' ? (
                                        <span className="text-amber-300 font-medium">
                                          ↻ {entry.sub_teacher_short || entry.teacher_short}
                                        </span>
                                      ) : (
                                        entry.teacher_short
                                      )}
                                    </div>
                                  )
                                )}
                              </>
                            ) : (
                              <span className="text-xs text-slate-600 text-center">—</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 20% Persistent Teacher QR Attendance Panel (never resets countdown when pages rotate or lesson status updates) */}
        <QrAttendancePanel
          monitorNumber={monitorNumber}
          connected={connected}
          clockOffsetMs={clockOffsetMs}
          refreshTick={attendanceTick}
        />
      </main>

      {/* Bottom Normal Announcement Footer */}
      {normalAnnouncements.length > 0 && (
        <footer className="px-3 xl:px-5 py-1 bg-[#0B1633] border-t border-slate-800 flex items-center gap-2 shrink-0">
          <Megaphone className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <div className="text-xs text-slate-200 truncate">
            <span className="font-semibold text-indigo-300 mr-2">{normalAnnouncements[0].title}:</span>
            {normalAnnouncements[0].message}
          </div>
        </footer>
      )}
    </div>
  );
};
