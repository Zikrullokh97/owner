import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  AlertTriangle,
  ShieldCheck,
  User,
  Lock,
  CalendarDays,
  RefreshCw
} from 'lucide-react';
import { getBishkekClientClock } from '../api';

const TEACHER_TOKEN_KEY = 'edusphere_teacher_token';

interface AttendanceRecord {
  id: number;
  attendance_date: string;
  scheduled_start: string;
  scheduled_end: string;
  check_in_at: string | null;
  check_in_time: string | null;
  check_out_at: string | null;
  check_out_time: string | null;
  arrival_status: 'early' | 'on_time' | 'late' | 'excused' | 'absent' | 'pending';
  minutes_delta: number;
  note: string;
}

interface TeacherTodayLesson {
  id: number;
  shift: number;
  lesson_number: number;
  class_name: string;
  subject_name: string;
  start_time: string;
  end_time: string;
  room_name: string | null;
  group_number: number | null;
}

interface TeacherStatusPayload {
  serverNow: { dateStr: string; timeStr: string; hhmm: string };
  serverEpochMs: number;
  isOpen: boolean;
  availabilityStart: string;
  availabilityEnd: string;
  teacher: { id: number; full_name: string; short_name: string; phone: string } | null;
  todaySchedule: { work_start_time: string; work_end_time: string; grace_minutes: number } | null;
  todayLessons?: TeacherTodayLesson[];
  lessonsDayOfWeek?: number;
  lessonsIsPreviewDay?: boolean;
  todayRecord: AttendanceRecord | null;
  recentHistory: Array<{
    attendance_date: string;
    scheduled_start: string;
    scheduled_end: string;
    check_in_time: string | null;
    check_out_time: string | null;
    arrival_status: string;
    minutes_delta: number;
  }>;
  tokenState: 'missing' | 'valid' | 'expired' | 'invalid';
  remainingSeconds: number;
  displayName: string;
}

function toSec(hhmm: string): number {
  if (!hhmm || !hhmm.includes(':')) return -1;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 3600 + m * 60;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  early: { label: 'Эрте келди', cls: 'bg-sky-500/15 text-sky-300 border-sky-400/40' },
  on_time: { label: 'Өз убагында', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40' },
  late: { label: 'Кечикти', cls: 'bg-amber-500/15 text-amber-300 border-amber-400/40' },
  excused: { label: 'Себептүү жок', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/40' },
  pending: { label: 'Күтүлүүдө', cls: 'bg-slate-700/60 text-slate-300 border-slate-500/40' }
};

export const AttendPage: React.FC = () => {
  const qrToken = new URLSearchParams(window.location.search).get('t') || '';

  const [authToken, setAuthToken] = useState<string | null>(() => localStorage.getItem(TEACHER_TOKEN_KEY));
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [statusData, setStatusData] = useState<TeacherStatusPayload | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [clock, setClock] = useState(() => getBishkekClientClock(0));
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmCheckOut, setConfirmCheckOut] = useState(false);

  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadStatus = useCallback(async (tok: string) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/teacher/attendance/status?t=${encodeURIComponent(qrToken)}`, {
        headers: { Authorization: `Bearer ${tok}` },
        cache: 'no-store'
      });
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem(TEACHER_TOKEN_KEY);
        setAuthToken(null);
        setStatusData(null);
        return;
      }
      if (!res.ok) throw new Error('Сервер менен байланышууда ката кетти');
      const json = (await res.json()) as TeacherStatusPayload;
      setStatusData(json);
      setClockOffsetMs(json.serverEpochMs - Date.now());
    } catch {
      setErrorMsg('Серверге туташуу мүмкүн болгон жок. Интернет же локалдык тармакты текшериңиз.');
    } finally {
      setLoading(false);
    }
  }, [qrToken]);

  useEffect(() => {
    if (authToken) {
      loadStatus(authToken);
    }
  }, [authToken, loadStatus]);

  useEffect(() => {
    const tmr = setInterval(() => {
      setClock(getBishkekClientClock(clockOffsetMs));
    }, 1000);
    return () => clearInterval(tmr);
  }, [clockOffsetMs]);

  const handleTeacherLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      const res = await fetch('/api/auth/teacher-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password })
      });
      const json = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !json.token) {
        setLoginError(json.error || 'Кирүү мүмкүн болгон жок');
        return;
      }
      localStorage.setItem(TEACHER_TOKEN_KEY, json.token);
      if (new URLSearchParams(location.search).get('next') === 'documents') {
        location.replace('/documents?account=teacher');
        return;
      }
      setAuthToken(json.token);
      setPassword('');
    } catch {
      setLoginError('Сервер менен байланыш үзүлдү. Кайра аракет кылыңыз.');
    } finally {
      setLoggingIn(false);
    }
  };

  const submitAttendance = async (action: 'check_in' | 'check_out') => {
    if (!authToken) return;
    setSubmitting(true);
    setSuccessMsg('');
    setErrorMsg('');
    try {
      const endpoint = action === 'check_in' ? '/api/teacher/attendance/check-in' : '/api/teacher/attendance/check-out';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          token: qrToken,
          confirmed: action === 'check_out'
        })
      });
      const json = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || 'Каттоо ишке ашкан жок');
        setConfirmCheckOut(false);
        await loadStatus(authToken);
        return;
      }
      setSuccessMsg(json.message || 'Каттоо ийгиликтүү аяктады!');
      setConfirmCheckOut(false);
      await loadStatus(authToken);
    } catch {
      setErrorMsg('Сервер жооп берген жок. Жалган каттоо түзүлгөн жок — тармакты текшерип кайра аракет кылыңыз.');
    } finally {
      setSubmitting(false);
    }
  };

  const logout = () => {
    localStorage.removeItem(TEACHER_TOKEN_KEY);
    setAuthToken(null);
    setStatusData(null);
    setSuccessMsg('');
    setErrorMsg('');
  };

  // Teacher Login Screen
  if (!authToken) {
    return (
      <div className="min-h-screen bg-[#060D1F] text-white flex items-center justify-center p-4">
        <form
          onSubmit={handleTeacherLogin}
          className="w-full max-w-sm bg-[#0B1633] border border-slate-800 rounded-3xl p-6 space-y-5 shadow-2xl"
        >
          <div className="text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-600 flex items-center justify-center shadow-lg shadow-indigo-600/30">
              <ShieldCheck className="w-7 h-7 text-white" />
            </div>
            <h1 className="text-xl font-extrabold">Мугалимдерди каттоо</h1>
            <p className="text-xs text-slate-400">
              Гафур Гулям атындагы жалпы орто билим берүү мектеби
            </p>
          </div>

          {loginError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-slate-300">Телефон номери же логин</label>
              <div className="relative mt-1">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  value={identifier}
                  onChange={e => setIdentifier(e.target.value)}
                  placeholder="+996555... же логин"
                  autoComplete="username"
                  required
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300">Сырсөз</label>
              <div className="relative mt-1">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={loggingIn}
            className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
          >
            {loggingIn ? 'Текшерилүүдө...' : 'Кирүү'}
          </button>
        </form>
      </div>
    );
  }

  const rec = statusData?.todayRecord;
  const alreadyCheckedIn = Boolean(rec?.check_in_at);
  const alreadyCheckedOut = Boolean(rec?.check_out_at);
  const qrValid = statusData?.tokenState === 'valid' && statusData?.isOpen;

  return (
    <div className="min-h-screen bg-[#060D1F] text-slate-100 p-4 pb-10">
      <div className="max-w-md mx-auto space-y-4">
        {/* Top Card: Teacher Info + Server Clock */}
        <header className="rounded-2xl bg-[#0B1633] border border-slate-800 p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] text-indigo-300 font-semibold uppercase tracking-wide">Мугалим</div>
            <h1 className="text-base font-extrabold text-white truncate">
              {statusData?.teacher?.full_name || 'Жүктөлүүдө...'}
            </h1>
            <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
              <Clock className="w-3.5 h-3.5 text-emerald-400" />
              <span className="font-mono font-bold text-slate-200">{clock.timeStr}</span>
              <span>•</span>
              <span className="font-mono">{clock.dateStr}</span>
            </div>
          </div>
          <a className="text-sm font-semibold text-blue-200" href="/documents?account=teacher">Документтер</a>
          <button
            onClick={logout}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer shrink-0"
          >
            Чыгуу
          </button>
        </header>

        {/* Success Message */}
        {successMsg && (
          <div className="p-4 rounded-2xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-100 flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-300 shrink-0" />
            <div>
              <div className="font-extrabold text-sm">{successMsg}</div>
              {rec?.check_in_time && (
                <div className="text-xs text-emerald-200/90 mt-0.5">
                  Кирүү: {rec.check_in_time}
                  {rec.check_out_time ? ` • Чыгуу: ${rec.check_out_time}` : ''}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Error / Expired / Duplicate Message */}
        {errorMsg && (
          <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/45 text-rose-100 flex items-start gap-2.5 text-sm font-semibold">
            <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* QR Token Status Alerts */}
        {statusData && !statusData.isOpen && (
          <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-400/40 text-amber-100 text-sm font-semibold">
            Каттоо убактылуу жабык ({statusData.availabilityStart}–{statusData.availabilityEnd}).
          </div>
        )}

        {statusData?.tokenState === 'expired' && (
          <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/45 text-rose-100 text-sm font-semibold flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" />
            <span>QR коддун мөөнөтү бүттү (60 сек). Smart TV экранынан жаңы QR кодду сканерлеңиз.</span>
          </div>
        )}

        {statusData?.tokenState === 'invalid' && (
          <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/45 text-rose-100 text-sm font-semibold flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" />
            <span>Жараксыз QR код. Мектептин Smart TV экранынан расмий QR кодду сканерлеңиз.</span>
          </div>
        )}

        {statusData?.tokenState === 'missing' && (
          <div className="p-4 rounded-2xl bg-indigo-500/15 border border-indigo-400/35 text-indigo-100 text-xs font-medium">
            Кирүү же чыгуу каттоосу үчүн Smart TV экранындагы QR кодду телефонуңуздун камерасы менен сканерлеңиз.
          </div>
        )}

        {/* Action Panel: Explicit Check-IN and Check-OUT */}
        <section className="rounded-2xl bg-[#0B1633] border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              Бүгүнкү график:{' '}
              <strong className="text-slate-200 font-mono">
                {statusData?.todaySchedule
                  ? `${statusData.todaySchedule.work_start_time}–${statusData.todaySchedule.work_end_time}`
                  : 'Белгиленген эмес'}
              </strong>
            </span>
            <button
              onClick={() => authToken && loadStatus(authToken)}
              className="text-indigo-300 flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Жаңыртуу
            </button>
          </div>

          {statusData?.tokenState === 'valid' && (
            <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between">
              <span>QR жарактуу ({statusData.displayName})</span>
              <span className="font-mono font-bold">~{statusData.remainingSeconds} сек</span>
            </div>
          )}

          {alreadyCheckedIn && !alreadyCheckedOut && (
            <div className="p-3 rounded-xl bg-sky-500/15 border border-sky-400/35 text-sky-100 text-xs font-medium">
              Сиз бүгүн <strong>{rec?.check_in_time}</strong> убактысында кирүү (Check-IN) катары катталгансыз. Чыгуу үчүн төмөндөгү «Чыгуу (Check-OUT)» баскычын басып ырастаңыз.
            </div>
          )}

          {alreadyCheckedOut && (
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-100 text-xs font-medium">
              Бүгүнкү кирүү ({rec?.check_in_time}) жана чыгуу ({rec?.check_out_time}) толук катталды.
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 pt-1">
            <button
              type="button"
              disabled={submitting || !qrValid || alreadyCheckedIn}
              onClick={() => submitAttendance('check_in')}
              className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 cursor-pointer"
            >
              <LogIn className="w-5 h-5" />
              Кирүү (Check-IN)
            </button>

            {!confirmCheckOut ? (
              <button
                type="button"
                disabled={submitting || !qrValid || !alreadyCheckedIn || alreadyCheckedOut}
                onClick={() => setConfirmCheckOut(true)}
                className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-5 h-5" />
                Чыгуу (Check-OUT)
              </button>
            ) : (
              <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/50 space-y-2.5">
                <div className="text-xs font-bold text-amber-100 text-center">
                  Иш күнүңүздү аяктап, чыгуу (Check-OUT) катары каттоону ырастайсызбы?
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmCheckOut(false)}
                    className="py-2.5 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    Жокко чыгаруу
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitAttendance('check_out')}
                    className="py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold cursor-pointer"
                  >
                    Ооба, ырастайм
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Teacher's Today Lessons with Real-Time Active Lesson Highlighting (#14553E / #4ADE80 / #86EFAC) */}
        {statusData?.todayLessons && statusData.todayLessons.length > 0 && (
          <section className="rounded-2xl bg-[#0B1633] border border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#4ADE80]" />
                {statusData.lessonsIsPreviewDay ? 'Дүйшөмбү сабактары (жадыбал)' : 'Бүгүнкү сабактар'}
              </h2>
              <span className="text-[11px] text-slate-400 font-mono">{clock.hhmm}</span>
            </div>

            <div className="space-y-2">
              {(() => {
                const nowSec = clock.secondsOfDay;
                let nextUpcomingId: string | null = null;
                let nextUpcomingSec = Infinity;
                for (const l of statusData.todayLessons) {
                  const st = toSec(l.start_time);
                  const et = toSec(l.end_time);
                  if (st > nowSec && et > st && st < nextUpcomingSec) {
                    nextUpcomingSec = st;
                    nextUpcomingId = `${l.id}_${l.group_number ?? 0}`;
                  }
                }

                return statusData.todayLessons.map(l => {
                  const key = `${l.id}_${l.group_number ?? 0}`;
                  const st = toSec(l.start_time);
                  const et = toSec(l.end_time);
                  const hasTime = st >= 0 && et > st;
                  const isActive = hasTime && nowSec >= st && nowSec < et;
                  const isCompleted = hasTime && nowSec >= et;
                  const isNext = hasTime && key === nextUpcomingId;

                  const cardCls = isActive
                    ? 'bg-[#14553E] ring-2 ring-inset ring-[#4ADE80] text-[#86EFAC]'
                    : isNext
                    ? 'bg-blue-500/15 ring-1 ring-inset ring-blue-400/40 text-sky-100'
                    : isCompleted
                    ? 'bg-slate-800/45 text-slate-400 opacity-70'
                    : 'bg-slate-900/80 border border-slate-800 text-slate-200';

                  return (
                    <div key={key} className={`p-3 rounded-xl flex items-center justify-between gap-2 ${cardCls}`}>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-indigo-500/25 text-indigo-200 font-extrabold text-xs">
                            {l.class_name}
                          </span>
                          <span className="font-bold text-sm truncate">{l.subject_name}</span>
                          {l.group_number && (
                            <span className="text-[11px] opacity-80">({l.group_number}-топ)</span>
                          )}
                        </div>
                        <div className="text-xs font-mono mt-1 opacity-90">
                          {l.lesson_number}-сабак • {l.start_time}–{l.end_time}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0D3B2A] border border-[#4ADE80] text-[#86EFAC] text-xs font-extrabold">
                            <span className="w-2 h-2 rounded-full bg-[#4ADE80]" />
                            Сабак жүрүп жатат
                          </span>
                        ) : isNext ? (
                          <span className="px-2 py-0.5 rounded bg-blue-500/25 text-sky-200 text-[11px] font-bold">
                            Кийинки сабак
                          </span>
                        ) : isCompleted ? (
                          <span className="text-[11px] text-slate-400 font-medium">Өтүлдү</span>
                        ) : null}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </section>
        )}

        {/* Today's Attendance Summary & Recent History */}
        <section className="rounded-2xl bg-[#0B1633] border border-slate-800 p-4 space-y-3">
          <h2 className="font-bold text-sm flex items-center gap-2 text-white">
            <CalendarDays className="w-4 h-4 text-indigo-400" />
            Бүгүнкү жана акыркы каттоолор
          </h2>

          {rec ? (
            <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-white">{rec.attendance_date}</span>
                <span
                  className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${
                    STATUS_BADGE[rec.arrival_status]?.cls || STATUS_BADGE.pending.cls
                  }`}
                >
                  {STATUS_BADGE[rec.arrival_status]?.label || rec.arrival_status}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 text-slate-300">
                <div>
                  Кирүү: <strong className="font-mono text-emerald-300">{rec.check_in_time || '—'}</strong>
                </div>
                <div>
                  Чыгуу: <strong className="font-mono text-blue-300">{rec.check_out_time || '—'}</strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-400">Бүгүн азырынча каттоо жасалган эмес.</div>
          )}

          {statusData && statusData.recentHistory.length > 0 && (
            <div className="divide-y divide-slate-800/80 pt-1">
              {statusData.recentHistory.slice(0, 5).map(h => (
                <div key={h.attendance_date} className="py-2 flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-300">{h.attendance_date}</span>
                  <span className="font-mono text-slate-200">
                    {h.check_in_time || '—'} → {h.check_out_time || '—'}
                  </span>
                  <span className="text-[11px] text-indigo-300 font-semibold">
                    {STATUS_BADGE[h.arrival_status]?.label || h.arrival_status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
