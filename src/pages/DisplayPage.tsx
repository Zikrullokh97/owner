import React, { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Maximize2, Minimize2, Wifi, WifiOff, Clock, Megaphone } from 'lucide-react';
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
  nextSeconds: number | null;
  nextLabel: string;
}

interface DisplayPayload {
  schoolName: string;
  defaultLanguage: Lang;
  shiftSwitchTime?: string;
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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [attendanceTick, setAttendanceTick] = useState(0);

  const tableBodyRef = useRef<HTMLDivElement | null>(null);
  const [bodyHeight, setBodyHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(400, window.innerHeight - 130) : 640
  );
  const [viewportHeight, setViewportHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 768
  );

  const fetchDisplayData = async () => {
    try {
      const res = await fetch(`/api/public/display/${monitorNumber}`);
      if (!res.ok) return;
      const json = (await res.json()) as DisplayPayload;
      setData(json);
      setClockOffsetMs(json.serverEpochMs - Date.now());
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

  // Real-time 1-second Asia/Bishkek clock
  useEffect(() => {
    const timer = setInterval(() => {
      setClock(getBishkekClientClock(clockOffsetMs));
    }, 1000);
    return () => clearInterval(timer);
  }, [clockOffsetMs]);

  // Track exact available rows container height so the bottom row is NEVER cut off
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

  // Instant automatic shift switching at 13:00:00 (configurable) without browser refresh
  const liveActiveShift = useMemo(() => {
    if (shiftMode === '1' || shiftMode === '2' || shiftMode === '3') {
      return Number(shiftMode);
    }
    const cutoff = switchSec >= 0 ? switchSec : 13 * 3600;
    return clock.secondsOfDay < cutoff ? 1 : 2;
  }, [shiftMode, switchSec, clock.secondsOfDay]);

  // Reset pagination to first page and refresh payload seamlessly when shift changes
  const prevShiftRef = useRef<number>(liveActiveShift);
  useEffect(() => {
    if (prevShiftRef.current !== liveActiveShift) {
      prevShiftRef.current = liveActiveShift;
      setPageIdx(0);
      fetchDisplayData();
    }
  }, [liveActiveShift]);

  // Strictly filter classes by active shift (NEVER mix Shift 1 and Shift 2 when shiftMode !== 'all')
  const activeShiftClasses = useMemo(() => {
    const pool = data?.allMonitorClasses ?? data?.classes ?? [];
    if (shiftMode === 'all') return pool;
    return pool.filter(c => c.shift === liveActiveShift);
  }, [data?.allMonitorClasses, data?.classes, shiftMode, liveActiveShift]);

  const showTeacher = data?.monitor?.show_teacher !== 0;
  const showTime = data?.monitor?.show_time !== 0;
  const fontSize = data?.monitor?.font_size || 'md';

  // Fit as many readable rows as possible on one page without ever cutting off the bottom row
  const effectivePerPage = useMemo(() => {
    const isFullHd = viewportHeight >= 900;
    const baseMinRow =
      showTeacher || showTime
        ? isFullHd
          ? 56
          : 48
        : isFullHd
        ? 46
        : 40;
    const fontDelta = fontSize === 'lg' ? 8 : fontSize === 'sm' ? -5 : 0;
    const minRowHeight = Math.max(36, baseMinRow + fontDelta);
    const maxFitting = Math.max(4, Math.floor(bodyHeight / minRowHeight));
    const configured = Math.max(4, Math.min(20, data?.monitor?.classes_per_page || 15));
    return Math.min(configured, maxFitting);
  }, [bodyHeight, viewportHeight, showTeacher, showTime, fontSize, data?.monitor?.classes_per_page]);

  const totalPages = Math.max(1, Math.ceil(activeShiftClasses.length / effectivePerPage));
  const intervalSec = Math.max(5, data?.monitor?.page_interval_sec || 10);

  // If all classes fit on one page, pagination is disabled; otherwise rotate every 10s (configurable)
  useEffect(() => {
    setPageIdx(p => (p >= totalPages ? 0 : p));
    if (totalPages <= 1) return;
    const tmr = setInterval(() => {
      setPageIdx(prev => (prev + 1) % totalPages);
    }, intervalSec * 1000);
    return () => clearInterval(tmr);
  }, [totalPages, intervalSec]);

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

  // Real-time school day status computed every second from actual class lesson times (lessons 1..6)
  const liveDayStatus = useMemo<SchoolDayStatus>(() => {
    const shiftLabel = `${liveActiveShift}-смена`;
    const isHoliday = Boolean(data?.shiftStatus?.isHoliday);
    const isWeekend = Boolean(data?.shiftStatus?.isWeekend);
    if (isHoliday) {
      return {
        phase: isWeekend ? 'weekend' : 'holiday',
        label: data?.shiftStatus?.holidayTitle || t(lang, 'holiday'),
        shiftLabel,
        showActiveHighlights: false,
        showCountdown: false,
        nextSeconds: null,
        nextLabel: ''
      };
    }

    const nowSec = clock.secondsOfDay;
    const regularClasses = activeShiftClasses.filter(c => c.is_individual !== 1);
    const statusClasses = regularClasses.length > 0 ? regularClasses : activeShiftClasses;
    const activeIds = new Set(statusClasses.map(c => c.id));
    const windows: Array<{ st: number; et: number; lessonNumber: number }> = [];
    const seen = new Set<string>();

    for (const e of data?.entries || []) {
      if (e.lesson_number < 1 || e.lesson_number > 6 || e.status === 'cancelled') continue;
      if (activeIds.size > 0 && !activeIds.has(e.class_id)) continue;
      const st = toSec(e.start_time);
      const et = toSec(e.end_time);
      if (st > 0 && et > st) {
        windows.push({ st, et, lessonNumber: e.lesson_number });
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
        windows.push({ st, et, lessonNumber: p.lesson_number });
      }
    }

    if (windows.length === 0) {
      for (const b of data?.bellSchedules || []) {
        if (b.lesson_number < 1 || b.lesson_number > 6) continue;
        const st = toSec(b.start_time);
        const et = toSec(b.end_time);
        if (st > 0 && et > st) windows.push({ st, et, lessonNumber: b.lesson_number });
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
          nextSeconds: null,
          nextLabel: ''
        }
      );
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

    // Shift 1 earliest start across monitor so Shift 2 knows the school day already began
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

    // 1. Before lessons
    if (nowSec < shift1Start) {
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

    // 2. After final lesson of the day
    const isEndOfDay =
      nowSec >= lastEnd && (liveActiveShift >= 2 || shiftMode === '1' || shiftMode === '2' || shiftMode === '3');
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

    // 3. Active lesson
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

    // 4. Break
    return {
      phase: 'break',
      label: 'Тыныгуу',
      shiftLabel,
      showActiveHighlights: true,
      showCountdown: nextStartSoonest < Infinity,
      nextSeconds: nextStartSoonest < Infinity ? Math.max(0, nextStartSoonest - nowSec) : null,
      nextLabel: nextStartLessonNum !== null ? `${nextStartLessonNum}-сабак башталышы` : ''
    };
  }, [data, activeShiftClasses, clock.secondsOfDay, liveActiveShift, shiftMode, lang]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const visibleClasses = activeShiftClasses.slice(pageIdx * effectivePerPage, (pageIdx + 1) * effectivePerPage);
  const priorityAnnouncements = (data?.announcements || []).filter(a => a.priority === 'high');
  const normalAnnouncements = (data?.announcements || []).filter(a => a.priority !== 'high');

  // Adaptive typography for HD (1366x768) and Full HD (1920x1080) without ever truncating subject names
  const denseRows = visibleClasses.length >= 13;
  const subjSizeCls =
    fontSize === 'lg'
      ? denseRows
        ? 'text-[13px] xl:text-[15px]'
        : 'text-[14px] xl:text-[17px]'
      : fontSize === 'sm'
      ? 'text-[11px] xl:text-[13px]'
      : denseRows
      ? 'text-[12px] xl:text-[14px]'
      : 'text-[13px] xl:text-[15px]';

  const subInfoCls =
    fontSize === 'lg'
      ? 'text-[11px] xl:text-[12px]'
      : denseRows
      ? 'text-[10px] xl:text-[11px]'
      : 'text-[10px] xl:text-[12px]';

  const statusBadgeCls =
    liveDayStatus.phase === 'in_lesson'
      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
      : liveDayStatus.phase === 'break'
      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
      : liveDayStatus.phase === 'holiday' || liveDayStatus.phase === 'weekend'
      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
      : 'bg-slate-700/60 border-slate-500/50 text-slate-200';

  return (
    <div className="h-screen w-screen flex flex-col bg-[#060D1F] text-slate-100 select-none overflow-hidden">
      {/* Compact Full-Screen Smart TV Header */}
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
              <span className="font-medium text-indigo-300 truncate max-w-[220px] xl:max-w-[320px]">
                {data?.monitor?.name || `Монитор ${monitorNumber}`}
              </span>
              <span>•</span>
              <span className="px-2 py-0.5 rounded bg-indigo-500/25 text-indigo-100 font-bold">
                {liveDayStatus.shiftLabel}
              </span>
              {liveDayStatus.label !== liveDayStatus.shiftLabel && (
                <span className={`px-2 py-0.5 rounded border font-bold ${statusBadgeCls}`}>
                  {liveDayStatus.label}
                </span>
              )}
              <span>•</span>
              <span className="font-semibold text-slate-200">
                {getDayName(lang, data?.dayOfWeek || clock.dayOfWeek || 1)}
              </span>
              {totalPages > 1 && (
                <>
                  <span>•</span>
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-100 font-mono font-bold">
                    {pageIdx + 1} / {totalPages}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Optional Countdown + Bishkek Clock + Connection */}
        <div className="flex items-center gap-3 xl:gap-4 shrink-0">
          {liveDayStatus.showCountdown && liveDayStatus.nextSeconds !== null && (
            <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-slate-900/90 border border-slate-700/80">
              <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="text-right">
                <div className="text-[10px] tracking-wide text-slate-400 leading-none">
                  {liveDayStatus.nextLabel}
                </div>
                <div className="text-base xl:text-xl font-mono font-bold text-emerald-400 leading-tight">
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
            {SIX_LESSONS.map(lessonNum => (
              <div
                key={lessonNum}
                className="px-1.5 py-1.5 xl:py-2 text-center border-r last:border-r-0 border-slate-800"
              >
                <div className="text-xs xl:text-sm font-bold text-white">
                  {lessonNum}-{t(lang, 'lesson')}
                </div>
              </div>
            ))}
          </div>

          {/* Class Rows — Measured container ensures bottom row is never cut off */}
          <div ref={tableBodyRef} className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {visibleClasses.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
                Бул смена үчүн бекитилген жадыбал маалыматтары жок
              </div>
            ) : (
              <div
                className="flex-1 min-h-0 grid divide-y divide-slate-800/80"
                style={{ gridTemplateRows: `repeat(${visibleClasses.length}, minmax(0, 1fr))` }}
              >
                {visibleClasses.map(cls => (
                  <div
                    key={cls.id}
                    className="grid grid-cols-[84px_repeat(6,minmax(0,1fr))] xl:grid-cols-[106px_repeat(6,minmax(0,1fr))] min-h-0 overflow-hidden"
                  >
                    <div className="px-1.5 flex items-center justify-center text-center font-extrabold text-xs xl:text-base text-indigo-200 bg-[#0D1834] border-r border-slate-800 leading-tight break-words">
                      {cls.name}
                    </div>

                    {SIX_LESSONS.map(lessonNum => {
                      const entry = entryMap.get(`${cls.id}_${lessonNum}`);
                      const period = periodMap.get(`${cls.id}_${lessonNum}`);
                      const startTime = entry?.start_time || period?.start_time || '';
                      const endTime = entry?.end_time || period?.end_time || '';

                      // Determine lesson status individually per class from its actual start/end times
                      const stSec = toSec(startTime);
                      const etSec = toSec(endTime);
                      const nowSec = clock.secondsOfDay;
                      const hasTime = stSec >= 0 && etSec > stSec;

                      const allowHighlights = liveDayStatus.showActiveHighlights;
                      const isActive = allowHighlights && hasTime && nowSec >= stSec && nowSec < etSec;
                      const isCompleted = allowHighlights && hasTime && nowSec >= etSec;
                      const isUpcoming = allowHighlights && hasTime && nowSec < stSec;

                      let cellClass = 'bg-transparent';
                      if (entry && entry.subject_name) {
                        if (entry.status === 'cancelled') {
                          cellClass = 'bg-rose-500/20 border border-rose-500/50';
                        } else if (entry.status === 'substitution') {
                          cellClass = 'bg-amber-500/20 border border-amber-400/50';
                        } else if (isActive) {
                          cellClass = 'bg-emerald-500/25 border border-emerald-400/80 ring-1 ring-inset ring-emerald-400/40';
                        } else if (isCompleted) {
                          cellClass = 'bg-slate-800/45 opacity-70';
                        } else if (isUpcoming) {
                          cellClass = 'bg-blue-500/10 border border-blue-500/20';
                        }
                      }

                      const groups = entry?.groups || [];
                      const hasGroups = groups.length > 1;
                      const fullSubject = entry?.subject_name || '';

                      return (
                        <div
                          key={lessonNum}
                          className={`px-2 py-0.5 border-r last:border-r-0 border-slate-800/70 flex flex-col justify-center min-w-0 min-h-0 overflow-hidden ${cellClass}`}
                        >
                          {entry && fullSubject ? (
                            <>
                              <div className="flex items-start justify-between gap-1.5 min-w-0">
                                <span
                                  className={`font-bold whitespace-normal break-words leading-[1.15] ${subjSizeCls} ${
                                    entry.status === 'cancelled'
                                      ? 'line-through text-rose-200'
                                      : entry.status === 'substitution'
                                      ? 'text-amber-200'
                                      : isActive
                                      ? 'text-emerald-100'
                                      : 'text-white'
                                  }`}
                                >
                                  {fullSubject}
                                </span>
                                {showTime && startTime && (
                                  <span className="text-[9px] xl:text-[10px] font-mono text-slate-300/80 shrink-0 leading-tight pt-0.5">
                                    {startTime}
                                    {endTime ? `–${endTime}` : ''}
                                  </span>
                                )}
                              </div>

                              {hasGroups ? (
                                showTeacher ? (
                                  <div className={`text-slate-300 leading-tight whitespace-normal break-words ${subInfoCls}`}>
                                    {groups
                                      .map(g => `${g.group_number ? `${g.group_number}-топ: ` : ''}${g.teacher_short || ''}`)
                                      .filter(Boolean)
                                      .join(' • ')}
                                  </div>
                                ) : (
                                  <div className={`text-slate-300/80 leading-tight ${subInfoCls}`}>
                                    {groups
                                      .map(g => (g.group_number ? `${g.group_number}-топ` : ''))
                                      .filter(Boolean)
                                      .join(' / ')}
                                  </div>
                                )
                              ) : (
                                showTeacher && (
                                  <div className={`text-slate-300/90 leading-tight whitespace-normal break-words ${subInfoCls}`}>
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
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 20% Persistent Teacher QR Attendance Panel (stays visible across shift switches & pagination) */}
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
