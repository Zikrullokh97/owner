import React, { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Volume2, Bell, Music } from 'lucide-react';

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
      socket.emit('bell:listen', { deviceKey });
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

    return () => {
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
