import React, { useEffect, useState } from 'react';
import { Monitor, Volume2, Save, ExternalLink, Wifi, WifiOff, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../../api';
import { t, type Lang } from '../../i18n';

interface MonitorItem {
  id: number;
  monitor_number: number;
  name: string;
  location: string;
  resolution: string;
  classes_per_page: number;
  page_interval_sec: number;
  shift_mode: string;
  class_ids_json: string;
  display_mode: string;
  grade_min: number;
  grade_max: number;
  font_size: 'sm' | 'md' | 'lg';
  show_teacher: number;
  show_time: number;
  grade_groups_json?: string;
  enabled: number;
  online: number;
}

function formatGradeGroupsInput(jsonStr?: string): string {
  try {
    const parsed = JSON.parse(jsonStr || '[[11,10],[9,8],[7],[5]]');
    if (Array.isArray(parsed)) {
      return parsed.map((g: number[]) => (Array.isArray(g) ? g.join('-') : '')).filter(Boolean).join(', ');
    }
  } catch {
    // ignore
  }
  return '11-10, 9-8, 7, 5';
}

function parseGradeGroupsInput(text: string): string {
  const groups = text
    .split(',')
    .map(part =>
      part
        .split(/[-–\s]+/)
        .map(n => Number(n.trim()))
        .filter(n => Number.isInteger(n) && n >= 1 && n <= 12)
    )
    .filter(g => g.length > 0);
  return JSON.stringify(groups.length > 0 ? groups : [[11, 10], [9, 8], [7], [5]]);
}

interface AudioDeviceItem {
  id: number;
  device_number: number;
  name: string;
  zone_id: number;
  zone_name: string;
  device_type: 'central' | 'android_box';
  is_primary: number;
  enabled: number;
  volume: number;
  max_duration_sec: number;
  online: number;
  audio_unlocked: number;
}

interface ClassItem {
  id: number;
  name: string;
  shift: number;
}

export const DevicesTab: React.FC<{ lang: Lang; dark: boolean }> = ({ lang, dark }) => {
  const [monitors, setMonitors] = useState<MonitorItem[]>([]);
  const [audioDevices, setAudioDevices] = useState<AudioDeviceItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [msg, setMsg] = useState('');
  const [newDev, setNewDev] = useState({
    device_number: 3,
    name: '',
    zone_id: 2,
    zone_name: '2-зона: Алыскы корпус',
    device_type: 'android_box' as 'central' | 'android_box',
    is_primary: 0
  });

  const loadAll = async () => {
    const [m, a, c] = await Promise.all([
      apiFetch<MonitorItem[]>('/api/admin/monitors'),
      apiFetch<AudioDeviceItem[]>('/api/admin/audio/devices'),
      apiFetch<ClassItem[]>('/api/admin/classes')
    ]);
    setMonitors(m);
    setAudioDevices(a);
    setClasses(c);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const inputCls = `w-full px-3 py-1.5 rounded-xl border text-sm ${
    dark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  const flash = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 3000);
  };

  return (
    <div className="space-y-6">
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 text-sm font-semibold">
          {msg}
        </div>
      )}

      {/* Monitors */}
      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <h3 className="font-bold text-lg flex items-center gap-2">
          <Monitor className="w-5 h-5 text-indigo-500" />
          {t(lang, 'monitors')}
        </h3>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {monitors.map(m => {
            let selectedClassIds: number[] = [];
            try {
              selectedClassIds = JSON.parse(m.class_ids_json || '[]');
            } catch {
              selectedClassIds = [];
            }

            const toggleClass = (cid: number) => {
              const next = selectedClassIds.includes(cid)
                ? selectedClassIds.filter(x => x !== cid)
                : [...selectedClassIds, cid];
              setMonitors(prev =>
                prev.map(x => (x.id === m.id ? { ...x, class_ids_json: JSON.stringify(next) } : x))
              );
            };

            return (
              <div key={m.id} className="p-4 rounded-2xl border border-slate-700/25 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-500">Монитор #{m.monitor_number}</span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                        m.online ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-500/15 text-slate-400'
                      }`}
                    >
                      {m.online ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                      {m.online ? t(lang, 'online') : t(lang, 'offline')}
                    </span>
                    <a
                      href={`/display/${m.monitor_number}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold text-blue-500 flex items-center gap-1 hover:underline"
                    >
                      Ачуу <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                <div>
                  <label className="text-xs opacity-70">Аталышы</label>
                  <input
                    value={m.name}
                    onChange={e => setMonitors(prev => prev.map(x => (x.id === m.id ? { ...x, name: e.target.value } : x)))}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="text-xs opacity-70">Жайгашкан жери</label>
                  <input
                    value={m.location}
                    onChange={e =>
                      setMonitors(prev => prev.map(x => (x.id === m.id ? { ...x, location: e.target.value } : x)))
                    }
                    className={inputCls}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs opacity-70">Чечилиши</label>
                    <select
                      value={m.resolution}
                      onChange={e =>
                        setMonitors(prev => prev.map(x => (x.id === m.id ? { ...x, resolution: e.target.value } : x)))
                      }
                      className={inputCls}
                    >
                      <option value="1920x1080">1920x1080</option>
                      <option value="1366x768">1366x768</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs opacity-70">Смена режими</label>
                    <select
                      value={m.shift_mode}
                      onChange={e =>
                        setMonitors(prev => prev.map(x => (x.id === m.id ? { ...x, shift_mode: e.target.value } : x)))
                      }
                      className={inputCls}
                    >
                      <option value="auto">Авто (убакыт боюнча)</option>
                      <option value="all">Бардык сменалар</option>
                      <option value="1">1-смена</option>
                      <option value="2">2-смена</option>
                      <option value="3">3-смена</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs opacity-70">Көрсөтүү режими</label>
                    <select
                      value={m.display_mode || 'all'}
                      onChange={e =>
                        setMonitors(prev => prev.map(x => (x.id === m.id ? { ...x, display_mode: e.target.value } : x)))
                      }
                      className={inputCls}
                    >
                      <option value="all">Бардык класстар</option>
                      <option value="grades">Класс диапазону (1-11)</option>
                      <option value="classes">Тандалган класстар</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs opacity-70">Шрифт өлчөмү</label>
                    <select
                      value={m.font_size || 'md'}
                      onChange={e =>
                        setMonitors(prev =>
                          prev.map(x => (x.id === m.id ? { ...x, font_size: e.target.value as 'sm' | 'md' | 'lg' } : x))
                        )
                      }
                      className={inputCls}
                    >
                      <option value="sm">Кичине (Көп класс)</option>
                      <option value="md">Орточо</option>
                      <option value="lg">Чоң (Smart TV)</option>
                    </select>
                  </div>
                  {m.display_mode === 'grades' && (
                    <>
                      <div>
                        <label className="text-xs opacity-70">Мин. класс</label>
                        <input
                          type="number"
                          min={1}
                          max={11}
                          value={m.grade_min || 1}
                          onChange={e =>
                            setMonitors(prev =>
                              prev.map(x => (x.id === m.id ? { ...x, grade_min: Number(e.target.value) } : x))
                            )
                          }
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="text-xs opacity-70">Макс. класс</label>
                        <input
                          type="number"
                          min={1}
                          max={11}
                          value={m.grade_max || 11}
                          onChange={e =>
                            setMonitors(prev =>
                              prev.map(x => (x.id === m.id ? { ...x, grade_max: Number(e.target.value) } : x))
                            )
                          }
                          className={inputCls}
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className="text-xs opacity-70">{t(lang, 'classesPerPage')}</label>
                    <input
                      type="number"
                      min={4}
                      max={20}
                      value={m.classes_per_page}
                      onChange={e =>
                        setMonitors(prev =>
                          prev.map(x => (x.id === m.id ? { ...x, classes_per_page: Number(e.target.value) } : x))
                        )
                      }
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="text-xs opacity-70">{t(lang, 'pageInterval')} (демейки 10 сек)</label>
                    <input
                      type="number"
                      min={5}
                      max={60}
                      value={m.page_interval_sec}
                      onChange={e =>
                        setMonitors(prev =>
                          prev.map(x => (x.id === m.id ? { ...x, page_interval_sec: Number(e.target.value) } : x))
                        )
                      }
                      className={inputCls}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={m.show_teacher !== 0}
                      onChange={e =>
                        setMonitors(prev =>
                          prev.map(x => (x.id === m.id ? { ...x, show_teacher: e.target.checked ? 1 : 0 } : x))
                        )
                      }
                      className="accent-indigo-600"
                    />
                    Мугалимди көрсөтүү
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={m.show_time !== 0}
                      onChange={e =>
                        setMonitors(prev =>
                          prev.map(x => (x.id === m.id ? { ...x, show_time: e.target.checked ? 1 : 0 } : x))
                        )
                      }
                      className="accent-indigo-600"
                    />
                    Убакытты көрсөтүү
                  </label>
                </div>

                {/* Grade-based pagination groups config */}
                <div>
                  <label className="text-xs opacity-70 block mb-1">
                    Беттер боюнча класс топтору (мис: 11-10, 9-8, 7, 5)
                  </label>
                  <input
                    defaultValue={formatGradeGroupsInput(m.grade_groups_json)}
                    onBlur={e =>
                      setMonitors(prev =>
                        prev.map(x =>
                          x.id === m.id ? { ...x, grade_groups_json: parseGradeGroupsInput(e.target.value) } : x
                        )
                      )
                    }
                    placeholder="11-10, 9-8, 7, 5"
                    className={`${inputCls} font-mono text-xs`}
                  />
                </div>

                <div>
                  <label className="text-xs opacity-70 block mb-1">
                    Класстар тобу ({selectedClassIds.length === 0 ? 'Баары' : `${selectedClassIds.length} тандалды`})
                  </label>
                  <div className="max-h-24 overflow-y-auto flex flex-wrap gap-1 p-1.5 rounded-xl border border-slate-700/20">
                    {classes.map(c => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleClass(c.id)}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                          selectedClassIds.includes(c.id)
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-500/15 opacity-75'
                        }`}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  onClick={async () => {
                    await apiFetch(`/api/admin/monitors/${m.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify(m)
                    });
                    flash(`Монитор #${m.monitor_number} сакталды!`);
                  }}
                  className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" /> {t(lang, 'save')}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Audio Devices */}
      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <h3 className="font-bold text-lg flex items-center gap-2">
          <Volume2 className="w-5 h-5 text-blue-500" />
          {t(lang, 'audioDevices')}
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {audioDevices.map(a => (
            <div key={a.id} className="p-4 rounded-2xl border border-slate-700/25 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-blue-500">Аудио #{a.device_number}</span>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                      a.online ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-500/15 text-slate-400'
                    }`}
                  >
                    {a.online ? t(lang, 'online') : t(lang, 'offline')}
                  </span>
                  <a
                    href={`/audio/${a.device_number}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-blue-500 flex items-center gap-1 hover:underline"
                  >
                    Ачуу <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs opacity-70">Аталышы</label>
                  <input
                    value={a.name}
                    onChange={e =>
                      setAudioDevices(prev => prev.map(x => (x.id === a.id ? { ...x, name: e.target.value } : x)))
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="text-xs opacity-70">Зона аты</label>
                  <input
                    value={a.zone_name}
                    onChange={e =>
                      setAudioDevices(prev => prev.map(x => (x.id === a.id ? { ...x, zone_name: e.target.value } : x)))
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="text-xs opacity-70">Зона ID</label>
                  <input
                    type="number"
                    min={1}
                    value={a.zone_id}
                    onChange={e =>
                      setAudioDevices(prev => prev.map(x => (x.id === a.id ? { ...x, zone_id: Number(e.target.value) } : x)))
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="text-xs opacity-70">Үн деңгээли (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={a.volume}
                    onChange={e =>
                      setAudioDevices(prev => prev.map(x => (x.id === a.id ? { ...x, volume: Number(e.target.value) } : x)))
                    }
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={a.enabled === 1}
                    onChange={e =>
                      setAudioDevices(prev =>
                        prev.map(x => (x.id === a.id ? { ...x, enabled: e.target.checked ? 1 : 0 } : x))
                      )
                    }
                    className="accent-indigo-600"
                  />
                  Иштетилген
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={a.is_primary === 1}
                    onChange={e =>
                      setAudioDevices(prev =>
                        prev.map(x => (x.id === a.id ? { ...x, is_primary: e.target.checked ? 1 : 0 } : x))
                      )
                    }
                    className="accent-indigo-600"
                  />
                  Зонадагы негизги түзмөк (Дубликатты алдын алуу)
                </label>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    await apiFetch(`/api/admin/audio/devices/${a.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify(a)
                    });
                    flash(`Аудио #${a.device_number} сакталды!`);
                  }}
                  className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" /> {t(lang, 'save')}
                </button>
                {a.device_number > 2 && (
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/admin/audio/devices/${a.id}`, { method: 'DELETE' });
                      loadAll();
                    }}
                    className="px-3 py-2 rounded-xl bg-rose-600/15 text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Add Extra Audio Device */}
        <div className="pt-4 border-t border-slate-700/20 flex flex-wrap gap-2 items-center">
          <input
            type="number"
            placeholder="№"
            value={newDev.device_number}
            onChange={e => setNewDev({ ...newDev, device_number: Number(e.target.value) })}
            className={`${inputCls} w-20`}
          />
          <input
            placeholder="Жаңы аудио түзмөк аты"
            value={newDev.name}
            onChange={e => setNewDev({ ...newDev, name: e.target.value })}
            className={`${inputCls} flex-1 min-w-[180px]`}
          />
          <input
            type="number"
            placeholder="Зона ID"
            value={newDev.zone_id}
            onChange={e => setNewDev({ ...newDev, zone_id: Number(e.target.value) })}
            className={`${inputCls} w-24`}
          />
          <button
            onClick={async () => {
              if (!newDev.name) return;
              await apiFetch('/api/admin/audio/devices', { method: 'POST', body: JSON.stringify(newDev) });
              setNewDev({ ...newDev, device_number: newDev.device_number + 1, name: '' });
              loadAll();
            }}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> {t(lang, 'add')}
          </button>
        </div>
      </div>
    </div>
  );
};
