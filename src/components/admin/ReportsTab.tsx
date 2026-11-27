import React, { useEffect, useState } from 'react';
import { AlertTriangle, FileText, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../api';
import { type Lang } from '../../i18n';

interface ReportsData {
  perFile: Array<{ source_file: string; classes_count: number; entries_count: number; flagged_count: number }>;
  flaggedEntries: Array<{
    id: number;
    class_name: string;
    day_of_week: number;
    lesson_number: number;
    start_time: string;
    end_time: string;
    subject_name: string;
    teacher_name: string;
    source_file: string;
    source_page: number;
    flag_reason: string;
  }>;
  gradeCounts: Array<{ grade: number; classes_count: number }>;
  missingGrades: number[];
  individualCount: number;
}

export const ReportsTab: React.FC<{ lang: Lang; dark: boolean }> = ({ dark }) => {
  const [data, setData] = useState<ReportsData | null>(null);

  useEffect(() => {
    apiFetch<ReportsData>('/api/admin/reports').then(setData);
  }, []);

  if (!data) return <div className="p-8 text-center opacity-60">Жүктөлүүдө...</div>;

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';

  return (
    <div className="space-y-6">
      {/* Missing Grades Alert */}
      {data.missingGrades.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center gap-3 text-sm">
          <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
          <div>
            <b>Жетишпеген класстар:</b> {data.missingGrades.join(', ')}-класс үчүн PDF жадыбалы жүктөлө элек. Кийинчерээк «PDF импорт» бөлүмүнөн жүктөй аласыз.
          </div>
        </div>
      )}

      {/* Per-PDF Summary */}
      <div className={`p-5 rounded-2xl border ${card} space-y-3`}>
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-lg flex items-center gap-2">
            <FileText className="w-5 h-5 text-indigo-500" />
            PDF файлдар боюнча импорт отчёту
          </h3>
          <span className="text-xs font-semibold px-3 py-1 rounded-full bg-indigo-500/15 text-indigo-500">
            Жеке окутуу (-И-): {data.individualCount} класс
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className={dark ? 'bg-slate-800/60' : 'bg-slate-100'}>
                <th className="p-2.5 text-left">PDF файл</th>
                <th className="p-2.5 text-left">Класстар</th>
                <th className="p-2.5 text-left">Сабак жазуулары</th>
                <th className="p-2.5 text-left">Текшерүү эскертүүлөрү</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/20">
              {data.perFile.map(f => (
                <tr key={f.source_file}>
                  <td className="p-2.5 font-semibold">{f.source_file}</td>
                  <td className="p-2.5">{f.classes_count}</td>
                  <td className="p-2.5">{f.entries_count}</td>
                  <td className="p-2.5">
                    {f.flagged_count > 0 ? (
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 font-semibold">
                        {f.flagged_count} эскертүү
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-500 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Таза
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Flagged / Ambiguous Records */}
      <div className={`p-5 rounded-2xl border ${card} space-y-3`}>
        <h3 className="font-bold text-base flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-500" />
          Текшерүүнү талап кылган жазуулар ({data.flaggedEntries.length})
        </h3>
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className={dark ? 'bg-slate-800/60' : 'bg-slate-100'}>
                <th className="p-2 text-left">Класс</th>
                <th className="p-2 text-left">Сабак / Убакыт</th>
                <th className="p-2 text-left">Предмет</th>
                <th className="p-2 text-left">Файл / Бет</th>
                <th className="p-2 text-left">Себеби</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/20">
              {data.flaggedEntries.map(e => (
                <tr key={e.id}>
                  <td className="p-2 font-bold">{e.class_name}</td>
                  <td className="p-2 font-mono">
                    {e.lesson_number}-сабак ({e.start_time}-{e.end_time})
                  </td>
                  <td className="p-2">{e.subject_name}</td>
                  <td className="p-2">
                    {e.source_file} (б.{e.source_page})
                  </td>
                  <td className="p-2 text-amber-500 font-medium">{e.flag_reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
