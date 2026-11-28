import React, { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import {
  LayoutDashboard,
  CalendarDays,
  FileUp,
  Users,
  GraduationCap,
  BookOpen,
  Clock,
  ArrowLeftRight,
  MonitorSpeaker,
  Bell,
  Megaphone,
  BarChart3,
  Settings,
  LogOut,
  Moon,
  Sun,
  Menu,
  X,
  Lock,
  UserCheck,
  ShieldAlert,
  UserCog
} from 'lucide-react';
import { apiFetch, getToken, setToken } from '../api';
import { LANG_LABELS, t, type Lang } from '../i18n';
import { DashboardTab } from '../components/admin/DashboardTab';
import { TimetableTab } from '../components/admin/TimetableTab';
import { PdfImportTab } from '../components/admin/PdfImportTab';
import { ShiftsTab } from '../components/admin/ShiftsTab';
import { SubstitutionsTab } from '../components/admin/SubstitutionsTab';
import { BellsTab } from '../components/admin/BellsTab';
import { DevicesTab } from '../components/admin/DevicesTab';
import { AnnouncementsTab } from '../components/admin/AnnouncementsTab';
import { ReportsTab } from '../components/admin/ReportsTab';
import { SettingsTab } from '../components/admin/SettingsTab';
import { AttendanceTab } from '../components/admin/AttendanceTab';
import { UsersAuditTab } from '../components/admin/UsersAuditTab';

type TabId =
  | 'dashboard'
  | 'attendance'
  | 'timetable'
  | 'pdf_import'
  | 'classes'
  | 'teachers'
  | 'subjects'
  | 'shifts'
  | 'substitutions'
  | 'devices'
  | 'bells'
  | 'announcements'
  | 'reports'
  | 'users'
  | 'audit_logs'
  | 'settings';

export const AdminPage: React.FC = () => {
  const [authed, setAuthed] = useState<boolean>(Boolean(getToken()));
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  const [tab, setTab] = useState<TabId>('dashboard');
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('edusphere_lang') as Lang) || 'ky');
  const [dark, setDark] = useState<boolean>(() => localStorage.getItem('edusphere_dark') === '1');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dashboardData, setDashboardData] = useState<any>(null);

  const changeLang = (l: Lang) => {
    setLang(l);
    localStorage.setItem('edusphere_lang', l);
  };

  const toggleDark = () => {
    const next = !dark;
    setDark(next);
    localStorage.setItem('edusphere_dark', next ? '1' : '0');
  };

  const loadDashboard = async () => {
    if (!getToken()) return;
    try {
      const data = await apiFetch('/api/admin/dashboard');
      setDashboardData(data);
    } catch {
      // handled by unauthorized listener
    }
  };

  useEffect(() => {
    const onUnauth = () => setAuthed(false);
    window.addEventListener('edusphere:unauthorized', onUnauth);
    return () => window.removeEventListener('edusphere:unauthorized', onUnauth);
  }, []);

  useEffect(() => {
    if (!authed) return;
    loadDashboard();

    const socket = io();
    socket.on('connect', () => {
      socket.emit('admin:join');
    });
    socket.on('device:status_changed', loadDashboard);
    socket.on('bell:history_updated', loadDashboard);

    const timer = setInterval(loadDashboard, 15000);
    return () => {
      clearInterval(timer);
      socket.disconnect();
    };
  }, [authed]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      setToken(res.token);
      if (new URLSearchParams(location.search).get('next') === 'documents') {
        location.replace('/documents?account=staff');
        return;
      }
      setAuthed(true);
      setPassword('');
    } catch (err) {
      setLoginError((err as Error).message);
    }
  };

  if (!authed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-950 via-slate-900 to-blue-950 p-4">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-md bg-white/95 dark:bg-slate-900 rounded-3xl p-8 shadow-2xl border border-indigo-200/30 space-y-5"
        >
          <div className="text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-600/30">
              <Lock className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900">EduSphere</h1>
            <p className="text-sm text-slate-500">{t(lang, 'loginTitle')}</p>
          </div>

          {loginError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 text-xs font-semibold">
              {loginError}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-slate-600">{t(lang, 'username')}</label>
              <input
                value={username}
                onChange={e => setUsername(e.target.value)}
                className="w-full mt-1 px-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">{t(lang, 'password')}</label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="admin123"
                className="w-full mt-1 px-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm shadow-lg shadow-indigo-600/25 cursor-pointer"
          >
            {t(lang, 'signIn')}
          </button>

          <div className="flex justify-center gap-2 pt-2">
            {(['ky', 'uz', 'ru'] as const).map(l => (
              <button
                type="button"
                key={l}
                onClick={() => changeLang(l)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  lang === l ? 'bg-indigo-100 text-indigo-700' : 'text-slate-500 hover:bg-slate-100'
                }`}
              >
                {LANG_LABELS[l]}
              </button>
            ))}
          </div>
        </form>
      </div>
    );
  }

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Башкы бет', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'attendance', label: 'Мугалимдердин катышуусу', icon: <UserCheck className="w-4 h-4" /> },
    { id: 'timetable', label: 'Сабактардын жадыбалы', icon: <CalendarDays className="w-4 h-4" /> },
    { id: 'pdf_import', label: 'PDF импорт', icon: <FileUp className="w-4 h-4" /> },
    { id: 'classes', label: 'Класстар', icon: <Users className="w-4 h-4" /> },
    { id: 'teachers', label: 'Мугалимдер', icon: <GraduationCap className="w-4 h-4" /> },
    { id: 'subjects', label: 'Предметтер', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'shifts', label: 'Сменалар', icon: <Clock className="w-4 h-4" /> },
    { id: 'substitutions', label: 'Сабактарды алмаштыруу', icon: <ArrowLeftRight className="w-4 h-4" /> },
    { id: 'devices', label: 'Экрандар', icon: <MonitorSpeaker className="w-4 h-4" /> },
    { id: 'bells', label: 'Коңгуроо', icon: <Bell className="w-4 h-4" /> },
    { id: 'announcements', label: 'Кулактандыруулар', icon: <Megaphone className="w-4 h-4" /> },
    { id: 'reports', label: 'Отчёттор', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'users', label: 'Колдонуучулар', icon: <UserCog className="w-4 h-4" /> },
    { id: 'audit_logs', label: 'Аудит журналы', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'settings', label: 'Жөндөөлөр', icon: <Settings className="w-4 h-4" /> }
  ];

  return (
    <div className={`min-h-screen flex ${dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'}`}>
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-indigo-950 text-white flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="p-5 border-b border-indigo-900/80 flex items-center justify-between">
          <div>
            <div className="font-extrabold text-xl tracking-tight text-white">EduSphere</div>
            <div className="text-[11px] text-indigo-300">{t(lang, 'appSubtitle')}</div>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-indigo-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-2.5 space-y-0.5 overflow-y-auto">
          {navItems.map(item => (
            <button
              key={item.id}
              onClick={() => {
                setTab(item.id);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                tab === item.id
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                  : 'text-indigo-200 hover:bg-indigo-900/60'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-indigo-900/80 space-y-2">
          <div className="text-[11px] text-indigo-300 font-semibold uppercase tracking-wider px-2">Тез шилтемелер</div>
          <div className="grid grid-cols-3 gap-1.5 text-center text-xs">
            {[1, 2, 3].map(n => (
              <a
                key={n}
                href={`/display/${n}`}
                target="_blank"
                rel="noreferrer"
                className="py-1.5 rounded-lg bg-indigo-900/80 hover:bg-indigo-800 text-indigo-100 font-semibold"
              >
                TV {n}
              </a>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-center text-xs">
            {[1, 2].map(n => (
              <a
                key={n}
                href={`/audio/${n}`}
                target="_blank"
                rel="noreferrer"
                className="py-1.5 rounded-lg bg-blue-900/70 hover:bg-blue-800 text-blue-100 font-semibold"
              >
                Аудио {n}
              </a>
            ))}
          </div>
          <a className="text-sm font-semibold text-blue-200" href="/documents?account=staff">Документтер</a>
          <button
            onClick={() => {
              setToken(null);
              setAuthed(false);
            }}
            className="w-full mt-2 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-200 text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            {t(lang, 'logout')}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header
          className={`h-16 px-4 md:px-6 border-b flex items-center justify-between shrink-0 ${
            dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => setSidebarOpen(true)} className="lg:hidden p-2 rounded-xl hover:bg-slate-500/10">
              <Menu className="w-5 h-5" />
            </button>
            <h2 className="font-bold text-base md:text-lg truncate">
              {dashboardData?.schoolName || 'Гафур Гулям атындагы жалпы орто билим берүү мектеби'}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={lang}
              onChange={e => changeLang(e.target.value as Lang)}
              className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                dark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              {(['ky', 'uz', 'ru'] as const).map(l => (
                <option key={l} value={l}>{LANG_LABELS[l]}</option>
              ))}
            </select>

            <button
              onClick={toggleDark}
              className={`p-2 rounded-xl border cursor-pointer ${
                dark ? 'bg-slate-800 border-slate-700 text-amber-300' : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
              title="Theme"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 overflow-y-auto">
          {tab === 'dashboard' && <DashboardTab data={dashboardData} lang={lang} dark={dark} />}
          {tab === 'attendance' && <AttendanceTab lang={lang} dark={dark} />}
          {tab === 'timetable' && <TimetableTab lang={lang} dark={dark} initialSubTab="grid" />}
          {tab === 'pdf_import' && <PdfImportTab lang={lang} dark={dark} />}
          {tab === 'classes' && <TimetableTab lang={lang} dark={dark} initialSubTab="classes" />}
          {tab === 'teachers' && <TimetableTab lang={lang} dark={dark} initialSubTab="teachers" />}
          {tab === 'subjects' && <TimetableTab lang={lang} dark={dark} initialSubTab="subjects" />}
          {tab === 'shifts' && <ShiftsTab lang={lang} dark={dark} />}
          {tab === 'substitutions' && <SubstitutionsTab lang={lang} dark={dark} />}
          {tab === 'bells' && <BellsTab lang={lang} dark={dark} />}
          {tab === 'devices' && <DevicesTab lang={lang} dark={dark} />}
          {tab === 'announcements' && <AnnouncementsTab lang={lang} dark={dark} />}
          {tab === 'reports' && <ReportsTab lang={lang} dark={dark} />}
          {tab === 'users' && <UsersAuditTab dark={dark} mode="users" />}
          {tab === 'audit_logs' && <UsersAuditTab dark={dark} mode="audit" />}
          {tab === 'settings' && <SettingsTab lang={lang} onLangChange={changeLang} dark={dark} />}
        </main>
      </div>
    </div>
  );
};
