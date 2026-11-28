'use client';

import React, { useState } from 'react';
import {
  FileCheck2,
  LayoutDashboard,
  FileText,
  FilePlus2,
  Eye,
  ClipboardCheck,
  RotateCcw,
  CheckCircle2,
  Archive,
  ListTodo,
  CalendarDays,
  Bell,
  BarChart3,
  FileSpreadsheet,
  Users,
  Building2,
  FolderKanban,
  GitBranch,
  UserCog,
  ShieldAlert,
  HelpCircle,
  QrCode,
  Globe,
  Moon,
  Sun,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ChevronRight,
  LogIn,
  KeyRound,
  Lock,
  AlertOctagon,
  ServerCrash,
  Sparkles,
  X
} from 'lucide-react';
import { useEduApprove } from '@/context/EduApproveContext';
import {
  LOCALE_NAMES,
  PAGE_TITLES,
  ROLE_LABELS,
  UI_TEXT,
  type Locale,
  type PageId,
  type UserRole
} from '@/lib/i18n';

interface NavGroup {
  groupTitle: Record<Locale, string>;
  items: Array<{
    id: PageId;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }>;
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    locale,
    setLocale,
    darkMode,
    setDarkMode,
    sidebarCollapsed,
    setSidebarCollapsed,
    role,
    setRole,
    activePage,
    navigate,
    documents,
    notifications,
    toasts,
    dismissToast
  } = useEduApprove();

  const [catalogOpen, setCatalogOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  const unreadCount = notifications.filter(n => !n.isRead).length;
  const reviewQueueCount = documents.filter(
    d => d.status === 'SUBMITTED' || d.status === 'IN_REVIEW' || d.status === 'RESUBMITTED'
  ).length;
  const returnedCount = documents.filter(d => d.status === 'RETURNED').length;

  const navGroups: NavGroup[] = [
    {
      groupTitle: {
        kg: 'Ролдук панелдер (Dashboards)',
        ru: 'Ролевые дашборды',
        uz: 'Rollar dashboardlari'
      },
      items: [
        { id: 'teacher-dashboard', icon: LayoutDashboard },
        { id: 'deputy-dashboard', icon: ClipboardCheck, badge: reviewQueueCount },
        { id: 'director-dashboard', icon: BarChart3 },
        { id: 'admin-dashboard', icon: ShieldAlert }
      ]
    },
    {
      groupTitle: {
        kg: 'Документ жүгүртүү жана Архив',
        ru: 'Документооборот и Архив',
        uz: 'Hujjat aylanishi va Arxiv'
      },
      items: [
        { id: 'my-documents', icon: FileText, badge: documents.length },
        { id: 'new-document', icon: FilePlus2 },
        { id: 'document-details', icon: Eye },
        { id: 'review-center', icon: ClipboardCheck, badge: reviewQueueCount },
        { id: 'returned-documents', icon: RotateCcw, badge: returnedCount },
        { id: 'approved-documents', icon: CheckCircle2 },
        { id: 'document-archive', icon: Archive }
      ]
    },
    {
      groupTitle: {
        kg: 'Тапшырмалар, Календарь, Аналитика',
        ru: 'Задания, Календарь и Аналитика',
        uz: 'Vazifalar, Kalendar va Analitika'
      },
      items: [
        { id: 'assignments', icon: ListTodo },
        { id: 'calendar', icon: CalendarDays },
        { id: 'notifications', icon: Bell, badge: unreadCount },
        { id: 'analytics', icon: BarChart3 },
        { id: 'reports', icon: FileSpreadsheet }
      ]
    },
    {
      groupTitle: {
        kg: 'Администрация жана Жөндөөлөр',
        ru: 'Администрирование и Настройки',
        uz: 'Administratsiya va Sozlamalar'
      },
      items: [
        { id: 'user-management', icon: Users },
        { id: 'school-settings', icon: Building2 },
        { id: 'document-categories', icon: FolderKanban },
        { id: 'workflow-settings', icon: GitBranch },
        { id: 'profile-settings', icon: UserCog },
        { id: 'audit-log', icon: ShieldAlert },
        { id: 'help-center', icon: HelpCircle }
      ]
    },
    {
      groupTitle: {
        kg: 'Ачык барактар, Аутентификация жана Каталар',
        ru: 'Публичные страницы, Вход и Ошибки',
        uz: 'Ochiq sahifalar, Kirish va Xatoliklar'
      },
      items: [
        { id: 'landing', icon: Sparkles },
        { id: 'login', icon: LogIn },
        { id: 'forgot-password', icon: KeyRound },
        { id: 'public-qr-verify', icon: QrCode },
        { id: 'access-denied', icon: Lock },
        { id: 'not-found', icon: AlertOctagon },
        { id: 'server-error', icon: ServerCrash }
      ]
    }
  ];

  const ui = UI_TEXT[locale];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100">
      {/* Top Sticky SaaS Header */}
      <header className="sticky top-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition cursor-pointer"
            title="Sidebar"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="w-5 h-5" /> : <PanelLeftClose className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => navigate('landing')}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#6366F1] via-[#8B5CF6] to-[#3B82F6] flex items-center justify-center text-white shadow-md shadow-indigo-500/20 shrink-0">
              <FileCheck2 className="w-5 h-5" />
            </div>
            <div className="hidden sm:block">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-base tracking-tight bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] bg-clip-text text-transparent">
                  EduApprove
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30">
                  PHASE 1 • UI/UX
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px] xl:max-w-[380px]">
                {ui.schoolName}
              </div>
            </div>
          </button>
        </div>

        {/* Center: Global Search + 30-Page Quick Switcher */}
        <div className="hidden md:flex items-center gap-2 flex-1 max-w-xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={globalSearch}
              onChange={e => setGlobalSearch(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && globalSearch.trim()) {
                  navigate('document-archive');
                }
              }}
              placeholder={ui.searchPlaceholder}
              className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
            />
          </div>

          <button
            type="button"
            onClick={() => setCatalogOpen(true)}
            className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 border border-indigo-200 dark:border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold shrink-0 cursor-pointer"
          >
            30 / 30 Баракчалар
          </button>
        </div>

        {/* Right Controls: Role Switcher, Language Switcher (KG/RU/UZ), Theme Toggle, Notifications */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Role Switcher */}
          <select
            value={role}
            onChange={e => setRole(e.target.value as UserRole)}
            aria-label="Role Switcher"
            className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-indigo-700 dark:text-indigo-300 cursor-pointer"
          >
            {(['TEACHER', 'DEPUTY_DIRECTOR', 'DIRECTOR', 'ADMIN'] as UserRole[]).map(r => (
              <option key={r} value={r}>
                {ROLE_LABELS[locale][r]}
              </option>
            ))}
          </select>

          {/* Language Switcher (KG default, RU, UZ) */}
          <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
            <Globe className="w-3.5 h-3.5 text-slate-500 ml-1.5 mr-1 hidden sm:block" />
            {(['kg', 'ru', 'uz'] as Locale[]).map(l => (
              <button
                key={l}
                type="button"
                onClick={() => setLocale(l)}
                className={`px-2 py-1 rounded-lg text-xs font-extrabold uppercase transition cursor-pointer ${
                  locale === l
                    ? 'bg-[#6366F1] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {l}
              </button>
            ))}
          </div>

          {/* Notifications Bell */}
          <button
            type="button"
            onClick={() => navigate('notifications')}
            className="relative p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
            title={PAGE_TITLES[locale].notifications}
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#EF4444] text-white text-[10px] font-extrabold flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          {/* Dark / Light Mode */}
          <button
            type="button"
            onClick={() => setDarkMode(!darkMode)}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
            title="Dark / Light Mode"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Layout Body: Collapsible Sidebar + Content Area */}
      <div className="flex-1 flex min-h-0">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={`hidden lg:flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-all duration-200 shrink-0 ${
            sidebarCollapsed ? 'w-20' : 'w-72'
          }`}
        >
          <div className="p-3 border-b border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => navigate('new-document')}
              className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] hover:opacity-95 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-indigo-500/20 cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span>{ui.createNewDoc}</span>}
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto p-3 space-y-5">
            {navGroups.map((group, gIdx) => (
              <div key={gIdx} className="space-y-1">
                {!sidebarCollapsed && (
                  <div className="px-2.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {group.groupTitle[locale]}
                  </div>
                )}
                {group.items.map(item => {
                  const Icon = item.icon;
                  const isActive = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.id)}
                      title={PAGE_TITLES[locale][item.id]}
                      className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                        isActive
                          ? 'bg-indigo-50 dark:bg-indigo-500/20 text-[#6366F1] dark:text-indigo-300 font-bold border border-indigo-200/70 dark:border-indigo-500/30'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#6366F1] dark:text-indigo-400' : ''}`} />
                        {!sidebarCollapsed && (
                          <span className="truncate text-left">{PAGE_TITLES[locale][item.id]}</span>
                        )}
                      </div>
                      {!sidebarCollapsed && item.badge !== undefined && item.badge > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 dark:bg-indigo-500/30 text-indigo-700 dark:text-indigo-200">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          {/* Footer info inside sidebar */}
          {!sidebarCollapsed && (
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-[11px] space-y-1">
              <div className="font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span>{ui.academicYear}</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-mono">● v1.0</span>
              </div>
              <div className="text-slate-500 dark:text-slate-400 text-[10px] leading-snug">
                {ui.edusphereReadyBadge}
              </div>
            </div>
          )}
        </aside>

        {/* Main Page Content Container */}
        <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-8">
          {/* Breadcrumb Bar */}
          <div className="px-4 lg:px-8 py-3 bg-white/60 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-700 dark:text-slate-300">EduApprove</span>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                {PAGE_TITLES[locale][activePage]}
              </span>
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 font-medium">
                {ui.originalTextPreserved}
              </span>
              <button
                type="button"
                onClick={() => setCatalogOpen(true)}
                className="md:hidden px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold"
              >
                30 Барак
              </button>
            </div>
          </div>

          <main className="flex-1 p-4 lg:p-8 max-w-[1600px] w-full mx-auto">{children}</main>
        </div>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 grid grid-cols-5 gap-1">
        {[
          { id: 'teacher-dashboard' as PageId, label: 'Башкы', icon: LayoutDashboard },
          { id: 'my-documents' as PageId, label: 'Документ', icon: FileText },
          { id: 'new-document' as PageId, label: 'Кошуу', icon: FilePlus2 },
          { id: 'review-center' as PageId, label: 'Текшерүү', icon: ClipboardCheck },
          { id: 'document-archive' as PageId, label: 'Архив', icon: Archive }
        ].map(m => {
          const Icon = m.icon;
          const active = activePage === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => navigate(m.id)}
              className={`flex flex-col items-center justify-center py-1 rounded-xl text-[10px] font-bold ${
                active ? 'text-[#6366F1] bg-indigo-50 dark:bg-indigo-500/20' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" />
              <span>{m.label}</span>
            </button>
          );
        })}
      </nav>

      {/* 30-Page Interactive Navigator Modal */}
      {catalogOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-5xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {ui.allPagesCatalog} (Section 25 — 30/30 Pages)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Каалаган баракчаны басып, анын толук UI/UX дизайнын жана интерактивдүү функцияларын текшериңиз
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCatalogOpen(false)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(Object.keys(PAGE_TITLES[locale]) as PageId[]).map(pid => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => {
                    navigate(pid);
                    setCatalogOpen(false);
                  }}
                  className={`p-3 rounded-2xl border text-left transition flex items-center justify-between gap-2 cursor-pointer ${
                    activePage === pid
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700/80 hover:border-indigo-400'
                  }`}
                >
                  <span className="text-xs font-bold leading-snug">{PAGE_TITLES[locale][pid]}</span>
                  <ChevronRight className="w-4 h-4 shrink-0 opacity-70" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications Stack */}
      <div className="fixed bottom-16 lg:bottom-6 right-4 z-50 space-y-2 max-w-sm w-full pointer-events-none">
        {toasts.map(tst => (
          <div
            key={tst.id}
            className={`pointer-events-auto p-4 rounded-2xl border shadow-xl flex items-start justify-between gap-3 backdrop-blur ${
              tst.variant === 'success'
                ? 'bg-emerald-950/95 border-emerald-500 text-emerald-100'
                : tst.variant === 'warning'
                ? 'bg-amber-950/95 border-amber-500 text-amber-100'
                : tst.variant === 'danger'
                ? 'bg-rose-950/95 border-rose-500 text-rose-100'
                : 'bg-slate-900/95 border-indigo-500 text-slate-100'
            }`}
          >
            <div className="space-y-0.5">
              <div className="text-xs font-extrabold">{tst.title}</div>
              {tst.description && <div className="text-[11px] opacity-90">{tst.description}</div>}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(tst.id)}
              className="text-xs opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
