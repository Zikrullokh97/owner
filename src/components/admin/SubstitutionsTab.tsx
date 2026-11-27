import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../../api';
import { getDayName, type Lang } from '../../i18n';

interface SubRow {
  id: number;
  class_name: string;
  day_of_week: number;
  shift: number;
  lesson_number: number;
  start_time: string;
  end_time: string;
  status: 'substitution' | 'cancelled';
  subject_name: string;
  teacher_name: string;
  substitute_teacher_name: string;
  note: string;
}

export const SubstitutionsTab: React.FC<{ lang: Lang; dark: boolean }> = ({ lang, dark }) => {
  const [rows, setRows] = useState<SubRow[]>([]);

  const load = async () => {
    const data = await apiFetch<SubRow[]>('/api/admin/substitutions');
    setRows(data);
  };

  useEffect(() => {
    load();
  }, []);

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';

  return (
    <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-bold text-lg">Сабактарды алмаштыруу жана токтотулган сабактар</h3>
          <p className="text-xs opacity-70">
            Сабакты алмаштыруу же токтотуу үчүн «Сабактардын жадыбалы» бөлүмүнөн тиешелүү уячаны басыңыз.
          </p>
        </div>
        <button
          onClick={load}
          className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Жаңылоо
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="p-8 text-center text-sm opacity-60">Учурда алмаштырылган же токтотулган сабактар жок.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className={dark ? 'bg-slate-800/60' : 'bg-slate-100'}>
                <th className="p-2.5 text-left">Класс</th>
                <th className="p-2.5 text-left">Күн / Смена</th>
                <th className="p-2.5 text-left">Сабак</th>
                <th className="p-2.5 text-left">Предмет</th>
                <th className="p-2.5 text-left">Негизги мугалим</th>
                <th className="p-2.5 text-left">Алмаштырган мугалим</th>
                <th className="p-2.5 text-left">Абалы</th>
                <th className="p-2.5 text-left">Эскертүү</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/20">
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="p-2.5 font-bold">{r.class_name}</td>
                  <td className="p-2.5">
                    {getDayName(lang, r.day_of_week)} • {r.shift}-см.
                  </td>
                  <td className="p-2.5 font-mono">
                    {r.lesson_number}-сабак ({r.start_time}-{r.end_time})
                  </td>
                  <td className="p-2.5">{r.subject_name}</td>
                  <td className="p-2.5">{r.teacher_name}</td>
                  <td className="p-2.5 font-semibold text-amber-500">{r.substitute_teacher_name || '—'}</td>
                  <td className="p-2.5">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        r.status === 'substitution' ? 'bg-amber-500/15 text-amber-500' : 'bg-rose-500/15 text-rose-500'
                      }`}
                    >
                      {r.status === 'substitution' ? 'Алмаштыруу' : 'Токтотулду'}
                    </span>
                  </td>
                  <td className="p-2.5 opacity-80">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
