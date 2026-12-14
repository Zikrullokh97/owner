import React, { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { Volume2, VolumeX, Wifi, WifiOff, Bell, Square, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { formatCountdown, getBishkekClientClock } from '../api';
import { t, type Lang } from '../i18n';

interface AudioSyncPayload {
  schoolName: string;
  bellsEnabled: boolean;
  device: {
    device_number: number;
    name: string;
    zone_id: number;
    zone_name: string;
    device_type: 'central' | 'android_box';
    is_primary: number;
    enabled: number;
    volume: number;
    max_duration_sec: number;
  };
  zoneDevices: Array<{
    device_number: number;
    name: string;
    is_primary: number;
    enabled: number;
    online: number;
  }>;
  schedules: Array<{
    shift: number;
    lesson_number: number;
    start_time: string;
    end_time: string;
    start_filename?: string | null;
    end_filename?: string | null;
    enabled: number;
  }>;
  holidays: Array<{
    date: string;
    title: string;
    shift: number;
    is_working_day: number;
  }>;
  audioFiles: Array<{
    id: number;
    name: string;
    filename: string;
  }>;
  serverEpochMs: number;
}

export const AudioClientPage: React.FC<{ deviceNumber: number }> = ({ deviceNumber }) => {
  const cacheKey = `edusphere_audio_sync_${deviceNumber}`;
  const [syncData, setSyncData] = useState<AudioSyncPayload | null>(() => {
    try {
      const raw = localStorage.getItem(cacheKey);
      return raw ? (JSON.parse(raw) as AudioSyncPayload) : null;
    } catch {
      return null;
    }
  });
  const [connected, setConnected] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [cachedCount, setCachedCount] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [clock, setClock] = useState(() => getBishkekClientClock(0));
  const [logs, setLogs] = useState<string[]>([]);

  const socketRef = useRef<Socket | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const blobCacheRef = useRef<Map<string, string>>(new Map());
  const playedKeysRef = useRef<Set<string>>(new Set());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const liveQueueRef = useRef<string[]>([]);
  const livePlayingRef = useRef<boolean>(false);

  const playNextLiveChunk = async () => {
    if (livePlayingRef.current || liveQueueRef.current.length === 0) return;
    const nextUrl = liveQueueRef.current.shift();
    if (!nextUrl) return;
    livePlayingRef.current = true;
    const audio = audioElRef.current || new Audio();
    audioElRef.current = audio;
    audio.src = nextUrl;
    audio.volume = Math.max(0, Math.min(1, (syncData?.device?.volume ?? 90) / 100));
    setIsPlaying(true);
    audio.onended = () => {
      URL.revokeObjectURL(nextUrl);
      livePlayingRef.current = false;
      if (liveQueueRef.current.length > 0) {
        playNextLiveChunk();
      } else {
        setIsPlaying(false);
      }
    };
    try {
      await audio.play();
    } catch {
      URL.revokeObjectURL(nextUrl);
      livePlayingRef.current = false;
      setIsPlaying(false);
    }
  };

  const addLog = (msg: string) => {
    const time = getBishkekClientClock(clockOffsetMs).timeStr;
    setLogs(prev => [`[${time}] ${msg}`, ...prev].slice(0, 30));
  };

  const cacheAudioFiles = async (files: AudioSyncPayload['audioFiles']) => {
    let count = 0;
    const cache = 'caches' in window ? await caches.open('edusphere-audio-v1') : null;
    for (const f of files) {
      const url = `/uploads/${f.filename}`;
      try {
        let res = cache ? await cache.match(url) : undefined;
        if (!res) {
          res = await fetch(url);
          if (res.ok && cache) {
            await cache.put(url, res.clone());
          }
        }
        if (res && res.ok) {
          const blob = await res.blob();
          const blobUrl = URL.createObjectURL(blob);
          blobCacheRef.current.set(url, blobUrl);
          count++;
        }
      } catch {
        // ignore offline file fetch error
      }
    }
    setCachedCount(count);
  };

  const fetchSync = async () => {
    try {
      const res = await fetch(`/api/public/audio/${deviceNumber}`);
      if (!res.ok) return;
      const json = (await res.json()) as AudioSyncPayload;
      setSyncData(json);
      setClockOffsetMs(json.serverEpochMs - Date.now());
      localStorage.setItem(cacheKey, JSON.stringify(json));
      await cacheAudioFiles(json.audioFiles || []);
    } catch {
      // keep cached syncData
    }
  };

  const stopPlayback = () => {
    if (stopTimerRef.current) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    while (liveQueueRef.current.length > 0) {
      const u = liveQueueRef.current.shift();
      if (u) URL.revokeObjectURL(u);
    }
    livePlayingRef.current = false;
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    setIsPlaying(false);
  };

  const playSound = async (soundUrl: string, volumePct: number, maxDurationSec: number, execKey?: string) => {
    if (execKey && playedKeysRef.current.has(execKey)) return;
    if (execKey) playedKeysRef.current.add(execKey);

    stopPlayback();

    const resolvedUrl = blobCacheRef.current.get(soundUrl) || soundUrl;
    const audio = audioElRef.current || new Audio();
    audioElRef.current = audio;
    audio.src = resolvedUrl;
    audio.volume = Math.max(0, Math.min(1, volumePct / 100));

    try {
      setIsPlaying(true);
      await audio.play();
      addLog(`Ойнотулду: ${soundUrl} (${volumePct}%)`);
      socketRef.current?.emit('audio:played', { deviceNumber, execKey });
      stopTimerRef.current = window.setTimeout(() => {
        stopPlayback();
      }, Math.max(1, maxDurationSec) * 1000);
      audio.onended = () => stopPlayback();
    } catch (err) {
      setIsPlaying(false);
      addLog(`Аудио катасы (Autoplay чектөөсү болушу мүмкүн): ${(err as Error).message}`);
    }
  };

  const unlockAudio = async () => {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = audioCtxRef.current || new Ctx();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        // Play silent 50ms oscillator to unlock WebAudio
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0.001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.05);
      }
      setAudioUnlocked(true);
      addLog('Аудио система ийгиликтүү иштетилди (Autoplay уруксаты берилди)');
      socketRef.current?.emit('audio:register', { deviceNumber, audioUnlocked: true });
    } catch (e) {
      addLog(`Autoplay ачуу катасы: ${(e as Error).message}`);
    }
  };

  useEffect(() => {
    fetchSync();
    const socket = io({
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      socket.emit('audio:register', { deviceNumber, audioUnlocked });
      fetchSync();
      addLog('Серверге туташты');
    });

    socket.on('disconnect', () => {
      setConnected(false);
      addLog('Байланыш үзүлдү — Оффлайн режимге өттү');
    });

    socket.on('audio:sync', () => {
      fetchSync();
    });

    socket.on(
      'bell:trigger',
      (payload: { execKey: string; soundUrl: string; volume: number; maxDurationSec: number }) => {
        playSound(payload.soundUrl, payload.volume, payload.maxDurationSec, payload.execKey);
      }
    );

    socket.on('bell:stop', () => {
      stopPlayback();
      addLog('АВАРИЯЛЫК ТОКТОТУУ алынды!');
    });

    socket.on('audio:live_chunk', (payload: { audioBase64?: string; mimeType?: string }) => {
      if (!payload?.audioBase64) return;
      try {
        const bin = atob(payload.audioBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: payload.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        liveQueueRef.current.push(url);
        playNextLiveChunk();
      } catch {
        // ignore malformed chunk
      }
    });

    socket.on('audio:live_stop', () => {
      stopPlayback();
      addLog('Түз микрофон эфири токтотулду');
    });

    const hb = setInterval(() => {
      if (socket.connected) {
        socket.emit('audio:heartbeat', { deviceNumber, audioUnlocked });
      }
    }, 10000);

    return () => {
      clearInterval(hb);
      stopPlayback();
      socket.disconnect();
    };
  }, [deviceNumber]);

  // Update audioUnlocked state to server when it changes
  useEffect(() => {
    if (socketRef.current?.connected) {
      socketRef.current.emit('audio:register', { deviceNumber, audioUnlocked });
    }
  }, [audioUnlocked, deviceNumber]);

  // 1s Clock + Offline Fallback Bell Scheduler
  useEffect(() => {
    const timer = setInterval(() => {
      const now = getBishkekClientClock(clockOffsetMs);
      setClock(now);

      // Only run local offline scheduler when disconnected from server
      if (!connected && syncData && syncData.bellsEnabled && syncData.device.enabled) {
        if (now.secondsOfDay % 60 > 2) return;

        // Zone leader check: only ring offline if this device is primary in its zone (or no primary enabled)
        const hasOtherEnabledPrimary = syncData.zoneDevices.some(
          d => d.device_number !== deviceNumber && d.enabled === 1 && d.is_primary === 1
        );
        if (!syncData.device.is_primary && hasOtherEnabledPrimary) return;

        for (const row of syncData.schedules) {
          if (!row.enabled || (row as { approved?: number }).approved === 0) continue;
          const exc = syncData.holidays.find(h => h.date === now.dateStr && (h.shift === 0 || h.shift === row.shift));
          const isHol = exc ? exc.is_working_day === 0 : now.dayOfWeek === 0;
          if (isHol) continue;

          if (row.start_time === now.hhmm) {
            const key = `${now.dateStr}_shift${row.shift}_lesson${row.lesson_number}_start`;
            const url = row.start_filename ? `/uploads/${row.start_filename}` : '/uploads/default-bell-start.wav';
            playSound(url, syncData.device.volume, syncData.device.max_duration_sec, key);
          }
          if (row.end_time === now.hhmm) {
            const key = `${now.dateStr}_shift${row.shift}_lesson${row.lesson_number}_end`;
            const url = row.end_filename ? `/uploads/${row.end_filename}` : '/uploads/default-bell-end.wav';
            playSound(url, syncData.device.volume, syncData.device.max_duration_sec, key);
          }
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [connected, syncData, clockOffsetMs, deviceNumber]);

  const lang: Lang = 'ky';

  // Find next bell for display
  let nextSeconds: number | null = null;
  let nextLabel = '';
  if (syncData) {
    let minDiff = Infinity;
    for (const s of syncData.schedules) {
      if (!s.enabled) continue;
      for (const [type, hhmm] of [
        ['start', s.start_time],
        ['end', s.end_time]
      ] as const) {
        const [h, m] = hhmm.split(':').map(Number);
        const sec = h * 3600 + m * 60;
        if (sec > clock.secondsOfDay && sec - clock.secondsOfDay < minDiff) {
          minDiff = sec - clock.secondsOfDay;
          nextSeconds = minDiff;
          nextLabel = `${s.shift}-${t(lang, 'shift')} • ${s.lesson_number}-${t(lang, 'lesson')} (${hhmm})`;
        }
      }
    }
  }

  return (
    <div className="min-h-screen bg-[#070D1B] text-slate-100 p-6 flex flex-col items-center justify-center">
      <div className="w-full max-w-3xl bg-[#0D1730] border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
              EduSphere Smart Bell • Аудио Клиент #{deviceNumber}
            </div>
            <h1 className="text-2xl font-bold text-white mt-1">
              {syncData?.device?.name || `Аудио түзмөк #${deviceNumber}`}
            </h1>
            <div className="text-sm text-slate-400 mt-0.5">
              {syncData?.device?.zone_name} •{' '}
              {syncData?.device?.is_primary ? t(lang, 'primary') : t(lang, 'backupRole')}
            </div>
          </div>

          <div className="text-right">
            <div className="text-3xl font-mono font-extrabold text-white">{clock.timeStr}</div>
            <div className="text-xs text-slate-400 font-mono">{clock.dateStr} (Asia/Bishkek)</div>
          </div>
        </div>

        {/* Autoplay Activation Banner */}
        {!audioUnlocked ? (
          <button
            onClick={unlockAudio}
            className="w-full py-5 px-6 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-lg flex items-center justify-center gap-3 shadow-lg shadow-indigo-600/30 cursor-pointer transition"
          >
            <Volume2 className="w-7 h-7" />
            {t(lang, 'activateAudio')}
          </button>
        ) : (
          <div className="w-full py-3.5 px-5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-semibold flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5" />
              <span>{t(lang, 'audioActive')}</span>
            </div>
            <span className="text-xs font-mono text-emerald-200/80">Кэш: {cachedCount} файл</span>
          </div>
        )}

        {/* Status Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800">
            <div className="text-xs text-slate-400">Тармак абалы</div>
            <div className={`mt-1.5 flex items-center gap-2 font-bold ${connected ? 'text-emerald-400' : 'text-amber-400'}`}>
              {connected ? <Wifi className="w-5 h-5" /> : <WifiOff className="w-5 h-5" />}
              {connected ? t(lang, 'liveMode') : t(lang, 'cachedMode')}
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800">
            <div className="text-xs text-slate-400">{t(lang, 'nextBell')}</div>
            <div className="mt-1 font-mono text-xl font-bold text-indigo-300">
              {nextSeconds !== null ? formatCountdown(nextSeconds) : '—'}
            </div>
            <div className="text-[11px] text-slate-400 truncate">{nextLabel || 'Бүгүнгү коңгуроолор бүттү'}</div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800">
            <div className="text-xs text-slate-400">Үн деңгээли / Узактыгы</div>
            <div className="mt-1.5 font-bold text-white">
              {syncData?.device?.volume ?? 85}% • {syncData?.device?.max_duration_sec ?? 10} сек
            </div>
          </div>
        </div>

        {/* Manual Test / Stop Controls */}
        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => playSound('/uploads/default-bell-start.wav', syncData?.device?.volume ?? 85, 4)}
            className="flex-1 min-w-[160px] py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Bell className="w-4 h-4 text-indigo-400" />
            {t(lang, 'testSound')}
          </button>

          <button
            onClick={stopPlayback}
            disabled={!isPlaying}
            className="flex-1 min-w-[160px] py-3 px-4 rounded-xl bg-rose-600/80 hover:bg-rose-600 disabled:opacity-40 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Square className="w-4 h-4" />
            Токтотуу
          </button>

          <button
            onClick={fetchSync}
            className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Синхрондоо
          </button>
        </div>

        {syncData?.device?.enabled === 0 && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Бул аудио түзмөк администратор тарабынан убактылуу өчүрүлгөн.
          </div>
        )}

        {/* Activity Log */}
        <div className="rounded-2xl bg-slate-950/70 border border-slate-800 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">Жергиликтүү журнал</div>
          <div className="h-36 overflow-y-auto space-y-1 font-mono text-xs text-slate-300">
            {logs.length === 0 ? (
              <div className="text-slate-500">Окуялар күтүлүүдө...</div>
            ) : (
              logs.map((l, i) => <div key={i}>{l}</div>)
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
