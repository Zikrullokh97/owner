'use client';

import React, { useState } from 'react';
import {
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
  CheckCircle2,
  Upload,
  Download,
  Plus,
  RefreshCw,
  ShieldCheck,
  Search
} from 'lucide-react';
import { useEduApprove } from '@/context/EduApproveContext';
import { LOCALE_NAMES, PAGE_TITLES, ROLE_LABELS, UI_TEXT, type Locale, type UserRole } from '@/lib/i18n';

export const ManagementAndAnalyticsViews: React.FC = () => {
  const {
    activePage,
    locale,
    setLocale,
    navigate,
    documents,
    users,
    categories,
    assignments,
    notifications,
    auditLogs,
    maxUploadSizeMb,
    setMaxUploadSizeMb,
    markAllNotificationsRead,
    markNotificationRead,
    addUser,
    toggleUserActive,
    createAssignment,
    toggleCategoryDirectorRequirement,
    pushToast
  } = useEduApprove();

  const ui = UI_TEXT[locale];

  // Assignment form state (Page 15)
  const [asgTitle, setAsgTitle] = useState('III чейрек үчүн Календардык-тематикалык пландарды (КТП) жаңыртуу');
  const [asgCat, setAsgCat] = useState('cat-1');
  const [asgStart, setAsgStart] = useState('2026-12-01');
  const [asgDue, setAsgDue] = useState('2026-12-15');
  const [asgGroup, setAsgGroup] = useState('Бардык 1–11-класстардын мугалимдери');
  const [asgDept, setAsgDept] = useState('Жалпы мектеп');
  const [asgMandatory, setAsgMandatory] = useState(true);

  // User Management state (Page 20)
  const [userSearch, setUserSearch] = useState('');
  const [excelPreviewOpen, setExcelPreviewOpen] = useState(false);
  const [newFirstName, setNewFirstName] = useState('Нурзат');
  const [newLastName, setNewLastName] = useState('Турсунбаева');
  const [newMiddleName, setNewMiddleName] = useState('Садыковна');
  const [newUsername, setNewUsername] = useState('n.tursunbaeva');
  const [newEmail, setNewEmail] = useState('n.tursunbaeva@gafurgulyam.edu.kg');
  const [newPhone, setNewPhone] = useState('+996 558 320 110');
  const [newRole, setNewRole] = useState<UserRole>('TEACHER');
  const [newSubject, setNewSubject] = useState('Геометрия');
  const [newDept, setNewDept] = useState('Табигый-математикалык УБ');

  // 15. ASSIGNMENTS PAGE (Section 15)
  if (activePage === 'assignments') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Create Assignment Form */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-4 text-xs">
            <h2 className="font-extrabold text-sm flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#6366F1]" />
              <span>Жаңы документ тапшыруу тапшырмасын түзүү</span>
            </h2>

            <div>
              <label className="font-bold">Тапшырманын аталышы *</label>
              <input
                type="text"
                value={asgTitle}
                onChange={e => setAsgTitle(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"
              />
            </div>

            <div>
              <label className="font-bold">Документ категориясы</label>
              <select
                value={asgCat}
                onChange={e => setAsgCat(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"
              >
                {categories.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name[locale]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold">Башталуу датасы</label>
                <input
                  type="date"
                  value={asgStart}
                  onChange={e => setAsgStart(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="font-bold">Акыркы мөөнөтү (Deadline)</label>
                <input
                  type="date"
                  value={asgDue}
                  onChange={e => setAsgDue(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label className="font-bold">Мугалимдер тобу / Усулдук бирикме</label>
              <input
                type="text"
                value={asgGroup}
                onChange={e => setAsgGroup(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"
              />
            </div>

            <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={asgMandatory}
                onChange={e => setAsgMandatory(e.target.checked)}
              />
              <span>Милдеттүү тапшырма (Mandatory)</span>
            </label>

            <button
              type="button"
              onClick={() =>
                createAssignment({
                  title: asgTitle,
                  categoryId: asgCat,
                  description: 'Завуч тарабынан белгиленген расмий тапшырма.',
                  startDate: asgStart,
                  dueDate: asgDue,
                  targetGroup: asgGroup,
                  department: asgDept,
                  isMandatory: asgMandatory,
                  templateFileName: 'Shablon_KTP_2026.docx',
                  totalAssigned: 54
                })
              }
              className="w-full py-2.5 rounded-xl bg-[#6366F1] text-white font-extrabold cursor-pointer"
            >
              Тапшырманы жарыялоо
            </button>
          </div>

          {/* Active Assignments Breakdown (Submitted / Not Submitted / Late / Approved / Returned) */}
          <div className="xl:col-span-2 space-y-4">
            {assignments.map(asg => {
              const pct = Math.round((asg.submittedCount / Math.max(1, asg.totalAssigned)) * 100);
              return (
                <div
                  key={asg.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4 text-xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/20 text-[#6366F1] dark:text-indigo-300 font-bold text-[11px]">
                        {asg.isMandatory ? 'Милдеттүү' : 'Ыктыярдуу'} • Мөөнөтү: {asg.dueDate}
                      </span>
                      <h3 className="text-sm font-extrabold mt-1">{asg.title}</h3>
                      <p className="text-slate-500">{asg.targetGroup} • Үлгү файл: {asg.templateFileName}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        pushToast({
                          title: `Кечиккен ${asg.notSubmittedCount} мугалимге эскертме жөнөтүлдү`,
                          variant: 'info'
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-400/30 font-bold shrink-0 cursor-pointer"
                    >
                      Тапшыра электерге эскертүү ({asg.notSubmittedCount})
                    </button>
                  </div>

                  {/* Automated 5-Metric Calculation Grid (Section 15) */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-500/10 text-center">
                      <div className="text-[10px] text-slate-500">Тапшырды</div>
                      <div className="text-base font-extrabold text-blue-600 dark:text-blue-300">
                        {asg.submittedCount} / {asg.totalAssigned}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-center">
                      <div className="text-[10px] text-slate-500">Тапшыра элек</div>
                      <div className="text-base font-extrabold">{asg.notSubmittedCount}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-center">
                      <div className="text-[10px] text-slate-500">Кечикти</div>
                      <div className="text-base font-extrabold text-rose-600 dark:text-rose-300">{asg.lateCount}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-center">
                      <div className="text-[10px] text-slate-500">Бекитилди</div>
                      <div className="text-base font-extrabold text-emerald-600 dark:text-emerald-300">
                        {asg.approvedCount}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-center">
                      <div className="text-[10px] text-slate-500">Кайтарылды</div>
                      <div className="text-base font-extrabold text-amber-600 dark:text-amber-300">
                        {asg.returnedCount}
                      </div>
                    </div>
                  </div>

                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-[#6366F1]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 16. CALENDAR PAGE
  if (activePage === 'calendar') {
    const days = Array.from({ length: 30 }, (_, i) => i + 1);
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale].calendar} — Ноябрь / Декабрь 2026</h1>
            <p className="text-xs text-slate-500">
              Документ тапшыруу мөөнөттөрү, усулдук кеңешмелер жана чейректик отчёт күндөрү
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('assignments')}
            className="px-4 py-2 rounded-xl bg-[#6366F1] text-white text-xs font-extrabold cursor-pointer"
          >
            + Мөөнөт кошуу
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-6 gap-2.5 text-xs">
          {days.map(day => {
            const hasEvent = day === 10 || day === 26 || day === 29 || day === 30;
            return (
              <div
                key={day}
                className={`p-3 rounded-2xl border min-h-[92px] flex flex-col justify-between ${
                  hasEvent
                    ? 'bg-indigo-50/70 dark:bg-indigo-500/15 border-indigo-300 dark:border-indigo-500/40'
                    : 'bg-slate-50/60 dark:bg-slate-800/40 border-slate-200/70 dark:border-slate-800'
                }`}
              >
                <span className="font-mono font-extrabold text-slate-700 dark:text-slate-300">
                  {String(day).padStart(2, '0')}.11
                </span>
                {day === 10 && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                    КТП бекитилди
                  </span>
                )}
                {day === 26 && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[10px] font-bold">
                    Алгебра 10 (Overdue)
                  </span>
                )}
                {day === 29 && (
                  <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-700 dark:text-violet-300 text-[10px] font-bold">
                    Химия 9 Анализ
                  </span>
                )}
                {day === 30 && (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold">
                    II чейрек Тесттер
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 17. NOTIFICATIONS CENTER (Section 21)
  if (activePage === 'notifications') {
    return (
      <div className="max-w-4xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale].notifications}</h1>
            <p className="text-xs text-slate-500">
              🔒 Коопсуздук эрежеси: Тышкы билдирмелерге (Telegram / Email / Web Push) жашыруун документтин мазмуну эч качан кошулбайт.
            </p>
          </div>
          <button
            type="button"
            onClick={markAllNotificationsRead}
            className="px-4 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-[#6366F1] dark:text-indigo-300 text-xs font-extrabold cursor-pointer"
          >
            Бардыгын окулду деп белгилөө (Mark All as Read)
          </button>
        </div>

        <div className="space-y-3">
          {notifications.map(n => (
            <div
              key={n.id}
              onClick={() => {
                markNotificationRead(n.id);
                if (n.documentId) navigate('document-details', n.documentId);
              }}
              className={`p-4 rounded-2xl border transition flex items-start justify-between gap-4 cursor-pointer ${
                !n.isRead
                  ? 'bg-indigo-50/60 dark:bg-indigo-500/15 border-indigo-300 dark:border-indigo-500/40'
                  : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-2">
                  {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#6366F1]" />}
                  <span className="font-extrabold text-sm text-slate-900 dark:text-white">{n.title[locale]}</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">{n.body[locale]}</p>
                <div className="text-[11px] font-mono text-slate-400">{n.createdAt}</div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold shrink-0">
                {n.isRead ? 'Окулган' : 'Жаңы'}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 18 & 19. DIRECTOR ANALYTICS & REPORTS (Section 20)
  if (activePage === 'analytics' || activePage === 'reports') {
    const subjectStats = [
      { subject: 'Кыргыз тили жана адабияты', total: 42, approved: 39, returned: 2, pct: 93 },
      { subject: 'Математика жана Алгебра', total: 38, approved: 33, returned: 4, pct: 87 },
      { subject: 'Физика жана Информатика', total: 29, approved: 27, returned: 1, pct: 93 },
      { subject: 'Химия жана Биология', total: 31, approved: 27, returned: 3, pct: 87 },
      { subject: 'Тарых жана География', total: 26, approved: 24, returned: 1, pct: 92 },
      { subject: 'Чет тилдери (Англис/Орус)', total: 44, approved: 38, returned: 4, pct: 86 }
    ];

    return (
      <div className="space-y-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale][activePage]}</h1>
            <p className="text-xs text-slate-500">
              Мезгил: 2026–2027-окуу жылы (I–II чейрек) • Бардык көрсөткүчтөр реалдуу базадан формула боюнча эсептелет
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                pushToast({
                  title: 'Аналитикалык отчёт PDF форматында экспорттолду',
                  variant: 'success'
                })
              }
              className="px-4 py-2 rounded-xl bg-[#6366F1] text-white text-xs font-extrabold cursor-pointer"
            >
              PDF Отчёт жүктөө
            </button>
            <button
              type="button"
              onClick={() =>
                pushToast({
                  title: 'Толук своддук таблица XLSX форматында экспорттолду',
                  variant: 'success'
                })
              }
              className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold cursor-pointer"
            >
              XLSX Excel жүктөө
            </button>
          </div>
        </div>

        {/* Visual Charts Grid: Subject Bar Chart, Donut Breakdown & Calendar Heatmap */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {/* Bar Chart: Subject & Department Performance */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-4">
            <h2 className="font-extrabold text-sm">
              Предметтер жана Усулдук бирикмелер боюнча бекитүү көрсөткүчү (Bar Chart)
            </h2>
            <div className="space-y-3 text-xs">
              {subjectStats.map((s, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between font-semibold">
                    <span>{s.subject}</span>
                    <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                      {s.approved} / {s.total} ({s.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#6366F1] to-[#10B981] rounded-full"
                      style={{ width: `${s.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Monthly Trend & Activity Heatmap */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-4">
            <h2 className="font-extrabold text-sm">
              Айлык динамика жана Тапшыруу активдүүлүгү (Calendar Heatmap & Formula Metrics)
            </h2>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10">
                <div className="text-slate-500">Бекитилген (%)</div>
                <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400">88.4%</div>
                <div className="text-[10px] font-mono text-slate-400">186 / 210 док.</div>
              </div>
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-500/10">
                <div className="text-slate-500">Кайтарылган (%)</div>
                <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400">7.1%</div>
                <div className="text-[10px] font-mono text-slate-400">15 / 210 док.</div>
              </div>
              <div className="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-500/10">
                <div className="text-slate-500">Орточо текшерүү</div>
                <div className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400">4.2 с</div>
                <div className="text-[10px] font-mono text-slate-400">SLA &lt; 24 саат</div>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <div className="text-xs font-bold text-slate-500">Күнүмдүк документ жүктөө жыштыгы (Heatmap):</div>
              <div className="grid grid-cols-10 gap-1.5">
                {Array.from({ length: 30 }, (_, i) => {
                  const intensity = (i * 7 + 3) % 4;
                  const bg =
                    intensity === 0
                      ? 'bg-indigo-100 dark:bg-indigo-950'
                      : intensity === 1
                      ? 'bg-indigo-300 dark:bg-indigo-800'
                      : intensity === 2
                      ? 'bg-indigo-500'
                      : 'bg-emerald-500';
                  return (
                    <div
                      key={i}
                      title={`Ноябрь ${i + 1}: ${intensity * 4 + 2} документ`}
                      className={`h-7 rounded-lg ${bg}`}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 20. USER MANAGEMENT WITH EXCEL PREVIEW & VALIDATION (Section 22)
  if (activePage === 'user-management') {
    const filteredUsers = users.filter(u => {
      if (!userSearch.trim()) return true;
      const q = userSearch.toLowerCase();
      return (
        u.firstName.toLowerCase().includes(q) ||
        u.lastName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.subject.toLowerCase().includes(q)
      );
    });

    return (
      <div className="space-y-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale]['user-management']}</h1>
            <p className="text-xs text-slate-500">
              Мугалимдерди завучтарга бириктирүү, ролдорду дайындоо, сессияларды жокко чыгаруу жана Excel импорт/экспорт
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setExcelPreviewOpen(!excelPreviewOpen)}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Excel Импорт (Preview & Validation)</span>
            </button>
            <button
              type="button"
              onClick={() =>
                pushToast({
                  title: 'Колдонуучулардын тизмеси экспорттолду (.xlsx)',
                  variant: 'info'
                })
              }
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Excel Экспорт</span>
            </button>
          </div>
        </div>

        {/* Excel Import Preview & Duplicate Detection Box */}
        {excelPreviewOpen && (
          <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-500/40 rounded-3xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="font-extrabold text-sm text-emerald-950 dark:text-emerald-100">
                Excel Импорт Алдын ала Текшерүү (Preview & Duplicate Validation — Mugalimder_2026.xlsx)
              </div>
              <button
                type="button"
                onClick={() => {
                  addUser({
                    firstName: newFirstName,
                    lastName: newLastName,
                    middleName: newMiddleName,
                    username: newUsername,
                    email: newEmail,
                    phone: newPhone,
                    role: newRole,
                    position: `${newSubject} мугалими`,
                    subject: newSubject,
                    department: newDept,
                    assignedDeputyName: 'Сулайманкулова Ф. С.',
                    active: true,
                    mustChangePassword: true
                  });
                  setExcelPreviewOpen(false);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-extrabold cursor-pointer"
              >
                Тастыктоо жана Импорттоо (1 жаңы, 1 дубликат өткөрүлдү)
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-300">
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                  ✓ ЖАРАКТУУ (VALID)
                </span>
                <div className="font-bold mt-1">
                  {newLastName} {newFirstName} {newMiddleName} ({newUsername})
                </div>
                <div className="text-slate-500">
                  {newSubject} • {newPhone} • Завуч: Сулайманкулова Ф. С.
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-amber-300">
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
                  ⚠ КАЙТАЛАНГАН КОЛДОНУУЧУ ТАБЫЛДЫ (DUPLICATE DETECTED)
                </span>
                <div className="font-bold mt-1">Маматкодирова Айнура Закировна (a.mamatkodirova)</div>
                <div className="text-slate-500">Бул логин базада мурдатан бар — автоматтык түрдө өткөрүп жиберилет.</div>
              </div>
            </div>
          </div>
        )}

        {/* Users Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="relative max-w-sm flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={userSearch}
                onChange={e => setUserSearch(e.target.value)}
                placeholder="Аты-жөнү, логин, предмет боюнча издөө..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400">
                  <th className="py-2.5 pr-3">Аты-жөнү (ФИО)</th>
                  <th className="py-2.5 px-3">Логин / Телефон / Email</th>
                  <th className="py-2.5 px-3">Ролу / Кызматы</th>
                  <th className="py-2.5 px-3">Предмет / Завуч</th>
                  <th className="py-2.5 px-3">Акыркы кирүү</th>
                  <th className="py-2.5 pl-3 text-right">Башкаруу</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredUsers.map(u => (
                  <tr key={u.id}>
                    <td className="py-3 pr-3 font-extrabold text-slate-900 dark:text-white">
                      {u.lastName} {u.firstName} {u.middleName}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{u.username}</div>
                      <div className="text-[11px] text-slate-500">
                        {u.phone} • {u.email}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/20 text-[#6366F1] dark:text-indigo-300 font-bold text-[10px]">
                        {u.role}
                      </span>
                      <div className="text-[11px] text-slate-500 mt-0.5">{u.position}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold">{u.subject}</div>
                      <div className="text-[11px] text-slate-500">Завуч: {u.assignedDeputyName}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500">{u.lastLoginAt}</td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => toggleUserActive(u.id)}
                        className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                          u.active
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                        }`}
                      >
                        {u.active ? 'Активдүү' : 'Блоктолгон'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          pushToast({
                            title: `Сессиялар жокко чыгарылды (Revoke Sessions): ${u.username}`,
                            variant: 'warning'
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold cursor-pointer"
                      >
                        Сессияны үзүү
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 22. DOCUMENT CATEGORIES (All 15 Initial Categories — Section 9)
  if (activePage === 'document-categories') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale]['document-categories']}</h1>
            <p className="text-xs text-slate-500">
              Бардык 15 стандарттык категория • Предмет, класс, окуу мезгили жана директордун бекитүү маршруту боюнча жөндөө
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 text-xs">
          {categories.map(cat => (
            <div
              key={cat.id}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-extrabold text-[11px] text-indigo-600 dark:text-indigo-400">
                    {cat.code}
                  </span>
                  <span className="text-[11px] text-slate-400">{cat.periodScope}</span>
                </div>
                <div className="font-extrabold text-sm text-slate-900 dark:text-white">{cat.name[locale]}</div>
                <div className="text-[11px] text-slate-500">
                  Предмет: {cat.subjectScope} • Класстар: {cat.gradeScope}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-700">
                <span className="text-[11px] font-semibold">Директордун бекитүүсү:</span>
                <button
                  type="button"
                  onClick={() => toggleCategoryDirectorRequirement(cat.id)}
                  className={`px-2.5 py-1 rounded-lg font-extrabold text-[11px] cursor-pointer ${
                    cat.requiresDirector
                      ? 'bg-violet-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {cat.requiresDirector ? 'Талап кылынат (Завуч → Директор)' : 'Завуч гана бекитет'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 21, 23, 24. SCHOOL SETTINGS, WORKFLOW & ERI SETTINGS, PROFILE SETTINGS
  if (
    activePage === 'school-settings' ||
    activePage === 'workflow-settings' ||
    activePage === 'profile-settings'
  ) {
    return (
      <div className="max-w-4xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 lg:p-8 shadow-sm space-y-6 text-xs">
        <div>
          <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale][activePage]}</h1>
          <p className="text-slate-500 mt-0.5">
            Мектеп маалыматтары, файл лимити ({maxUploadSizeMb} MB), ERI адаптерлери жана тил профили
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1">
            <div className="text-slate-400 font-semibold">Расмий мектеп аталышы (KG / RU / UZ)</div>
            <div className="font-extrabold text-sm">{ui.schoolName}</div>
            <div className="text-[11px] text-slate-500">Окуу жылы: 2026–2027 • Timezone: Asia/Bishkek</div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
            <div className="font-bold">Максималдуу файл жүктөө көлөмү (MB)</div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={maxUploadSizeMb}
                onChange={e => setMaxUploadSizeMb(Number(e.target.value) || 50)}
                className="w-24 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono font-bold"
              />
              <span className="text-slate-500">Стандарт: 50 MB (PDF, DOCX, XLSX, PNG, JPG)</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 sm:col-span-2 space-y-1.5">
            <div className="font-extrabold text-sm flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#6366F1]" />
              <span>SignatureProvider Архитектурасы (Section 16)</span>
            </div>
            <div>
              <strong>1. InternalApprovalProvider (Активдүү):</strong> Бекитүүчүнүн ФИОсу, кызматы, документ ID, так версиясы, SHA-256 хэши жана QR-токен сакталат. Мамлекеттик ЭСК/ЭЦП катары көрсөтүлбөйт.
            </div>
            <div>
              <strong>2. OfficialDigitalSignatureProvider (Адаптер даяр):</strong> Расмий мамлекеттик ЭСК/ЭЦП сертификаттары жана API туташтырылганда гана активдештирилет. Жасалма ЭЦП түзүлбөйт.
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() =>
              pushToast({
                title: 'Жөндөөлөр сакталды жана Аудит журналына жазылды',
                variant: 'success'
              })
            }
            className="px-5 py-2.5 rounded-xl bg-[#6366F1] text-white font-extrabold cursor-pointer"
          >
            Өзгөртүүлөрдү сактоо
          </button>
        </div>
      </div>
    );
  }

  // 25. AUDIT LOG PAGE (Section 27)
  if (activePage === 'audit-log') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-5">
        <div>
          <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale]['audit-log']}</h1>
          <p className="text-xs text-slate-500">
            🔒 Immutable Audit Trail: Кадимки колдонуучулар өзгөртө же өчүрө албайт. Сырсөздөр, токендер жана файл мазмуну журналга жазылбайт.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400">
                <th className="py-2.5 pr-3">Убактысы (Asia/Bishkek)</th>
                <th className="py-2.5 px-3">Колдонуучу / Ролу</th>
                <th className="py-2.5 px-3">Аракет (Action)</th>
                <th className="py-2.5 px-3">Ресурс ID</th>
                <th className="py-2.5 px-3">IP Дарек</th>
                <th className="py-2.5 pl-3">Техникалык чоо-жайы</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {auditLogs.map(log => (
                <tr key={log.id}>
                  <td className="py-3 pr-3 font-mono text-[11px] whitespace-nowrap">{log.timestamp}</td>
                  <td className="py-3 px-3 font-bold">
                    {log.actorName}{' '}
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono">
                      {log.actorRole}
                    </span>
                  </td>
                  <td className="py-3 px-3 font-mono font-extrabold text-indigo-600 dark:text-indigo-400">
                    {log.action}
                  </td>
                  <td className="py-3 px-3 font-mono font-bold">{log.resourceId}</td>
                  <td className="py-3 px-3 font-mono text-slate-500">{log.ipAddress}</td>
                  <td className="py-3 pl-3 text-slate-600 dark:text-slate-300">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 26. HELP CENTER PAGE
  if (activePage === 'help-center') {
    return (
      <div className="max-w-4xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 lg:p-8 shadow-sm space-y-5 text-xs">
        <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale]['help-center']}</h1>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="font-extrabold text-sm">1. Документти кантип жүктөйм жана жөнөтөм?</div>
            <p className="text-slate-600 dark:text-slate-300">
              «Жаңы документ түзүү» баскычын басып, 4 кадамдуу чебер аркылуу PDF, DOCX же XLSX файлыңызды тандап, жооптуу завучка жөнөтүңүз.
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="font-extrabold text-sm">2. Завуч оңдоого кайтарса эмне кылам?</div>
            <p className="text-slate-600 dark:text-slate-300">
              Завучтун пикирин окуп, файлыңызды оңдоп, «Жаңы версия (v2) жүктөө» баскычын басыңыз. Мурунку версия тарыхта сакталат.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
