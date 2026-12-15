import React, { useEffect, useState } from 'react';
import {
  Clock,
  Save,
  RotateCcw,
  Plus,
  Trash2,
  Printer,
  FileText,
  FileDown,
  Music,
  Play,
  Volume2
} from 'lucide-react';
import { apiFetch } from '../../api';
import type { Lang } from '../../i18n';

interface BellRow {
  id?: number;
  shift: number;
  lesson_number: number;
  start_time: string;
  end_time: string;
  start_sound_id: number | null;
  end_sound_id: number | null;
  enabled: number;
}

interface AudioFile {
  id: number;
  name: string;
  filename: string;
  category: string;
}

function toMin(hhmm: string): number {
  const [h, m] = (hhmm || '').split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 60 + m;
}

function fromMin(total: number): string {
  const safe = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

export const RegulationTab: React.FC<{ lang: Lang; dark: boolean }> = ({ dark }) => {
  const [rows, setRows] = useState<BellRow[]>([]);
  const [files, setFiles] = useState<AudioFile[]>([]);
  const [exitMusicId, setExitMusicId] = useState('');
  const [entryMusicId, setEntryMusicId] = useState('');
  const [anthemFileId, setAnthemFileId] = useState('');
  const [anthemTime, setAnthemTime] = useState('07:55');
  const [anthemEnabled, setAnthemEnabled] = useState(true);
  const [musicVolume, setMusicVolume] = useState(85);
  const [statusMsg, setStatusMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    try {
      const [scheds, audioFiles, settings] = await Promise.all([
        apiFetch<BellRow[]>('/api/admin/bells/schedules'),
        apiFetch<AudioFile[]>('/api/admin/audio/files'),
        apiFetch<Record<string, string>>('/api/admin/settings').catch(() => ({} as Record<string, string>))
      ]);
      setRows(scheds);
      setFiles(audioFiles);
      setExitMusicId(settings.exit_music_file_id || '');
      setEntryMusicId(settings.entry_music_file_id || '');
      setAnthemFileId(settings.anthem_file_id || '');
      setAnthemTime(settings.anthem_time || '07:55');
      setAnthemEnabled(settings.anthem_enabled !== '0');
      setMusicVolume(Number(settings.music_volume || settings.bell_volume || '85'));
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const shiftRows = (s: 1 | 2) =>
    rows
      .filter(r => r.shift === s)
      .sort((a, b) => a.lesson_number - b.lesson_number);

  const updateRowTime = (shift: number, lessonNum: number, field: 'start_time' | 'end_time', val: string) => {
    setRows(prev =>
      prev.map(r => (r.shift === shift && r.lesson_number === lessonNum ? { ...r, [field]: val } : r))
    );
  };

  const updateBreakAfter = (shift: 1 | 2, lessonNum: number, newBreakMin: number) => {
    if (!Number.isFinite(newBreakMin) || newBreakMin < 0 || newBreakMin > 60) return;
    const list = shiftRows(shift);
    const idx = list.findIndex(r => r.lesson_number === lessonNum);
    if (idx < 0 || idx >= list.length - 1) return;
    const curEnd = toMin(list[idx].end_time);
    const nextRow = list[idx + 1];
    const nextDur = Math.max(20, toMin(nextRow.end_time) - toMin(nextRow.start_time));
    if (curEnd < 0) return;
    const newNextStart = fromMin(curEnd + newBreakMin);
    const newNextEnd = fromMin(curEnd + newBreakMin + nextDur);
    setRows(prev =>
      prev.map(r =>
        r.shift === shift && r.lesson_number === nextRow.lesson_number
          ? { ...r, start_time: newNextStart, end_time: newNextEnd }
          : r
      )
    );
  };

  const addLesson = (shift: 1 | 2) => {
    const list = shiftRows(shift);
    const nextNum = list.length > 0 ? Math.max(...list.map(r => r.lesson_number)) + 1 : 1;
    const last = list[list.length - 1];
    const lastEnd = last ? toMin(last.end_time) : shift === 1 ? 8 * 60 : 13 * 60;
    const st = fromMin(last ? lastEnd + 5 : lastEnd);
    const dur = shift === 2 && nextNum >= 3 ? 40 : 45;
    const et = fromMin(toMin(st) + dur);
    setRows(prev => [
      ...prev,
      {
        shift,
        lesson_number: nextNum,
        start_time: st,
        end_time: et,
        start_sound_id: last?.start_sound_id ?? null,
        end_sound_id: last?.end_sound_id ?? null,
        enabled: 1
      }
    ]);
  };

  const deleteLesson = async (row: BellRow) => {
    if (row.id) {
      try {
        await apiFetch(`/api/admin/bells/schedules/${row.id}`, { method: 'DELETE' });
      } catch (err) {
        setErrMsg((err as Error).message);
        return;
      }
    }
    setRows(prev => prev.filter(r => !(r.shift === row.shift && r.lesson_number === row.lesson_number)));
    setStatusMsg(`${row.shift}-смена, ${row.lesson_number}-сабак өчүрүлдү`);
  };

  const saveAll = async () => {
    setSaving(true);
    setErrMsg('');
    setStatusMsg('');
    try {
      await Promise.all([
        apiFetch('/api/admin/bells/schedules', {
          method: 'PUT',
          body: JSON.stringify({ schedules: rows })
        }),
        apiFetch('/api/admin/settings', {
          method: 'PUT',
          body: JSON.stringify({
            exit_music_file_id: exitMusicId,
            entry_music_file_id: entryMusicId,
            anthem_file_id: anthemFileId,
            anthem_time: anthemTime,
            anthem_enabled: anthemEnabled ? '1' : '0',
            music_volume: musicVolume,
            break_music_enabled: '1'
          })
        })
      ]);
      await loadData();
      setStatusMsg('Сабактардын регламенти сакталып, бардык мониторлорго жөнөтүлдү!');
    } catch (err) {
      setErrMsg(`Сактоо катасы: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const resetOfficial = async () => {
    setErrMsg('');
    setStatusMsg('');
    try {
      await apiFetch('/api/admin/bells/regulation/reset', { method: 'POST' });
      await loadData();
      setStatusMsg('Расмий «Сабактардын регламенти» калыбына келтирилди!');
    } catch (err) {
      setErrMsg(`Ката: ${(err as Error).message}`);
    }
  };

  const buildPrintableHtml = () => {
    const renderTable = (title: string, list: BellRow[]) => `
      <h2 style="margin:18px 0 8px;font-size:16px;color:#0f172a;">${title}</h2>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="border:1px solid #cbd5e1;padding:7px;text-align:center;">Сабак</th>
            <th style="border:1px solid #cbd5e1;padding:7px;text-align:center;">Башталышы</th>
            <th style="border:1px solid #cbd5e1;padding:7px;text-align:center;">Аягы</th>
            <th style="border:1px solid #cbd5e1;padding:7px;text-align:center;">Узактыгы</th>
            <th style="border:1px solid #cbd5e1;padding:7px;text-align:center;">Танапис</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map((r, i) => {
              const dur = toMin(r.end_time) - toMin(r.start_time);
              const next = list[i + 1];
              const brk = next ? toMin(next.start_time) - toMin(r.end_time) : null;
              return `<tr>
                <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700;">${r.lesson_number}-сабак</td>
                <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${r.start_time}</td>
                <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${r.end_time}</td>
                <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${dur > 0 ? `${dur} мүн` : '—'}</td>
                <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;">${
                  brk !== null && brk >= 0 ? `${brk} мүн${brk >= 10 ? ' (Чоң танапис)' : ''}` : '—'
                }</td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    `;

    return `<!DOCTYPE html>
<html lang="ky">
<head>
<meta charset="utf-8" />
<title>Сабактардын регламенти</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: Arial, sans-serif; color: #0f172a; line-height: 1.45; }
</style>
</head>
<body>
  <div style="text-align:center;margin-bottom:14px;">
    <div style="font-size:17px;font-weight:800;">Гафур Гулям атындагы жалпы орто билим берүү мектеби</div>
    <div style="font-size:15px;font-weight:700;margin-top:4px;">САБАКТАРДЫН РЕГЛАМЕНТИ</div>
  </div>
  ${renderTable('1-смена', shiftRows(1))}
  ${renderTable('2-смена (чоң танаписсиз)', shiftRows(2))}
  <p style="margin-top:12px;font-size:12px;color:#334155;">
    Эскертүү: 2-сменада бардык танапистер 5 мүнөттөн. 1- жана 2-сабактар 45 мүнөт, 3-сабактан тартып 40 мүнөттөн.
  </p>
  <div style="margin-top:28px;display:flex;justify-content:space-between;font-size:13px;font-weight:700;">
    <div>Мектеп директеру: Ш.Абдикадирова</div>
    <div>Организатор: Соипов В</div>
  </div>
</body>
</html>`;
  };

  const handlePrintOrPdf = () => {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      setErrMsg('Браузер жаңы терезени бөгөттөдү — pop-up уруксатын бериңиз.');
      return;
    }
    win.document.write(buildPrintableHtml());
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  const handleWordExport = () => {
    const html = buildPrintableHtml();
    const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sabaktardyn-reglamenti.doc';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const previewSound = (idStr: string, fallbackUrl: string) => {
    const found = files.find(f => String(f.id) === idStr);
    const audio = new Audio(found ? `/uploads/${found.filename}` : fallbackUrl);
    audio.volume = Math.max(0, Math.min(1, musicVolume / 100));
    audio.play().catch(() => {});
    setTimeout(() => {
      audio.pause();
    }, 6000);
  };

  const card = dark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900';
  const inputCls = dark
    ? 'bg-slate-800 border-slate-700 text-slate-100'
    : 'bg-slate-50 border-slate-300 text-slate-900';

  const renderShiftTable = (shiftNum: 1 | 2, title: string, subtitle: string) => {
    const list = shiftRows(shiftNum);
    return (
      <div className={`p-5 rounded-2xl border shadow-sm ${card} flex flex-col gap-3`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-base flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-500" />
              {title}
            </h3>
            <p className="text-xs opacity-70">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => addLesson(shiftNum)}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Сабак кошуу
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className={dark ? 'bg-slate-800/70 text-slate-300' : 'bg-slate-100 text-slate-600'}>
                <th className="p-2 text-left rounded-l-lg">Сабак</th>
                <th className="p-2 text-center">Башталышы</th>
                <th className="p-2 text-center">Аягы</th>
                <th className="p-2 text-center">Узактыгы</th>
                <th className="p-2 text-center">Танапис (мүн)</th>
                <th className="p-2 text-right rounded-r-lg">Өчүрүү</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
              {list.map((r, i) => {
                const dur = toMin(r.end_time) - toMin(r.start_time);
                const next = list[i + 1];
                const brk = next ? toMin(next.start_time) - toMin(r.end_time) : null;
                return (
                  <tr key={`${r.shift}_${r.lesson_number}`}>
                    <td className="p-2 font-bold">{r.lesson_number}-сабак</td>
                    <td className="p-2 text-center">
                      <input
                        type="time"
                        value={r.start_time}
                        onChange={e => updateRowTime(shiftNum, r.lesson_number, 'start_time', e.target.value)}
                        className={`px-2 py-1 rounded-lg border font-mono ${inputCls}`}
                      />
                    </td>
                    <td className="p-2 text-center">
                      <input
                        type="time"
                        value={r.end_time}
                        onChange={e => updateRowTime(shiftNum, r.lesson_number, 'end_time', e.target.value)}
                        className={`px-2 py-1 rounded-lg border font-mono ${inputCls}`}
                      />
                    </td>
                    <td className="p-2 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-md font-bold ${
                          dur === 40
                            ? 'bg-amber-500/15 text-amber-500'
                            : 'bg-emerald-500/15 text-emerald-500'
                        }`}
                      >
                        {dur > 0 ? `${dur} мүн` : '—'}
                      </span>
                    </td>
                    <td className="p-2 text-center">
                      {brk !== null && brk >= 0 ? (
                        <input
                          type="number"
                          min={0}
                          max={60}
                          value={brk}
                          onChange={e => updateBreakAfter(shiftNum, r.lesson_number, Number(e.target.value))}
                          className={`w-16 px-2 py-1 rounded-lg border text-center font-mono ${inputCls} ${
                            brk >= 10 ? 'ring-1 ring-amber-500 font-bold' : ''
                          }`}
                        />
                      ) : (
                        <span className="opacity-50">—</span>
                      )}
                    </td>
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        onClick={() => deleteLesson(r)}
                        title="Сабакты өчүрүү"
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className={`p-4 rounded-2xl border shadow-sm ${card} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-lg font-extrabold">Сабактардын регламенти</h2>
          <p className="text-xs opacity-70">
            Мектеп директеру: <b>Ш.Абдикадирова</b> • Организатор: <b>Соипов В</b> • Asia/Bishkek
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={resetOfficial}
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${inputCls}`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Стандарттык регламент
          </button>
          <button
            type="button"
            onClick={handlePrintOrPdf}
            className="px-3.5 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            A4 басып чыгаруу
          </button>
          <button
            type="button"
            onClick={handlePrintOrPdf}
            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            PDF экспорт
          </button>
          <button
            type="button"
            onClick={handleWordExport}
            className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Word экспорт
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={saveAll}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Сакталууда...' : 'Сактоо жана жөнөтүү'}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-500 text-xs font-bold">
          {statusMsg}
        </div>
      )}
      {errMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-500 text-xs font-bold">
          {errMsg}
        </div>
      )}

      {/* Side-by-side Shift 1 & Shift 2 Tables on Desktop, Vertical on Mobile */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {renderShiftTable(1, '1-смена (08:00 – 13:00)', '3-сабактан кийин 10 мүнөт чоң танапис • 13:00дө 2-сменага өтөт')}
        {renderShiftTable(2, '2-смена (13:00 – 17:35)', 'Чоң танаписсиз • 1–2-сабактар 45 мүн, 3–6-сабактар 40 мүн')}
      </div>

      {/* Music Configuration Card */}
      <div className={`p-5 rounded-2xl border shadow-sm ${card} space-y-3`}>
        <h3 className="font-extrabold text-sm flex items-center gap-2">
          <Music className="w-4 h-4 text-emerald-500" />
          Коңгуроо жана 60 сек танапис музыкасы
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-end">
          <label className="block space-y-1 text-xs font-bold">
            <span>Чыгуу музыкасы (60 сек):</span>
            <div className="flex gap-1.5">
              <select
                value={exitMusicId}
                onChange={e => setExitMusicId(e.target.value)}
                className={`flex-1 px-3 py-2 rounded-xl border text-xs ${inputCls}`}
              >
                <option value="">Стандарттык чыгуу коңгуроосу</option>
                {files.map(f => (
                  <option key={f.id} value={String(f.id)}>{f.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => previewSound(exitMusicId, '/uploads/bell-exit-60s.mp3')}
                className="px-2.5 py-2 rounded-xl bg-blue-600 text-white cursor-pointer"
                title="Угуу"
              >
                <Play className="w-3.5 h-3.5" />
              </button>
            </div>
          </label>

          <label className="block space-y-1 text-xs font-bold">
            <span>Кирүү музыкасы (1 мүн мурун, 60 сек):</span>
            <div className="flex gap-1.5">
              <select
                value={entryMusicId}
                onChange={e => setEntryMusicId(e.target.value)}
                className={`flex-1 px-3 py-2 rounded-xl border text-xs ${inputCls}`}
              >
                <option value="">Стандарттык кирүү коңгуроосу</option>
                {files.map(f => (
                  <option key={f.id} value={String(f.id)}>{f.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => previewSound(entryMusicId, '/uploads/bell-entry-60s.mp3')}
                className="px-2.5 py-2 rounded-xl bg-blue-600 text-white cursor-pointer"
                title="Угуу"
              >
                <Play className="w-3.5 h-3.5" />
              </button>
            </div>
          </label>

          <div className="block space-y-1 text-xs font-bold">
            <div className="flex items-center justify-between gap-2">
              <span>Эртең мененки Гимн:</span>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={anthemEnabled}
                  onChange={e => setAnthemEnabled(e.target.checked)}
                />
                <span>Күйүк</span>
              </label>
            </div>
            <div className="flex gap-1.5">
              <input
                type="time"
                value={anthemTime}
                onChange={e => setAnthemTime(e.target.value)}
                className={`w-24 px-2 py-2 rounded-xl border font-mono text-xs ${inputCls}`}
              />
              <select
                value={anthemFileId}
                onChange={e => setAnthemFileId(e.target.value)}
                className={`flex-1 min-w-0 px-2 py-2 rounded-xl border text-xs ${inputCls}`}
              >
                <option value="">КР Гимни (07:55)</option>
                {files.map(f => (
                  <option key={f.id} value={String(f.id)}>{f.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => previewSound(anthemFileId, '/uploads/kyrgyzstan-anthem.mp3')}
                className="px-2.5 py-2 rounded-xl bg-blue-600 text-white cursor-pointer shrink-0"
                title="Угуу"
              >
                <Play className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <label className="block space-y-1 text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-indigo-500" />
              Үн деңгээли ({musicVolume}%):
            </span>
            <input
              type="range"
              min={10}
              max={100}
              value={musicVolume}
              onChange={e => setMusicVolume(Number(e.target.value))}
              className="w-full cursor-pointer"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
