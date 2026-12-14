import React, { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { Bell, Square, Volume2, Upload, Trash2, Plus, Save, CalendarOff, Mic, MicOff, Megaphone, Play, Music } from 'lucide-react';
import { apiFetch } from '../../api';
import { t, type Lang } from '../../i18n';

function encodeWavFromFloat32(samples: Float32Array, sampleRate: number): string {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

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
  const [errMsg, setErrMsg] = useState('');

  // Auto-generate shift times helper
  const [genStart, setGenStart] = useState('08:00');
  const [genLessonMin, setGenLessonMin] = useState(45);
  const [genBreakMin, setGenBreakMin] = useState(10);

  // Holiday form
  const [newHol, setNewHol] = useState({ date: '', title: '', shift: 0, is_working_day: 0 });
  const audioUploadRef = useRef<HTMLInputElement | null>(null);
  const exitMusicUploadRef = useRef<HTMLInputElement | null>(null);
  const entryMusicUploadRef = useRef<HTMLInputElement | null>(null);
  const [uploadCategory, setUploadCategory] = useState<'bell_start' | 'bell_end' | 'announcement'>('bell_start');

  // Break & Pre-Lesson 60s Music Settings
  const [breakMusicEnabled, setBreakMusicEnabled] = useState(true);
  const [exitMusicFileId, setExitMusicFileId] = useState('');
  const [entryMusicFileId, setEntryMusicFileId] = useState('');
  const [musicVolume, setMusicVolume] = useState(85);
  const [bellPlaybackDevice, setBellPlaybackDevice] = useState('display_1');
  const [audioActivated, setAudioActivated] = useState(false);

  // Local browser playback & Live Microphone broadcast
  const localAudioRef = useRef<HTMLAudioElement | null>(null);
  const localStopTimerRef = useRef<number | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const micSocketRef = useRef<Socket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micProcRef = useRef<ScriptProcessorNode | null>(null);
  const micBuffersRef = useRef<Float32Array[]>([]);
  const micIntervalRef = useRef<number | null>(null);
  const micSeqRef = useRef<number>(0);

  const stopLocalAudio = () => {
    if (localStopTimerRef.current) {
      window.clearTimeout(localStopTimerRef.current);
      localStopTimerRef.current = null;
    }
    if (localAudioRef.current) {
      localAudioRef.current.pause();
      localAudioRef.current.currentTime = 0;
    }
  };

  const playLocalAudio = async (soundUrl: string, maxSec = 10) => {
    stopLocalAudio();
    const audio = localAudioRef.current || new Audio();
    localAudioRef.current = audio;
    audio.src = soundUrl;
    audio.volume = 0.9;
    try {
      await audio.play();
      localStopTimerRef.current = window.setTimeout(stopLocalAudio, maxSec * 1000);
    } catch {
      // Browser autoplay may require direct gesture; button click satisfies gesture
    }
  };

  const stopLiveMic = () => {
    if (micIntervalRef.current) {
      window.clearInterval(micIntervalRef.current);
      micIntervalRef.current = null;
    }
    if (micProcRef.current) {
      micProcRef.current.disconnect();
      micProcRef.current = null;
    }
    if (micCtxRef.current) {
      micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(t => t.stop());
      micStreamRef.current = null;
    }
    micBuffersRef.current = [];
    setMicActive(false);
    setMicLevel(0);
    micSocketRef.current?.emit('admin:mic_stop');
  };

  const startLiveMic = async () => {
    setErrMsg('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrMsg('Бул браузерде микрофон колдоого алынбайт (HTTPS талап кылынат).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx({ sampleRate: 16000 });
      micCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      micProcRef.current = proc;

      if (!micSocketRef.current || !micSocketRef.current.connected) {
        micSocketRef.current = io();
      }

      proc.onaudioprocess = ev => {
        const input = ev.inputBuffer.getChannelData(0);
        micBuffersRef.current.push(new Float32Array(input));
        let peak = 0;
        for (let i = 0; i < input.length; i += 16) {
          const v = Math.abs(input[i]);
          if (v > peak) peak = v;
        }
        setMicLevel(Math.min(100, Math.round(peak * 180)));
      };

      source.connect(proc);
      proc.connect(ctx.destination);

      micIntervalRef.current = window.setInterval(() => {
        const chunks = micBuffersRef.current;
        if (chunks.length === 0) return;
        micBuffersRef.current = [];
        const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
        const merged = new Float32Array(totalLen);
        let pos = 0;
        for (const c of chunks) {
          merged.set(c, pos);
          pos += c.length;
        }
        const wavB64 = encodeWavFromFloat32(merged, ctx.sampleRate);
        micSeqRef.current += 1;
        micSocketRef.current?.emit('admin:mic_broadcast', {
          audioBase64: wavB64,
          mimeType: 'audio/wav',
          seq: micSeqRef.current
        });
      }, 800);

      setMicActive(true);
      setStatusMsg('Түз микрофон күйгүзүлдү — сүйлөңүз, үн бардык аудио түзмөктөргө берилүүдө!');
    } catch (err) {
      setErrMsg(`Микрофонго уруксат берилген жок: ${(err as Error).message}`);
      stopLiveMic();
    }
  };

  useEffect(() => {
    return () => {
      stopLocalAudio();
      stopLiveMic();
      micSocketRef.current?.disconnect();
    };
  }, []);

  const loadAll = async () => {
    const [s, f, h, hist, settings] = await Promise.all([
      apiFetch<BellSchedule[]>('/api/admin/bells/schedules'),
      apiFetch<AudioFile[]>('/api/admin/audio/files'),
      apiFetch<Holiday[]>('/api/admin/bells/holidays'),
      apiFetch<BellHistory[]>('/api/admin/bells/history'),
      apiFetch<Record<string, string>>('/api/admin/settings').catch(() => ({} as Record<string, string>))
    ]);
    setSchedules(s);
    setFiles(f);
    setHolidays(h);
    setHistory(hist);
    setBreakMusicEnabled(settings.break_music_enabled !== '0');
    setExitMusicFileId(settings.exit_music_file_id || '');
    setEntryMusicFileId(settings.entry_music_file_id || '');
    setMusicVolume(Number(settings.music_volume || settings.bell_volume || '85'));
    setBellPlaybackDevice(settings.bell_playback_device || 'display_1');
  };

  const saveBreakMusicSettings = async (overrides?: Partial<{
    break_music_enabled: string;
    exit_music_file_id: string;
    entry_music_file_id: string;
    music_volume: number;
    bell_playback_device: string;
  }>) => {
    setErrMsg('');
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          break_music_enabled: overrides?.break_music_enabled ?? (breakMusicEnabled ? '1' : '0'),
          exit_music_file_id: overrides?.exit_music_file_id ?? exitMusicFileId,
          entry_music_file_id: overrides?.entry_music_file_id ?? entryMusicFileId,
          music_volume: overrides?.music_volume ?? musicVolume,
          bell_playback_device: overrides?.bell_playback_device ?? bellPlaybackDevice
        })
      });
      setStatusMsg('Танапис жана кирүү музыка жөндөөлөрү сакталды!');
    } catch (err) {
      setErrMsg(`Ката: ${(err as Error).message}`);
    }
  };

  const uploadMusicForRole = async (role: 'exit' | 'entry', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrMsg('');
    const form = new FormData();
    form.append('file', file);
    form.append('category', role === 'exit' ? 'bell_end' : 'bell_start');
    form.append('name', file.name);
    try {
      const uploaded = await apiFetch<AudioFile>('/api/admin/audio/upload', { method: 'POST', body: form });
      if (role === 'exit') {
        const idStr = String(uploaded.id);
        setExitMusicFileId(idStr);
        await saveBreakMusicSettings({ exit_music_file_id: idStr });
      } else {
        const idStr = String(uploaded.id);
        setEntryMusicFileId(idStr);
        await saveBreakMusicSettings({ entry_music_file_id: idStr });
      }
      await loadAll();
    } catch (err) {
      setErrMsg(`Жүктөө катасы: ${(err as Error).message}`);
    }
    e.target.value = '';
  };

  const activateBrowserAudio = async () => {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        if (ctx.state === 'suspended') await ctx.resume();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0.001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.05);
      }
      setAudioActivated(true);
      setStatusMsg('Браузердеги авто-коңгуроо жана музыка үнү ийгиликтүү активдештирилди!');
    } catch (err) {
      setErrMsg(`Үндү активдештирүү катасы: ${(err as Error).message}`);
    }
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
    setErrMsg('');
    try {
      await apiFetch('/api/admin/bells/schedules', {
        method: 'PUT',
        body: JSON.stringify({ schedules })
      });
      await loadAll();
      setStatusMsg('Коңгуроо жадыбалы ийгиликтүү сакталды!');
      setTimeout(() => setStatusMsg(''), 3000);
    } catch (err) {
      setErrMsg(`Сактоо катасы: ${(err as Error).message}`);
    }
  };

  const deleteLessonRow = async (row: BellSchedule) => {
    setErrMsg('');
    if (row.id < 0) {
      setSchedules(prev => prev.filter(r => !(r.shift === row.shift && r.lesson_number === row.lesson_number)));
      return;
    }
    try {
      await apiFetch(`/api/admin/bells/schedules/${row.id}`, { method: 'DELETE' });
      await loadAll();
      setStatusMsg(`${row.lesson_number}-сабак коңгуроо жадыбалынан өчүрүлдү`);
      setTimeout(() => setStatusMsg(''), 3000);
    } catch (err) {
      setErrMsg(`Өчүрүү катасы: ${(err as Error).message}`);
    }
  };

  const announcementUploadRef = useRef<HTMLInputElement | null>(null);

  const handleUploadAnnouncement = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrMsg('');
    const form = new FormData();
    form.append('file', file);
    form.append('name', file.name.replace(/\.(mp3|wav|ogg|webm|m4a)$/i, ''));
    form.append('category', 'announcement');
    try {
      await apiFetch('/api/admin/audio/upload', { method: 'POST', body: form });
      setStatusMsg('Жарыя / эскертүү үн файлы жүктөлдү! Эми «Эфир» баскычы менен ойното аласыз.');
      await loadAll();
    } catch (err) {
      setErrMsg(`Ката: ${(err as Error).message}`);
    }
    e.target.value = '';
  };

  const handleUploadAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    form.append('name', file.name.replace(/\.(mp3|wav|ogg|webm|m4a)$/i, ''));
    form.append('category', uploadCategory);
    try {
      await apiFetch('/api/admin/audio/upload', { method: 'POST', body: form });
      setStatusMsg('Аудио файл жүктөлдү!');
      loadAll();
    } catch (err) {
      setErrMsg(`Ката: ${(err as Error).message}`);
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
              setErrMsg('');
              try {
                const res = await apiFetch<{ execKey?: string; soundUrl?: string }>('/api/admin/bells/manual', {
                  method: 'POST',
                  body: JSON.stringify({ bellType: 'start' })
                });
                if (res.execKey) window.dispatchEvent(new CustomEvent('edusphere:local_bell', { detail: { execKey: res.execKey } }));
                if (res.soundUrl) playLocalAudio(res.soundUrl, 10);
                setStatusMsg('Кол менен коңгуроо кагылды!');
                loadAll();
              } catch (err) {
                setErrMsg(`Ката: ${(err as Error).message}`);
              }
            }}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm flex items-center gap-2 cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {t(lang, 'manualBell')}
          </button>

          <button
            onClick={async () => {
              setErrMsg('');
              try {
                const res = await apiFetch<{ execKey?: string; soundUrl?: string }>('/api/admin/bells/test', {
                  method: 'POST',
                  body: JSON.stringify({ bellType: 'start' })
                });
                if (res.execKey) window.dispatchEvent(new CustomEvent('edusphere:local_bell', { detail: { execKey: res.execKey } }));
                if (res.soundUrl) playLocalAudio(res.soundUrl, 4);
                setStatusMsg('Тесттик үн ойнотулду!');
                loadAll();
              } catch (err) {
                setErrMsg(`Ката: ${(err as Error).message}`);
              }
            }}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm flex items-center gap-2 cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
            {t(lang, 'testSound')}
          </button>
        </div>

        <button
          onClick={async () => {
            setErrMsg('');
            stopLocalAudio();
            stopLiveMic();
            try {
              await apiFetch('/api/admin/bells/stop', { method: 'POST' });
              setStatusMsg('Авариялык токтотуу бардык түзмөктөргө жөнөтүлдү!');
              loadAll();
            } catch (err) {
              setErrMsg(`Ката: ${(err as Error).message}`);
            }
          }}
          className="px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-sm flex items-center gap-2 shadow-lg shadow-rose-600/25 cursor-pointer"
        >
          <Square className="w-4 h-4 fill-current" />
          {t(lang, 'emergencyStop')}
        </button>
      </div>

      {/* 60-Second Break Exit & Entry Music Configuration */}
      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-base flex items-center gap-2">
              <Music className="w-4 h-4 text-emerald-500" />
              Танапис жана кирүү музыкасы (60 секунд)
            </h3>
            <p className="text-xs opacity-70 mt-0.5">
              Сабак бүткөндө чыгуу музыкасы 60 сек ойнолот; кийинки сабакка 1 мүнөт калганда кирүү музыкасы башталып, сабак башталганда токтойт.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={activateBrowserAudio}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                audioActivated
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-500'
                  : 'bg-indigo-600 hover:bg-indigo-500 text-white'
              }`}
            >
              <Volume2 className="w-4 h-4" />
              {audioActivated ? 'Үн активдештирилди ✓' : 'Үндү активдештирүү'}
            </button>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300/60 dark:border-slate-700 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={breakMusicEnabled}
                onChange={e => setBreakMusicEnabled(e.target.checked)}
              />
              <span>60 сек музыка күйүк</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Exit Music */}
          <div className={`p-3.5 rounded-xl border ${dark ? 'border-slate-700 bg-slate-800/40' : 'border-slate-200 bg-slate-50'} space-y-2.5`}>
            <div className="text-xs font-bold">Чыгуу музыкасы (Танапис башталганда — 60 сек)</div>
            <div className="flex items-center gap-2">
              <select
                value={exitMusicFileId}
                onChange={e => setExitMusicFileId(e.target.value)}
                className={`flex-1 px-3 py-2 rounded-xl border text-xs ${inputCls}`}
              >
                <option value="">Стандарттык чыгуу коңгуроосу</option>
                {files.map(f => (
                  <option key={f.id} value={String(f.id)}>{f.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const f = files.find(x => String(x.id) === exitMusicFileId);
                  playLocalAudio(f ? `/uploads/${f.filename}` : '/uploads/default-bell-end.wav', 10);
                }}
                title="Угуп көрүү"
                className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Угуу
              </button>
              <button
                type="button"
                onClick={() => exitMusicUploadRef.current?.click()}
                title="MP3 жүктөө"
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                MP3
              </button>
              <input
                ref={exitMusicUploadRef}
                type="file"
                accept=".mp3,.wav,.ogg,.webm,.m4a"
                onChange={e => uploadMusicForRole('exit', e)}
                className="hidden"
              />
            </div>
          </div>

          {/* Entry Music */}
          <div className={`p-3.5 rounded-xl border ${dark ? 'border-slate-700 bg-slate-800/40' : 'border-slate-200 bg-slate-50'} space-y-2.5`}>
            <div className="text-xs font-bold">Кирүү музыкасы (Сабакка 1 мүнөт калганда — 60 сек)</div>
            <div className="flex items-center gap-2">
              <select
                value={entryMusicFileId}
                onChange={e => setEntryMusicFileId(e.target.value)}
                className={`flex-1 px-3 py-2 rounded-xl border text-xs ${inputCls}`}
              >
                <option value="">Стандарттык кирүү коңгуроосу</option>
                {files.map(f => (
                  <option key={f.id} value={String(f.id)}>{f.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const f = files.find(x => String(x.id) === entryMusicFileId);
                  playLocalAudio(f ? `/uploads/${f.filename}` : '/uploads/default-bell-start.wav', 10);
                }}
                title="Угуп көрүү"
                className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Угуу
              </button>
              <button
                type="button"
                onClick={() => entryMusicUploadRef.current?.click()}
                title="MP3 жүктөө"
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                MP3
              </button>
              <input
                ref={entryMusicUploadRef}
                type="file"
                accept=".mp3,.wav,.ogg,.webm,.m4a"
                onChange={e => uploadMusicForRole('entry', e)}
                className="hidden"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs font-bold">
              <Volume2 className="w-4 h-4 text-indigo-500" />
              <span>Үн деңгээли ({musicVolume}%):</span>
              <input
                type="range"
                min={10}
                max={100}
                value={musicVolume}
                onChange={e => setMusicVolume(Number(e.target.value))}
                className="w-32 cursor-pointer"
              />
            </label>

            <label className="flex items-center gap-2 text-xs font-bold">
              <span>Негизги ойнотуучу түзмөк:</span>
              <select
                value={bellPlaybackDevice}
                onChange={e => setBellPlaybackDevice(e.target.value)}
                className={`px-3 py-1.5 rounded-xl border text-xs ${inputCls}`}
              >
                <option value="display_1">Монитор №1 (Борбордук холл)</option>
                <option value="display_2">Монитор №2</option>
                <option value="display_3">Монитор №3</option>
                <option value="admin">Админ компьютери</option>
                <option value="all">Бардык түзмөктөр</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            onClick={() => saveBreakMusicSettings()}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Музыка жөндөөлөрүн сактоо
          </button>
        </div>
      </div>

      {/* Live Microphone & Voice Announcement Card */}
      <div className={`p-5 rounded-2xl border ${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-amber-500" />
              Жарыя / Эскертүү (Түз микрофон жана үн файлы)
            </h3>
            <p className="text-xs opacity-70">
              Түз эфирде микрофон аркылуу сүйлөңүз же жарыя/эскертүү үн файлын жүктөп бардык колонкаларга ойнотуңуз.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {micActive && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-500 text-xs font-bold">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                <span>ЭФИР</span>
                <div className="w-16 h-2 rounded-full bg-slate-700/30 overflow-hidden">
                  <div className="h-full bg-rose-500 transition-all duration-100" style={{ width: `${micLevel}%` }} />
                </div>
              </div>
            )}

            <button
              onClick={() => announcementUploadRef.current?.click()}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Үн файлын жүктөө
            </button>
            <input
              ref={announcementUploadRef}
              type="file"
              accept=".mp3,.wav,.ogg,.webm,.m4a"
              onChange={handleUploadAnnouncement}
              className="hidden"
            />

            {!micActive ? (
              <button
                onClick={startLiveMic}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                Түз микрофонду күйгүзүү
              </button>
            ) : (
              <button
                onClick={() => {
                  stopLiveMic();
                  setStatusMsg('Түз микрофон эфири токтотулду.');
                }}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-extrabold text-xs flex items-center gap-2 cursor-pointer"
              >
                <MicOff className="w-4 h-4 text-rose-400" />
                Микрофонду өчүрүү
              </button>
            )}
          </div>
        </div>

        {files.some(f => f.category === 'announcement') && (
          <div className="space-y-2 pt-2 border-t border-slate-700/20">
            <div className="text-xs font-semibold opacity-70">Жүктөлгөн жарыя / эскертүү үндөрү:</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {files
                .filter(f => f.category === 'announcement')
                .map(f => (
                  <div
                    key={f.id}
                    className="p-2.5 rounded-xl border border-slate-700/20 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm truncate">{f.name}</div>
                      <div className="text-xs opacity-60">{(f.size_bytes / 1024).toFixed(1)} KB</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={async () => {
                          setErrMsg('');
                          try {
                            const res = await apiFetch<{ execKey?: string; soundUrl?: string }>('/api/admin/bells/announce', {
                              method: 'POST',
                              body: JSON.stringify({ audioFileId: f.id })
                            });
                            if (res.execKey) window.dispatchEvent(new CustomEvent('edusphere:local_bell', { detail: { execKey: res.execKey } }));
                            if (res.soundUrl) playLocalAudio(res.soundUrl, 60);
                            setStatusMsg(`«${f.name}» бардык колонкаларга ойнотулду!`);
                            loadAll();
                          } catch (err) {
                            setErrMsg(`Ката: ${(err as Error).message}`);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Эфир
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/admin/audio/files/${f.id}`, { method: 'DELETE' });
                          loadAll();
                        }}
                        className="text-rose-500 p-1.5 rounded-lg hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>

      {statusMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 text-sm font-semibold">
          {statusMsg}
        </div>
      )}

      {errMsg && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-500 text-sm font-semibold">
          {errMsg}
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
                <th className="p-2.5 text-center">Өчүрүү</th>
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
                  <td className="p-2.5 text-center">
                    <button
                      onClick={() => deleteLessonRow(row)}
                      title="Өчүрүү"
                      className="text-rose-500 hover:bg-rose-500/10 p-1.5 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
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
                <option value="announcement">Жарыя / Эскертүү</option>
              </select>
              <button
                onClick={() => audioUploadRef.current?.click()}
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Үн файлы
              </button>
              <input ref={audioUploadRef} type="file" accept=".mp3,.wav,.ogg,.webm,.m4a" onChange={handleUploadAudio} className="hidden" />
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
                  <button
                    onClick={async () => {
                      setErrMsg('');
                      try {
                        const res = await apiFetch<{ soundUrl?: string }>('/api/admin/bells/announce', {
                          method: 'POST',
                          body: JSON.stringify({ audioFileId: f.id })
                        });
                        if (res.soundUrl) playLocalAudio(res.soundUrl, 30);
                        setStatusMsg(`«${f.name}» бардык колонкаларга ойнотулду!`);
                        loadAll();
                      } catch (err) {
                        setErrMsg(`Ката: ${(err as Error).message}`);
                      }
                    }}
                    title="Бардык колонкаларга ойнотуу"
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Эфир
                  </button>
                  <audio controls src={`/uploads/${f.filename}`} className="h-8 w-32" />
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
                setErrMsg('');
                if (!newHol.date || !newHol.title.trim()) {
                  setErrMsg('Майрам күнүн жана аталышын толтуруңуз');
                  return;
                }
                try {
                  await apiFetch('/api/admin/bells/holidays', { method: 'POST', body: JSON.stringify(newHol) });
                  setNewHol({ date: '', title: '', shift: 0, is_working_day: 0 });
                  await loadAll();
                  setStatusMsg('Майрам / дем алыш күнү кошулду!');
                  setTimeout(() => setStatusMsg(''), 3000);
                } catch (err) {
                  setErrMsg(`Ката: ${(err as Error).message}`);
                }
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
