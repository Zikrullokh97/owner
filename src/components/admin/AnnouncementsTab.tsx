import React, { useEffect, useState } from 'react';
import { Megaphone, Plus, Trash2, Volume2 } from 'lucide-react';
import { apiFetch } from '../../api';
import { t, type Lang } from '../../i18n';

interface AnnouncementItem {
  id: number;
  title: string;
  message: string;
  priority: 'normal' | 'high';
  audio_file_id: number | null;
  audio_name?: string;
  target_monitors_json: string;
  target_zones_json: string;
  start_at: string;
  end_at: string;
  active: number;
}

interface AudioFile {
  id: number;
  name: string;
  category: string;
}

export const AnnouncementsTab: React.FC<{ lang: Lang; dark: boolean }> = ({ lang, dark }) => {
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [audioFiles, setAudioFiles] = useState<AudioFile[]>([]);
  const [form, setForm] = useState({
    title: '',
    message: '',
    priority: 'normal' as 'normal' | 'high',
    audio_file_id: '',
    target_monitors: [1, 2, 3],
    target_zones: [1, 2],
    start_at: '2026-01-01T08:00',
    end_at: '2027-12-31T20:00'
  });

  const loadAll = async () => {
    const [a, f] = await Promise.all([
      apiFetch<AnnouncementItem[]>('/api/admin/announcements'),
      apiFetch<AudioFile[]>('/api/admin/audio/files')
    ]);
    setItems(a);
    setAudioFiles(f);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const inputCls = `w-full px-3 py-2 rounded-xl border text-sm ${
    dark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  const toggleArr = (arr: number[], val: number) => (arr.includes(val) ? arr.filter(x => x !== val) : [...arr, val]);

  const createAnnouncement = async () => {
    if (!form.title || !form.message) return;
    await apiFetch('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify({
        ...form,
        audio_file_id: form.audio_file_id ? Number(form.audio_file_id) : null
      })
    });
    setForm({ ...form, title: '', message: '', audio_file_id: '' });
    loadAll();
  };

  return (
    <div className="space-y-6">
      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <h3 className="font-bold text-lg flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-indigo-500" />
          Жаңы кулактандыруу
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs opacity-70">Аталышы</label>
            <input
              value={form.title}
              onChange={e => setForm({ ...form, title: e.target.value })}
              placeholder="Мисалы: Педсовет"
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-xs opacity-70">Маанилүүлүгү</label>
            <select
              value={form.priority}
              onChange={e => setForm({ ...form, priority: e.target.value as 'normal' | 'high' })}
              className={inputCls}
            >
              <option value="normal">Кадимки</option>
              <option value="high">Маанилүү (Жогорку артыкчылык)</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="text-xs opacity-70">Текст</label>
            <textarea
              rows={2}
              value={form.message}
              onChange={e => setForm({ ...form, message: e.target.value })}
              placeholder="Кулактандыруунун тексти..."
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-xs opacity-70">Аудио файл (кошумча)</label>
            <select
              value={form.audio_file_id}
              onChange={e => setForm({ ...form, audio_file_id: e.target.value })}
              className={inputCls}
            >
              <option value="">— Текст гана —</option>
              {audioFiles.map(f => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs opacity-70">Башталышы</label>
              <input
                type="datetime-local"
                value={form.start_at}
                onChange={e => setForm({ ...form, start_at: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className="text-xs opacity-70">Аягы</label>
              <input
                type="datetime-local"
                value={form.end_at}
                onChange={e => setForm({ ...form, end_at: e.target.value })}
                className={inputCls}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <div className="flex flex-wrap gap-4 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold">Мониторлор:</span>
              {[1, 2, 3].map(m => (
                <label key={m} className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.target_monitors.includes(m)}
                    onChange={() => setForm({ ...form, target_monitors: toggleArr(form.target_monitors, m) })}
                    className="accent-indigo-600"
                  />
                  #{m}
                </label>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="font-semibold">Аудио зоналар:</span>
              {[1, 2].map(z => (
                <label key={z} className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.target_zones.includes(z)}
                    onChange={() => setForm({ ...form, target_zones: toggleArr(form.target_zones, z) })}
                    className="accent-blue-600"
                  />
                  Зона {z}
                </label>
              ))}
            </div>
          </div>

          <button
            onClick={createAnnouncement}
            className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> {t(lang, 'add')}
          </button>
        </div>
      </div>

      {/* List */}
      <div className="space-y-3">
        {items.map(item => (
          <div
            key={item.id}
            className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-4 ${card}`}
          >
            <div className="space-y-1 max-w-2xl">
              <div className="flex items-center gap-2">
                {item.priority === 'high' && (
                  <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-bold text-[10px]">
                    {t(lang, 'priorityHigh')}
                  </span>
                )}
                <span className="font-bold">{item.title}</span>
              </div>
              <div className="text-sm opacity-80">{item.message}</div>
              <div className="text-xs opacity-60 font-mono">
                {item.start_at} → {item.end_at} • Мониторлор: {item.target_monitors_json}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {item.audio_file_id && (
                <button
                  onClick={() => apiFetch(`/api/admin/announcements/${item.id}/play`, { method: 'POST' })}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" /> Үнүн ойнотуу
                </button>
              )}
              <button
                onClick={async () => {
                  await apiFetch(`/api/admin/announcements/${item.id}`, { method: 'DELETE' });
                  loadAll();
                }}
                className="p-2 rounded-xl bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
