'use client';

import React, { useState } from 'react';
import {
  FileText,
  UploadCloud,
  CheckCircle2,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Printer,
  Download,
  Maximize2,
  QrCode,
  Send,
  RotateCcw,
  XCircle,
  Archive,
  Trash2,
  Search,
  Filter,
  LayoutGrid,
  List,
  FileSpreadsheet,
  FolderArchive,
  ShieldCheck,
  AlertTriangle,
  History,
  MessageSquare,
  GitCompare
} from 'lucide-react';
import { useEduApprove } from '@/context/EduApproveContext';
import { StatusBadge } from '@/components/StatusBadge';
import { PAGE_TITLES, STATUS_LABELS, UI_TEXT, type DocumentStatus } from '@/lib/i18n';

export const DocumentWorkflowViews: React.FC = () => {
  const {
    activePage,
    locale,
    role,
    navigate,
    selectedDocId,
    documents,
    categories,
    maxUploadSizeMb,
    createDocument,
    approveDocument,
    returnDocument,
    rejectDocument,
    uploadNewVersion,
    archiveDocument,
    deleteDraftDocument,
    pushToast
  } = useEduApprove();

  const ui = UI_TEXT[locale];

  // Wizard State (Page 9: New Document — 4 Steps)
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [wTitle, setWTitle] = useState('10-А класс үчүн Физика предметинен II чейректик КТП жана лабораториялык план');
  const [wCategory, setWCategory] = useState('cat-1');
  const [wSubject, setWSubject] = useState('Физика');
  const [wGrade, setWGrade] = useState('10-А');
  const [wYear, setWYear] = useState('2026–2027');
  const [wPeriod, setWPeriod] = useState('II чейрек');
  const [wDesc, setWDesc] = useState('Мамлекеттик стандарт боюнча лабораториялык жана практикалык сааттардын бөлүштүрүлүшү.');
  const [wDeputy, setWDeputy] = useState('Сулайманкулова Ф. С.');
  const [wFileName, setWFileName] = useState('KTP_Fizika_10A_Q2_2026.pdf');
  const [wFileExt, setWFileExt] = useState<'pdf' | 'docx' | 'xlsx' | 'png' | 'jpg'>('pdf');
  const [wFileSize, setWFileSize] = useState(2.3);
  const [uploadProgress, setUploadProgress] = useState(100);
  const [uploadError, setUploadError] = useState('');

  // Document Viewer State (Page 10)
  const [zoom, setZoom] = useState(100);
  const [rotation, setRotation] = useState(0);
  const [pdfPage, setPdfPage] = useState(1);
  const [reviewComment, setReviewComment] = useState('');
  const [confirmApproveModal, setConfirmApproveModal] = useState(false);
  const [compareVersionMode, setCompareVersionMode] = useState(false);
  const [newVerFileName, setNewVerFileName] = useState('Algebra_10_Teksheruu_Ishi_Q2_v2_fixed.pdf');
  const [newVerNote, setNewVerNote] = useState('3–4-варианттар жана баалоо критерийлери толук кошулду');

  // Archive & List Filters (Pages 8, 11, 12, 13, 14)
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');

  // 9. NEW DOCUMENT CREATION WIZARD (4 Steps — Section 10)
  if (activePage === 'new-document') {
    const selectedCat = categories.find(c => c.id === wCategory) || categories[0];

    const simulateFileDrop = (name: string, ext: string, sizeMb: number) => {
      setUploadError('');
      const allowed = ['pdf', 'docx', 'xlsx', 'png', 'jpg'];
      if (!allowed.includes(ext.toLowerCase())) {
        setUploadError(`Жараксыз формат (.${ext})! Уруксат берилген форматтар: PDF, DOCX, XLSX, PNG, JPG.`);
        return;
      }
      if (sizeMb > maxUploadSizeMb) {
        setUploadError(`Файлдын көлөмү (${sizeMb} MB) белгиленген лимиттен (${maxUploadSizeMb} MB) ашып кетти!`);
        return;
      }
      setWFileName(name);
      setWFileExt(ext as 'pdf' | 'docx' | 'xlsx' | 'png' | 'jpg');
      setWFileSize(sizeMb);
      setUploadProgress(35);
      setTimeout(() => setUploadProgress(75), 180);
      setTimeout(() => setUploadProgress(100), 360);
    };

    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 lg:p-8 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale]['new-document']}</h1>
              <p className="text-xs text-slate-500">
                4-кадамдуу чебер • Автоматтык транзакциялык ID (`EDA-2026-000007`) • SHA-256 Хэш
              </p>
            </div>
            {/* Step Pills */}
            <div className="flex items-center gap-1.5">
              {[
                { s: 1 as const, label: '1. Негизги' },
                { s: 2 as const, label: '2. Файл жүктөө' },
                { s: 3 as const, label: '3. Текшерүү' },
                { s: 4 as const, label: '4. Жөнөтүү' }
              ].map(st => (
                <button
                  key={st.s}
                  type="button"
                  onClick={() => setWizardStep(st.s)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                    wizardStep === st.s
                      ? 'bg-[#6366F1] text-white shadow-sm'
                      : wizardStep > st.s
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* STEP 1: Basic Info */}
          {wizardStep === 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-300">Документтин аталышы *</label>
                <input
                  type="text"
                  value={wTitle}
                  onChange={e => setWTitle(e.target.value)}
                  className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-semibold"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300">Документтин категориясы (15 түр) *</label>
                <select
                  value={wCategory}
                  onChange={e => setWCategory(e.target.value)}
                  className="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  {categories.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name[locale]} {c.requiresDirector ? '(+Директор)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300">Предмет *</label>
                <input
                  type="text"
                  value={wSubject}
                  onChange={e => setWSubject(e.target.value)}
                  className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300">Класс / Параллель *</label>
                <input
                  type="text"
                  value={wGrade}
                  onChange={e => setWGrade(e.target.value)}
                  className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300">Окуу жылы жана Чейрек / Мезгил *</label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <input
                    type="text"
                    value={wYear}
                    onChange={e => setWYear(e.target.value)}
                    className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"
                  />
                  <input
                    type="text"
                    value={wPeriod}
                    onChange={e => setWPeriod(e.target.value)}
                    className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-300">Жооптуу текшерүүчү Завуч *</label>
                <select
                  value={wDeputy}
                  onChange={e => setWDeputy(e.target.value)}
                  className="w-full mt-1 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  <option value="Сулайманкулова Ф. С.">Сулайманкулова Ф. С. (Окуу-тарбия иштери боюнча завуч)</option>
                  <option value="Мамажонов Р. И.">Мамажонов Р. И. (Усулдук иштер боюнча завуч)</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-300">Кыскача мүнөздөмө / Эскертүү</label>
                <textarea
                  rows={3}
                  value={wDesc}
                  onChange={e => setWDesc(e.target.value)}
                  className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div className="sm:col-span-2 flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setWizardStep(2)}
                  className="px-5 py-2.5 rounded-xl bg-[#6366F1] text-white font-extrabold cursor-pointer"
                >
                  2-кадамга өтүү: Файл жүктөө →
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Drag & Drop File Upload with Validation & Progress % */}
          {wizardStep === 2 && (
            <div className="space-y-5 text-xs">
              <div className="p-8 rounded-3xl border-2 border-dashed border-indigo-400/70 bg-indigo-50/40 dark:bg-indigo-500/5 text-center space-y-3">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/15 text-[#6366F1] flex items-center justify-center">
                  <UploadCloud className="w-7 h-7" />
                </div>
                <div className="font-extrabold text-sm">
                  Файлды бул жерге сүйрөп таштаңыз (Drag & Drop) же форматты тандаңыз
                </div>
                <p className="text-slate-500">
                  Колдоого алынган форматтар: <strong>PDF, DOCX, XLSX, PNG, JPG</strong> • Максималдуу көлөмү:{' '}
                  <strong>{maxUploadSizeMb} MB</strong>
                </p>

                <div className="flex flex-wrap justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => simulateFileDrop('KTP_Fizika_10A_Q2_2026.pdf', 'pdf', 2.3)}
                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
                  >
                    📄 PDF жүктөө (2.3 MB)
                  </button>
                  <button
                    type="button"
                    onClick={() => simulateFileDrop('Konspekt_Fizika_10A.docx', 'docx', 1.4)}
                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
                  >
                    📝 Word DOCX жүктөө (1.4 MB)
                  </button>
                  <button
                    type="button"
                    onClick={() => simulateFileDrop('Svod_Bilim_Sapaty.xlsx', 'xlsx', 0.9)}
                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
                  >
                    📊 Excel XLSX жүктөө (0.9 MB)
                  </button>
                  <button
                    type="button"
                    onClick={() => simulateFileDrop('malware_script.exe', 'exe', 4.0)}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 font-bold cursor-pointer"
                  >
                    ⚠️ Жараксыз форматты текшерүү (.exe)
                  </button>
                  <button
                    type="button"
                    onClick={() => simulateFileDrop('Huge_Video_Archive.pdf', 'pdf', 85.0)}
                    className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 font-bold cursor-pointer"
                  >
                    ⚠️ 85 MB лимиттен ашып кетүүнү текшерүү
                  </button>
                </div>
              </div>

              {uploadError && (
                <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-200 font-bold flex items-center gap-2.5">
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}

              {/* Upload Progress Bar */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex items-center justify-between font-bold">
                  <span>
                    Тандалган файл: {wFileName} ({wFileSize} MB • .{wFileExt.toUpperCase()})
                  </span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">{uploadProgress}%</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#6366F1] to-[#10B981] transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-500 flex items-center justify-between">
                  <span>MinIO S3 Presigned Direct Upload • ClamAV Malware Scan: CLEAN</span>
                  <span className="font-mono">SHA-256 Авто-генерация</span>
                </div>
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setWizardStep(1)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold cursor-pointer"
                >
                  ← 1-кадамга кайтуу
                </button>
                <button
                  type="button"
                  onClick={() => setWizardStep(3)}
                  className="px-5 py-2.5 rounded-xl bg-[#6366F1] text-white font-extrabold cursor-pointer"
                >
                  3-кадамга өтүү: Алдын ала көрүү →
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Pre-submission Verification & Preview */}
          {wizardStep === 3 && (
            <div className="space-y-5 text-xs">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-slate-400">Аталышы:</span>
                  <div className="font-bold text-slate-900 dark:text-white mt-0.5">{wTitle}</div>
                </div>
                <div>
                  <span className="text-slate-400">Категория:</span>
                  <div className="font-bold text-slate-900 dark:text-white mt-0.5">{selectedCat.name[locale]}</div>
                </div>
                <div>
                  <span className="text-slate-400">Предмет / Класс / Мезгил:</span>
                  <div className="font-bold mt-0.5">
                    {wSubject} • {wGrade} • {wYear} ({wPeriod})
                  </div>
                </div>
                <div>
                  <span className="text-slate-400">Текшерүүчү Завуч жана Маршрут:</span>
                  <div className="font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                    {wDeputy} {selectedCat.requiresDirector ? '→ Директордун акыркы бекитүүсү' : '→ Финалдык QR PDF'}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-400">Жүктөлгөн файл:</span>
                  <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {wFileName} ({wFileSize} MB) • PDF Preview конвертациясы даяр
                  </div>
                </div>
              </div>

              <div className="flex justify-between">
                <button
                  type="button"
                  onClick={() => setWizardStep(2)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold cursor-pointer"
                >
                  ← 2-кадамга кайтуу
                </button>
                <button
                  type="button"
                  onClick={() => setWizardStep(4)}
                  className="px-5 py-2.5 rounded-xl bg-[#6366F1] text-white font-extrabold cursor-pointer"
                >
                  4-кадам: Сактоо же Завучка жөнөтүү →
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Save Draft / Send to Deputy / Cancel */}
          {wizardStep === 4 && (
            <div className="space-y-5 text-xs">
              <div className="p-5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-2">
                <div className="font-extrabold text-sm text-indigo-950 dark:text-indigo-100">
                  Документ жөнөтүүгө толук даяр!
                </div>
                <p className="text-indigo-800 dark:text-indigo-200">
                  Жөнөтүлгөн учурда PostgreSQL транзакциясы аркылуу кайталанбас{' '}
                  <strong className="font-mono">EDA-2026-00000{documents.length + 1}</strong> номери ыйгарылат жана{' '}
                  <strong>{wDeputy}</strong> дарегине билдирме барат.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => navigate('my-documents')}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold cursor-pointer"
                >
                  Жокко чыгаруу (Cancel)
                </button>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const doc = createDocument({
                        title: wTitle,
                        description: wDesc,
                        categoryId: wCategory,
                        subject: wSubject,
                        grade: wGrade,
                        academicYear: wYear,
                        period: wPeriod,
                        reviewerName: wDeputy,
                        fileName: wFileName,
                        fileExtension: wFileExt,
                        fileSizeMb: wFileSize,
                        asDraft: true
                      });
                      navigate('document-details', doc.id);
                    }}
                    className="px-5 py-2.5 rounded-xl bg-slate-800 text-white font-bold cursor-pointer"
                  >
                    Каралама катары сактоо (DRAFT)
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const doc = createDocument({
                        title: wTitle,
                        description: wDesc,
                        categoryId: wCategory,
                        subject: wSubject,
                        grade: wGrade,
                        academicYear: wYear,
                        period: wPeriod,
                        reviewerName: wDeputy,
                        fileName: wFileName,
                        fileExtension: wFileExt,
                        fileSizeMb: wFileSize,
                        asDraft: false
                      });
                      navigate('document-details', doc.id);
                    }}
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#6366F1] to-[#10B981] text-white font-extrabold shadow-lg cursor-pointer"
                  >
                    Завучка текшерүүгө жөнөтүү (SUBMIT) →
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 10. DOCUMENT DETAILS & SPLIT-SCREEN VIEWER (Section 12, 13, 16, 17)
  if (activePage === 'document-details') {
    const doc = documents.find(d => d.id === selectedDocId) || documents[0];
    const latestVer = doc.versions[doc.versions.length - 1];
    const cat = categories.find(c => c.id === doc.categoryId);

    return (
      <div className="space-y-5">
        {/* Top Action Bar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono font-extrabold text-sm text-[#6366F1]">{doc.docNumber}</span>
              <StatusBadge status={doc.status} isOverdue={doc.isOverdue} locale={locale} />
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs font-bold">
                Версия v{doc.currentVersion}
              </span>
              {doc.requiresDirectorApproval && (
                <span className="px-2 py-0.5 rounded bg-violet-100 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300 text-[11px] font-bold">
                  Маршрут: Мугалим → Завуч → Директор
                </span>
              )}
            </div>
            <h1 className="text-base lg:text-lg font-extrabold text-slate-900 dark:text-white">{doc.title}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCompareVersionMode(!compareVersionMode)}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <GitCompare className="w-4 h-4 text-[#6366F1]" />
              <span>Версияларды салыштыруу ({doc.versions.length})</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('public-qr-verify', doc.id)}
              className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-4 h-4" />
              <span>QR Текшерүү барагы</span>
            </button>
          </div>
        </div>

        {/* Version Comparison Drawer if active */}
        {compareVersionMode && (
          <div className="bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-500/30 rounded-3xl p-5 space-y-3 text-xs">
            <div className="font-extrabold text-sm flex items-center justify-between">
              <span>Документтин версияларын салыштыруу (Immutable DocumentVersion History)</span>
              <span className="text-[11px] text-slate-500">Түпнуска файлдар MinIO S3 ичинде өзүнчө сакталат</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {doc.versions.map(v => (
                <div
                  key={v.versionNumber}
                  className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-indigo-600 dark:text-indigo-400">
                      Версия v{v.versionNumber} — {v.fileName}
                    </span>
                    <span className="font-mono text-[11px]">{v.fileSizeMb} MB</span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">{v.changelogNote}</div>
                  <div className="font-mono text-[10px] text-slate-400 break-all">SHA-256: {v.sha256Hash}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Split Layout: Left PDF Viewer & QR Approval Block | Right Metadata & Approval Actions */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Left 7 Cols: Interactive PDF Preview + Official Stamp Block */}
          <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm flex flex-col">
            {/* PDF Viewer Toolbar: Zoom, Rotate, Pagination, Print, Download, Fullscreen */}
            <div className="px-4 py-2.5 bg-slate-900 text-slate-100 flex items-center justify-between gap-2 flex-wrap text-xs">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-indigo-300">{latestVer.fileName}</span>
                {latestVer.fileExtension !== 'pdf' && (
                  <span className="px-2 py-0.5 rounded bg-indigo-500/30 text-indigo-200 text-[10px] font-bold">
                    Safe PDF Preview Converted
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoom(z => Math.max(70, z - 10))}
                  className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="font-mono text-[11px] px-1">{zoom}%</span>
                <button
                  type="button"
                  onClick={() => setZoom(z => Math.min(140, z + 10))}
                  className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer"
                  title="Zoom In"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setRotation(r => (r + 90) % 360)}
                  className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer"
                  title="Rotate"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                <span className="px-2 font-mono text-[11px]">
                  Бет {pdfPage} / 4
                </span>
                <button
                  type="button"
                  onClick={() => setPdfPage(p => (p % 4) + 1)}
                  className="px-2 py-1 rounded bg-slate-800 text-[11px] font-bold cursor-pointer"
                >
                  Кийинки
                </button>
                <button
                  type="button"
                  onClick={() =>
                    pushToast({
                      title: 'Басып чыгаруу (Print) даярдалды',
                      description: latestVer.fileName,
                      variant: 'info'
                    })
                  }
                  className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer"
                  title="Print"
                >
                  <Printer className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    pushToast({
                      title: 'Expiring Signed URL аркылуу жүктөлүүдө',
                      description: `${latestVer.fileName} (SHA-256 текшерилди)`,
                      variant: 'success'
                    })
                  }
                  className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer"
                  title="Download"
                >
                  <Download className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Simulated A4 Document Canvas (Original text never altered + Appended Approval QR Certificate Sheet) */}
            <div className="p-6 bg-slate-100 dark:bg-slate-950 flex-1 overflow-auto">
              <div
                className="mx-auto bg-white text-slate-900 rounded-2xl shadow-lg p-6 lg:p-8 space-y-6 border border-slate-200 transition-transform"
                style={{
                  maxWidth: `${Math.round((680 * zoom) / 100)}px`,
                  transform: `rotate(${rotation}deg)`
                }}
              >
                <div className="text-center border-b border-slate-200 pb-4 space-y-1">
                  <div className="text-[11px] font-bold uppercase text-slate-500">
                    Кыргыз Республикасынын Билим берүү жана илим министрлиги
                  </div>
                  <div className="text-sm font-extrabold">{ui.schoolName}</div>
                  <div className="text-xs text-slate-500">
                    Түпнуска документ (Бет {pdfPage} / 4) — Мазмуну жана жасалгасы өзгөртүлбөй сакталат
                  </div>
                </div>

                <div className="space-y-3 text-xs leading-relaxed">
                  <div className="font-extrabold text-sm">{doc.title}</div>
                  <p className="text-slate-700">{doc.description}</p>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <strong>Предмет:</strong> {doc.subject}
                    </div>
                    <div>
                      <strong>Класс:</strong> {doc.grade}
                    </div>
                    <div>
                      <strong>Окуу мезгили:</strong> {doc.academicYear} ({doc.period})
                    </div>
                    <div>
                      <strong>Автор:</strong> {doc.authorName}
                    </div>
                  </div>
                </div>

                {/* Appended EduApprove Official Electronic Approval & QR Stamp Block (Section 17) */}
                <div className="p-4 rounded-2xl border-2 border-indigo-600/80 bg-indigo-50/40 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 text-[11px]">
                      <div className="inline-flex items-center gap-1.5 font-extrabold text-indigo-900">
                        <ShieldCheck className="w-4 h-4 text-indigo-600" />
                        <span>EDUAPPROVE ЭЛЕКТРОНДУК ТАСТЫКТОО БЛОГУ</span>
                      </div>
                      <div>
                        <strong>Мектеп:</strong> {ui.schoolName}
                      </div>
                      <div>
                        <strong>Документ ID:</strong> <span className="font-mono font-bold">{doc.docNumber}</span> •{' '}
                        <strong>Версия:</strong> v{doc.currentVersion}
                      </div>
                      <div>
                        <strong>Бекитүү түрү:</strong> Ички мектептик электрондук бекитүү (SHA-256)
                      </div>
                      {doc.approvals.length > 0 && (
                        <div>
                          <strong>Тастыктаган:</strong>{' '}
                          {doc.approvals[doc.approvals.length - 1].approverPosition} —{' '}
                          {doc.approvals[doc.approvals.length - 1].approverName} (
                          {doc.approvals[doc.approvals.length - 1].timestamp})
                        </div>
                      )}
                    </div>

                    {/* Visual QR Box */}
                    <button
                      type="button"
                      onClick={() => navigate('public-qr-verify', doc.id)}
                      className="p-2 bg-white border border-slate-300 rounded-xl text-center shrink-0 cursor-pointer hover:border-indigo-500"
                      title="Open QR Verification Page"
                    >
                      <QrCode className="w-14 h-14 text-slate-900 mx-auto" />
                      <div className="text-[9px] font-mono font-bold text-indigo-700 mt-0.5">SCAN VERIFY</div>
                    </button>
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 border-t border-indigo-200 pt-1.5 break-all">
                    Verify URL: https://eduapprove.edu.kg/verify/{doc.verificationToken}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right 5 Cols: Metadata, Approval Controls, Resubmission & Activity Timeline */}
          <div className="xl:col-span-5 space-y-5">
            {/* Approval / Review Decision Box */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
              <h2 className="font-extrabold text-sm">Башкаруу жана Бекитүү аракеттери</h2>

              <textarea
                rows={2}
                value={reviewComment}
                onChange={e => setReviewComment(e.target.value)}
                placeholder="Завучтун же директордун пикири (Оңдоого кайтарууда же четке кагууда милдеттүү)..."
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs"
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmApproveModal(true)}
                  disabled={doc.status === 'APPROVED'}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Бекитүү (Approve v{doc.currentVersion})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    returnDocument(doc.id, reviewComment);
                    setReviewComment('');
                  }}
                  disabled={doc.status === 'APPROVED'}
                  className="px-3.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Оңдоого кайтаруу</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    rejectDocument(doc.id, reviewComment);
                    setReviewComment('');
                  }}
                  disabled={doc.status === 'APPROVED'}
                  className="px-3.5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Четке кагуу</span>
                </button>

                {doc.status === 'APPROVED' && (
                  <button
                    type="button"
                    onClick={() => archiveDocument(doc.id)}
                    className="px-3.5 py-2.5 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Archive className="w-4 h-4" />
                    <span>Архивге которуу</span>
                  </button>
                )}

                {doc.status === 'DRAFT' && (
                  <button
                    type="button"
                    onClick={() => {
                      deleteDraftDocument(doc.id);
                      navigate('my-documents');
                    }}
                    className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Караламаны өчүрүү</span>
                  </button>
                )}
              </div>

              {/* Teacher New Version Upload when RETURNED */}
              {doc.status === 'RETURNED' && (
                <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-2.5 text-xs">
                  <div className="font-extrabold text-indigo-950 dark:text-indigo-200">
                    Оңдолгон жаңы версияны (v{doc.currentVersion + 1}) жүктөө жана кайра жөнөтүү
                  </div>
                  <input
                    type="text"
                    value={newVerFileName}
                    onChange={e => setNewVerFileName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-xs"
                  />
                  <input
                    type="text"
                    value={newVerNote}
                    onChange={e => setNewVerNote(e.target.value)}
                    placeholder="Эмнелер өзгөртүлдү?"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => uploadNewVersion(doc.id, newVerFileName, newVerNote)}
                    className="w-full py-2.5 rounded-xl bg-[#6366F1] text-white font-extrabold cursor-pointer"
                  >
                    v{doc.currentVersion + 1} жүктөө жана Завучка кайра жөнөтүү (RESUBMIT)
                  </button>
                </div>
              )}
            </div>

            {/* Approval History & Activity Timeline */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-3 text-xs">
              <h3 className="font-extrabold text-sm flex items-center gap-2">
                <History className="w-4 h-4 text-[#6366F1]" />
                <span>Бекитүү тарыхы жана Activity Timeline</span>
              </h3>
              <div className="space-y-2.5">
                {doc.approvals.map(apr => (
                  <div
                    key={apr.id}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1"
                  >
                    <div className="flex items-center justify-between font-bold">
                      <span>
                        {apr.approverName} ({apr.approverPosition})
                      </span>
                      <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                        {apr.approvalIdentifier} • v{apr.versionNumber}
                      </span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-300">{apr.comment}</div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {apr.timestamp} • SHA-256: {apr.fileSha256Hash.slice(0, 18)}...
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Approval Confirmation Dialog (Section 12) */}
        {confirmApproveModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
              <h3 className="text-base font-extrabold">Документти расмий бекитүүнү ырастайсызбы?</h3>
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 space-y-1.5">
                <div>
                  <strong>Документ ID:</strong> <span className="font-mono">{doc.docNumber}</span>
                </div>
                <div>
                  <strong>Бекитилүүчү так версия:</strong> <span className="font-mono font-bold">v{doc.currentVersion}</span> ({latestVer.fileName})
                </div>
                <div className="break-all">
                  <strong>SHA-256 Хэш:</strong> <span className="font-mono text-[10px]">{latestVer.sha256Hash}</span>
                </div>
                <div>
                  <strong>Тастыктоочу:</strong> {role === 'DIRECTOR' ? 'Турсунбаев Б. К. (Директор)' : 'Сулайманкулова Ф. С. (Завуч)'}
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Бекитилгенден кийин бул версия өзгөртүлбөйт (Immutable), Аудит журналына жазылат жана QR-код менен PDF штамп түзүлөт.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmApproveModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold cursor-pointer"
                >
                  Жокко чыгаруу
                </button>
                <button
                  type="button"
                  onClick={() => {
                    approveDocument(doc.id, reviewComment);
                    setReviewComment('');
                    setConfirmApproveModal(false);
                  }}
                  className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-extrabold cursor-pointer"
                >
                  Ооба, бекитем
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 8, 11, 12, 13, 14. DOCUMENT LISTS, REVIEW CENTER & ELECTRONIC ARCHIVE (Section 19)
  if (
    activePage === 'my-documents' ||
    activePage === 'review-center' ||
    activePage === 'returned-documents' ||
    activePage === 'approved-documents' ||
    activePage === 'document-archive'
  ) {
    const filteredDocs = documents.filter(d => {
      if (activePage === 'review-center') {
        if (
          d.status !== 'SUBMITTED' &&
          d.status !== 'IN_REVIEW' &&
          d.status !== 'RESUBMITTED' &&
          d.status !== 'PENDING_DIRECTOR'
        )
          return false;
      } else if (activePage === 'returned-documents') {
        if (d.status !== 'RETURNED') return false;
      } else if (activePage === 'approved-documents') {
        if (d.status !== 'APPROVED') return false;
      }
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && d.categoryId !== categoryFilter) return false;
      if (subjectFilter !== 'ALL' && d.subject !== subjectFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          d.docNumber.toLowerCase().includes(q) ||
          d.title.toLowerCase().includes(q) ||
          d.authorName.toLowerCase().includes(q) ||
          d.subject.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return (
      <div className="space-y-5">
        {/* Header & Export Toolbar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-extrabold">{PAGE_TITLES[locale][activePage]}</h1>
            <p className="text-xs text-slate-500">
              Табылган документтер: <strong>{filteredDocs.length}</strong> • Түпнуска жана QR-штампталган PDF версиялары сакталган
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                pushToast({
                  title: 'Excel Реестр экспорттолду (.xlsx)',
                  description: `${filteredDocs.length} документтин реестри жүктөлдү`,
                  variant: 'success'
                })
              }
              className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Excel Реестр Экспорт</span>
            </button>

            <button
              type="button"
              onClick={() =>
                pushToast({
                  title: 'ZIP Архив даярдалды (.zip)',
                  description: 'Уруксат берилген бекитилген PDF файлдар топтому',
                  variant: 'info'
                })
              }
              className="px-3.5 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-[#6366F1] dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FolderArchive className="w-4 h-4" />
              <span>ZIP Экспорт</span>
            </button>

            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'list' ? 'bg-white dark:bg-slate-700 shadow-sm' : ''}`}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'grid' ? 'bg-white dark:bg-slate-700 shadow-sm' : ''}`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Advanced Filters Bar (Academic Year, Quarter, Teacher, Subject, Grade, Category, Status) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="ID, аталышы, мугалим..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold"
          >
            <option value="ALL">Бардык категориялар (15)</option>
            {categories.map(c => (
              <option key={c.id} value={c.id}>
                {c.name[locale]}
              </option>
            ))}
          </select>

          <select
            value={subjectFilter}
            onChange={e => setSubjectFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold"
          >
            <option value="ALL">Бардык предметтер</option>
            <option value="Кыргыз тили жана адабияты">Кыргыз тили жана адабияты</option>
            <option value="Физика">Физика</option>
            <option value="Алгебра">Алгебра</option>
            <option value="Химия">Химия</option>
          </select>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold"
          >
            <option value="ALL">Бардык статустар</option>
            {(['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'RETURNED', 'RESUBMITTED', 'PENDING_DIRECTOR', 'APPROVED', 'REJECTED', 'ARCHIVED'] as DocumentStatus[]).map(
              st => (
                <option key={st} value={st}>
                  {STATUS_LABELS[locale][st]}
                </option>
              )
            )}
          </select>
        </div>

        {/* List View vs Grid View */}
        {viewMode === 'list' ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400">
                  <th className="py-2.5 pr-3">Документ ID</th>
                  <th className="py-2.5 px-3">Аталышы</th>
                  <th className="py-2.5 px-3">Мугалим / Предмет</th>
                  <th className="py-2.5 px-3">Класс / Мезгил</th>
                  <th className="py-2.5 px-3">Статус</th>
                  <th className="py-2.5 pl-3 text-right">Аракеттер</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredDocs.map(doc => (
                  <tr key={doc.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="py-3.5 pr-3 font-mono font-extrabold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                      {doc.docNumber} (v{doc.currentVersion})
                    </td>
                    <td className="py-3.5 px-3 font-bold text-slate-900 dark:text-white max-w-sm">
                      {doc.title}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="font-semibold">{doc.authorName}</div>
                      <div className="text-[11px] text-slate-500">{doc.subject}</div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap text-slate-500">
                      {doc.grade} • {doc.period}
                    </td>
                    <td className="py-3.5 px-3">
                      <StatusBadge status={doc.status} isOverdue={doc.isOverdue} locale={locale} />
                    </td>
                    <td className="py-3.5 pl-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => navigate('document-details', doc.id)}
                        className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-600 hover:text-white dark:bg-indigo-500/15 text-[#6366F1] dark:text-indigo-300 font-bold transition cursor-pointer"
                      >
                        Көрүү / Текшерүү
                      </button>
                      {doc.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() => navigate('public-qr-verify', doc.id)}
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold cursor-pointer"
                        >
                          QR
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredDocs.map(doc => (
              <div
                key={doc.id}
                className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-extrabold text-xs text-[#6366F1]">{doc.docNumber}</span>
                    <StatusBadge status={doc.status} isOverdue={doc.isOverdue} locale={locale} />
                  </div>
                  <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">{doc.title}</h3>
                  <div className="text-xs text-slate-500">
                    {doc.authorName} • {doc.subject} ({doc.grade})
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] font-mono text-slate-400">Версия v{doc.currentVersion}</span>
                  <button
                    type="button"
                    onClick={() => navigate('document-details', doc.id)}
                    className="px-3 py-1.5 rounded-xl bg-[#6366F1] text-white text-xs font-bold cursor-pointer"
                  >
                    Документти ачуу →
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return null;
};
