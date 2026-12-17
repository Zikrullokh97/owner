import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Maximize2, Minimize2, Wifi, WifiOff, Clock, Megaphone, ChevronLeft, ChevronRight, Layers, Sun, Moon, Monitor, GraduationCap, AlertTriangle, Bell } from 'lucide-react';
import { formatCountdown, getBishkekClientClock } from '../api';
import { getCachedDisplayPayload, setCachedDisplayPayload } from '../idbCache';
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
    shift?: number;
    lesson_number: number;
    start_time: string;
    end_time: string;
    enabled?: number;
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
    const baseSize = Math.floor(groupClasses.length / totalSubPages);
    const remainder = groupClasses.length % totalSubPages;
    let offset = 0;
    for (let s = 0; s < totalSubPages; s++) {
      const count = baseSize + (s < remainder ? 1 : 0);
      const slice = groupClasses.slice(offset, offset + count);
      offset += count;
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

interface AutoFitCellProps {
  cellClass: string;
  subject: string;
  subjectColorClass: string;
  teacherText: string;
  teacherColorClass: string;
  mobileHeader?: string;
  baseSubjPx: number;
  baseTeacherPx: number;
  layoutKey: string;
  isEmpty?: boolean;
  isMobile: boolean;
}

// Bounded cache (max 500 entries) so 24/7 displays never leak memory or re-measure identical cells
const autoFitCache = new Map<string, { sPx: number; tPx: number; lh: number }>();

const AutoFitLessonCell: React.FC<AutoFitCellProps> = React.memo(
  ({
    cellClass,
    subject,
    subjectColorClass,
    teacherText,
    teacherColorClass,
    mobileHeader,
    baseSubjPx,
    baseTeacherPx,
    layoutKey,
    isEmpty,
    isMobile
  }) => {
    const cellRef = useRef<HTMLDivElement | null>(null);
    const subjRef = useRef<HTMLDivElement | null>(null);
    const teacherRef = useRef<HTMLDivElement | null>(null);

    // Individualize starting font size by subject length (short stays big, long starts slightly tighter)
    const lenFactor =
      subject.length > 26 ? 0.84 : subject.length > 18 ? 0.92 : subject.length > 12 ? 0.96 : 1;
    const startSubj = Math.max(11, Math.round(baseSubjPx * lenFactor));

    useLayoutEffect(() => {
      const cell = cellRef.current;
      const subjEl = subjRef.current;
      if (!cell || !subjEl || isEmpty || isMobile) return;

      const cacheKey = `${subject}|${teacherText}|${layoutKey}|${startSubj}|${baseTeacherPx}`;
      const cached = autoFitCache.get(cacheKey);
      if (cached) {
        subjEl.style.fontSize = `${cached.sPx}px`;
        subjEl.style.lineHeight = String(cached.lh);
        if (teacherRef.current) {
          teacherRef.current.style.fontSize = `${cached.tPx}px`;
          teacherRef.current.style.lineHeight = String(cached.lh);
        }
        return;
      }

      let sPx = startSubj;
      let tPx = Math.max(10, Math.min(baseTeacherPx, Math.round(sPx * 0.8)));
      let lh = 1.16;

      subjEl.style.fontSize = `${sPx}px`;
      subjEl.style.lineHeight = String(lh);
      if (teacherRef.current) {
        teacherRef.current.style.fontSize = `${tPx}px`;
        teacherRef.current.style.lineHeight = String(lh);
      }

      // Shrink step-by-step until content fits cell clientHeight and clientWidth without clipping
      let guard = 0;
      while (guard < 20 && sPx > 10) {
        const overflowH = cell.scrollHeight > cell.clientHeight + 1;
        const overflowW =
          cell.scrollWidth > cell.clientWidth + 1 ||
          subjEl.scrollWidth > subjEl.clientWidth + 1 ||
          (teacherRef.current ? teacherRef.current.scrollWidth > teacherRef.current.clientWidth + 1 : false);
        if (!overflowH && !overflowW) break;
        sPx -= 1;
        tPx = Math.max(9, Math.round(sPx * 0.78));
        lh = sPx <= 13 ? 1.06 : 1.12;
        subjEl.style.fontSize = `${sPx}px`;
        subjEl.style.lineHeight = String(lh);
        if (teacherRef.current) {
          teacherRef.current.style.fontSize = `${tPx}px`;
          teacherRef.current.style.lineHeight = String(lh);
        }
        guard++;
      }

      if (autoFitCache.size >= 500) {
        autoFitCache.clear();
      }
      autoFitCache.set(cacheKey, { sPx, tPx, lh });
    }, [subject, teacherText, startSubj, baseTeacherPx, layoutKey, isEmpty, isMobile]);

    return (
      <div
        ref={cellRef}
        className={`rounded-[14px] px-2.5 py-1.5 flex flex-col justify-center gap-0.5 min-w-0 min-h-0 [box-shadow:var(--tv-cell-shadow)] tv-transition ${cellClass}`}
      >
        {mobileHeader && (
          <div className="font-bold text-[var(--tv-text-secondary)] text-[11px] leading-tight mb-0.5">
            {mobileHeader}
          </div>
        )}
        {!isEmpty ? (
          <>
            <div
              ref={subjRef}
              className={`font-bold whitespace-normal break-words ${subjectColorClass}`}
              style={{ fontSize: `${startSubj}px`, lineHeight: 1.16 }}
            >
              {subject}
            </div>
            {teacherText && (
              <div
                ref={teacherRef}
                className={`whitespace-normal break-words ${teacherColorClass}`}
                style={{ fontSize: `${Math.min(baseTeacherPx, Math.round(startSubj * 0.8))}px`, lineHeight: 1.14 }}
              >
                {teacherText}
              </div>
            )}
          </>
        ) : (
          <div className="w-6 h-0.5 rounded-full bg-[var(--tv-text-secondary)]/30 mx-auto" />
        )}
      </div>
    );
  }
);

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
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [manualOfflineMode, setManualOfflineMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`edusphere_manual_offline_${monitorNumber}`) === '1';
    } catch {
      return false;
    }
  });
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [offlineAudioReady, setOfflineAudioReady] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [clock, setClock] = useState(() => getBishkekClientClock(0));
  const [pageIdx, setPageIdx] = useState(0);
  const [manualSelectEpoch, setManualSelectEpoch] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsHidden, setControlsHidden] = useState(false);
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

  const inFlightFetchRef = useRef<Promise<void> | null>(null);
  const fetchDisplayData = () => {
    if (manualOfflineMode) return Promise.resolve();
    if (inFlightFetchRef.current) return inFlightFetchRef.current;
    const p = (async () => {
      try {
        const query = typeof window !== 'undefined' ? window.location.search : '';
        const res = await fetch(`/api/public/display/${monitorNumber}${query}`);
        if (!res.ok) return;
        const json = (await res.json()) as DisplayPayload;
        setData(json);
        const offset = json.serverEpochMs - Date.now();
        setClockOffsetMs(offset);
        setClock(getBishkekClientClock(offset));
        void setCachedDisplayPayload(monitorNumber, json);
        window.dispatchEvent(
          new CustomEvent('edusphere:display_payload', {
            detail: { monitorNumber, payload: json, clockOffsetMs: offset }
          })
        );
      } catch {
        // Keep cached data during network outage
      } finally {
        inFlightFetchRef.current = null;
      }
    })();
    inFlightFetchRef.current = p;
    return p;
  };

  // Hydrate immediately from IndexedDB on mount for instant offline/cold start
  useEffect(() => {
    let active = true;
    getCachedDisplayPayload<DisplayPayload>(monitorNumber).then(cached => {
      if (active && cached) {
        setData(prev => prev || cached);
        window.dispatchEvent(
          new CustomEvent('edusphere:display_payload', {
            detail: { monitorNumber, payload: cached, clockOffsetMs: 0 }
          })
        );
      }
    });
    return () => {
      active = false;
    };
  }, [monitorNumber]);

  useEffect(() => {
    try {
      localStorage.setItem(`edusphere_manual_offline_${monitorNumber}`, manualOfflineMode ? '1' : '0');
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent('edusphere:offline_mode', { detail: { forceOffline: manualOfflineMode } }));
  }, [manualOfflineMode, monitorNumber]);

  useEffect(() => {
    const onOnline = () => {
      setBrowserOnline(true);
      if (!manualOfflineMode) fetchDisplayData();
    };
    const onOffline = () => {
      setBrowserOnline(false);
      setConnected(false);
    };
    const onAudioStatus = (ev: Event) => {
      const unlocked = Boolean((ev as CustomEvent<{ unlocked?: boolean }>).detail?.unlocked);
      if (unlocked) setAudioUnlocked(true);
    };
    const onCacheReady = (ev: Event) => {
      const ready = Boolean((ev as CustomEvent<{ ready?: boolean }>).detail?.ready);
      if (ready) setOfflineAudioReady(true);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('edusphere:audio_status', onAudioStatus);
    window.addEventListener('edusphere:offline_cache_ready', onCacheReady);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('edusphere:audio_status', onAudioStatus);
      window.removeEventListener('edusphere:offline_cache_ready', onCacheReady);
    };
  }, [manualOfflineMode]);

  useEffect(() => {
    if (manualOfflineMode) {
      setConnected(false);
      return;
    }

    fetchDisplayData();

    const socket = io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 15000,
      randomizationFactor: 0.4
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
  }, [monitorNumber, manualOfflineMode]);

  // Real-time 1-second server-synchronized Asia/Bishkek clock
  useEffect(() => {
    const timer = setInterval(() => {
      setClock(getBishkekClientClock(clockOffsetMs));
    }, 1000);
    return () => clearInterval(timer);
  }, [clockOffsetMs]);

  // Screen Wake Lock API so Smart TVs / kiosks never sleep during continuous operation
  useEffect(() => {
    let wakeLock: { release?: () => Promise<void> } | null = null;
    const requestLock = async () => {
      try {
        const nav = navigator as unknown as { wakeLock?: { request: (type: string) => Promise<{ release?: () => Promise<void> }> } };
        if (nav.wakeLock && document.visibilityState === 'visible') {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // Wake Lock not supported or blocked; fail silently
      }
    };
    requestLock();
    document.addEventListener('visibilitychange', requestLock);
    return () => {
      document.removeEventListener('visibilitychange', requestLock);
      wakeLock?.release?.().catch(() => {});
    };
  }, []);

  // Auto-hide cursor & kiosk control buttons after 5 seconds of inactivity on TV/desktop
  useEffect(() => {
    let timer: number | null = null;
    const resetInactivity = () => {
      setControlsHidden(false);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (window.innerWidth >= 768) {
          setControlsHidden(true);
        }
      }, 5000);
    };
    resetInactivity();
    window.addEventListener('mousemove', resetInactivity, { passive: true });
    window.addEventListener('mousedown', resetInactivity, { passive: true });
    window.addEventListener('keydown', resetInactivity, { passive: true });
    window.addEventListener('touchstart', resetInactivity, { passive: true });
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('mousemove', resetInactivity);
      window.removeEventListener('mousedown', resetInactivity);
      window.removeEventListener('keydown', resetInactivity);
      window.removeEventListener('touchstart', resetInactivity);
    };
  }, []);

  // Single debounced (rAF) ResizeObserver on table body container (zero per-cell observers)
  useEffect(() => {
    let rafId = 0;
    const updateSizes = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        setViewportHeight(window.innerHeight);
        setViewportWidth(window.innerWidth);
        if (tableBodyRef.current) {
          setBodyHeight(tableBodyRef.current.clientHeight);
        }
      });
    };
    updateSizes();
    window.addEventListener('resize', updateSizes);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSizes) : null;
    if (ro && tableBodyRef.current) {
      ro.observe(tableBodyRef.current);
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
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

  // Smart Responsive Layout Engine: calculates how many class rows fit cleanly without clipping text
  const effectiveMaxRowsPerPage = useMemo(() => {
    const colW = viewportWidth >= 768 ? Math.max(95, (viewportWidth - 130) / 6) : 260;
    const narrowPenalty = colW < 155 ? 16 : colW < 200 ? 8 : 0;
    const isFullHd = viewportHeight >= 900;
    const baseMinRow = (isFullHd ? 84 : 74) + (showTeacher ? 14 : 0) + narrowPenalty;
    const fontDelta = fontSize === 'lg' ? 10 : fontSize === 'sm' ? -6 : 0;
    const minRowHeight = Math.max(66, baseMinRow + fontDelta);
    const maxFitting = Math.max(3, Math.floor(Math.max(240, bodyHeight - 8) / minRowHeight));
    const configured = Math.max(3, Math.min(20, data?.monitor?.classes_per_page || 12));
    return Math.min(configured, maxFitting);
  }, [bodyHeight, viewportHeight, viewportWidth, showTeacher, fontSize, data?.monitor?.classes_per_page]);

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

  // Authoritative Lesson Regulation map for the active shift (single source of truth for all lesson times)
  const regMap = useMemo(() => {
    const map = new Map<number, { start_time: string; end_time: string }>();
    for (const b of data?.bellSchedules || []) {
      if (b.lesson_number >= 1 && b.lesson_number <= 6 && (b.shift === undefined || b.shift === liveActiveShift)) {
        map.set(b.lesson_number, { start_time: b.start_time, end_time: b.end_time });
      }
    }
    return map;
  }, [data?.bellSchedules, liveActiveShift]);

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

    // Authoritative Lesson Regulation (bellSchedules) for the active shift first
    for (const b of data?.bellSchedules || []) {
      if (b.lesson_number < 1 || b.lesson_number > 6) continue;
      if (b.shift !== undefined && b.shift !== liveActiveShift) continue;
      const st = toSec(b.start_time);
      const et = toSec(b.end_time);
      if (st > 0 && et > st) {
        windows.push({ st, et, lessonNumber: b.lesson_number, stStr: b.start_time, etStr: b.end_time });
      }
    }

    if (windows.length === 0) {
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
  // Also compute nextColumnHeaders (all visible classes have this as their next upcoming lesson) & columnTimes
  const minuteBucket = Math.floor(clock.secondsOfDay / 60);
  const { activeColumnHeaders, nextColumnHeaders, columnTimes } = useMemo(() => {
    const activeMap: Record<number, boolean> = {};
    const nextMap: Record<number, boolean> = {};
    const timesMap: Record<number, string> = {};
    const nowSec = minuteBucket * 60;

    for (const lessonNum of SIX_LESSONS) {
      const regBell = (data?.bellSchedules || []).find(
        b => b.lesson_number === lessonNum && (b.shift === undefined || b.shift === liveActiveShift)
      );
      if (regBell?.start_time && regBell?.end_time) {
        timesMap[lessonNum] = `${regBell.start_time}–${regBell.end_time}`;
        continue;
      }
      const freq = new Map<string, number>();
      for (const cls of visibleClasses) {
        const entry = entryMap.get(`${cls.id}_${lessonNum}`);
        const period = periodMap.get(`${cls.id}_${lessonNum}`);
        const st = entry?.start_time || period?.start_time || '';
        const et = entry?.end_time || period?.end_time || '';
        if (st && et) {
          const key = `${st}–${et}`;
          freq.set(key, (freq.get(key) || 0) + 1);
        }
      }
      let bestKey = '';
      let bestCount = -1;
      for (const [k, cnt] of freq.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          bestKey = k;
        }
      }
      timesMap[lessonNum] = bestKey;
    }

    if (!liveDayStatus.showActiveHighlights || visibleClasses.length === 0) {
      return { activeColumnHeaders: activeMap, nextColumnHeaders: nextMap, columnTimes: timesMap };
    }

    for (const lessonNum of SIX_LESSONS) {
      const allAttending = visibleClasses.every(cls => {
        const entry = entryMap.get(`${cls.id}_${lessonNum}`);
        if (!entry || !entry.subject_name || entry.status === 'cancelled') return false;
        const period = periodMap.get(`${cls.id}_${lessonNum}`);
        const st = toSec(entry.start_time || period?.start_time || '');
        const et = toSec(entry.end_time || period?.end_time || '');
        return st >= 0 && et > st && nowSec >= st && nowSec < et;
      });
      activeMap[lessonNum] = allAttending;

      if (!allAttending && liveDayStatus.nextLesson === lessonNum) {
        const anyUpcoming = visibleClasses.some(cls => {
          const entry = entryMap.get(`${cls.id}_${lessonNum}`);
          if (!entry || !entry.subject_name || entry.status === 'cancelled') return false;
          const period = periodMap.get(`${cls.id}_${lessonNum}`);
          const st = toSec(entry.start_time || period?.start_time || '');
          return st > nowSec;
        });
        nextMap[lessonNum] = anyUpcoming;
      }
    }
    return { activeColumnHeaders: activeMap, nextColumnHeaders: nextMap, columnTimes: timesMap };
  }, [liveDayStatus.showActiveHighlights, liveDayStatus.nextLesson, visibleClasses, minuteBucket, entryMap, periodMap, data?.bellSchedules]);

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
      for (const b of data?.bellSchedules || []) {
        if (b.shift !== undefined && b.shift !== liveActiveShift) continue;
        const et = toSec(b.end_time);
        if (et > 0 && et <= nowSec && et > prevEnd) prevEnd = et;
      }
      if (prevEnd < 0) {
        for (const e of data?.entries || []) {
          const et = toSec(e.end_time);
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
  const isPortrait = viewportHeight > viewportWidth;
  const rowCount = visibleClasses.length;
  const { computedSubjPx, computedTeacherPx, computedMetaPx, computedClassPx } = useMemo(() => {
    const fontMult = fontSize === 'lg' ? 1.12 : fontSize === 'sm' ? 0.88 : 1;
    if (viewportWidth < 768) {
      const sPx = Math.round(15 * fontMult);
      return {
        computedSubjPx: sPx,
        computedTeacherPx: Math.round(sPx * 0.84),
        computedMetaPx: Math.round(sPx * 0.78),
        computedClassPx: Math.round(sPx * 1.2)
      };
    }
    const safeRows = Math.max(1, rowCount);
    const rowH = Math.max(44, (bodyHeight - (safeRows - 1) * 8) / safeRows);
    const heightRatio = showTeacher ? 0.25 : 0.36;
    const maxByHeight = rowH * heightRatio;
    const maxByWidth = isPortrait ? viewportWidth * 0.017 : viewportWidth * 0.0138;
    const sPx = Math.round(Math.max(11, Math.min(34, Math.min(maxByHeight, maxByWidth) * fontMult)));
    return {
      computedSubjPx: sPx,
      computedTeacherPx: Math.round(Math.max(10, Math.min(23, sPx * 0.78))),
      computedMetaPx: Math.round(Math.max(9, Math.min(18, sPx * 0.66))),
      computedClassPx: Math.round(Math.max(13, Math.min(36, sPx * 1.18)))
    };
  }, [viewportWidth, isPortrait, bodyHeight, rowCount, showTeacher, fontSize]);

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
        isMobile ? 'min-h-screen w-full overflow-y-auto overflow-x-hidden' : 'h-[100dvh] w-screen overflow-hidden'
      } ${
        controlsHidden && !isMobile ? 'cursor-none' : ''
      } flex flex-col p-2 md:p-2.5 xl:p-3 gap-2 md:gap-2.5 bg-[var(--tv-bg)] text-[var(--tv-text-primary)] select-none tv-transition ${
        resolvedTheme === 'dark' ? 'tv-theme-dark' : 'tv-theme-light'
      }`}
    >
      {/* Top Smart School Header (compact ~12-16% height, school name never truncated) */}
      <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between px-3 md:px-4 xl:px-5 py-1.5 rounded-[14px] bg-[var(--tv-panel-bg)] border border-[var(--tv-panel-border)] [box-shadow:var(--tv-panel-shadow)] shrink-0 gap-1.5 lg:gap-3 tv-transition">
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <div
              className="w-8 h-8 xl:w-10 xl:h-10 rounded-[12px] bg-[#2563EB] flex items-center justify-center text-white shadow-sm"
              title="Мектеп логотиби"
            >
              <GraduationCap className="w-4 h-4 xl:w-5 xl:h-5" />
            </div>
            <div className="w-8 h-8 xl:w-10 xl:h-10 rounded-[12px] bg-[#3B82F6]/15 border border-[#3B82F6]/30 flex items-center justify-center font-extrabold text-xs xl:text-base text-[#3B82F6]">
              #{monitorNumber}
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <h1
              className="font-extrabold tracking-tight text-[var(--tv-text-primary)] whitespace-normal break-words leading-[1.12]"
              style={{ fontSize: 'clamp(13px, 1.3vw, 26px)' }}
            >
              {data?.schoolName || 'Гафур Гулям атындагы жалпы орто билим берүү мектеби'}
            </h1>
            <div className="flex items-center gap-1.5 text-[11px] xl:text-xs text-[var(--tv-text-secondary)] mt-0.5 flex-wrap">
              <span className="font-semibold text-[var(--tv-text-primary)]">
                {data?.monitor?.location || data?.monitor?.name || `Монитор №${monitorNumber}`}
              </span>
              <span>•</span>
              <span className="px-2 py-0.5 rounded-md bg-[var(--tv-pill-bg)] border border-[var(--tv-pill-border)] text-[var(--tv-text-primary)] font-bold">
                {liveDayStatus.shiftLabel}
              </span>
              <span>•</span>
              <span className="font-bold text-[var(--tv-text-primary)]">
                {getDayName(lang, data?.dayOfWeek || clock.dayOfWeek || 1)}
              </span>

              {currentPage && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--tv-cell-next-bg)] border border-[var(--tv-cell-next-border)] text-[var(--tv-text-primary)] font-extrabold">
                    <Layers className="w-3 h-3 text-[#3B82F6] shrink-0" />
                    {currentPage.groupLabel}
                  </span>
                </>
              )}

              {liveDayStatus.phase === 'in_lesson' && liveDayStatus.currentLesson && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-extrabold bg-[var(--tv-cell-active-bg)] border-[var(--tv-cell-active-border)] text-[var(--tv-active-text)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                    {isLessonJustStarted ? 'Сабак башталды' : `${liveDayStatus.currentLesson}-сабак`}
                  </span>
                </>
              )}

              {liveDayStatus.phase !== 'in_lesson' && (
                <>
                  <span>•</span>
                  <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-extrabold ${statusBadgeCls}`}>
                    {liveDayStatus.phase === 'break' && <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />}
                    {liveDayStatus.phase === 'break'
                      ? isPreLessonOneMinute
                        ? 'ТАНАФФУС • Сабакка кириңиздер'
                        : isBreakJustStarted
                        ? 'ТАНАФФУС • Танапис башталды'
                        : 'ТАНАФФУС'
                      : liveDayStatus.label}
                  </span>
                </>
              )}

              {(Boolean(data?.shiftStatus?.isHoliday) || Boolean(data?.dayOfWeek && clock.dayOfWeek !== data.dayOfWeek)) && (
                <button
                  type="button"
                  onClick={() => setForceLiveHighlight(v => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer ${
                    forceLiveHighlight
                      ? 'bg-[var(--tv-cell-active-bg)] border-[var(--tv-cell-active-border)] text-[var(--tv-active-text)]'
                      : 'bg-[var(--tv-pill-bg)] border-[var(--tv-pill-border)] text-[var(--tv-text-secondary)]'
                  }`}
                >
                  {forceLiveHighlight ? 'Дем алыш режими' : 'Сабакты түс менен көрүү'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Countdown Timer (Circular SVG during break) + Progress Bar + Clock + Kiosk Controls */}
        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 md:gap-3 xl:gap-4 shrink-0">
          {liveDayStatus.showCountdown && liveDayStatus.nextSeconds !== null && (
            <div
              className={`px-3 py-1.5 rounded-[14px] border min-w-[190px] xl:min-w-[240px] tv-transition ${
                liveDayStatus.phase === 'in_lesson'
                  ? 'bg-[var(--tv-cell-active-bg)] border-[var(--tv-cell-active-border)]'
                  : liveDayStatus.phase === 'break'
                  ? 'bg-[var(--tv-break-bg)] border-[var(--tv-break-border)]'
                  : 'bg-[var(--tv-pill-bg)] border-[var(--tv-pill-border)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  {liveDayStatus.phase === 'break' ? (
                    <svg className="w-7 h-7 shrink-0 -rotate-90" viewBox="0 0 36 36">
                      <circle cx="18" cy="18" r="14" fill="none" stroke="var(--tv-progress-track)" strokeWidth="4" />
                      <circle
                        cx="18"
                        cy="18"
                        r="14"
                        fill="none"
                        stroke="#F59E0B"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeDasharray={88}
                        strokeDashoffset={88 - (88 * Math.max(0, Math.min(100, progressPct))) / 100}
                        className="transition-all duration-700"
                      />
                    </svg>
                  ) : (
                    <Clock
                      className={`w-4 h-4 shrink-0 ${
                        liveDayStatus.phase === 'in_lesson' ? 'text-[#22C55E]' : 'text-[#3B82F6]'
                      }`}
                    />
                  )}
                  <span className="text-[11px] xl:text-xs font-bold text-[var(--tv-text-primary)] leading-tight">
                    {liveDayStatus.phase === 'break'
                      ? isPreLessonOneMinute
                        ? 'Сабакка кириңиздер'
                        : isBreakJustStarted
                        ? 'Танапис башталды'
                        : `ТАНАФФУС • ${liveDayStatus.nextLessonStart || ''}`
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
                  style={{ fontSize: 'clamp(18px, 1.7vw, 34px)' }}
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
              style={{ fontSize: 'clamp(22px, 2.35vw, 52px)' }}
            >
              {clock.timeStr}
            </div>
            <div className="text-[11px] xl:text-sm text-[var(--tv-text-secondary)] font-mono mt-1">{clock.dateStr}</div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <div className="flex items-center gap-1.5">
              {/* Theme Mode Switcher: auto-hides after 5s inactivity on TV */}
              <div
                className={`inline-flex items-center rounded-lg bg-[var(--tv-pill-bg)] border border-[var(--tv-pill-border)] p-0.5 transition-opacity duration-300 ${
                  controlsHidden && !isMobile ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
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

              {(() => {
                const isLive = connected && browserOnline && !manualOfflineMode;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      window.dispatchEvent(new CustomEvent('edusphere:unlock_audio'));
                      setAudioUnlocked(true);
                      if (!manualOfflineMode) {
                        if (data) void setCachedDisplayPayload(monitorNumber, data);
                        setManualOfflineMode(true);
                      } else {
                        setManualOfflineMode(false);
                      }
                    }}
                    title={
                      isLive
                        ? 'Wi-Fiсиз режимге өтүү (бардык сабактарды жана коңгуроолорду оффлайн иштетүү)'
                        : 'Түз байланышты кайра текшерүү'
                    }
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] xl:text-xs font-bold border cursor-pointer tv-transition ${
                      isLive
                        ? 'bg-[var(--tv-cell-active-bg)] border-[var(--tv-cell-active-border)] text-[var(--tv-active-text)] hover:opacity-90'
                        : 'bg-[var(--tv-break-bg)] border-[var(--tv-break-border)] text-[var(--tv-break-text)]'
                    }`}
                  >
                    {isLive ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                    <span>
                      {isLive
                        ? t(lang, 'liveMode')
                        : manualOfflineMode
                        ? 'Wi-Fiсиз режим (Автоном)'
                        : 'Wi-Fiсиз режим (Кэш)'}
                    </span>
                  </button>
                );
              })()}

              <button
                type="button"
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('edusphere:unlock_audio'));
                  setAudioUnlocked(true);
                  if (data) void setCachedDisplayPayload(monitorNumber, data);
                }}
                title="Оффлайн коңгуроо үнүн жана аудио файлдарды даярдоо"
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] xl:text-xs font-bold border cursor-pointer tv-transition ${
                  audioUnlocked && offlineAudioReady
                    ? 'bg-[var(--tv-pill-bg)] border-[var(--tv-cell-active-border)] text-[var(--tv-active-text)]'
                    : audioUnlocked
                    ? 'bg-[var(--tv-pill-bg)] border-[var(--tv-pill-border)] text-[var(--tv-text-primary)]'
                    : 'bg-indigo-600/90 border-indigo-500 text-white hover:bg-indigo-500'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span>
                  {audioUnlocked
                    ? offlineAudioReady
                      ? 'Оффлайн коңгуроо даяр'
                      : 'Коңгуроо жанды'
                    : 'Үндү иштетүү'}
                </span>
              </button>
            </div>

            <button
              onClick={toggleFullscreen}
              title={t(lang, 'fullscreen')}
              className={`px-2.5 py-1 rounded-lg bg-[var(--tv-pill-bg)] border border-[var(--tv-pill-border)] text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)] text-[11px] flex items-center gap-1 cursor-pointer transition-opacity duration-300 ${
                controlsHidden && !isMobile ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span className="hidden xl:inline">{isFullscreen ? 'Чыгуу' : 'Толук экран'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className={`flex-1 min-h-0 grid grid-cols-1 ${isMobile ? '' : 'overflow-hidden'}`}>
        <div
          className={`min-w-0 min-h-0 rounded-[16px] border border-[var(--tv-panel-border)] bg-[var(--tv-panel-bg)] [box-shadow:var(--tv-panel-shadow)] p-2 md:p-2.5 xl:p-3 flex flex-col gap-2 tv-transition ${
            isMobile ? '' : 'overflow-hidden'
          }`}
        >
          {/* High-priority urgent announcement banner if present */}
          {(data?.announcements || []).some(a => a.priority === 'high') && (
            <div className="px-3.5 py-2 rounded-[12px] bg-[var(--tv-cell-cancel-bg)] border border-[var(--tv-cell-cancel-border)] text-rose-600 dark:text-rose-200 flex items-center gap-2 shrink-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="font-bold text-xs xl:text-sm truncate">
                {(data?.announcements || [])
                  .filter(a => a.priority === 'high')
                  .map(a => `${a.title}: ${a.message}`)
                  .join('  •  ')}
              </span>
            </div>
          )}

          {/* Table Header (Tablet, Laptop, HD/FHD/4K Smart TV): Класс | 1-сабак (08:00–08:45) .. 6-сабак */}
          {!isMobile && (
            <div className="grid gap-2 shrink-0" style={tvGridColsStyle}>
              <div
                className="rounded-[12px] px-2 py-1.5 text-center font-extrabold text-[var(--tv-text-primary)] bg-[var(--tv-pill-bg)] flex items-center justify-center tv-transition"
                style={{ fontSize: 'clamp(12px, 1vw, 20px)' }}
              >
                {t(lang, 'classCol')}
              </div>
              {SIX_LESSONS.map(lessonNum => {
                const colAllActive = Boolean(activeColumnHeaders[lessonNum]);
                const colNext = !colAllActive && Boolean(nextColumnHeaders[lessonNum]);
                const colTime = columnTimes[lessonNum];
                return (
                  <div
                    key={lessonNum}
                    className={`rounded-[12px] px-2 py-1.5 text-center tv-transition ${
                      colAllActive
                        ? 'bg-[var(--tv-cell-active-bg)] ring-2 ring-inset ring-[var(--tv-cell-active-border)]'
                        : colNext
                        ? 'bg-[var(--tv-cell-next-bg)] ring-1 ring-inset ring-[var(--tv-cell-next-border)]'
                        : 'bg-[var(--tv-pill-bg)]'
                    }`}
                  >
                    <div
                      className={`font-extrabold flex items-center justify-center gap-1.5 leading-tight flex-wrap ${
                        colAllActive ? 'text-[var(--tv-active-text)]' : 'text-[var(--tv-text-primary)]'
                      }`}
                      style={{ fontSize: 'clamp(12px, 1vw, 20px)' }}
                    >
                      <span>
                        {lessonNum}-{t(lang, 'lesson')}
                      </span>
                      {colAllActive && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--tv-active-badge-bg)] text-[var(--tv-active-badge-text)] text-[10px] font-extrabold leading-none">
                          <span className="w-1.5 h-1.5 rounded-full bg-current" />
                          Азыр
                        </span>
                      )}
                      {colNext && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[var(--tv-next-badge-bg)] text-[var(--tv-next-badge-text)] text-[10px] font-bold leading-none">
                          Кийинки
                        </span>
                      )}
                    </div>
                    {showTime && colTime && (
                      <div
                        className={`font-mono font-semibold leading-tight mt-0.5 ${
                          colAllActive ? 'text-[var(--tv-active-meta)]' : 'text-[var(--tv-text-secondary)]'
                        }`}
                        style={{ fontSize: 'clamp(10px, 0.78vw, 15px)' }}
                      >
                        {colTime}
                      </div>
                    )}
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
                      const reg = regMap.get(l);
                      const per = periodMap.get(`${cls.id}_${l}`);
                      const st = toSec(reg?.start_time || ent.start_time || per?.start_time || '');
                      const et = toSec(reg?.end_time || ent.end_time || per?.end_time || '');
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
                          : 'grid gap-2 min-h-0'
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
                        const reg = regMap.get(lessonNum);
                        const period = periodMap.get(`${cls.id}_${lessonNum}`);
                        // Authoritative lesson time from approved Lesson Regulation (never mixed with stale PDF times)
                        const startTime = reg?.start_time || entry?.start_time || period?.start_time || '';
                        const endTime = reg?.end_time || entry?.end_time || period?.end_time || '';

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
                          }
                        }

                        const groups = entry?.groups || [];
                        const hasGroups = groups.length > 1;
                        const fullSubject = entry?.subject_name || '';

                        const subjectColorClass =
                          entry?.status === 'cancelled'
                            ? 'line-through text-rose-500'
                            : isActive
                            ? 'text-[var(--tv-active-text)]'
                            : entry?.status === 'substitution'
                            ? 'text-amber-600'
                            : isCompleted
                            ? 'text-[var(--tv-text-secondary)]'
                            : 'text-[var(--tv-text-primary)]';

                        const teacherColorClass = isActive
                          ? 'text-[var(--tv-active-meta)] font-semibold'
                          : isCompleted
                          ? 'text-[var(--tv-text-secondary)]/85'
                          : 'text-[var(--tv-text-secondary)] font-medium';

                        let teacherText = '';
                        if (entry && fullSubject) {
                          if (hasGroups) {
                            teacherText = showTeacher
                              ? groups
                                  .map(g => `${g.group_number ? `${g.group_number}-топ: ` : ''}${g.teacher_short || ''}`)
                                  .filter(Boolean)
                                  .join(' • ')
                              : groups
                                  .map(g => (g.group_number ? `${g.group_number}-топ` : ''))
                                  .filter(Boolean)
                                  .join(' / ');
                          } else if (showTeacher) {
                            teacherText =
                              entry.status === 'cancelled'
                                ? t(lang, 'cancelled')
                                : entry.status === 'substitution'
                                ? `↻ ${entry.sub_teacher_short || entry.teacher_short || ''}`
                                : entry.teacher_short || '';
                          }
                        }

                        return (
                          <AutoFitLessonCell
                            key={lessonNum}
                            cellClass={cellClass}
                            subject={fullSubject}
                            subjectColorClass={subjectColorClass}
                            teacherText={teacherText}
                            teacherColorClass={teacherColorClass}
                            mobileHeader={
                              isMobile
                                ? `${lessonNum}-${t(lang, 'lesson')}${startTime ? ` • ${startTime}${endTime ? `–${endTime}` : ''}` : ''}`
                                : undefined
                            }
                            baseSubjPx={computedSubjPx}
                            baseTeacherPx={computedTeacherPx}
                            layoutKey={`${Math.round(viewportWidth)}x${Math.round(bodyHeight)}_${visibleClasses.length}`}
                            isEmpty={!entry || !fullSubject}
                            isMobile={isMobile}
                          />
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

      {/* Bottom Panel: All Pages + 8s Rotation Progress Bar + School Announcements */}
      <footer className="rounded-[14px] bg-[var(--tv-panel-bg)] border border-[var(--tv-panel-border)] [box-shadow:var(--tv-panel-shadow)] px-3 md:px-4 py-1.5 shrink-0 flex flex-col gap-1.5 tv-transition">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Page Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {totalPages > 1 && (
              <button
                type="button"
                onClick={() => selectPageManually(safePageIdx - 1)}
                title="Мурунку бет"
                className={`p-1 rounded-lg bg-[var(--tv-pill-bg)] border border-[var(--tv-pill-border)] text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)] cursor-pointer transition-opacity duration-300 ${
                  controlsHidden && !isMobile ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            )}
            {gradePages.map((gp, idx) => (
              <button
                key={gp.groupKey}
                type="button"
                onClick={() => selectPageManually(idx)}
                className={`px-2.5 py-0.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  idx === safePageIdx
                    ? 'bg-[#3B82F6] text-white shadow-sm'
                    : 'bg-[var(--tv-pill-bg)] text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)]'
                }`}
              >
                {gp.grades.join('–')}
                {gp.totalSubPages > 1 ? ` (${gp.subPage}/${gp.totalSubPages})` : '-кл'}
              </button>
            ))}
            {totalPages > 1 && (
              <button
                type="button"
                onClick={() => selectPageManually(safePageIdx + 1)}
                title="Кийинки бет"
                className={`p-1 rounded-lg bg-[var(--tv-pill-bg)] border border-[var(--tv-pill-border)] text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)] cursor-pointer transition-opacity duration-300 ${
                  controlsHidden && !isMobile ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
            <span className="text-xs font-mono tabular-nums font-bold text-[var(--tv-text-secondary)] ml-1">
              {safePageIdx + 1} / {totalPages}
            </span>
          </div>

          {/* School Announcements Info Strip */}
          <div className="flex items-center gap-2 text-xs xl:text-sm text-[var(--tv-text-secondary)] min-w-0 truncate">
            <Megaphone className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
            <span className="truncate font-medium">
              {(data?.announcements || []).length > 0
                ? (data?.announcements || []).map(a => `${a.title}: ${a.message}`).join('  •  ')
                : data?.shiftStatus?.holidayTitle
                ? `🎉 ${data.shiftStatus.holidayTitle}`
                : 'Гафур Гулям атындагы жалпы орто билим берүү мектеби • Акылдуу жадыбал'}
            </span>
          </div>
        </div>

        {/* 8-Second Page Rotation Progress Bar */}
        {totalPages > 1 && (
          <div className="w-full h-1 rounded-full bg-[var(--tv-progress-track)] overflow-hidden">
            <div
              key={`${safePageIdx}_${manualSelectEpoch}_${intervalSec}`}
              className="h-full w-full rounded-full bg-[#3B82F6] animate-page-progress"
              style={{ animationDuration: `${intervalSec}s` }}
            />
          </div>
        )}
      </footer>

    </div>
  );
};
