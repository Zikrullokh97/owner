import React, { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Volume2, Bell, Music } from 'lucide-react';
import { getCachedDisplayPayload } from '../idbCache';

interface BellTriggerPayload {
  execKey?: string;
  soundUrl: string;
  volume?: number;
  maxDurationSec?: number;
  lessonNumber?: number;
  bellType?: string;
  musicPhase?: 'start' | 'end' | 'exit_music' | 'entry_music' | 'anthem';
}

interface PersistedMusicState {
  execKey: string;
  soundUrl: string;
  startedAtMs: number;
  durationSec: number;
  volume: number;
  musicPhase: 'start' | 'end' | 'exit_music' | 'entry_music' | 'anthem';
  label: string;
}

interface OfflineDisplayPayload {
  shiftSwitchTime?: string;
  audioConfig?: {
    bellPlaybackDevice?: string;
    musicVolume?: number;
    breakMusicEnabled?: boolean;
    anthemEnabled?: boolean;
    anthemTime?: string;
    exitMusicUrl?: string;
    entryMusicUrl?: string;
    anthemUrl?: string;
  };
  shiftStatus?: {
    isHoliday?: boolean;
    isWeekend?: boolean;
    activeShift?: number;
  };
  bellSchedules?: Array<{
    shift: number;
    lesson_number: number;
    start_time: string;
    end_time: string;
    enabled?: number;
  }>;
}

const OFFLINE_AUDIO_CACHE = 'edusphere-static-v2';

function parseHhmmToSec(hhmm?: string): number | null {
  if (!hhmm) return null;
  const parts = hhmm.trim().split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 3600 + m * 60;
}

function getBishkekParts(nowMs: number) {
  const d = new Date(nowMs);
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bishkek',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false
  });
  const map: Record<string, string> = {};
  for (const p of fmt.formatToParts(d)) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hh = Number(map.hour === '24' ? '0' : map.hour);
  const mm = Number(map.minute);
  const ss = Number(map.second);
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const isWeekend = map.weekday === 'Sat' || map.weekday === 'Sun';
  return { dateStr, hh, mm, ss, totalSec: hh * 3600 + mm * 60 + ss, isWeekend };
}

async function precacheOfflineAudio(payload: OfflineDisplayPayload | null): Promise<boolean> {
  if (typeof window === 'undefined' || !('caches' in window) || !navigator.onLine) return false;
  const urls = new Set<string>([
    '/uploads/default-bell-start.wav',
    '/uploads/default-bell-end.wav'
  ]);
  const cfg = payload?.audioConfig;
  if (cfg?.exitMusicUrl) urls.add(cfg.exitMusicUrl);
  if (cfg?.entryMusicUrl) urls.add(cfg.entryMusicUrl);
  if (cfg?.anthemUrl) urls.add(cfg.anthemUrl);

  try {
    const cache = await caches.open(OFFLINE_AUDIO_CACHE);
    await Promise.allSettled(
      [...urls].map(async url => {
        const hit = await cache.match(url);
        if (!hit) {
          await cache.add(url);
        }
      })
    );
    window.dispatchEvent(new CustomEvent('edusphere:offline_cache_ready', { detail: { ready: true, count: urls.size } }));
    return true;
  } catch {
    return false;
  }
}

const PLAYED_KEYS_STORAGE = 'edusphere_played_bell_keys_v1';

function loadPlayedKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(PLAYED_KEYS_STORAGE);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as { date: string; keys: string[] };
    const today = new Date().toISOString().slice(0, 10);
    if (parsed.date === today && Array.isArray(parsed.keys)) {
      return new Set(parsed.keys);
    }
  } catch {
    // ignore
  }
  return new Set();
}

function savePlayedKey(set: Set<string>, key: string) {
  set.add(key);
  try {
    const today = new Date().toISOString().slice(0, 10);
    localStorage.setItem(PLAYED_KEYS_STORAGE, JSON.stringify({ date: today, keys: [...set].slice(-100) }));
  } catch {
    // ignore
  }
}

/**
 * Global automatic bell & break-music audio player for any device (laptop, phone, Smart TV)
 * viewing /, /admin, or /display/*.
 */
export const GlobalBellPlayer: React.FC<{ deviceKey?: string }> = ({ deviceKey = 'admin' }) => {
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [needsTapPrompt, setNeedsTapPrompt] = useState(false);
  const [activeBanner, setActiveBanner] = useState<string>('');

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const playedKeysRef = useRef<Set<string>>(loadPlayedKeys());
  const pendingBellRef = useRef<BellTriggerPayload | null>(null);
  const activePhaseRef = useRef<string | null>(null);
  const socketConnectedRef = useRef<boolean>(false);
  const forceOfflineRef = useRef<boolean>(false);
  const offlinePayloadRef = useRef<OfflineDisplayPayload | null>(null);
  const clockOffsetMsRef = useRef<number>(0);
  const activeStorageKey = `edusphere_active_music_${deviceKey}`;

  const clearPersistedMusic = () => {
    try {
      localStorage.removeItem(activeStorageKey);
    } catch {
      // ignore
    }
  };

  const stopPlayback = () => {
    if (stopTimerRef.current) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.loop = false;
      audioElRef.current.currentTime = 0;
    }
    activePhaseRef.current = null;
    setActiveBanner('');
    clearPersistedMusic();
  };

  const unlockAudio = async (playPending = false) => {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = audioCtxRef.current || new Ctx();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0.001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.03);
      }
      if (!audioElRef.current) {
        audioElRef.current = new Audio();
      }
      setAudioUnlocked(true);
      setNeedsTapPrompt(false);
      window.dispatchEvent(new CustomEvent('edusphere:audio_status', { detail: { unlocked: true } }));

      if (playPending && pendingBellRef.current) {
        const pending = pendingBellRef.current;
        pendingBellRef.current = null;
        await playBell(pending);
      }
    } catch {
      // Autoplay still blocked until user taps
    }
  };

  const playBell = async (payload: BellTriggerPayload, resumeElapsedSec = 0) => {
    if (resumeElapsedSec === 0 && payload.execKey && playedKeysRef.current.has(payload.execKey)) return;
    if (payload.execKey) savePlayedKey(playedKeysRef.current, payload.execKey);

    // Prevent overlap: always stop any currently playing bell/music first
    stopPlayback();

    const isBreakMusic = payload.musicPhase === 'exit_music' || payload.musicPhase === 'entry_music';
    const isAnthem = payload.musicPhase === 'anthem';
    const isTimedLong = isBreakMusic || isAnthem;
    const totalDurSec = isBreakMusic ? 60 : isAnthem ? (payload.maxDurationSec ?? 180) : Math.max(1, payload.maxDurationSec ?? 10);
    const remainingSec = Math.max(1, totalDurSec - resumeElapsedSec);

    const audio = audioElRef.current || new Audio();
    audioElRef.current = audio;
    audio.src = payload.soundUrl;
    audio.loop = isBreakMusic;
    audio.volume = Math.max(0, Math.min(1, (payload.volume ?? 85) / 100));

    const label =
      payload.musicPhase === 'anthem'
        ? '🇰🇬 Кыргыз Республикасынын Гимни (07:55)'
        : payload.musicPhase === 'exit_music'
        ? '🎵 Танапис башталды — чыгуу музыкасы (60 сек)'
        : payload.musicPhase === 'entry_music'
        ? '🎵 Сабакка кириңиздер — кирүү музыкасы (60 сек)'
        : payload.musicPhase === 'start'
        ? '🔔 Сабак башталды!'
        : payload.lessonNumber && payload.lessonNumber > 0
        ? `🔔 ${payload.lessonNumber}-сабак (${payload.bellType === 'end' ? 'Аягы' : 'Башталышы'}) коңгуроо!`
        : '🔔 Коңгуроо кагылууда!';

    try {
      if (resumeElapsedSec > 0) {
        audio.onloadedmetadata = () => {
          if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) {
            audio.currentTime = resumeElapsedSec % audio.duration;
          }
        };
      }
      await audio.play();
      activePhaseRef.current = payload.musicPhase || payload.bellType || 'bell';
      setActiveBanner(label);
      setNeedsTapPrompt(false);
      setAudioUnlocked(true);
      window.dispatchEvent(new CustomEvent('edusphere:audio_status', { detail: { unlocked: true } }));

      if (isTimedLong && payload.execKey) {
        const state: PersistedMusicState = {
          execKey: payload.execKey,
          soundUrl: payload.soundUrl,
          startedAtMs: Date.now() - resumeElapsedSec * 1000,
          durationSec: totalDurSec,
          volume: payload.volume ?? 85,
          musicPhase: payload.musicPhase!,
          label
        };
        try {
          localStorage.setItem(activeStorageKey, JSON.stringify(state));
        } catch {
          // ignore
        }
      }

      stopTimerRef.current = window.setTimeout(stopPlayback, remainingSec * 1000);
      audio.onended = () => {
        if (!audio.loop) stopPlayback();
      };
    } catch {
      pendingBellRef.current = payload;
      setNeedsTapPrompt(true);
    }
  };

  useEffect(() => {
    const onFirstGesture = () => {
      if (!audioUnlocked) {
        unlockAudio(true);
      }
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true });

    const onLocalBell = (ev: Event) => {
      const key = (ev as CustomEvent<{ execKey?: string }>).detail?.execKey;
      if (key) savePlayedKey(playedKeysRef.current, key);
    };
    window.addEventListener('edusphere:local_bell', onLocalBell);

    // Resume mid-60s music seamlessly if the browser page was refreshed
    try {
      const rawActive = localStorage.getItem(activeStorageKey);
      if (rawActive) {
        const saved = JSON.parse(rawActive) as PersistedMusicState;
        const elapsedSec = (Date.now() - saved.startedAtMs) / 1000;
        if (elapsedSec >= 0 && elapsedSec < saved.durationSec - 1) {
          playBell(
            {
              execKey: saved.execKey,
              soundUrl: saved.soundUrl,
              volume: saved.volume,
              maxDurationSec: saved.durationSec,
              musicPhase: saved.musicPhase
            },
            elapsedSec
          );
        } else {
          clearPersistedMusic();
        }
      }
    } catch {
      // ignore
    }

    const socket = io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000
    });

    socket.on('connect', () => {
      socketConnectedRef.current = true;
      socket.emit('bell:listen', { deviceKey });
    });

    socket.on('disconnect', () => {
      socketConnectedRef.current = false;
    });

    socket.on('connect_error', () => {
      socketConnectedRef.current = false;
    });

    socket.on('bell:trigger', (payload: BellTriggerPayload) => {
      playBell(payload);
    });

    socket.on('bell:stop_entry_music', () => {
      if (activePhaseRef.current === 'entry_music') {
        stopPlayback();
      }
    });

    socket.on('bell:stop', () => {
      pendingBellRef.current = null;
      stopPlayback();
    });

    // Hydrate offline schedule & pre-cache audio files for Wi-Fi outage resilience
    const monMatch = deviceKey.match(/^display_(\d+)$/);
    const monitorNum = monMatch ? Number(monMatch[1]) : 1;
    getCachedDisplayPayload<OfflineDisplayPayload>(monitorNum).then(cached => {
      if (cached) {
        offlinePayloadRef.current = cached;
        void precacheOfflineAudio(cached);
      }
    });

    const onDisplayPayload = (ev: Event) => {
      const detail = (ev as CustomEvent<{ monitorNumber?: number; payload?: OfflineDisplayPayload; clockOffsetMs?: number }>).detail;
      if (detail?.payload) {
        offlinePayloadRef.current = detail.payload;
        if (typeof detail.clockOffsetMs === 'number') {
          clockOffsetMsRef.current = detail.clockOffsetMs;
        }
        void precacheOfflineAudio(detail.payload);
      }
    };
    window.addEventListener('edusphere:display_payload', onDisplayPayload);

    const onUnlockAudio = () => {
      void unlockAudio(true);
      void precacheOfflineAudio(offlinePayloadRef.current);
    };
    window.addEventListener('edusphere:unlock_audio', onUnlockAudio);

    const onOfflineModeToggle = (ev: Event) => {
      const detail = (ev as CustomEvent<{ forceOffline?: boolean }>).detail;
      forceOfflineRef.current = Boolean(detail?.forceOffline);
    };
    window.addEventListener('edusphere:offline_mode', onOfflineModeToggle);

    // Offline Bell & Music Scheduler: runs automatically when Wi-Fi / Socket.IO is disconnected OR manual offline mode is active
    const offlineTicker = window.setInterval(() => {
      if (socketConnectedRef.current && !forceOfflineRef.current) return;
      const p = offlinePayloadRef.current;
      if (!p) return;

      const cfg = p.audioConfig;
      if (!cfg) return;
      const playbackDevice = cfg.bellPlaybackDevice || 'monitor1';
      const allowedOnDevice =
        playbackDevice === 'all' ||
        (playbackDevice === 'monitor1' && deviceKey === 'display_1') ||
        (playbackDevice === 'monitor2' && deviceKey === 'display_2') ||
        (playbackDevice === 'monitor3' && deviceKey === 'display_3') ||
        (playbackDevice === 'server' && deviceKey === 'admin');
      if (!allowedOnDevice) return;

      const bishkek = getBishkekParts(Date.now() + clockOffsetMsRef.current);
      if (p.shiftStatus?.isHoliday || bishkek.isWeekend) return;

      const vol = cfg.musicVolume ?? 85;
      const switchSec = parseHhmmToSec(p.shiftSwitchTime || '13:00') ?? 13 * 3600;
      const activeShift = bishkek.totalSec >= switchSec ? 2 : 1;

      // 1. Morning Anthem (e.g. 07:55)
      if (cfg.anthemEnabled !== false && cfg.anthemUrl) {
        const anthemTime = cfg.anthemTime || '07:55';
        const anthemSec = parseHhmmToSec(anthemTime);
        if (anthemSec !== null && bishkek.totalSec >= anthemSec && bishkek.totalSec <= anthemSec + 10) {
          const execKey = `anthem:${bishkek.dateStr}:${anthemTime}`;
          if (!playedKeysRef.current.has(execKey)) {
            void playBell({
              execKey,
              soundUrl: cfg.anthemUrl,
              volume: vol,
              maxDurationSec: 180,
              musicPhase: 'anthem'
            });
            return;
          }
        }
      }

      const schedules = (p.bellSchedules || []).filter(b => b.shift === activeShift && b.enabled !== 0);
      if (schedules.length === 0) return;

      // Stop entry music immediately on lesson start
      for (const s of schedules) {
        const startSec = parseHhmmToSec(s.start_time);
        if (startSec !== null && bishkek.totalSec >= startSec && bishkek.totalSec <= startSec + 4) {
          if (activePhaseRef.current === 'entry_music') {
            stopPlayback();
          }
          break;
        }
      }

      for (const s of schedules) {
        const startSec = parseHhmmToSec(s.start_time);
        const endSec = parseHhmmToSec(s.end_time);

        if (endSec !== null && bishkek.totalSec >= endSec && bishkek.totalSec <= endSec + 8) {
          if (cfg.breakMusicEnabled !== false && cfg.exitMusicUrl) {
            const execKey = `exit:${bishkek.dateStr}:${s.end_time}`;
            if (!playedKeysRef.current.has(execKey)) {
              void playBell({
                execKey,
                soundUrl: cfg.exitMusicUrl,
                volume: vol,
                maxDurationSec: 60,
                lessonNumber: s.lesson_number,
                bellType: 'end',
                musicPhase: 'exit_music'
              });
              return;
            }
          } else {
            const execKey = `${bishkek.dateStr}:${s.shift}:${s.lesson_number}:end`;
            if (!playedKeysRef.current.has(execKey)) {
              void playBell({
                execKey,
                soundUrl: '/uploads/default-bell-end.wav',
                volume: vol,
                maxDurationSec: 10,
                lessonNumber: s.lesson_number,
                bellType: 'end',
                musicPhase: 'end'
              });
              return;
            }
          }
        }

        if (startSec !== null) {
          const preStartSec = startSec - 60;
          if (cfg.breakMusicEnabled !== false && cfg.entryMusicUrl && preStartSec >= 0 && bishkek.totalSec >= preStartSec && bishkek.totalSec <= preStartSec + 8) {
            const execKey = `entry:${bishkek.dateStr}:${s.start_time}`;
            if (!playedKeysRef.current.has(execKey)) {
              void playBell({
                execKey,
                soundUrl: cfg.entryMusicUrl,
                volume: vol,
                maxDurationSec: 60,
                lessonNumber: s.lesson_number,
                bellType: 'start',
                musicPhase: 'entry_music'
              });
              return;
            }
          }

          if (cfg.breakMusicEnabled === false && bishkek.totalSec >= startSec && bishkek.totalSec <= startSec + 8) {
            const execKey = `${bishkek.dateStr}:${s.shift}:${s.lesson_number}:start`;
            if (!playedKeysRef.current.has(execKey)) {
              void playBell({
                execKey,
                soundUrl: '/uploads/default-bell-start.wav',
                volume: vol,
                maxDurationSec: 10,
                lessonNumber: s.lesson_number,
                bellType: 'start',
                musicPhase: 'start'
              });
              return;
            }
          }
        }
      }
    }, 1000);

    return () => {
      window.clearInterval(offlineTicker);
      window.removeEventListener('edusphere:offline_mode', onOfflineModeToggle);
      window.removeEventListener('edusphere:unlock_audio', onUnlockAudio);
      window.removeEventListener('edusphere:display_payload', onDisplayPayload);
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      window.removeEventListener('edusphere:local_bell', onLocalBell);
      if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current);
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current.loop = false;
      }
      socket.disconnect();
    };
  }, [deviceKey]);

  if (!needsTapPrompt && !activeBanner) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2">
      {activeBanner && (
        <div className="px-4 py-2.5 rounded-2xl bg-emerald-600 text-white font-bold text-xs shadow-xl flex items-center gap-2">
          {activeBanner.startsWith('🎵') ? (
            <Music className="w-4 h-4 animate-pulse" />
          ) : (
            <Bell className="w-4 h-4 animate-bounce" />
          )}
          <span>{activeBanner}</span>
        </div>
      )}

      {needsTapPrompt && (
        <button
          type="button"
          onClick={() => unlockAudio(true)}
          className="px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs shadow-2xl flex items-center gap-2 cursor-pointer"
        >
          <Volume2 className="w-4 h-4" />
          <span>Авто-коңгуроо үнүн иштетүү (1 жолу басыңыз)</span>
        </button>
      )}
    </div>
  );
};
