import React, { useEffect, useRef, useState } from 'react';
import { FileUp, CheckCircle2, AlertTriangle, RotateCcw, Download, FileJson, Edit3 } from 'lucide-react';
import { apiFetch, getToken } from '../../api';
import { type Lang } from '../../i18n';

interface PreviewEntry {
  dayOfWeek: number;
  lessonNumber: number;
  startTime: string;
  endTime: string;
  isEmpty: boolean;
  subject: string;
  teacher: string;
  isFlagged: boolean;
  flagReason: string;
  sourcePage: number;
}

interface PreviewClass {
  grade: number;
  className: string;
  displayName: string;
  classTeacher: string;
  curriculumType: string;
  suggestedShift: 1 | 2 | 3;
  sourceFile: string;
  sourcePage: number;
  entries: PreviewEntry[];
}

interface PdfPreview {
  filename: string;
  pagesCount: number;
  totalEntries: number;
  duplicateCount: number;
  classes: PreviewClass[];
  warnings: Array<{ className: string; dayOfWeek?: number; lessonNumber?: number; reason: string; sourcePage: number }>;
}

interface ImportHistoryItem {
  id: number;
  filename: string;
  grade_number: number;
  total_classes: number;
  total_entries: number;
  warnings_count: number;
  status: 'preview' | 'confirmed' | 'rolled_back';
  created_at: string;
}

export const PdfImportTab: React.FC<{ lang: Lang; dark: boolean }> = ({ dark }) => {
  const [previews, setPreviews] = useState<PdfPreview[]>([]);
  const [history, setHistory] = useState<ImportHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [overwriteApproved, setOverwriteApproved] = useState(false);
  const [msg, setMsg] = useState('');
  const [selectedPreviewIdx, setSelectedPreviewIdx] = useState(0);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const loadHistory = async () => {
    const h = await apiFetch<ImportHistoryItem[]>('/api/admin/pdf/history');
    setHistory(h);
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const inputCls = `px-2.5 py-1 rounded-lg border text-xs ${
    dark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setLoading(true);
    setProgressText(`${files.length} PDF файл окулууда...`);
    setMsg('');
    const form = new FormData();
    for (const f of Array.from(files)) {
      form.append('files', f);
    }
    try {
      const res = await apiFetch<{ previews: PdfPreview[] }>('/api/admin/pdf/preview', {
        method: 'POST',
        body: form
      });
      setPreviews(res.previews);
      setSelectedPreviewIdx(0);
      setProgressText('');
    } catch (err) {
      setMsg(`Ката табылды: ${(err as Error).message}`);
      setProgressText('');
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const handleConfirm = async () => {
    if (previews.length === 0) return;
    setLoading(true);
    setProgressText('Базага сакталууда...');
    try {
      const res = await apiFetch<{ summary: Array<{ filename: string; entriesImported: number; skippedApproved: number }> }>(
        '/api/admin/pdf/confirm',
        {
          method: 'POST',
          body: JSON.stringify({ previews, overwriteApproved })
        }
      );
      const totalImp = res.summary.reduce((a, b) => a + b.entriesImported, 0);
      const totalSkip = res.summary.reduce((a, b) => a + b.skippedApproved, 0);
      setMsg(`Ийгиликтүү сакталды: ${totalImp} сабак импорттолду${totalSkip ? `, ${totalSkip} бекитилген сабак өткөрүлдү` : ''}.`);
      setPreviews([]);
      setProgressText('');
      await loadHistory();
    } catch (err) {
      setMsg(`Ката табылды: ${(err as Error).message}`);
      setProgressText('');
    } finally {
      setLoading(false);
    }
  };

  const handleRollback = async (id: number) => {
    await apiFetch(`/api/admin/pdf/rollback/${id}`, { method: 'POST' });
    setMsg('Импорт артка кайтарылды (Rollback).');
    loadHistory();
  };

  const activePreview = previews[selectedPreviewIdx];

  return (
    <div className="space-y-6">
      {/* Upload & Export Controls */}
      <div className={`p-5 rounded-2xl border ${card} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => fileRef.current?.click()}
            disabled={loading}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <FileUp className="w-4 h-4" />
            PDF жүктөө (Бир же бир нече файл)
          </button>
          <input ref={fileRef} type="file" accept=".pdf" multiple onChange={handleUpload} className="hidden" />
          {progressText && <span className="text-sm font-medium text-indigo-500">{progressText}</span>}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => {
              const token = getToken();
              window.open(`/api/admin/timetable/export?token=${encodeURIComponent(token || '')}`, '_blank');
            }}
            className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" /> Excel экспорт
          </button>
          <button
            onClick={() => {
              const token = getToken();
              window.open(`/api/admin/timetable/export-json?token=${encodeURIComponent(token || '')}`, '_blank');
            }}
            className="px-3.5 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="w-4 h-4" /> JSON экспорт
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-sm font-semibold">{msg}</div>
      )}

      {/* Preview Section */}
      {previews.length > 0 && (
        <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/20 pb-3">
            <div className="flex flex-wrap gap-2">
              {previews.map((p, idx) => (
                <button
                  key={p.filename}
                  onClick={() => setSelectedPreviewIdx(idx)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    idx === selectedPreviewIdx ? 'bg-indigo-600 text-white' : 'bg-slate-500/15'
                  }`}
                >
                  {p.filename} ({p.classes.length} кл / {p.totalEntries} сабак)
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={overwriteApproved}
                  onChange={e => setOverwriteApproved(e.target.checked)}
                  className="accent-indigo-600"
                />
                Бекитилген жазууларды жаңылоо
              </label>
              <button
                onClick={handleConfirm}
                disabled={loading}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Сактоо (Ырастоо)
              </button>
            </div>
          </div>

          {activePreview && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-500/10">
                  <div className="opacity-70">Беттер</div>
                  <div className="text-lg font-bold">{activePreview.pagesCount}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-500/10">
                  <div className="opacity-70">Класстар</div>
                  <div className="text-lg font-bold">{activePreview.classes.length}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-500/10">
                  <div className="opacity-70">Дубликаттар</div>
                  <div className="text-lg font-bold text-amber-500">{activePreview.duplicateCount}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-500/10">
                  <div className="opacity-70">Эскертүүлөр</div>
                  <div className="text-lg font-bold text-rose-500">{activePreview.warnings.length}</div>
                </div>
              </div>

              {activePreview.warnings.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1">
                  <div className="text-xs font-bold text-amber-500 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" /> Текшерүү (Ката табылды / Эскертүүлөр):
                  </div>
                  {activePreview.warnings.map((w, i) => (
                    <div key={i} className="text-xs">
                      • <b>{w.className}</b> (Бет {w.sourcePage}, {w.lessonNumber}-сабак): {w.reason}
                    </div>
                  ))}
                </div>
              )}

              {/* Editable class list before confirmation */}
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {activePreview.classes.map((cls, cIdx) => (
                  <div key={cls.className} className="p-3 rounded-xl border border-slate-700/20 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-bold">
                        <Edit3 className="w-3.5 h-3.5 text-indigo-500" />
                        <input
                          value={cls.className}
                          onChange={e => {
                            const val = e.target.value;
                            setPreviews(prev =>
                              prev.map((pr, pi) =>
                                pi === selectedPreviewIdx
                                  ? {
                                      ...pr,
                                      classes: pr.classes.map((c, ci) => (ci === cIdx ? { ...c, className: val } : c))
                                    }
                                  : pr
                              )
                            );
                          }}
                          className={inputCls}
                        />
                        <span className="text-xs font-normal opacity-70">Мугалим: {cls.classTeacher}</span>
                      </div>

                      <select
                        value={cls.suggestedShift}
                        onChange={e => {
                          const s = Number(e.target.value) as 1 | 2 | 3;
                          setPreviews(prev =>
                            prev.map((pr, pi) =>
                              pi === selectedPreviewIdx
                                ? {
                                    ...pr,
                                    classes: pr.classes.map((c, ci) => (ci === cIdx ? { ...c, suggestedShift: s } : c))
                                  }
                                : pr
                            )
                          );
                        }}
                        className={inputCls}
                      >
                        <option value={1}>1-смена</option>
                        <option value={2}>2-смена</option>
                        <option value={3}>3-смена</option>
                      </select>
                    </div>
                    <div className="text-xs opacity-75">
                      Сабактар: {cls.entries.filter(e => !e.isEmpty).length} • Барак: {cls.sourcePage} • Түрү:{' '}
                      {cls.curriculumType}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Import History */}
      <div className={`p-5 rounded-2xl border ${card}`}>
        <h3 className="font-bold text-base mb-3">Импорт тарыхы</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className={dark ? 'bg-slate-800/60' : 'bg-slate-100'}>
                <th className="p-2.5 text-left">Файл</th>
                <th className="p-2.5 text-left">Класстар</th>
                <th className="p-2.5 text-left">Сабактар</th>
                <th className="p-2.5 text-left">Эскертүүлөр</th>
                <th className="p-2.5 text-left">Абалы</th>
                <th className="p-2.5 text-left">Убакыт</th>
                <th className="p-2.5 text-right">Аракет</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/20">
              {history.map(h => (
                <tr key={h.id}>
                  <td className="p-2.5 font-semibold">{h.filename}</td>
                  <td className="p-2.5">{h.total_classes}</td>
                  <td className="p-2.5">{h.total_entries}</td>
                  <td className="p-2.5">{h.warnings_count}</td>
                  <td className="p-2.5">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        h.status === 'confirmed'
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : h.status === 'rolled_back'
                          ? 'bg-rose-500/15 text-rose-500'
                          : 'bg-amber-500/15 text-amber-500'
                      }`}
                    >
                      {h.status}
                    </span>
                  </td>
                  <td className="p-2.5 font-mono">{h.created_at.slice(0, 19).replace('T', ' ')}</td>
                  <td className="p-2.5 text-right">
                    {h.status === 'confirmed' && (
                      <button
                        onClick={() => handleRollback(h.id)}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" /> Артка кайтаруу
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
