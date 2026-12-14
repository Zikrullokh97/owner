import React, { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Maximize2, Minimize2, Wifi, WifiOff, Clock, Megaphone, ChevronLeft, ChevronRight, Layers, Sun, Moon, Monitor } from 'lucide-react';
import { formatCountdown, getBishkekClientClock } from '../api';
import { getDayName, t, type Lang } from '../i18n';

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
  const fallback: number[][] = [[11, 10], [9], [8], [7], [5], [4], [3], [2], [1]];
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

type ThemeMode = 'light' | 'dark' | 'auto';

export const DisplayPage: React.FC<{ monitorNumber: number }> = ({ monitorNumber }) => {
  const cacheKey = `edusphere_display_cache_${monitorNumber}`;
  const themeStorageKey = `edusphere_display_theme_${monitorNumber}`;
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(themeStorageKey);
      if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    try {
      localStorage.setItem(themeStorageKey, themeMode);
    } catch {
      // ignore storage errors
    }
  }, [themeStorageKey, themeMode]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme: 'light' | 'dark' =
    themeMode === 'auto' ? (systemPrefersDark ? 'dark' : 'light') : themeMode;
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
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1366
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
      setViewportWidth(window.innerWidth);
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
  }, [Boolean(data)]);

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
  const intervalSec = Math.max(5, data?.monitor?.page_interval_sec || 8);

  // Rotate grade groups every 8 seconds (configurable); resets timer on manual page selection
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

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Dynamic lesson / break duration progress percentage & break/start sub-states
  const { progressPct, isBreakJustStarted, isPreLessonOneMinute, isLessonJustStarted } = useMemo(() => {
    const nowSec = clock.secondsOfDay;
    if (liveDayStatus.phase === 'in_lesson' && liveDayStatus.currentLessonStart && liveDayStatus.currentLessonEnd) {
      const st = toSec(liveDayStatus.currentLessonStart);
      const et = toSec(liveDayStatus.currentLessonEnd);
      if (st >= 0 && et > st) {
        const elapsed = nowSec - st;
        return {
          progressPct: Math.min(100, Math.max(0, Math.round((elapsed / (et - st)) * 100))),
          isBreakJustStarted: false,
          isPreLessonOneMinute: false,
          isLessonJustStarted: elapsed >= 0 && elapsed <= 30
        };
      }
    }
    if (liveDayStatus.phase === 'break' && liveDayStatus.nextLessonStart) {
      const nextSt = toSec(liveDayStatus.nextLessonStart);
      let prevEnd = -1;
      for (const e of data?.entries || []) {
        const et = toSec(e.end_time);
        if (et > 0 && et <= nowSec && et > prevEnd) prevEnd = et;
      }
      if (prevEnd < 0) {
        for (const b of data?.bellSchedules || []) {
          const et = toSec(b.end_time);
          if (et > 0 && et <= nowSec && et > prevEnd) prevEnd = et;
        }
      }
      const rem = nextSt - nowSec;
      const preOneMin = rem > 0 && rem <= 60;
      const justStarted = !preOneMin && prevEnd >= 0 && nowSec - prevEnd >= 0 && nowSec - prevEnd <= 60;
      if (prevEnd >= 0 && nextSt > prevEnd) {
        return {
          progressPct: Math.min(100, Math.max(0, Math.round(((nowSec - prevEnd) / (nextSt - prevEnd)) * 100))),
          isBreakJustStarted: justStarted,
          isPreLessonOneMinute: preOneMin,
          isLessonJustStarted: false
        };
      }
      return {
        progressPct: 0,
        isBreakJustStarted: justStarted,
        isPreLessonOneMinute: preOneMin,
        isLessonJustStarted: false
      };
    }
    return {
      progressPct: 0,
      isBreakJustStarted: false,
      isPreLessonOneMinute: false,
      isLessonJustStarted: false
    };
  }, [clock.secondsOfDay, liveDayStatus, data?.entries, data?.bellSchedules]);

  // Dynamic fluid font sizing based on BOTH available row height and viewport width
  // Ensures zero vertical/horizontal clipping on 720p, 1366x768, 1920x1080, 2560x1440, 4K, tablets & phones
  const isMobile = viewportWidth < 768;
  const rowCount = visibleClasses.length;
  const { computedSubjPx, computedMetaPx, computedClassPx } = useMemo(() => {
    const fontMult = fontSize === 'lg' ? 1.12 : fontSize === 'sm' ? 0.88 : 1;
    if (viewportWidth < 768) {
      const sPx = Math.round(15 * fontMult);
      return {
        computedSubjPx: sPx,
        computedMetaPx: Math.round(sPx * 0.78),
        computedClassPx: Math.round(sPx * 1.2)
      };
    }
    const safeRows = Math.max(1, rowCount);
    const rowH = Math.max(44, (bodyHeight - (safeRows - 1) * 8) / safeRows);
    const heightRatio = showTeacher && showTime ? 0.21 : showTeacher || showTime ? 0.28 : 0.38;
    const maxByHeight = rowH * heightRatio;
    const maxByWidth = viewportWidth * 0.0138;
    const sPx = Math.round(Math.max(11, Math.min(34, Math.min(maxByHeight, maxByWidth) * fontMult)));
    return {
      computedSubjPx: sPx,
      computedMetaPx: Math.round(Math.max(9, Math.min(18, sPx * 0.66))),
      computedClassPx: Math.round(Math.max(13, Math.min(36, sPx * 1.16)))
    };
  }, [viewportWidth, bodyHeight, rowCount, showTeacher, showTime, fontSize]);

  const tvGridColsStyle = useMemo(
    () => ({ gridTemplateColumns: 'clamp(68px, 6.8vw, 132px) repeat(6, minmax(0, 1fr))' }),
    []
  );

  const statusBadgeCls =
    liveDayStatus.phase === 'in_lesson'
      ? 'bg-[var(--tv-cell-active-bg)] border-[var(--tv-cell-active-border)] text-[var(--tv-active-text)]'
      : liveDayStatus.phase === 'break'
      ? 'bg-[var(--tv-break-bg)] border-[var(--tv-break-border)] text-[var(--tv-break-text)]'
      : liveDayStatus.phase === 'holiday' || liveDayStatus.phase === 'weekend'
      ? 'bg-[var(--tv-break-bg)] border-[var(--tv-break-border)] text-[var(--tv-break-text)]'
      : 'bg-[var(--tv-pill-bg)] border-[var(--tv-pill-border)] text-[var(--tv-text-secondary)]';

  return (
    <div
      className={`${
        isMobile ? 'min-h-screen w-full overflow-y-auto overflow-x-hidden' : 'h-screen w-screen overflow-hidden'
      } flex flex-col p-2 md:p-2.5 xl:p-3.5 gap-2 md:gap-2.5 xl:gap-3.5 bg-[var(--tv-bg)] text-[var(--tv-text-primary)] select-none tv-transition ${
        resolvedTheme === 'dark' ? 'tv-theme-dark' : 'tv-theme-light'
      }`}
    >
      {/* Top Smart School Header */}
      <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between px-3 md:px-4 xl:px-6 py-2 xl:py-2.5 rounded-[20px] bg-[var(--tv-panel-bg)] border border-[var(--tv-panel-border)] [box-shadow:var(--tv-panel-shadow)] shrink-0 gap-2.5 lg:gap-4 tv-transition">
        <div className="flex items-center gap-2.5 md:gap-3 flex-1 min-w-0">
          <div className="w-9 h-9 md:w-10 md:h-10 xl:w-12 xl:h-12 rounded-[14px] bg-[#3B82F6] flex items-center justify-center font-extrabold text-sm md:text-base xl:text-xl text-white shrink-0 shadow-sm">
            #{monitorNumber}
          </div>
          <div className="min-w-0 flex-1">
            <h1
              className="font-extrabold tracking-tight text-[var(--tv-text-primary)] truncate leading-tight"
              style={{ fontSize: 'clamp(14px, 1.45vw, 32px)' }}
            >
              {data?.schoolName || 'Гафур Гулям атындагы жалпы орто билим берүү мектеби'}
            </h1>
            <div className="flex items-center gap-2 text-xs xl:text-sm text-[var(--tv-text-secondary)] mt-1 flex-wrap min-h-[28px]">
              <span className="font-semibold text-[var(--tv-text-primary)] truncate max-w-[200px] xl:max-w-[280px]">
                {data?.monitor?.name || `Монитор №${monitorNumber}`}
              </span>
              <span>•</span>
              <span className="px-2.5 py-0.5 rounded-lg bg-[var(--tv-pill-bg)] border border-[var(--tv-pill-border)] text-[var(--tv-text-primary)] font-bold tv-transition">
                {liveDayStatus.shiftLabel}
              </span>

              {/* Live Status Badge: Сабак жүрүп жатат / ТАНАПИС / Сабактар баштала элек / Бүгүнкү сабактар аяктады */}
              <span className={`inline-flex items-center gap-2 px-3 py-0.5 rounded-lg border font-extrabold tv-transition ${statusBadgeCls}`}>
                {liveDayStatus.phase === 'in_lesson' && (
                  <span className="w-2 h-2 rounded-full bg-[#22C55E] shrink-0" />
                )}
                {liveDayStatus.phase === 'break' && (
                  <span className="w-2 h-2 rounded-full bg-[#F59E0B] shrink-0" />
                )}
                <span>
                  {liveDayStatus.phase === 'break'
                    ? 'ТАНАПИС'
                    : isLessonJustStarted
                    ? 'Сабак башталды'
                    : liveDayStatus.label}
                </span>
                {liveDayStatus.phase === 'in_lesson' && liveDayStatus.currentLesson && (
                  <span className="font-mono">
                    • {liveDayStatus.currentLesson}-сабак ({liveDayStatus.currentLessonStart}–{liveDayStatus.currentLessonEnd})
                  </span>
                )}
                {liveDayStatus.phase === 'break' && (
                  <span>
                    {isPreLessonOneMinute
                      ? '• Сабактын башталышына 1 мүнөт калды • Сабакка кириңиздер'
                      : isBreakJustStarted
                      ? '• Танапис башталды'
                      : liveDayStatus.nextLesson && liveDayStatus.nextLessonStart
                      ? `• Кийинки: ${liveDayStatus.nextLesson}-сабак (${liveDayStatus.nextLessonStart})`
                      : ''}
                  </span>
                )}
              </span>

              <span>•</span>
              <span className="font-bold text-[var(--tv-text-primary)]">
                {getDayName(lang, data?.dayOfWeek || clock.dayOfWeek || 1)}
              </span>

              {/* On weekends/holidays, allow 1-click live lesson highlight preview at current time */}
              {(Boolean(data?.shiftStatus?.isHoliday) || Boolean(data?.dayOfWeek && clock.dayOfWeek !== data.dayOfWeek)) && (
                <button
                  type="button"
                  onClick={() => setForceLiveHighlight(v => !v)}
                  title="Учурдагы саат боюнча өтүлүп жаткан сабакты түс менен белгилеп көрсөтүү"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-xs font-bold transition cursor-pointer ${
                    forceLiveHighlight
                      ? 'bg-[var(--tv-cell-active-bg)] border-[var(--tv-cell-active-border)] text-[var(--tv-active-text)]'
                      : 'bg-[var(--tv-pill-bg)] border-[var(--tv-pill-border)] text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)]'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
                  {forceLiveHighlight ? 'Дем алыш режими' : 'Сабакты түс менен көрүү'}
                </button>
              )}

              {/* Active Grade Group Badge */}
              {currentPage && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center justify-center gap-1.5 min-w-[126px] px-2.5 py-0.5 rounded-lg bg-[var(--tv-cell-next-bg)] border border-[var(--tv-cell-next-border)] text-[var(--tv-text-primary)] font-extrabold tv-transition">
                    <Layers className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
                    {currentPage.groupLabel}
                  </span>
                </>
              )}

              {/* Page Counter & Manual Grade-Group Page Selector */}
              {gradePages.length > 0 && (
                <>
                  <span>•</span>
                  <div className="inline-flex items-center gap-1 bg-[var(--tv-pill-bg)] border border-[var(--tv-pill-border)] rounded-lg px-1.5 py-0.5 tv-transition shrink-0">
                    {totalPages > 1 && (
                      <button
                        type="button"
                        onClick={() => selectPageManually(safePageIdx - 1)}
                        title="Мурунку бет"
                        className="p-0.5 rounded text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)] cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span className="px-1.5 font-mono tabular-nums font-bold text-[var(--tv-text-primary)]">
                      {safePageIdx + 1} / {totalPages}
                    </span>
                    {totalPages > 1 &&
                      gradePages.map((gp, idx) => (
                        <button
                          key={gp.groupKey}
                          type="button"
                          onClick={() => selectPageManually(idx)}
                          className={`px-1.5 py-0.5 rounded text-[11px] font-bold transition cursor-pointer ${
                            idx === safePageIdx
                              ? 'bg-[#3B82F6] text-white'
                              : 'text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)]'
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
                        className="p-0.5 rounded text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)] cursor-pointer"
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

        {/* Right: Countdown Timer + Progress Bar + Digital Clock + Theme Switcher & Connection */}
        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 md:gap-3 xl:gap-5 shrink-0">
          {liveDayStatus.showCountdown && liveDayStatus.nextSeconds !== null && (
            <div
              className={`px-3.5 py-1.5 rounded-[14px] border min-w-[180px] xl:min-w-[230px] tv-transition ${
                liveDayStatus.phase === 'in_lesson'
                  ? 'bg-[var(--tv-cell-active-bg)] border-[var(--tv-cell-active-border)]'
                  : liveDayStatus.phase === 'break'
                  ? 'bg-[var(--tv-break-bg)] border-[var(--tv-break-border)]'
                  : 'bg-[var(--tv-pill-bg)] border-[var(--tv-pill-border)]'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <Clock
                    className={`w-4 h-4 shrink-0 ${
                      liveDayStatus.phase === 'in_lesson'
                        ? 'text-[#22C55E]'
                        : liveDayStatus.phase === 'break'
                        ? 'text-[#F59E0B]'
                        : 'text-[#3B82F6]'
                    }`}
                  />
                  <span className="text-[11px] xl:text-xs font-bold text-[var(--tv-text-primary)] leading-none">
                    {liveDayStatus.phase === 'break'
                      ? isPreLessonOneMinute
                        ? 'Сабакка кириңиздер'
                        : isBreakJustStarted
                        ? 'Танапис башталды'
                        : `ТАНАПИС • ${liveDayStatus.nextLessonStart || ''}`
                      : isLessonJustStarted
                      ? 'Сабак башталды'
                      : liveDayStatus.countdownLabel || 'Сабактын бүтүшүнө'}
                  </span>
                </div>
                <div
                  className={`font-mono tabular-nums font-extrabold leading-none ${
                    liveDayStatus.phase === 'in_lesson'
                      ? 'text-[var(--tv-active-meta)]'
                      : liveDayStatus.phase === 'break'
                      ? 'text-[var(--tv-break-text)]'
                      : 'text-[#3B82F6]'
                  }`}
                  style={{ fontSize: 'clamp(18px, 1.75vw, 36px)' }}
                >
                  {formatCountdown(liveDayStatus.nextSeconds)}
                </div>
              </div>
              {/* Dynamic Lesson / Break Duration Progress Bar */}
              <div className="w-full h-1.5 rounded-full bg-[var(--tv-progress-track)] mt-1.5 overflow-hidden tv-transition">
                <div
                  className={`h-full rounded-full transition-all duration-700 ${
                    liveDayStatus.phase === 'in_lesson'
                      ? 'bg-[#22C55E]'
                      : liveDayStatus.phase === 'break'
                      ? 'bg-[#F59E0B]'
                      : 'bg-[#3B82F6]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="text-right shrink-0">
            <div
              className="font-mono tabular-nums font-extrabold text-[var(--tv-text-primary)] tracking-wider leading-none"
              style={{ fontSize: 'clamp(20px, 2.35vw, 52px)' }}
            >
              {clock.timeStr}
            </div>
            <div className="text-[11px] xl:text-sm text-[var(--tv-text-secondary)] font-mono mt-1">{clock.dateStr}</div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <div className="flex items-center gap-1.5">
              {/* Theme Mode Switcher: Light / Dark / Auto (persisted per monitor) */}
              <div
                className="inline-flex items-center rounded-lg bg-[var(--tv-pill-bg)] border border-[var(--tv-pill-border)] p-0.5 tv-transition"
                role="group"
                aria-label="Тема режими"
              >
                <button
                  type="button"
                  onClick={() => setThemeMode('light')}
                  title="Күндүзгү режим (Light Mode)"
                  className={`px-1.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer tv-transition ${
                    themeMode === 'light'
                      ? 'bg-[var(--tv-panel-bg)] text-[#F59E0B] shadow-sm'
                      : 'text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setThemeMode('dark')}
                  title="Түнкү режим (Dark Mode)"
                  className={`px-1.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer tv-transition ${
                    themeMode === 'dark'
                      ? 'bg-[var(--tv-panel-bg)] text-[#3B82F6] shadow-sm'
                      : 'text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setThemeMode('auto')}
                  title="Автоматтык режим (Система)"
                  className={`px-2 py-1 rounded-md text-[10px] xl:text-[11px] font-bold flex items-center gap-1 cursor-pointer tv-transition ${
                    themeMode === 'auto'
                      ? 'bg-[var(--tv-panel-bg)] text-[var(--tv-text-primary)] shadow-sm'
                      : 'text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)]'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  <span>Авто</span>
                </button>
              </div>

              <span
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] xl:text-xs font-bold border tv-transition ${
                  connected
                    ? 'bg-[var(--tv-cell-active-bg)] border-[var(--tv-cell-active-border)] text-[var(--tv-active-text)]'
                    : 'bg-[var(--tv-break-bg)] border-[var(--tv-break-border)] text-[var(--tv-break-text)]'
                }`}
              >
                {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                {connected ? t(lang, 'liveMode') : t(lang, 'cachedMode')}
              </span>
            </div>

            <button
              onClick={toggleFullscreen}
              title={t(lang, 'fullscreen')}
              className="px-2.5 py-1 rounded-lg bg-[var(--tv-pill-bg)] border border-[var(--tv-pill-border)] text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)] text-[11px] flex items-center gap-1 cursor-pointer tv-transition"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span className="hidden xl:inline">{isFullscreen ? 'Чыгуу' : 'Толук экран'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className={`flex-1 min-h-0 grid grid-cols-1 ${isMobile ? '' : 'overflow-hidden'}`}>
        <div
          className={`min-w-0 min-h-0 rounded-[20px] border border-[var(--tv-panel-border)] bg-[var(--tv-panel-bg)] [box-shadow:var(--tv-panel-shadow)] p-2 md:p-2.5 xl:p-3 flex flex-col gap-2 tv-transition ${
            isMobile ? '' : 'overflow-hidden'
          }`}
        >
          {/* Table Header (Tablet, Laptop, HD/FHD/4K Smart TV): Класс | 1-сабак .. 6-сабак */}
          {!isMobile && (
            <div className="grid gap-2 shrink-0" style={tvGridColsStyle}>
              <div
                className="rounded-[14px] px-2 py-2 text-center font-extrabold text-[var(--tv-text-primary)] bg-[var(--tv-pill-bg)] flex items-center justify-center tv-transition"
                style={{ fontSize: 'clamp(12px, 1vw, 20px)' }}
              >
                {t(lang, 'classCol')}
              </div>
              {SIX_LESSONS.map(lessonNum => {
                const colAllActive = Boolean(activeColumnHeaders[lessonNum]);
                return (
                  <div
                    key={lessonNum}
                    className={`rounded-[14px] px-2 py-2 text-center tv-transition ${
                      colAllActive
                        ? 'bg-[var(--tv-cell-active-bg)] ring-1 ring-inset ring-[var(--tv-cell-active-border)]'
                        : 'bg-[var(--tv-pill-bg)]'
                    }`}
                  >
                    <div
                      className={`font-extrabold flex items-center justify-center gap-1.5 ${
                        colAllActive ? 'text-[var(--tv-active-text)]' : 'text-[var(--tv-text-primary)]'
                      }`}
                      style={{ fontSize: 'clamp(12px, 1vw, 20px)' }}
                    >
                      {colAllActive && <span className="w-2 h-2 rounded-full bg-[#22C55E] shrink-0" />}
                      <span>
                        {lessonNum}-{t(lang, 'lesson')}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Class Rows — Per-class independent lesson status highlighting & adaptive typography */}
          <div ref={tableBodyRef} className={`flex-1 min-h-0 flex flex-col ${isMobile ? '' : 'overflow-hidden'}`}>
            {visibleClasses.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-[var(--tv-text-secondary)] text-base py-8">
                Бул смена үчүн бекитилген жадыбал маалыматтары жок
              </div>
            ) : (
              <div
                key={currentPage?.groupKey || 'page'}
                className={`flex-1 min-h-0 grid gap-2 animate-page-fade ${isMobile ? 'gap-3' : ''}`}
                style={isMobile ? undefined : { gridTemplateRows: `repeat(${visibleClasses.length}, minmax(0, 1fr))` }}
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
                      className={
                        isMobile
                          ? 'flex flex-col gap-2 p-2.5 rounded-[16px] bg-[var(--tv-pill-bg)]/60 border border-[var(--tv-panel-border)]'
                          : 'grid gap-2 min-h-0 overflow-hidden'
                      }
                      style={isMobile ? undefined : tvGridColsStyle}
                    >
                      <div
                        className={`rounded-[14px] px-2 flex items-center justify-center text-center font-extrabold text-[var(--tv-text-primary)] bg-[var(--tv-class-bg)] [box-shadow:var(--tv-cell-shadow)] leading-tight break-words tv-transition ${
                          isMobile ? 'py-2' : ''
                        }`}
                        style={{ fontSize: `${computedClassPx}px` }}
                      >
                        {cls.name}
                      </div>

                      <div className={isMobile ? 'grid grid-cols-1 sm:grid-cols-2 gap-2' : 'contents'}>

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

                        // Color scheme using CSS variables + inset rings so cell dimensions NEVER change
                        let cellClass = 'bg-[var(--tv-cell-bg)]';
                        if (entry && entry.subject_name) {
                          if (entry.status === 'cancelled') {
                            cellClass = 'bg-[var(--tv-cell-cancel-bg)] ring-1 ring-inset ring-[var(--tv-cell-cancel-border)]';
                          } else if (isActive) {
                            cellClass = 'bg-[var(--tv-cell-active-bg)] ring-2 ring-inset ring-[var(--tv-cell-active-border)]';
                          } else if (entry.status === 'substitution') {
                            cellClass = 'bg-[var(--tv-cell-sub-bg)] ring-1 ring-inset ring-[var(--tv-cell-sub-border)]';
                          } else if (isCompleted) {
                            cellClass = 'bg-[var(--tv-cell-completed-bg)]';
                          } else if (isNextUpcoming) {
                            cellClass = 'bg-[var(--tv-cell-next-bg)] ring-1 ring-inset ring-[var(--tv-cell-next-border)]';
                          } else {
                            cellClass = 'bg-[var(--tv-cell-bg)]';
                          }
                        }

                        const groups = entry?.groups || [];
                        const hasGroups = groups.length > 1;
                        const fullSubject = entry?.subject_name || '';

                        return (
                          <div
                            key={lessonNum}
                            className={`rounded-[14px] px-2.5 py-1.5 flex flex-col justify-center gap-0.5 min-w-0 min-h-0 overflow-hidden [box-shadow:var(--tv-cell-shadow)] tv-transition ${cellClass}`}
                          >
                            {isMobile && (
                              <div
                                className="font-bold text-[var(--tv-text-secondary)] uppercase tracking-wide"
                                style={{ fontSize: `${Math.max(10, computedMetaPx - 1)}px` }}
                              >
                                {lessonNum}-{t(lang, 'lesson')}
                              </div>
                            )}
                            {entry && fullSubject ? (
                              <>
                                {/* Line 1: Full Subject Name + Status Indicator */}
                                <div className="flex items-start justify-between gap-1.5 min-w-0">
                                  <div
                                    className={`font-bold whitespace-normal break-words leading-[1.15] ${
                                      entry.status === 'cancelled'
                                        ? 'line-through text-rose-500'
                                        : isActive
                                        ? 'text-[var(--tv-active-text)]'
                                        : entry.status === 'substitution'
                                        ? 'text-amber-600'
                                        : isCompleted
                                        ? 'text-[var(--tv-text-secondary)]'
                                        : 'text-[var(--tv-text-primary)]'
                                    }`}
                                    style={{ fontSize: `${computedSubjPx}px` }}
                                  >
                                    {fullSubject}
                                  </div>
                                  {isActive && (
                                    <span
                                      title="Сабак жүрүп жатат"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--tv-active-badge-bg)] text-[var(--tv-active-badge-text)] text-[9px] xl:text-[10px] font-extrabold shrink-0 leading-none"
                                    >
                                      <span className="w-1.5 h-1.5 rounded-full bg-current" />
                                      Азыр
                                    </span>
                                  )}
                                  {!isActive && isNextUpcoming && (
                                    <span
                                      title="Кийинки сабак"
                                      className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[var(--tv-next-badge-bg)] text-[var(--tv-next-badge-text)] text-[9px] xl:text-[10px] font-bold shrink-0 leading-none"
                                    >
                                      Кийинки
                                    </span>
                                  )}
                                </div>

                                {/* Line 2: Lesson Time on its own separate line */}
                                {showTime && startTime && (
                                  <div
                                    className={`font-mono leading-tight ${
                                      isActive
                                        ? 'text-[var(--tv-active-meta)] font-semibold'
                                        : 'text-[var(--tv-text-secondary)]'
                                    }`}
                                    style={{ fontSize: `${computedMetaPx}px` }}
                                  >
                                    {startTime}
                                    {endTime ? `–${endTime}` : ''}
                                  </div>
                                )}

                                {/* Line 3: Teacher Name on its own separate line */}
                                {hasGroups ? (
                                  showTeacher ? (
                                    <div
                                      className={`leading-tight whitespace-normal break-words ${
                                        isActive
                                          ? 'text-[var(--tv-active-meta)] font-medium'
                                          : 'text-[var(--tv-text-secondary)]'
                                      }`}
                                      style={{ fontSize: `${computedMetaPx}px` }}
                                    >
                                      {groups
                                        .map(g => `${g.group_number ? `${g.group_number}-топ: ` : ''}${g.teacher_short || ''}`)
                                        .filter(Boolean)
                                        .join(' • ')}
                                    </div>
                                  ) : (
                                    <div
                                      className="text-[var(--tv-text-secondary)] leading-tight"
                                      style={{ fontSize: `${computedMetaPx}px` }}
                                    >
                                      {groups
                                        .map(g => (g.group_number ? `${g.group_number}-топ` : ''))
                                        .filter(Boolean)
                                        .join(' / ')}
                                    </div>
                                  )
                                ) : (
                                  showTeacher && (
                                    <div
                                      className={`leading-tight whitespace-normal break-words ${
                                        isActive
                                          ? 'text-[var(--tv-active-meta)] font-medium'
                                          : 'text-[var(--tv-text-secondary)]'
                                      }`}
                                      style={{ fontSize: `${computedMetaPx}px` }}
                                    >
                                      {entry.status === 'cancelled' ? (
                                        <span className="text-rose-500 font-semibold">{t(lang, 'cancelled')}</span>
                                      ) : entry.status === 'substitution' ? (
                                        <span className="text-amber-600 font-medium">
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
                              <span className="text-xs text-[var(--tv-text-secondary)]/50 text-center">—</span>
                            )}
                          </div>
                        );
                      })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

      </main>

    </div>
  );
};
