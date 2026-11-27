import React, { useEffect, useState } from 'react';
import { Clock, Save, Sparkles } from 'lucide-react';
import { apiFetch } from '../../api';
import { type Lang } from '../../i18n';

interface ShiftRow {
  shift_number: number;
  name: string;
  start_time: string;
  end_time: string;
  approved: number;
}

export const ShiftsTab: React.FC<{ lang: Lang; dark: boolean }> = ({ dark }) => {
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [counts, setCounts] = useState<Array<{ shift: number; count: number }>>([]);
  const [shiftSwitchTime, setShiftSwitchTime] = useState('13:00');
  const [suggestions, setSuggestions] = useState<
    Array<{ classId: number; className: string; firstStart: string; suggestedShift: number }>
  >([]);
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [res, settings] = await Promise.all([
      apiFetch<{ shifts: ShiftRow[]; classCounts: Array<{ shift: number; count: number }> }>('/api/admin/shifts'),
      apiFetch<Record<string, string>>('/api/admin/settings')
    ]);
    setShifts(res.shifts);
    setCounts(res.classCounts);
    if (settings.shift_switch_time) setShiftSwitchTime(settings.shift_switch_time);
  };

  useEffect(() => {
    load();
  }, []);

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const inputCls = `w-full px-3 py-1.5 rounded-xl border text-sm ${
    dark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  return (
    <div className="space-y-6">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 text-sm font-semibold">
          {msg}
        </div>
      )}

      {/* Configurable Automatic Display Shift Switching Time (Default 13:00 Asia/Bishkek) */}
      <div className={`p-5 rounded-2xl border ${card} flex flex-wrap items-center justify-between gap-4`}>
        <div className="space-y-1">
          <h3 className="font-bold text-base flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-500" />
            Экрандарда автоматтык смена алмашуу убактысы (1-смена → 2-смена)
          </h3>
          <p className="text-xs opacity-70">
            Asia/Bishkek убактысы боюнча. Бул убакытка чейин 1-смена, так ушул убакыттан баштап 2-смена көрсөтүлөт. Коңгуроо графигине таасир этпейт.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="time"
            value={shiftSwitchTime}
            onChange={e => setShiftSwitchTime(e.target.value)}
            className={`${inputCls} w-32`}
          />
          <button
            onClick={async () => {
              await apiFetch('/api/admin/settings', {
                method: 'PUT',
                body: JSON.stringify({ shift_switch_time: shiftSwitchTime })
              });
              setMsg(`Смена алмашуу убактысы (${shiftSwitchTime}) сакталды!`);
              setTimeout(() => setMsg(''), 3000);
            }}
            className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-4 h-4" /> Сактоо
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {shifts.map(s => {
          const cnt = counts.find(c => c.shift === s.shift_number)?.count || 0;
          return (
            <div key={s.shift_number} className={`p-5 rounded-2xl border space-y-3 ${card}`}>
              <div className="flex items-center justify-between">
                <div className="font-bold text-indigo-500 flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  {s.shift_number}-смена
                </div>
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-500/15">{cnt} класс</span>
              </div>
              <div>
                <label className="text-xs opacity-70">Аталышы</label>
                <input
                  value={s.name}
                  onChange={e =>
                    setShifts(prev =>
                      prev.map(x => (x.shift_number === s.shift_number ? { ...x, name: e.target.value } : x))
                    )
                  }
                  className={inputCls}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs opacity-70">Башталышы</label>
                  <input
                    type="time"
                    value={s.start_time}
                    onChange={e =>
                      setShifts(prev =>
                        prev.map(x => (x.shift_number === s.shift_number ? { ...x, start_time: e.target.value } : x))
                      )
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="text-xs opacity-70">Аягы</label>
                  <input
                    type="time"
                    value={s.end_time}
                    onChange={e =>
                      setShifts(prev =>
                        prev.map(x => (x.shift_number === s.shift_number ? { ...x, end_time: e.target.value } : x))
                      )
                    }
                    className={inputCls}
                  />
                </div>
              </div>
              <button
                onClick={async () => {
                  await apiFetch(`/api/admin/shifts/${s.shift_number}`, {
                    method: 'PUT',
                    body: JSON.stringify(s)
                  });
                  setMsg(`${s.shift_number}-смена сакталды!`);
                  setTimeout(() => setMsg(''), 3000);
                }}
                className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Save className="w-4 h-4" /> Сактоо
              </button>
            </div>
          );
        })}
      </div>

      {/* Auto-suggest shift assignment */}
      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-base">Импорттолгон убакыт боюнча смена сунуштоо</h3>
          <button
            onClick={async () => {
              const res = await apiFetch<{
                suggestions: Array<{ classId: number; className: string; firstStart: string; suggestedShift: number }>;
              }>('/api/admin/shifts/suggest', { method: 'POST' });
              setSuggestions(res.suggestions);
            }}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" /> Сунуштарды эсептөө
          </button>
        </div>

        {suggestions.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 max-h-64 overflow-y-auto text-xs">
            {suggestions.map(sg => (
              <div key={sg.classId} className="p-2.5 rounded-xl border border-slate-700/20">
                <div className="font-bold">{sg.className}</div>
                <div className="opacity-70">1-сабак: {sg.firstStart}</div>
                <div className="font-semibold text-indigo-500">Сунуш: {sg.suggestedShift}-смена</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
