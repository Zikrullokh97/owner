import React, { useEffect, useRef, useState } from 'react';
import { Bell, Square, Volume2, Upload, Trash2, Plus, Save, CalendarOff } from 'lucide-react';
import { apiFetch } from '../../api';
import { t, type Lang } from '../../i18n';

interface BellSchedule {
  id: number;
  shift: number;
  lesson_number: number;
  start_time: string;
  end_time: string;
  start_sound_id: number | null;
  end_sound_id: number | null;
  enabled: number;
  approved?: number;
}
interface AudioFile {
  id: number;
  name: string;
  filename: string;
  category: string;
  size_bytes: number;
}
interface Holiday {
  id: number;
  date: string;
  title: string;
  shift: number;
  is_working_day: number;
}
interface BellHistory {
  id: number;
  exec_key: string;
  shift: number;
  lesson_number: number;
  bell_type: string;
  scheduled_time: string;
  executed_at: string;
  status: string;
  triggered_by: string;
}

export const BellsTab: React.FC<{ lang: Lang; dark: boolean }> = ({ lang, dark }) => {
  const [shift, setShift] = useState<1 | 2 | 3>(1);
  const [schedules, setSchedules] = useState<BellSchedule[]>([]);
  const [files, setFiles] = useState<AudioFile[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [history, setHistory] = useState<BellHistory[]>([]);
  const [statusMsg, setStatusMsg] = useState('');

  // Auto-generate shift times helper
  const [genStart, setGenStart] = useState('08:00');
  const [genLessonMin, setGenLessonMin] = useState(45);
  const [genBreakMin, setGenBreakMin] = useState(10);

  // Holiday form
  const [newHol, setNewHol] = useState({ date: '', title: '', shift: 0, is_working_day: 0 });
  const audioUploadRef = useRef<HTMLInputElement | null>(null);
  const [uploadCategory, setUploadCategory] = useState<'bell_start' | 'bell_end' | 'announcement'>('bell_start');

  const loadAll = async () => {
    const [s, f, h, hist] = await Promise.all([
      apiFetch<BellSchedule[]>('/api/admin/bells/schedules'),
      apiFetch<AudioFile[]>('/api/admin/audio/files'),
      apiFetch<Holiday[]>('/api/admin/bells/holidays'),
      apiFetch<BellHistory[]>('/api/admin/bells/history')
    ]);
    setSchedules(s);
    setFiles(f);
    setHolidays(h);
    setHistory(hist);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const inputCls = `px-3 py-1.5 rounded-xl border text-sm ${
    dark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  const shiftRows = schedules
    .filter(s => s.shift === shift)
    .sort((a, b) => a.lesson_number - b.lesson_number);

  const updateRow = (lessonNumber: number, patch: Partial<BellSchedule>) => {
    setSchedules(prev =>
      prev.map(r => (r.shift === shift && r.lesson_number === lessonNumber ? { ...r, ...patch } : r))
    );
  };

  const addLessonRow = () => {
    const maxLesson = shiftRows.reduce((m, r) => Math.max(m, r.lesson_number), 0);
    if (maxLesson >= 12) return;
    const nextLesson = maxLesson + 1;
    const last = shiftRows[shiftRows.length - 1];
    const [h, m] = (last?.end_time || '08:00').split(':').map(Number);
    const startMin = (h || 8) * 60 + (m || 0) + 5;
    const endMin = startMin + 45;
    const fmt = (mins: number) =>
      `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    const defaultStartSound = files.find(f => f.category === 'bell_start')?.id ?? files[0]?.id ?? null;
    const defaultEndSound = files.find(f => f.category === 'bell_end')?.id ?? files[0]?.id ?? null;
    setSchedules(prev => [
      ...prev,
      {
        id: -Date.now(),
        shift,
        lesson_number: nextLesson,
        start_time: fmt(startMin),
        end_time: fmt(endMin),
        start_sound_id: defaultStartSound,
        end_sound_id: defaultEndSound,
        enabled: 1,
        approved: 0
      }
    ]);
  };

  const loadSuggestedFromPdf = async () => {
    const res = await apiFetch<{
      suggestions: Array<{ shift: number; lesson_number: number; start_time: string; end_time: string; conflict: boolean }>;
    }>('/api/admin/bells/schedules/suggest', { method: 'POST' });
    const forShift = res.suggestions.filter(s => s.shift === shift);
    if (forShift.length === 0) {
      setStatusMsg(`${shift}-смена үчүн PDF убактылары табылган жок.`);
      return;
    }
    const defaultStartSound = files.find(f => f.category === 'bell_start')?.id ?? files[0]?.id ?? null;
    const defaultEndSound = files.find(f => f.category === 'bell_end')?.id ?? files[0]?.id ?? null;
    setSchedules(prev => {
      const others = prev.filter(r => r.shift !== shift);
      const updated = forShift.map(sug => {
        const existing = prev.find(r => r.shift === shift && r.lesson_number === sug.lesson_number);
        return {
          id: existing?.id ?? -sug.lesson_number,
          shift,
          lesson_number: sug.lesson_number,
          start_time: sug.start_time,
          end_time: sug.end_time,
          start_sound_id: existing?.start_sound_id ?? defaultStartSound,
          end_sound_id: existing?.end_sound_id ?? defaultEndSound,
          enabled: existing?.enabled ?? 1,
          approved: 0
        };
      });
      return [...others, ...updated];
    });
    const conflicts = forShift.filter(s => s.conflict).length;
    setStatusMsg(
      `${shift}-смена үчүн PDF убактылары жүктөлдү (${forShift.length} сабак${conflicts ? `, ${conflicts} айырмачылык бар` : ''}). Текшерип, «Бекитилген» белгисин коюп «Сактоо» басыңыз.`
    );
  };

  const applyAutoSchedule = () => {
    const [h, m] = genStart.split(':').map(Number);
    let curMin = h * 60 + m;
    const fmt = (mins: number) =>
      `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

    setSchedules(prev =>
      prev.map(r => {
        if (r.shift !== shift) return r;
        const st = curMin + (r.lesson_number - 1) * (genLessonMin + genBreakMin);
        const et = st + genLessonMin;
        return { ...r, start_time: fmt(st), end_time: fmt(et) };
      })
    );
  };

  const saveSchedules = async () => {
    await apiFetch('/api/admin/bells/schedules', {
      method: 'PUT',
      body: JSON.stringify({ schedules })
    });
    setStatusMsg('Коңгуроо жадыбалы ийгиликтүү сакталды!');
    setTimeout(() => setStatusMsg(''), 3000);
  };

  const handleUploadAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    form.append('name', file.name.replace(/\.(mp3|wav)$/i, ''));
    form.append('category', uploadCategory);
    try {
      await apiFetch('/api/admin/audio/upload', { method: 'POST', body: form });
      setStatusMsg('Аудио файл жүктөлдү!');
      loadAll();
    } catch (err) {
      setStatusMsg(`Ката: ${(err as Error).message}`);
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Action Bar */}
      <div className={`p-5 rounded-2xl border ${card} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={async () => {
              await apiFetch('/api/admin/bells/manual', { method: 'POST', body: JSON.stringify({ bellType: 'start' }) });
              setStatusMsg('Кол менен коңгуроо кагылды!');
              loadAll();
            }}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm flex items-center gap-2 cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {t(lang, 'manualBell')}
          </button>

          <button
            onClick={async () => {
              await apiFetch('/api/admin/bells/test', { method: 'POST', body: JSON.stringify({ bellType: 'start' }) });
              setStatusMsg('Тесттик үн ойнотулду!');
              loadAll();
            }}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm flex items-center gap-2 cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
            {t(lang, 'testSound')}
          </button>
        </div>

        <button
          onClick={async () => {
            await apiFetch('/api/admin/bells/stop', { method: 'POST' });
            setStatusMsg('Авариялык токтотуу бардык түзмөктөргө жөнөтүлдү!');
            loadAll();
          }}
          className="px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-sm flex items-center gap-2 shadow-lg shadow-rose-600/25 cursor-pointer"
        >
          <Square className="w-4 h-4 fill-current" />
          {t(lang, 'emergencyStop')}
        </button>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 text-sm font-semibold">
          {statusMsg}
        </div>
      )}

      {/* Bell Schedules */}
      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            {([1, 2, 3] as const).map(s => (
              <button
                key={s}
                onClick={() => setShift(s)}
                className={`px-4 py-1.5 rounded-lg text-sm font-bold cursor-pointer ${
                  shift === s ? 'bg-indigo-600 text-white' : dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100'
                }`}
              >
                {s}-{t(lang, 'shift')}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span>Башталышы:</span>
            <input type="time" value={genStart} onChange={e => setGenStart(e.target.value)} className={inputCls} />
            <span>Сабак (мүн):</span>
            <input
              type="number"
              value={genLessonMin}
              onChange={e => setGenLessonMin(Number(e.target.value))}
              className={`${inputCls} w-16`}
            />
            <span>Танапис (мүн):</span>
            <input
              type="number"
              value={genBreakMin}
              onChange={e => setGenBreakMin(Number(e.target.value))}
              className={`${inputCls} w-16`}
            />
            <button
              onClick={applyAutoSchedule}
              className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-semibold cursor-pointer"
            >
              Авто толтуруу
            </button>
            <button
              onClick={loadSuggestedFromPdf}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
            >
              PDF убактысын сунуштоо
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className={dark ? 'bg-slate-800/60' : 'bg-slate-100'}>
                <th className="p-2.5 text-left">{t(lang, 'lesson')}</th>
                <th className="p-2.5 text-left">{t(lang, 'startTime')}</th>
                <th className="p-2.5 text-left">{t(lang, 'endTime')}</th>
                <th className="p-2.5 text-left">Башталыш үнү</th>
                <th className="p-2.5 text-left">Аягы үнү</th>
                <th className="p-2.5 text-center">Активдүү</th>
                <th className="p-2.5 text-center">Бекитилген</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/20">
              {shiftRows.map(row => (
                <tr key={`${row.shift}-${row.lesson_number}`}>
                  <td className="p-2.5 font-bold">{row.lesson_number}-{t(lang, 'lesson')}</td>
                  <td className="p-2.5">
                    <input
                      type="time"
                      value={row.start_time}
                      onChange={e => updateRow(row.lesson_number, { start_time: e.target.value })}
                      className={inputCls}
                    />
                  </td>
                  <td className="p-2.5">
                    <input
                      type="time"
                      value={row.end_time}
                      onChange={e => updateRow(row.lesson_number, { end_time: e.target.value })}
                      className={inputCls}
                    />
                  </td>
                  <td className="p-2.5">
                    <select
                      value={row.start_sound_id || ''}
                      onChange={e => updateRow(row.lesson_number, { start_sound_id: Number(e.target.value) || null })}
                      className={inputCls}
                    >
                      {files.map(f => (
                        <option key={f.id} value={f.id}>{f.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="p-2.5">
                    <select
                      value={row.end_sound_id || ''}
                      onChange={e => updateRow(row.lesson_number, { end_sound_id: Number(e.target.value) || null })}
                      className={inputCls}
                    >
                      {files.map(f => (
                        <option key={f.id} value={f.id}>{f.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={row.enabled === 1}
                      onChange={e => updateRow(row.lesson_number, { enabled: e.target.checked ? 1 : 0 })}
                      className="w-4 h-4 accent-indigo-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={(row.approved ?? 1) === 1}
                      onChange={e => updateRow(row.lesson_number, { approved: e.target.checked ? 1 : 0 })}
                      className="w-4 h-4 accent-emerald-600 cursor-pointer"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between">
          <button
            onClick={addLessonRow}
            className="px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Сабак кошуу
          </button>
          <button
            onClick={saveSchedules}
            className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {t(lang, 'save')}
          </button>
        </div>
      </div>

      {/* Audio Files & Holidays */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-base">{t(lang, 'audioFiles')}</h3>
            <div className="flex items-center gap-2">
              <select
                value={uploadCategory}
                onChange={e => setUploadCategory(e.target.value as 'bell_start' | 'bell_end' | 'announcement')}
                className={inputCls}
              >
                <option value="bell_start">Башталыш</option>
                <option value="bell_end">Аягы</option>
                <option value="announcement">Кулактандыруу</option>
              </select>
              <button
                onClick={() => audioUploadRef.current?.click()}
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                MP3/WAV
              </button>
              <input ref={audioUploadRef} type="file" accept=".mp3,.wav" onChange={handleUploadAudio} className="hidden" />
            </div>
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto">
            {files.map(f => (
              <div key={f.id} className="p-2.5 rounded-xl border border-slate-700/20 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate">{f.name}</div>
                  <div className="text-xs opacity-60">{f.category} • {(f.size_bytes / 1024).toFixed(1)} KB</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <audio controls src={`/uploads/${f.filename}`} className="h-8 w-36" />
                  {!f.filename.startsWith('default-bell-') && (
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/audio/files/${f.id}`, { method: 'DELETE' });
                        loadAll();
                      }}
                      className="text-rose-500 p-1.5 rounded-lg hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
          <h3 className="font-bold text-base flex items-center gap-2">
            <CalendarOff className="w-4 h-4 text-amber-500" />
            {t(lang, 'holidays')}
          </h3>
          <div className="flex flex-wrap gap-2">
            <input
              type="date"
              value={newHol.date}
              onChange={e => setNewHol({ ...newHol, date: e.target.value })}
              className={inputCls}
            />
            <input
              placeholder="Майрам / себеп"
              value={newHol.title}
              onChange={e => setNewHol({ ...newHol, title: e.target.value })}
              className={`${inputCls} flex-1`}
            />
            <button
              onClick={async () => {
                if (!newHol.date || !newHol.title) return;
                await apiFetch('/api/admin/bells/holidays', { method: 'POST', body: JSON.stringify(newHol) });
                setNewHol({ date: '', title: '', shift: 0, is_working_day: 0 });
                loadAll();
              }}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> {t(lang, 'add')}
            </button>
          </div>
          <div className="space-y-2 max-h-52 overflow-y-auto">
            {holidays.map(h => (
              <div key={h.id} className="p-2.5 rounded-xl border border-slate-700/20 flex items-center justify-between text-sm">
                <div>
                  <span className="font-mono font-bold mr-2">{h.date}</span>
                  <span>{h.title}</span>
                </div>
                <button
                  onClick={async () => {
                    await apiFetch(`/api/admin/bells/holidays/${h.id}`, { method: 'DELETE' });
                    loadAll();
                  }}
                  className="text-rose-500 p-1 rounded-lg hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bell Execution History */}
      <div className={`p-5 rounded-2xl border ${card}`}>
        <h3 className="font-bold text-base mb-3">{t(lang, 'recentBells')}</h3>
        <div className="overflow-x-auto max-h-64 overflow-y-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className={dark ? 'bg-slate-800/60' : 'bg-slate-100'}>
                <th className="p-2 text-left">Убакыт</th>
                <th className="p-2 text-left">Түрү</th>
                <th className="p-2 text-left">Смена / Сабак</th>
                <th className="p-2 text-left">Булак</th>
                <th className="p-2 text-left">Абалы</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/20">
              {history.map(h => (
                <tr key={h.id}>
                  <td className="p-2 font-mono">{h.executed_at.slice(0, 19).replace('T', ' ')}</td>
                  <td className="p-2 font-semibold uppercase">{h.bell_type}</td>
                  <td className="p-2">{h.shift > 0 ? `${h.shift}-смена, ${h.lesson_number}-сабак` : '—'}</td>
                  <td className="p-2">{h.triggered_by}</td>
                  <td className="p-2 font-semibold">{h.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
