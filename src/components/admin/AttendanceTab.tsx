import React, { useEffect, useState } from 'react';
import {
  UserCheck,
  Users,
  Clock,
  AlertTriangle,
  CheckCircle2,
  LogOut,
  FileSpreadsheet,
  Search,
  Edit3,
  Shield,
  QrCode,
  Monitor,
  RefreshCw,
  Save,
  KeyRound,
  CalendarClock,
  CalendarOff
} from 'lucide-react';
import { apiFetch, getBishkekClientClock, getToken } from '../../api';
import { getDayName, type Lang } from '../../i18n';

interface ReportStats {
  date: string;
  period: 'daily' | 'weekly' | 'monthly';
  totalScheduled: number;
  arrived: number;
  early: number;
  onTime: number;
  late: number;
  notRegistered: number;
  excused: number;
  checkedOut: number;
}

interface ReportRow {
  teacher_id: number;
  full_name: string;
  phone: string;
  username?: string;
  attendance_date: string;
  scheduled_start?: string;
  scheduled_end?: string;
  check_in_time?: string | null;
  check_out_time?: string | null;
  computed_status: string;
  minutes_delta?: number;
  is_manual?: number;
  note?: string;
  exception_reason?: string;
}

interface TeacherMgmtRow {
  teacher_id: number;
  full_name: string;
  short_name: string;
  phone: string;
  username: string;
  department: string;
  active: number;
  has_account: boolean;
  schedules: Array<{
    day_of_week: number;
    work_start_time: string;
    work_end_time: string;
    grace_minutes: number;
    approved: number;
    source: string;
  }>;
}

interface AttendanceSettings {
  school_code: string;
  public_base_url: string;
  qr_ttl_seconds: number;
  availability_start: string;
  availability_end: string;
  early_threshold_min: number;
  late_grace_min: number;
  require_school_network: number;
  allowed_ip_prefixes: string;
}

interface RegisteredDisplay {
  id: number;
  monitor_number: number;
  display_uid: string;
  school_code: string;
  name: string;
  location: string;
  qr_enabled: number;
  active: number;
}

interface AuditLogRow {
  id: number;
  event_type: string;
  actor_role: string;
  actor_username?: string | null;
  teacher_name?: string | null;
  monitor_number?: number | null;
  ip_address: string;
  details_json: string;
  created_at: string;
}

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  early: { label: 'Эрте келди', cls: 'bg-sky-500/15 text-sky-500' },
  on_time: { label: 'Өз убагында', cls: 'bg-emerald-500/15 text-emerald-500' },
  late: { label: 'Кечикти', cls: 'bg-amber-500/15 text-amber-500' },
  excused: { label: 'Себептүү жок', cls: 'bg-indigo-500/15 text-indigo-500' },
  absent: { label: 'Келген жок', cls: 'bg-rose-500/15 text-rose-500' },
  pending: { label: 'Күтүлүүдө', cls: 'bg-slate-500/15 text-slate-400' }
};

export const AttendanceTab: React.FC<{ lang: Lang; dark: boolean }> = ({ lang, dark }) => {
  const [subTab, setSubTab] = useState<'reports' | 'teachers' | 'config' | 'audit'>('reports');
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [dateStr, setDateStr] = useState(() => getBishkekClientClock(0).dateStr);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [stats, setStats] = useState<ReportStats | null>(null);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [teachers, setTeachers] = useState<TeacherMgmtRow[]>([]);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [settings, setSettings] = useState<AttendanceSettings | null>(null);
  const [displays, setDisplays] = useState<RegisteredDisplay[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [msg, setMsg] = useState('');

  // Manual correction modal
  const [manualModal, setManualModal] = useState<{
    teacher_id: number;
    full_name: string;
    attendance_date: string;
    check_in_time: string;
    check_out_time: string;
    arrival_status: string;
    note: string;
  } | null>(null);

  // Excused absence modal
  const [excuseModal, setExcuseModal] = useState<{
    teacher_id: number;
    full_name: string;
    attendance_date: string;
    exception_type: string;
    reason: string;
  } | null>(null);

  // Account editor modal
  const [accountModal, setAccountModal] = useState<{
    teacher_id: number;
    full_name: string;
    username: string;
    phone: string;
    password: string;
    department: string;
    active: number;
  } | null>(null);

  // Individual work schedule editor modal
  const [schedModal, setSchedModal] = useState<{
    teacher_id: number;
    full_name: string;
    days: Array<{ day_of_week: number; work_start_time: string; work_end_time: string; grace_minutes: number; approved: number }>;
  } | null>(null);

  // Individual teacher attendance history modal
  const [historyModal, setHistoryModal] = useState<{
    full_name: string;
    rows: Array<{
      attendance_date: string;
      scheduled_start: string;
      scheduled_end: string;
      check_in_time: string | null;
      check_out_time: string | null;
      arrival_status: string;
      exception_type?: string | null;
      note: string;
    }>;
  } | null>(null);

  const openTeacherHistory = async (teacherId: number, fullName: string) => {
    const res = await apiFetch<{
      history: Array<{
        attendance_date: string;
        scheduled_start: string;
        scheduled_end: string;
        check_in_time: string | null;
        check_out_time: string | null;
        arrival_status: string;
        exception_type?: string | null;
        note: string;
      }>;
    }>(`/api/admin/attendance/teachers/${teacherId}/history`);
    setHistoryModal({ full_name: fullName, rows: res.history });
  };

  const flash = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 3500);
  };

  const loadReport = async () => {
    const qs = new URLSearchParams({
      period,
      date: dateStr,
      search,
      status: statusFilter
    });
    const res = await apiFetch<{ stats: ReportStats; rows: ReportRow[] }>(`/api/admin/attendance/report?${qs.toString()}`);
    setStats(res.stats);
    setRows(res.rows);
  };

  const loadTeachers = async () => {
    const res = await apiFetch<TeacherMgmtRow[]>('/api/admin/attendance/teachers');
    setTeachers(res);
  };

  const loadConfig = async () => {
    const [s, d] = await Promise.all([
      apiFetch<AttendanceSettings>('/api/admin/attendance/settings'),
      apiFetch<RegisteredDisplay[]>('/api/admin/attendance/displays')
    ]);
    setSettings(s);
    setDisplays(d);
  };

  const loadAudit = async () => {
    const logs = await apiFetch<AuditLogRow[]>('/api/admin/attendance/audit?limit=200');
    setAuditLogs(logs);
  };

  useEffect(() => {
    if (subTab === 'reports') loadReport();
    if (subTab === 'teachers') loadTeachers();
    if (subTab === 'config') loadConfig();
    if (subTab === 'audit') loadAudit();
  }, [subTab, period, dateStr, statusFilter]);

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const inputCls = `px-3 py-1.5 rounded-xl border text-sm ${
    dark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  const handleExportExcel = () => {
    const token = getToken();
    window.open(
      `/api/admin/attendance/export?period=${period}&date=${encodeURIComponent(dateStr)}&token=${encodeURIComponent(token || '')}`,
      '_blank'
    );
  };

  const openScheduleEditor = (tr: TeacherMgmtRow) => {
    const days = [1, 2, 3, 4, 5, 6].map(dow => {
      const ex = tr.schedules.find(s => s.day_of_week === dow);
      return {
        day_of_week: dow,
        work_start_time: ex?.work_start_time || '',
        work_end_time: ex?.work_end_time || '',
        grace_minutes: ex?.grace_minutes ?? 5,
        approved: ex?.approved ?? 1
      };
    });
    setSchedModal({ teacher_id: tr.teacher_id, full_name: tr.full_name, days });
  };

  const filteredTeachers = teachers.filter(t => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      t.full_name.toLowerCase().includes(q) ||
      t.phone.toLowerCase().includes(q) ||
      t.username.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['reports', 'Отчёттор жана статистика', <UserCheck key="r" className="w-4 h-4" />],
              ['teachers', 'Мугалимдер & График', <Users key="t" className="w-4 h-4" />],
              ['config', 'QR & Экран жөндөөлөрү', <QrCode key="c" className="w-4 h-4" />],
              ['audit', 'Аудит тарыхы', <Shield key="a" className="w-4 h-4" />]
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
                subTab === id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : dark
                  ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>

        <a
          href="/attend"
          target="_blank"
          rel="noreferrer"
          className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
        >
          Мобилдик каттоо барагы (/attend)
        </a>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-500 text-sm font-semibold">
          {msg}
        </div>
      )}

      {/* TAB 1: REPORTS & KPI STATS */}
      {subTab === 'reports' && (
        <div className="space-y-5">
          {/* 8 KPI Cards from real DB */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Графиктеги мугалимдер', value: stats?.totalScheduled ?? 0, icon: <Users className="w-4 h-4 text-indigo-500" /> },
              { label: 'Келгендер', value: stats?.arrived ?? 0, icon: <CheckCircle2 className="w-4 h-4 text-emerald-500" /> },
              { label: 'Эрте келгендер', value: stats?.early ?? 0, icon: <Clock className="w-4 h-4 text-sky-500" /> },
              { label: 'Өз убагында', value: stats?.onTime ?? 0, icon: <UserCheck className="w-4 h-4 text-emerald-400" /> },
              { label: 'Кечиккендер', value: stats?.late ?? 0, icon: <AlertTriangle className="w-4 h-4 text-amber-500" /> },
              { label: 'Каттала электер', value: stats?.notRegistered ?? 0, icon: <Clock className="w-4 h-4 text-rose-500" /> },
              { label: 'Себептүү жоктор', value: stats?.excused ?? 0, icon: <CalendarOff className="w-4 h-4 text-indigo-400" /> },
              { label: 'Чыккандар (Check-OUT)', value: stats?.checkedOut ?? 0, icon: <LogOut className="w-4 h-4 text-blue-500" /> }
            ].map(k => (
              <div key={k.label} className={`p-4 rounded-2xl border ${card}`}>
                <div className="flex items-center justify-between text-xs opacity-75">
                  <span>{k.label}</span>
                  {k.icon}
                </div>
                <div className="text-2xl font-extrabold font-mono mt-1">{k.value}</div>
              </div>
            ))}
          </div>

          {/* Filters + Excel Export */}
          <div className={`p-4 rounded-2xl border ${card} flex flex-wrap items-center justify-between gap-3`}>
            <div className="flex flex-wrap items-center gap-2">
              {(['daily', 'weekly', 'monthly'] as const).map(p => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    period === p ? 'bg-indigo-600 text-white' : dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100'
                  }`}
                >
                  {p === 'daily' ? 'Күндүк' : p === 'weekly' ? 'Жумалык' : 'Айлык'}
                </button>
              ))}
              <input type="date" value={dateStr} onChange={e => setDateStr(e.target.value)} className={inputCls} />
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className={inputCls}>
                <option value="all">Бардык абалдар</option>
                <option value="arrived">Келгендер</option>
                <option value="early">Эрте келгендер</option>
                <option value="on_time">Өз убагында</option>
                <option value="late">Кечиккендер</option>
                <option value="pending">Каттала электер</option>
                <option value="excused">Себептүү жоктор</option>
                <option value="checked_out">Чыккандар</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 opacity-50 absolute left-2.5 top-2" />
                <input
                  placeholder="Мугалимди издөө..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && loadReport()}
                  className={`${inputCls} pl-8 w-48`}
                />
              </div>
              <button
                onClick={loadReport}
                className="px-3 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Жаңыртуу
              </button>
              <button
                onClick={handleExportExcel}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" /> Excel экспорт
              </button>
            </div>
          </div>

          {/* Attendance Table */}
          <div className={`p-4 rounded-2xl border ${card} overflow-x-auto`}>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className={dark ? 'bg-slate-800/70' : 'bg-slate-100'}>
                  <th className="p-2.5 text-left">Дата</th>
                  <th className="p-2.5 text-left">Мугалим</th>
                  <th className="p-2.5 text-left">График</th>
                  <th className="p-2.5 text-left">Кирүү (IN)</th>
                  <th className="p-2.5 text-left">Чыгуу (OUT)</th>
                  <th className="p-2.5 text-left">Абалы</th>
                  <th className="p-2.5 text-left">Эскертүү</th>
                  <th className="p-2.5 text-right">Аракет</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/20">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center opacity-60">
                      Бул мезгил үчүн маалымат табылган жок
                    </td>
                  </tr>
                ) : (
                  rows.map((r, idx) => {
                    const badge = STATUS_LABELS[r.computed_status] || STATUS_LABELS.pending;
                    return (
                      <tr key={`${r.teacher_id}-${r.attendance_date}-${idx}`}>
                        <td className="p-2.5 font-mono">{r.attendance_date}</td>
                        <td className="p-2.5">
                          <div className="font-bold">{r.full_name}</div>
                          {r.phone && <div className="opacity-60 font-mono text-[11px]">{r.phone}</div>}
                        </td>
                        <td className="p-2.5 font-mono">
                          {r.scheduled_start ? `${r.scheduled_start}–${r.scheduled_end || ''}` : '—'}
                        </td>
                        <td className="p-2.5 font-mono font-bold text-emerald-500">{r.check_in_time || '—'}</td>
                        <td className="p-2.5 font-mono font-bold text-blue-500">{r.check_out_time || '—'}</td>
                        <td className="p-2.5">
                          <span className={`px-2 py-0.5 rounded-full font-bold ${badge.cls}`}>{badge.label}</span>
                          {r.is_manual === 1 && (
                            <span className="ml-1 text-[10px] opacity-60">(кол менен)</span>
                          )}
                        </td>
                        <td className="p-2.5 max-w-[180px] truncate opacity-80">{r.note || r.exception_reason || '—'}</td>
                        <td className="p-2.5 text-right space-x-1 whitespace-nowrap">
                          <button
                            onClick={() =>
                              setManualModal({
                                teacher_id: r.teacher_id,
                                full_name: r.full_name,
                                attendance_date: r.attendance_date,
                                check_in_time: r.check_in_time ? r.check_in_time.slice(0, 5) : '',
                                check_out_time: r.check_out_time ? r.check_out_time.slice(0, 5) : '',
                                arrival_status: r.computed_status === 'pending' ? 'on_time' : r.computed_status,
                                note: r.note || ''
                              })
                            }
                            className="px-2 py-1 rounded-lg bg-indigo-500/15 text-indigo-500 font-semibold hover:bg-indigo-500/25 cursor-pointer inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" /> Оңдоо
                          </button>
                          <button
                            onClick={() =>
                              setExcuseModal({
                                teacher_id: r.teacher_id,
                                full_name: r.full_name,
                                attendance_date: r.attendance_date,
                                exception_type: 'excused_absence',
                                reason: ''
                              })
                            }
                            className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-500 font-semibold hover:bg-amber-500/25 cursor-pointer"
                          >
                            Себептүү
                          </button>
                          <button
                            onClick={() => openTeacherHistory(r.teacher_id, r.full_name)}
                            className="px-2 py-1 rounded-lg bg-slate-500/15 text-slate-400 font-semibold hover:bg-slate-500/25 cursor-pointer"
                          >
                            Тарыхы
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: TEACHER ACCOUNTS & INDIVIDUAL WORK SCHEDULES */}
      {subTab === 'teachers' && (
        <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative">
              <Search className="w-4 h-4 opacity-50 absolute left-2.5 top-2" />
              <input
                placeholder="Мугалимди издөө..."
                value={teacherSearch}
                onChange={e => setTeacherSearch(e.target.value)}
                className={`${inputCls} pl-8 w-64`}
              />
            </div>
            <button
              onClick={async () => {
                const res = await apiFetch<{ synced: number }>('/api/admin/attendance/schedules/sync', { method: 'POST' });
                flash(`Жадыбалдан ${res.synced} жумуш графиги жаңыртылды!`);
                loadTeachers();
              }}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" /> Жадыбалдан графиктерди шайкештештирүү
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className={dark ? 'bg-slate-800/70' : 'bg-slate-100'}>
                  <th className="p-2.5 text-left">Мугалим</th>
                  <th className="p-2.5 text-left">Логин / Телефон</th>
                  <th className="p-2.5 text-left">Аккаунт</th>
                  <th className="p-2.5 text-left">Жеке иш графиги (Дүй–Иш)</th>
                  <th className="p-2.5 text-right">Башкаруу</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/20">
                {filteredTeachers.map(tr => (
                  <tr key={tr.teacher_id}>
                    <td className="p-2.5 font-bold">{tr.full_name}</td>
                    <td className="p-2.5 font-mono">
                      <div>{tr.username || '—'}</div>
                      <div className="opacity-60">{tr.phone || '—'}</div>
                    </td>
                    <td className="p-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold ${
                          tr.has_account ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-500/15 text-slate-400'
                        }`}
                      >
                        {tr.has_account ? 'Активдүү' : 'Түзүлө элек'}
                      </span>
                    </td>
                    <td className="p-2.5">
                      <div className="flex flex-wrap gap-1">
                        {tr.schedules.length === 0 ? (
                          <span className="opacity-50">График жок</span>
                        ) : (
                          tr.schedules.map(s => (
                            <span key={s.day_of_week} className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-400 font-mono">
                              {getDayName(lang, s.day_of_week).slice(0, 3)}: {s.work_start_time}–{s.work_end_time}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="p-2.5 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        onClick={() =>
                          setAccountModal({
                            teacher_id: tr.teacher_id,
                            full_name: tr.full_name,
                            username: tr.username || '',
                            phone: tr.phone || '',
                            password: '',
                            department: tr.department || '',
                            active: tr.active ?? 1
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" /> Аккаунт
                      </button>
                      <button
                        onClick={() => openScheduleEditor(tr)}
                        className="px-2.5 py-1 rounded-lg bg-blue-600/15 text-blue-500 font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CalendarClock className="w-3 h-3" /> График
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: QR CONFIGURATION, AVAILABILITY & REGISTERED DISPLAYS */}
      {subTab === 'config' && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
            <h3 className="font-bold text-base flex items-center gap-2">
              <QrCode className="w-5 h-5 text-indigo-500" />
              QR жана каттоо убактысынын жөндөөлөрү
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs opacity-70 block mb-1">Каттоо башталышы</label>
                <input
                  type="time"
                  value={settings.availability_start}
                  onChange={e => setSettings({ ...settings, availability_start: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="text-xs opacity-70 block mb-1">Каттоо аягы</label>
                <input
                  type="time"
                  value={settings.availability_end}
                  onChange={e => setSettings({ ...settings, availability_end: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="text-xs opacity-70 block mb-1">QR жарактуулук мөөнөтү (сек)</label>
                <input
                  type="number"
                  min={15}
                  max={300}
                  value={settings.qr_ttl_seconds}
                  onChange={e => setSettings({ ...settings, qr_ttl_seconds: Number(e.target.value) })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="text-xs opacity-70 block mb-1">Кечигүүгө уруксат (мүн)</label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={settings.late_grace_min}
                  onChange={e => setSettings({ ...settings, late_grace_min: Number(e.target.value) })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="text-xs opacity-70 block mb-1">Эрте келүү босогосу (мүн)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={settings.early_threshold_min}
                  onChange={e => setSettings({ ...settings, early_threshold_min: Number(e.target.value) })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="text-xs opacity-70 block mb-1">Мектеп коду</label>
                <input
                  value={settings.school_code}
                  onChange={e => setSettings({ ...settings, school_code: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div className="col-span-2">
                <label className="text-xs opacity-70 block mb-1">Коомдук HTTPS дарек (бош болсо авто аныкталат)</label>
                <input
                  placeholder="https://edusphere.school.kg"
                  value={settings.public_base_url}
                  onChange={e => setSettings({ ...settings, public_base_url: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div className="col-span-2 space-y-2 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.require_school_network === 1}
                    onChange={e => setSettings({ ...settings, require_school_network: e.target.checked ? 1 : 0 })}
                    className="accent-indigo-600"
                  />
                  Мектеп тармагынын IP дарегин текшерүү (кошумча коргоо)
                </label>
                <input
                  value={settings.allowed_ip_prefixes}
                  onChange={e => setSettings({ ...settings, allowed_ip_prefixes: e.target.value })}
                  placeholder="192.168.,10.,127.0.0.1"
                  className={`${inputCls} w-full font-mono text-xs`}
                />
              </div>
            </div>

            <button
              onClick={async () => {
                const updated = await apiFetch<AttendanceSettings>('/api/admin/attendance/settings', {
                  method: 'PUT',
                  body: JSON.stringify(settings)
                });
                setSettings(updated);
                flash('QR жана каттоо жөндөөлөрү сакталды!');
              }}
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" /> Сактоо
            </button>
          </div>

          {/* Registered Displays */}
          <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
            <h3 className="font-bold text-base flex items-center gap-2">
              <Monitor className="w-5 h-5 text-blue-500" />
              Катталган Smart TV экрандар (RegisteredDisplays)
            </h3>

            <div className="space-y-3">
              {displays.map(d => (
                <div key={d.id} className="p-3.5 rounded-xl border border-slate-700/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">
                        Экран #{d.monitor_number} — {d.name}
                      </div>
                      <div className="text-[11px] font-mono opacity-70">UID: {d.display_uid}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        d.qr_enabled && d.active ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'
                      }`}
                    >
                      {d.qr_enabled && d.active ? 'QR Активдүү' : 'Өчүрүлгөн'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={d.qr_enabled === 1}
                          onChange={async e => {
                            await apiFetch(`/api/admin/attendance/displays/${d.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ qr_enabled: e.target.checked ? 1 : 0 })
                            });
                            loadConfig();
                            flash(`Экран #${d.monitor_number} жаңыртылды!`);
                          }}
                          className="accent-indigo-600"
                        />
                        QR иштетүү
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={d.active === 1}
                          onChange={async e => {
                            await apiFetch(`/api/admin/attendance/displays/${d.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ active: e.target.checked ? 1 : 0 })
                            });
                            loadConfig();
                            flash(`Экран #${d.monitor_number} жаңыртылды!`);
                          }}
                          className="accent-indigo-600"
                        />
                        Активдүү
                      </label>
                    </div>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/attendance/displays/${d.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ regenerate_uid: true })
                        });
                        loadConfig();
                        flash(`Экран #${d.monitor_number} UID жаңыртылды!`);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-700/30 hover:bg-slate-700/50 text-xs font-semibold cursor-pointer"
                    >
                      UID жаңыртуу
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: AUDIT LOGS */}
      {subTab === 'audit' && (
        <div className={`p-5 rounded-2xl border ${card} space-y-3`}>
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Shield className="w-5 h-5 text-indigo-500" />
              Коопсуздук жана катышуу аудит журналы
            </h3>
            <button
              onClick={loadAudit}
              className="px-3 py-1.5 rounded-xl bg-slate-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Жаңыртуу
            </button>
          </div>
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className={dark ? 'bg-slate-800/70' : 'bg-slate-100'}>
                  <th className="p-2 text-left">Убакыт</th>
                  <th className="p-2 text-left">Окуя</th>
                  <th className="p-2 text-left">Мугалим / Колдонуучу</th>
                  <th className="p-2 text-left">Экран</th>
                  <th className="p-2 text-left">IP</th>
                  <th className="p-2 text-left">Маалымат</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/20">
                {auditLogs.map(log => (
                  <tr key={log.id}>
                    <td className="p-2 font-mono whitespace-nowrap">{log.created_at.slice(0, 19).replace('T', ' ')}</td>
                    <td className="p-2 font-bold">{log.event_type}</td>
                    <td className="p-2">{log.teacher_name || log.actor_username || log.actor_role}</td>
                    <td className="p-2 font-mono">{log.monitor_number ? `#${log.monitor_number}` : '—'}</td>
                    <td className="p-2 font-mono">{log.ip_address || '—'}</td>
                    <td className="p-2 font-mono text-[11px] opacity-75 max-w-[280px] truncate">{log.details_json}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Manual Attendance Correction Modal */}
      {manualModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 space-y-4 ${card}`}>
            <h3 className="font-bold text-base">Кол менен оңдоо — {manualModal.full_name}</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="opacity-70 block mb-1">Кирүү (Check-IN)</label>
                <input
                  type="time"
                  value={manualModal.check_in_time}
                  onChange={e => setManualModal({ ...manualModal, check_in_time: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="opacity-70 block mb-1">Чыгуу (Check-OUT)</label>
                <input
                  type="time"
                  value={manualModal.check_out_time}
                  onChange={e => setManualModal({ ...manualModal, check_out_time: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div className="col-span-2">
                <label className="opacity-70 block mb-1">Абалы</label>
                <select
                  value={manualModal.arrival_status}
                  onChange={e => setManualModal({ ...manualModal, arrival_status: e.target.value })}
                  className={`${inputCls} w-full`}
                >
                  <option value="early">Эрте келди</option>
                  <option value="on_time">Өз убагында</option>
                  <option value="late">Кечикти</option>
                  <option value="excused">Себептүү жок</option>
                  <option value="absent">Келген жок</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="opacity-70 block mb-1">Себеп / Эскертүү</label>
                <input
                  value={manualModal.note}
                  onChange={e => setManualModal({ ...manualModal, note: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setManualModal(null)} className="px-4 py-2 rounded-xl border border-slate-500/30 text-xs font-semibold cursor-pointer">
                Жокко чыгаруу
              </button>
              <button
                onClick={async () => {
                  await apiFetch('/api/admin/attendance/manual', {
                    method: 'POST',
                    body: JSON.stringify(manualModal)
                  });
                  setManualModal(null);
                  flash('Катышуу жазуусу администратор тарабынан бекитилди!');
                  loadReport();
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
              >
                Бекитүү жана сактоо
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excused Absence Modal */}
      {excuseModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 space-y-4 ${card}`}>
            <h3 className="font-bold text-base">Себептүү жок — {excuseModal.full_name}</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="opacity-70 block mb-1">Түрү</label>
                <select
                  value={excuseModal.exception_type}
                  onChange={e => setExcuseModal({ ...excuseModal, exception_type: e.target.value })}
                  className={`${inputCls} w-full`}
                >
                  <option value="excused_absence">Себептүү жок</option>
                  <option value="sick_leave">Оорусуна байланыштуу (Больничный)</option>
                  <option value="vacation">Өргүү (Отпуск)</option>
                  <option value="business_trip">Иш сапар (Командировка)</option>
                  <option value="official_duty">Расмий тапшырма</option>
                </select>
              </div>
              <div>
                <label className="opacity-70 block mb-1">Себеби</label>
                <input
                  value={excuseModal.reason}
                  onChange={e => setExcuseModal({ ...excuseModal, reason: e.target.value })}
                  placeholder="Расмий билдирме / себеп..."
                  className={`${inputCls} w-full`}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setExcuseModal(null)} className="px-4 py-2 rounded-xl border border-slate-500/30 text-xs font-semibold cursor-pointer">
                Жокко чыгаруу
              </button>
              <button
                onClick={async () => {
                  await apiFetch('/api/admin/attendance/exceptions', {
                    method: 'POST',
                    body: JSON.stringify(excuseModal)
                  });
                  setExcuseModal(null);
                  flash('Себептүү жок катары катталды!');
                  loadReport();
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold cursor-pointer"
              >
                Сактоо
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Teacher Account Modal */}
      {accountModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 space-y-4 ${card}`}>
            <h3 className="font-bold text-base">Мугалим аккаунту — {accountModal.full_name}</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="opacity-70 block mb-1">Логин (Username)</label>
                <input
                  value={accountModal.username}
                  onChange={e => setAccountModal({ ...accountModal, username: e.target.value })}
                  placeholder="мис: nurdinov"
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="opacity-70 block mb-1">Телефон номери</label>
                <input
                  value={accountModal.phone}
                  onChange={e => setAccountModal({ ...accountModal, phone: e.target.value })}
                  placeholder="+996555123456"
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="opacity-70 block mb-1">Сырсөз (мин. 6 белги; өзгөртпөсөңүз бош калтырыңыз)</label>
                <input
                  type="password"
                  value={accountModal.password}
                  onChange={e => setAccountModal({ ...accountModal, password: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setAccountModal(null)} className="px-4 py-2 rounded-xl border border-slate-500/30 text-xs font-semibold cursor-pointer">
                Жокко чыгаруу
              </button>
              <button
                onClick={async () => {
                  try {
                    await apiFetch(`/api/admin/attendance/teachers/${accountModal.teacher_id}/account`, {
                      method: 'POST',
                      body: JSON.stringify(accountModal)
                    });
                    setAccountModal(null);
                    flash('Мугалим аккаунту ийгиликтүү сакталды!');
                    loadTeachers();
                  } catch (err) {
                    flash(`Ката: ${(err as Error).message}`);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
              >
                Сактоо
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Individual Teacher Work Schedule Modal */}
      {schedModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-lg rounded-2xl border p-6 space-y-4 ${card}`}>
            <h3 className="font-bold text-base">Жеке иш графиги — {schedModal.full_name}</h3>
            <div className="space-y-2 text-xs">
              {schedModal.days.map((d, idx) => (
                <div key={d.day_of_week} className="grid grid-cols-[100px_1fr_1fr_70px] items-center gap-2">
                  <span className="font-bold">{getDayName(lang, d.day_of_week)}</span>
                  <input
                    type="time"
                    value={d.work_start_time}
                    onChange={e =>
                      setSchedModal({
                        ...schedModal,
                        days: schedModal.days.map((x, i) => (i === idx ? { ...x, work_start_time: e.target.value } : x))
                      })
                    }
                    className={inputCls}
                  />
                  <input
                    type="time"
                    value={d.work_end_time}
                    onChange={e =>
                      setSchedModal({
                        ...schedModal,
                        days: schedModal.days.map((x, i) => (i === idx ? { ...x, work_end_time: e.target.value } : x))
                      })
                    }
                    className={inputCls}
                  />
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={d.grace_minutes}
                    title="Кечигүү босогосу (мүн)"
                    onChange={e =>
                      setSchedModal({
                        ...schedModal,
                        days: schedModal.days.map((x, i) => (i === idx ? { ...x, grace_minutes: Number(e.target.value) } : x))
                      })
                    }
                    className={inputCls}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setSchedModal(null)} className="px-4 py-2 rounded-xl border border-slate-500/30 text-xs font-semibold cursor-pointer">
                Жокко чыгаруу
              </button>
              <button
                onClick={async () => {
                  await apiFetch(`/api/admin/attendance/teachers/${schedModal.teacher_id}/schedules`, {
                    method: 'PUT',
                    body: JSON.stringify({ schedules: schedModal.days })
                  });
                  setSchedModal(null);
                  flash('Жеке иш графиги бекитилди!');
                  loadTeachers();
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
              >
                Бекитүү жана сактоо
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Individual Teacher Attendance History Modal */}
      {historyModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className={`w-full max-w-xl rounded-2xl border p-6 space-y-4 ${card}`}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Жеке катышуу тарыхы — {historyModal.full_name}</h3>
              <button
                onClick={() => setHistoryModal(null)}
                className="px-3 py-1 rounded-lg bg-slate-700 text-white text-xs font-semibold cursor-pointer"
              >
                Жабуу
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className={dark ? 'bg-slate-800/70' : 'bg-slate-100'}>
                    <th className="p-2 text-left">Дата</th>
                    <th className="p-2 text-left">График</th>
                    <th className="p-2 text-left">Кирүү (IN)</th>
                    <th className="p-2 text-left">Чыгуу (OUT)</th>
                    <th className="p-2 text-left">Абалы</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700/20">
                  {historyModal.rows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-4 text-center opacity-60">
                        Тарых табылган жок
                      </td>
                    </tr>
                  ) : (
                    historyModal.rows.map(h => (
                      <tr key={h.attendance_date}>
                        <td className="p-2 font-mono">{h.attendance_date}</td>
                        <td className="p-2 font-mono">
                          {h.scheduled_start ? `${h.scheduled_start}–${h.scheduled_end}` : '—'}
                        </td>
                        <td className="p-2 font-mono text-emerald-500">{h.check_in_time || '—'}</td>
                        <td className="p-2 font-mono text-blue-500">{h.check_out_time || '—'}</td>
                        <td className="p-2 font-bold">
                          {STATUS_LABELS[h.arrival_status]?.label || h.exception_type || h.arrival_status}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
