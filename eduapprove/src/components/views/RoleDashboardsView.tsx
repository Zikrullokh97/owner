'use client';

import React from 'react';
import {
  FileText,
  CheckCircle2,
  Clock,
  RotateCcw,
  FileEdit,
  AlertTriangle,
  FilePlus2,
  Eye,
  Users,
  TrendingUp,
  HardDrive,
  Database,
  ShieldCheck,
  Bell,
  MessageSquare,
  Calendar,
  ArrowUpRight
} from 'lucide-react';
import { useEduApprove } from '@/context/EduApproveContext';
import { StatusBadge } from '@/components/StatusBadge';
import { QrAttendanceBridgeCard } from '@/components/QrAttendanceBridgeCard';
import { UI_TEXT } from '@/lib/i18n';

export const RoleDashboardsView: React.FC = () => {
  const {
    activePage,
    locale,
    navigate,
    documents,
    users,
    assignments,
    notifications,
    auditLogs,
    approveDocument,
    pushToast
  } = useEduApprove();

  const ui = UI_TEXT[locale];

  const totalDocs = documents.length;
  const approvedDocs = documents.filter(d => d.status === 'APPROVED').length;
  const inReviewDocs = documents.filter(
    d => d.status === 'SUBMITTED' || d.status === 'IN_REVIEW' || d.status === 'RESUBMITTED' || d.status === 'PENDING_DIRECTOR'
  ).length;
  const returnedDocs = documents.filter(d => d.status === 'RETURNED').length;
  const draftDocs = documents.filter(d => d.status === 'DRAFT').length;
  const overdueDocs = documents.filter(d => d.isOverdue).length;

  // 4. TEACHER DASHBOARD (Section 8)
  if (activePage === 'teacher-dashboard') {
    return (
      <div className="space-y-6">
        {/* Top Greeting Banner */}
        <div className="p-6 rounded-3xl bg-gradient-to-r from-[#6366F1] via-[#8B5CF6] to-[#3B82F6] text-white shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-white/20">
              {ui.academicYear} • Филология усулдук бирикмеси
            </span>
            <h1 className="text-xl lg:text-2xl font-extrabold">
              Саламатсызбы, Маматкодирова Айнура Закировна!
            </h1>
            <p className="text-xs text-indigo-100">
              Предмети: Кыргыз тили жана адабияты • Бекитилген завуч: Сулайманкулова Ф. С.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('new-document')}
            className="px-5 py-3 rounded-2xl bg-white text-[#6366F1] hover:bg-indigo-50 font-extrabold text-xs flex items-center gap-2 shadow-md shrink-0 cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>{ui.createNewDoc}</span>
          </button>
        </div>

        {/* 6 KPI Cards (Section 8) */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
          {[
            { label: 'Жалпы документтер', val: totalDocs, icon: FileText, color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-500/15 dark:text-indigo-300' },
            { label: 'Бекитилген', val: approvedDocs, icon: CheckCircle2, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/15 dark:text-emerald-300' },
            { label: 'Текшерүүдө', val: inReviewDocs, icon: Clock, color: 'text-blue-600 bg-blue-50 dark:bg-blue-500/15 dark:text-blue-300' },
            { label: 'Оңдоого кайтарылган', val: returnedDocs, icon: RotateCcw, color: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15 dark:text-amber-300' },
            { label: 'Караламалар', val: draftDocs, icon: FileEdit, color: 'text-slate-600 bg-slate-100 dark:bg-slate-800 dark:text-slate-300' },
            { label: 'Мөөнөтү өткөн', val: overdueDocs, icon: AlertTriangle, color: 'text-rose-600 bg-rose-50 dark:bg-rose-500/15 dark:text-rose-300' }
          ].map((kpi, i) => {
            const Icon = kpi.icon;
            return (
              <div
                key={i}
                className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{kpi.label}</span>
                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${kpi.color}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-extrabold text-slate-900 dark:text-white">{kpi.val}</div>
              </div>
            );
          })}
        </div>

        {/* Live Connected EduSphere ↔ EduApprove QR Attendance & Document Bridge */}
        <QrAttendanceBridgeCard />

        {/* Main Widgets Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Left 2 Cols: Latest Submitted Documents Table */}
          <div className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold text-sm">Акыркы жөнөтүлгөн документтер</h2>
              <button
                type="button"
                onClick={() => navigate('my-documents')}
                className="text-xs font-bold text-[#6366F1] hover:underline cursor-pointer"
              >
                Бардыгын көрүү →
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400">
                    <th className="py-2.5 pr-3">ID / Версия</th>
                    <th className="py-2.5 px-3">Документтин аталышы</th>
                    <th className="py-2.5 px-3">Класс / Мезгил</th>
                    <th className="py-2.5 px-3">Статус</th>
                    <th className="py-2.5 pl-3 text-right">Аракет</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {documents.map(doc => (
                    <tr key={doc.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 pr-3 font-mono font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        {doc.docNumber}
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px]">
                          v{doc.currentVersion}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-semibold text-slate-900 dark:text-white max-w-xs">
                        {doc.title}
                      </td>
                      <td className="py-3 px-3 text-slate-500 whitespace-nowrap">
                        {doc.grade} • {doc.period}
                      </td>
                      <td className="py-3 px-3">
                        <StatusBadge status={doc.status} isOverdue={doc.isOverdue} locale={locale} />
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => navigate('document-details', doc.id)}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-indigo-600 hover:text-white dark:bg-slate-800 text-xs font-bold transition cursor-pointer"
                        >
                          Ачуу
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Col: Status Chart, Upcoming Deadlines & Deputy Comments */}
          <div className="space-y-5">
            {/* Upcoming Deadlines */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-sm flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#6366F1]" />
                  <span>Жакынкы тапшыруу мөөнөттөрү</span>
                </h3>
                <button
                  type="button"
                  onClick={() => navigate('assignments')}
                  className="text-[11px] font-bold text-[#6366F1] cursor-pointer"
                >
                  Тапшырмалар
                </button>
              </div>
              {assignments.slice(0, 2).map(asg => (
                <div
                  key={asg.id}
                  className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                      Мөөнөтү: {asg.dueDate}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-bold">
                      {asg.isMandatory ? 'Милдеттүү' : 'Ыктыярдуу'}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{asg.title}</div>
                </div>
              ))}
            </div>

            {/* Deputy Director Latest Comments */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-3">
              <h3 className="font-extrabold text-sm flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-amber-500" />
                <span>Завучтун акыркы пикирлери</span>
              </h3>
              <div className="p-3.5 rounded-2xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-1.5 text-xs">
                <div className="flex items-center justify-between font-bold text-amber-900 dark:text-amber-200">
                  <span>Сулайманкулова Ф. С.</span>
                  <span className="font-mono text-[10px]">EDA-2026-000003</span>
                </div>
                <p className="text-amber-800 dark:text-amber-200/90 leading-relaxed">
                  «Жооптордун ачкычы (критерийлери) жана 3–4-варианттар кошулбай калган. Толуктап кайра жүктөңүз.»
                </p>
                <button
                  type="button"
                  onClick={() => navigate('document-details', 'doc-3')}
                  className="text-[11px] font-extrabold text-[#6366F1] hover:underline pt-1 cursor-pointer"
                >
                  Жаңы версия жүктөө →
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 5. DEPUTY DIRECTOR (ZAVUCH) DASHBOARD (Section 14)
  if (activePage === 'deputy-dashboard') {
    const queueDocs = documents.filter(
      d => d.status === 'SUBMITTED' || d.status === 'IN_REVIEW' || d.status === 'RESUBMITTED'
    );
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm">
          <div>
            <span className="text-xs font-extrabold text-[#6366F1]">ОКУУ БӨЛҮМҮНҮН БАШЧЫСЫ (ЗАВУЧ)</span>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Сулайманкулова Феруза Сабировна — Текшерүү жана Мониторинг Панели
            </h1>
            <p className="text-xs text-slate-500">
               🔒 Коопсуздук эрежеси: Завуч мугалимдин түпнуска файлын жашыруун өзгөртө албайт — бир гана комментарий менен бекитет же оңдоого кайтарат.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate('review-center')}
              className="px-4 py-2.5 rounded-xl bg-[#6366F1] text-white text-xs font-extrabold cursor-pointer"
            >
              Текшерүү борбору ({queueDocs.length})
            </button>
            <button
              type="button"
              onClick={() => navigate('assignments')}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
            >
              + Тапшырма берүү
            </button>
          </div>
        </div>

        {/* 6 KPI Cards (Section 14) */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
          {[
            { label: 'Бириктирилген мугалимдер', val: 54 },
            { label: 'Жаңы келгендер', val: documents.filter(d => d.status === 'SUBMITTED').length },
            { label: 'Текшерүүдө', val: queueDocs.length },
            { label: 'Бекитилген', val: approvedDocs },
            { label: 'Оңдоого кайтарылган', val: returnedDocs },
            { label: 'Мөөнөтү өткөн', val: overdueDocs }
          ].map((k, idx) => (
            <div
              key={idx}
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm"
            >
              <div className="text-xs text-slate-500">{k.label}</div>
              <div className="text-2xl font-extrabold mt-1">{k.val}</div>
            </div>
          ))}
        </div>

        {/* Live Connected EduSphere ↔ EduApprove QR Attendance & Document Bridge */}
        <QrAttendanceBridgeCard />

        {/* Fast Review Queue + Missing Teachers */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4">
            <h2 className="font-extrabold text-sm">Ыкчам текшерүү кезеги (Review Queue)</h2>
            <div className="space-y-3">
              {queueDocs.map(doc => (
                <div
                  key={doc.id}
                  className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-extrabold text-xs text-indigo-600 dark:text-indigo-400">
                        {doc.docNumber} (v{doc.currentVersion})
                      </span>
                      <StatusBadge status={doc.status} isOverdue={doc.isOverdue} locale={locale} />
                    </div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white">{doc.title}</div>
                    <div className="text-xs text-slate-500">
                      Мугалим: <strong>{doc.authorName}</strong> • Предмет: {doc.subject} ({doc.grade})
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => approveDocument(doc.id, 'Завуч тарабынан текшерилди жана бекитилди.')}
                      className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
                    >
                      Бекитүү
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('document-details', doc.id)}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                    >
                      Көрүү & Пикир
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Teachers who haven't submitted & Reminder button */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4">
            <h2 className="font-extrabold text-sm">Документ тапшыра элек мугалимдер</h2>
            <div className="space-y-2.5 text-xs">
              {[
                { name: 'Турдалиев А. А.', subj: 'Дене тарбия', due: 'II чейрек КТП (2 күн кечикти)' },
                { name: 'Закиржанов Н. И.', subj: 'Чет тили', due: 'Текшерүү иши (Мөөнөтү эртең)' },
                { name: 'Эгамбердиева З. А.', subj: 'Биология', due: 'Ачык сабактын иштелмеси' }
              ].map((t, i) => (
                <div
                  key={i}
                  className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{t.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {t.subj} • {t.due}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      pushToast({
                        title: `Эскертме жөнөтүлдү: ${t.name}`,
                        description: t.due,
                        variant: 'info'
                      })
                    }
                    className="px-2.5 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-[#6366F1] dark:text-indigo-300 font-bold text-[11px] cursor-pointer"
                  >
                    Эскертүү
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 6. DIRECTOR DASHBOARD (Section 6 & 20)
  if (activePage === 'director-dashboard') {
    const pendingDirectorDocs = documents.filter(d => d.status === 'PENDING_DIRECTOR');
    return (
      <div className="space-y-6">
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-extrabold text-violet-600 dark:text-violet-400">
              МЕКТЕП ДИРЕКТОРУНУН БАШКАРУУ ПАНЕЛИ
            </span>
            <h1 className="text-xl font-extrabold">
              Турсунбаев Бахтияр Каримович — Мектеп боюнча жалпы көзөмөл
            </h1>
            <p className="text-xs text-slate-500">
              Бекитилген КТП, чейректик/жылдык отчёттор жана билим сапатынын анализдери боюнча акыркы тастыктоо жана аналитика.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate('analytics')}
              className="px-4 py-2.5 rounded-xl bg-[#6366F1] text-white text-xs font-extrabold cursor-pointer"
            >
              Толук аналитика (18)
            </button>
            <button
              type="button"
              onClick={() => navigate('document-archive')}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
            >
              Электрондук архив (14)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Бекитилген документтер үлүшү', val: '88.4%', sub: 'Formula: Approved / Total Submitted × 100' },
            { label: 'Өз убагында тапшыруу', val: '92.1%', sub: 'Formula: OnTime / Total × 100' },
            { label: 'Орточо текшерүү убактысы', val: '4.2 саат', sub: 'Formula: AVG(approvedAt - submittedAt)' },
            { label: 'Директордун бекитүүсүн күтүүдө', val: String(pendingDirectorDocs.length), sub: 'КТП жана Чейректик отчёттор' }
          ].map((m, i) => (
            <div
              key={i}
              className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-1"
            >
              <div className="text-xs text-slate-500 font-semibold">{m.label}</div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white">{m.val}</div>
              <div className="text-[10px] font-mono text-slate-400">{m.sub}</div>
            </div>
          ))}
        </div>

        {/* Live Connected EduSphere ↔ EduApprove QR Attendance & Document Bridge */}
        <QrAttendanceBridgeCard />

        {/* Documents awaiting Director's Final Approval */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4">
          <h2 className="font-extrabold text-sm">
            Директордун акыркы бекитүүсүн талап кылган документтер (PENDING_DIRECTOR)
          </h2>
          {pendingDirectorDocs.length === 0 ? (
            <div className="text-xs text-slate-500 py-4">Учурда күтүүдөгү документтер жок.</div>
          ) : (
            pendingDirectorDocs.map(doc => (
              <div
                key={doc.id}
                className="p-4 rounded-2xl bg-violet-50/60 dark:bg-violet-500/10 border border-violet-200 dark:border-violet-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-xs text-violet-700 dark:text-violet-300">
                      {doc.docNumber}
                    </span>
                    <StatusBadge status={doc.status} locale={locale} />
                  </div>
                  <div className="font-bold text-sm">{doc.title}</div>
                  <div className="text-xs text-slate-500">
                    Мугалим: {doc.authorName} • Завуч тастыктаган: {doc.reviewerName}
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => approveDocument(doc.id, 'Директор тарабынан акыркы бекитүү берилди.')}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
                  >
                    Акыркы бекитүү + QR генерациялоо
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('document-details', doc.id)}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Көрүү
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // 7. ADMIN DASHBOARD (Section 6)
  if (activePage === 'admin-dashboard') {
    return (
      <div className="space-y-6">
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
              СИСТЕМАЛЫК АДМИНИСТРАТОР & КООПСУЗДУК ПАНЕЛИ
            </span>
            <h1 className="text-xl font-extrabold">
              Кадыров Эрлан Токтосунович — Инфраструктура, Колдонуучулар жана Аудит
            </h1>
            <p className="text-xs text-slate-500">
              🔒 RBAC чектөөсү: Администратор техникалык жөндөөлөрдү башкарат, бирок педагогикалык документтерди өз алдынча беките албайт.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate('user-management')}
              className="px-4 py-2.5 rounded-xl bg-[#6366F1] text-white text-xs font-extrabold cursor-pointer"
            >
              Колдонуучулар ({users.length})
            </button>
            <button
              type="button"
              onClick={() => navigate('audit-log')}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
            >
              Аудит журналы ({auditLogs.length})
            </button>
          </div>
        </div>

        {/* Storage, Backup, PostgreSQL & Security Status Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>MinIO / S3 Private Storage</span>
              <HardDrive className="w-4 h-4 text-indigo-500" />
            </div>
            <div className="text-2xl font-extrabold">14.8 GB / 500 GB</div>
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
              ● Signed URLs (15m TTL) • SHA-256 Active
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>PostgreSQL + Automated Backup</span>
              <Database className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-extrabold">03:00 AM Daily</div>
            <div className="text-[11px] text-slate-500">
              Акыркы резервдик көчүрмө: 2026-11-28 03:00 (Ийгиликтүү)
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Tenant Isolation (schoolId)</span>
              <ShieldCheck className="w-4 h-4 text-blue-500" />
            </div>
            <div className="text-2xl font-extrabold">100% Isolated</div>
            <div className="text-[11px] text-slate-500">
              ClamAV Malware Scan • CSRF/XSS/CSP Headers
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>EduSphere Pro Integration</span>
              <ArrowUpRight className="w-4 h-4 text-violet-500" />
            </div>
            <div className="text-2xl font-extrabold">QR Bridge Connected</div>
            <div className="text-[11px] text-slate-500">
              Мугалимдер, QR давомат жана документтер синхрондоштурулду
            </div>
          </div>
        </div>

        {/* Live Connected EduSphere ↔ EduApprove QR Attendance & Document Bridge */}
        <QrAttendanceBridgeCard />
      </div>
    );
  }

  return null;
};
