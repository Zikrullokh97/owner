'use client';

import React, { useState } from 'react';
import {
  FileCheck2,
  ShieldCheck,
  QrCode,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  User,
  HelpCircle,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
  AlertOctagon,
  ServerCrash,
  RefreshCw,
  Building2,
  FileText,
  Sparkles,
  Globe
} from 'lucide-react';
import { useEduApprove } from '@/context/EduApproveContext';
import { LOCALE_NAMES, PAGE_TITLES, ROLE_LABELS, UI_TEXT, type Locale, type PageId, type UserRole } from '@/lib/i18n';
import { StatusBadge } from '@/components/StatusBadge';
import { QrAttendanceBridgeCard } from '@/components/QrAttendanceBridgeCard';

export const PublicAndAuthViews: React.FC = () => {
  const {
    activePage,
    locale,
    setLocale,
    role,
    setRole,
    navigate,
    documents,
    selectedDocId,
    pushToast
  } = useEduApprove();

  const [loginIdentifier, setLoginIdentifier] = useState('a.mamatkodirova@gafurgulyam.edu.kg');
  const [loginPassword, setLoginPassword] = useState('EduApprove#2026');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [requireFirstLoginChange, setRequireFirstLoginChange] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  const [resetEmail, setResetEmail] = useState('a.mamatkodirova@gafurgulyam.edu.kg');
  const [resetSent, setResetSent] = useState(false);

  const [verifyTokenInput, setVerifyTokenInput] = useState('vrf_2026_gg_ktp11_9f8a7c6b5d4e3f2a');
  const [simulateRevoked, setSimulateRevoked] = useState(false);

  const ui = UI_TEXT[locale];

  // 1. LANDING PAGE
  if (activePage === 'landing') {
    return (
      <div className="space-y-8">
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0F172A] via-[#1E1B4B] to-[#312E81] text-white p-8 lg:p-12 shadow-2xl border border-indigo-500/30">
          <div className="max-w-3xl space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
              <span>Кыргыз Республикасынын жалпы билим берүү мектептери үчүн • EdTech SaaS</span>
            </div>
            <h1 className="text-3xl lg:text-5xl font-extrabold tracking-tight leading-tight">
              EduApprove — Электрондук документ жүгүртүү жана QR бекитүү платформасы
            </h1>
            <p className="text-sm lg:text-base text-indigo-100/90 leading-relaxed">
              Кагаз түрүндөгү КТП, күнүмдүк сабак пландарын, чейректик отчётторду жана усулдук иштелмелерди
              толук санариптик форматка өткөрүңүз. Мугалим жүктөйт → Завуч текшерет → Директор бекитет →
              Уникалдуу ID (`EDA-2026-000001`), SHA-256 хэш жана QR-код менен электрондук архивге сакталат.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('teacher-dashboard')}
                className="px-5 py-3 rounded-2xl bg-[#6366F1] hover:bg-indigo-500 text-white font-extrabold text-sm flex items-center gap-2 shadow-lg shadow-indigo-600/30 cursor-pointer"
              >
                <span>Платформага кирүү (Демо)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate('login')}
                className="px-5 py-3 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-sm cursor-pointer"
              >
                2. Авторизация барагы (Login)
              </button>
              <button
                type="button"
                onClick={() => navigate('public-qr-verify')}
                className="px-5 py-3 rounded-2xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-bold text-sm flex items-center gap-2 cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                <span>27. Ачык QR текшерүү</span>
              </button>
            </div>
          </div>
        </section>

        {/* 4 Roles Quick Launch Cards */}
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {(
            [
              {
                r: 'TEACHER' as UserRole,
                page: 'teacher-dashboard' as PageId,
                desc: '4-кадамдуу документ жүктөө, каралама, завучтун комментарийлери жана QR PDF жүктөп алуу.'
              },
              {
                r: 'DEPUTY_DIRECTOR' as UserRole,
                page: 'deputy-dashboard' as PageId,
                desc: 'Текшерүү кезеги, версияларды салыштыруу, тапшырма берүү, бекитүү же оңдоого кайтаруу.'
              },
              {
                r: 'DIRECTOR' as UserRole,
                page: 'director-dashboard' as PageId,
                desc: 'Мектеп аналитикасы, предметтер жана усулдук бирикмелер боюнча көрсөткүчтөр, акыркы бекитүү.'
              },
              {
                r: 'ADMIN' as UserRole,
                page: 'admin-dashboard' as PageId,
                desc: 'Колдонуучулар, Excel импорт, 15 категория, Аудит журналы, MinIO S3 жана резервдик көчүрмө.'
              }
            ] as const
          ).map(card => (
            <div
              key={card.r}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <span className="px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-indigo-50 dark:bg-indigo-500/15 text-[#6366F1] dark:text-indigo-300">
                  {card.r}
                </span>
                <h3 className="font-extrabold text-base text-slate-900 dark:text-white">
                  {ROLE_LABELS[locale][card.r]}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{card.desc}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRole(card.r);
                  navigate(card.page);
                }}
                className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-indigo-600 hover:text-white dark:bg-slate-800 dark:hover:bg-indigo-600 text-xs font-bold transition cursor-pointer"
              >
                Панелди ачуу →
              </button>
            </div>
          ))}
        </section>
      </div>
    );
  }

  // 2. LOGIN PAGE (Section 7)
  if (activePage === 'login') {
    return (
      <div className="max-w-md mx-auto my-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-7 shadow-xl space-y-6">
          {/* Header: Logo, Platform Name, Language Selector */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#6366F1] to-[#8B5CF6] flex items-center justify-center text-white shadow-md">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">EduApprove</h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{ui.schoolName}</p>
              </div>
            </div>

            <select
              value={locale}
              onChange={e => setLocale(e.target.value as Locale)}
              aria-label="Language"
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold"
            >
              {(['kg', 'ru', 'uz'] as Locale[]).map(l => (
                <option key={l} value={l}>
                  {LOCALE_NAMES[l]}
                </option>
              ))}
            </select>
          </div>

          <div className="p-3 rounded-2xl bg-indigo-50/80 dark:bg-indigo-500/10 border border-indigo-200/80 dark:border-indigo-500/30 text-xs text-indigo-800 dark:text-indigo-200 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#6366F1]" />
              <span>Ачык каттоо өчүрүлгөн (Open Registration Disabled)</span>
            </div>
            <p className="text-[11px] opacity-90">
              Колдонуучулар администратор тарабынан гана түзүлөт же чакыруу аркылуу кирет.
            </p>
          </div>

          {!requireFirstLoginChange ? (
            <form
              onSubmit={e => {
                e.preventDefault();
                pushToast({
                  title: 'Ийгиликтүү кирдиңиз!',
                  description: `${loginIdentifier} (${ROLE_LABELS[locale][role]})`,
                  variant: 'success'
                });
                navigate('teacher-dashboard');
              }}
              className="space-y-4"
            >
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Логин же корпоративдик Email
                </label>
                <div className="relative mt-1">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    value={loginIdentifier}
                    onChange={e => setLoginIdentifier(e.target.value)}
                    required
                    className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Сырсөз (Пароль)</label>
                <div className="relative mt-1">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={loginPassword}
                    onChange={e => setLoginPassword(e.target.value)}
                    required
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#6366F1]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={e => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300 text-[#6366F1]"
                  />
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Мени эстеп кал</span>
                </label>

                <button
                  type="button"
                  onClick={() => navigate('forgot-password')}
                  className="font-bold text-[#6366F1] hover:underline cursor-pointer"
                >
                  Сырсөздү унуттуңузбу?
                </button>
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] text-white font-extrabold text-xs shadow-lg shadow-indigo-500/25 cursor-pointer"
              >
                Системага кирүү
              </button>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]">
                <button
                  type="button"
                  onClick={() => setRequireFirstLoginChange(true)}
                  className="text-amber-600 dark:text-amber-400 font-bold hover:underline cursor-pointer"
                >
                  Убактылуу сырсөздү алмаштыруу режими →
                </button>
                <button
                  type="button"
                  onClick={() => navigate('help-center')}
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>Техникалык жардам</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 font-semibold">
                Биринчи жолу кирүүдө администратор берген убактылуу сырсөздү жаңы сырсөзгө алмаштыруу милдеттүү!
              </div>
              <div>
                <label className="text-xs font-bold">Жаңы туруктуу сырсөз (кеминде 8 белги)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  placeholder="Жаңы сырсөз..."
                  className="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRequireFirstLoginChange(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                >
                  Артка
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRequireFirstLoginChange(false);
                    pushToast({
                      title: 'Убактылуу сырсөз ийгиликтүү жаңыртылды!',
                      variant: 'success'
                    });
                    navigate('teacher-dashboard');
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold cursor-pointer"
                >
                  Сактоо жана кирүү
                </button>
              </div>
            </div>
          )}

          {/* Future ERI / ЭЦП Adapter Badge */}
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 flex items-center justify-between text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">
              ЭСК / ЭЦП (Tunduk / Rutoken) адаптери:
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-mono font-bold">
              Adapter Ready (Phase 7)
            </span>
          </div>
        </div>
      </div>
    );
  }

  // 3. FORGOT PASSWORD PAGE
  if (activePage === 'forgot-password') {
    return (
      <div className="max-w-md mx-auto my-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-7 shadow-xl space-y-5">
        <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-[#6366F1] flex items-center justify-center">
          <KeyRound className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale]['forgot-password']}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Корпоративдик почтаңызды же логиниңизди жазыңыз. Коопсуз калыбына келтирүү токени (15 мүнөт жарактуу) жөнөтүлөт.
          </p>
        </div>
        {!resetSent ? (
          <form
            onSubmit={e => {
              e.preventDefault();
              setResetSent(true);
              pushToast({
                title: 'Калыбына келтирүү шилтемеси жөнөтүлдү',
                description: resetEmail,
                variant: 'info'
              });
            }}
            className="space-y-4"
          >
            <input
              type="email"
              value={resetEmail}
              onChange={e => setResetEmail(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#6366F1] text-white font-extrabold text-xs cursor-pointer"
            >
              Калыбына келтирүү шилтемесин жөнөтүү
            </button>
          </form>
        ) : (
          <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-200 space-y-2">
            <div className="font-extrabold">Шилтеме жөнөтүлдү!</div>
            <p>Эгер почтаңыз иштебесе, мектептин системалык администраторуна (Кадыров Э. Т.) кайрылыңыз.</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => navigate('login')}
          className="text-xs font-bold text-[#6366F1] hover:underline cursor-pointer"
        >
          ← Кирүү барагына кайтуу
        </button>
      </div>
    );
  }

  // 27. PUBLIC QR VERIFICATION PAGE (/verify/:token — Section 18)
  if (activePage === 'public-qr-verify') {
    const verifiedDoc =
      documents.find(d => d.verificationToken === verifyTokenInput || d.id === selectedDocId) || documents[0];
    const latestApproval = verifiedDoc.approvals[verifiedDoc.approvals.length - 1];
    const latestVer = verifiedDoc.versions[verifiedDoc.versions.length - 1];

    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 lg:p-8 shadow-xl space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <QrCode className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Логин талап кылынбаган ачык QR текшерүү барагы
                </span>
                <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  https://eduapprove.edu.kg/verify/{verifiedDoc.verificationToken}
                </h1>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSimulateRevoked(!simulateRevoked)}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
            >
              {simulateRevoked ? 'Анык документ режимине кайтуу' : 'Эскирген / Жокко чыгарылган версияны симуляциялоо'}
            </button>
          </div>

          {/* Authenticity Banner */}
          {!simulateRevoked ? (
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-300 dark:border-emerald-500/40 flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-extrabold text-emerald-900 dark:text-emerald-100">
                  ДОКУМЕНТ АНЫК ЖАНА РАСМИЙ БЕКИТИЛГЕН (AUTHENTIC & VERIFIED)
                </div>
                <p className="text-xs text-emerald-800/90 dark:text-emerald-200/90">
                  Бул документ EduApprove электрондук реестринде катталган жана SHA-256 контролдук суммасы өзгөргөн эмес.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/15 border border-amber-400 dark:border-amber-500/40 flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-extrabold text-amber-900 dark:text-amber-100">
                  ЭСКЕРТҮҮ: ДОКУМЕНТТИН ЖАҢЫ РЕВИЗИЯСЫ ЧЫККАН ЖЕ БЕКИТҮҮ ЖОККО ЧЫГАРЫЛГАН
                </div>
                <p className="text-xs text-amber-800 dark:text-amber-200">
                  Сиз сканерлеген QR-код эски версияга (v1) таандык. Учурдагы актуалдуу версия: v{verifiedDoc.currentVersion}.
                </p>
              </div>
            </div>
          )}

          {/* Public Verification Metadata Grid (No confidential content or PII leaked — Section 18) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70">
              <div className="text-slate-400 font-semibold">Документтин идентификациялык номери</div>
              <div className="text-sm font-mono font-extrabold text-indigo-600 dark:text-indigo-400 mt-0.5">
                {verifiedDoc.docNumber}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70">
              <div className="text-slate-400 font-semibold">Билим берүү мекемеси</div>
              <div className="font-bold text-slate-900 dark:text-white mt-0.5">{ui.schoolName}</div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70">
              <div className="text-slate-400 font-semibold">Бекитүү статусу жана версиясы</div>
              <div className="mt-1 flex items-center gap-2">
                <StatusBadge status={verifiedDoc.status} locale={locale} />
                <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-mono font-bold">
                  v{verifiedDoc.currentVersion} (Акыркы версия)
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70">
              <div className="text-slate-400 font-semibold">Бекитилген датасы жана убактысы</div>
              <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                {latestApproval?.timestamp || verifiedDoc.updatedAt} (Asia/Bishkek)
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70 sm:col-span-2">
              <div className="text-slate-400 font-semibold">Бекитүү түрү жана SHA-256 файл хэши</div>
              <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                {ui.internalApprovalNotice}
              </div>
              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-1 break-all">
                SHA-256: {latestVer.sha256Hash} • Approval ID: {latestApproval?.approvalIdentifier || 'APR-2026-99D4F1'}
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-[11px] text-slate-600 dark:text-slate-400 flex items-center justify-between">
            <span>
              🔒 Коопсуздук саясаты: Документтин ички мазмуну жана жеке маалыматтар ачык QR баракчада жарыяланбайт.
            </span>
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">200 OK</span>
          </div>
        </div>

        {/* Connected Live QR Attendance Bridge */}
        <QrAttendanceBridgeCard />
      </div>
    );
  }

  // 28, 29, 30. ERROR & ACCESS DENIED PAGES
  if (activePage === 'access-denied' || activePage === 'not-found' || activePage === 'server-error') {
    const is403 = activePage === 'access-denied';
    const is404 = activePage === 'not-found';
    return (
      <div className="max-w-lg mx-auto my-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center space-y-5 shadow-xl">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
          {is403 ? <Lock className="w-8 h-8" /> : is404 ? <AlertOctagon className="w-8 h-8" /> : <ServerCrash className="w-8 h-8" />}
        </div>
        <div className="space-y-1">
          <span className="px-2.5 py-1 rounded-full text-xs font-mono font-extrabold bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300">
            {is403 ? 'HTTP 403 FORBIDDEN • RBAC' : is404 ? 'HTTP 404 NOT FOUND' : 'HTTP 500 INTERNAL SERVER ERROR'}
          </span>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white pt-2">
            {PAGE_TITLES[locale][activePage]}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {is403
              ? 'Сиздин учурдагы ролуңуз бул ресурска же башка мугалимдин документине кирүүгө уруксат бербейт. Сервердик Object-Level Authorization жана Tenant Isolation иштеп жатат.'
              : is404
              ? 'Сиз издеген документ же баракча табылган жок же өчүрүлгөн.'
              : 'Күтүлбөгөн сервердик же PDF конвертация катасы кетти. Автоматтык кайра аракет (Retry Queue) иштетилди.'}
          </p>
        </div>
        <div className="flex justify-center gap-3">
          <button
            type="button"
            onClick={() => navigate('teacher-dashboard')}
            className="px-4 py-2.5 rounded-xl bg-[#6366F1] text-white text-xs font-extrabold cursor-pointer"
          >
            Башкы панелге кайтуу
          </button>
          <button
            type="button"
            onClick={() => navigate('help-center')}
            className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
          >
            Жардам борбору
          </button>
        </div>
      </div>
    );
  }

  return null;
};
