import React from 'react';
import { Bell, Monitor, Volume2, Users, Clock, Activity, Wifi, WifiOff } from 'lucide-react';
import { formatCountdown } from '../../api';
import { t, type Lang } from '../../i18n';

interface DashboardData {
  schoolName: string;
  bellsEnabled: boolean;
  totalClasses: number;
  totalTeachers: number;
  totalSubjects?: number;
  totalEntries?: number;
  warningsCount?: number;
  activeLessonsCount?: number;
  connectedMonitors: number;
  connectedAudioDevices: number;
  shiftStatus: {
    now: { timeStr: string; dateStr: string };
    isHoliday: boolean;
    holidayTitle: string | null;
    activeShift: number;
    currentLesson: number | null;
    inBreak: boolean;
    nextBell: {
      shift: number;
      lessonNumber: number;
      bellType: 'start' | 'end';
      time: string;
      secondsRemaining: number;
    } | null;
  };
  monitors: Array<{ id: number; monitor_number: number; name: string; location: string; online: number; last_seen_at: string | null }>;
  audioDevices: Array<{
    id: number;
    device_number: number;
    name: string;
    zone_name: string;
    online: number;
    audio_unlocked: number;
    enabled: number;
  }>;
  recentLogs: Array<{ id: number; level: string; category: string; message: string; created_at: string }>;
  recentBells: Array<{
    id: number;
    shift: number;
    lesson_number: number;
    bell_type: string;
    scheduled_time: string;
    executed_at: string;
    status: string;
  }>;
}

export const DashboardTab: React.FC<{ data: DashboardData | null; lang: Lang; dark: boolean }> = ({ data, lang, dark }) => {
  if (!data) {
    return <div className="p-8 text-center text-slate-400">Жүктөлүүдө...</div>;
  }

  const card = dark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const subText = dark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="space-y-6">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className={`p-4 rounded-2xl border ${card}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${subText}`}>{t(lang, 'totalClasses')}</span>
            <Users className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-bold mt-2">{data.totalClasses}</div>
          <div className={`text-xs mt-1 ${subText}`}>
            {data.totalTeachers} мугалим • {data.totalSubjects ?? 0} предмет
          </div>
        </div>

        <div className={`p-4 rounded-2xl border ${card}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${subText}`}>{t(lang, 'activeShift')}</span>
            <Clock className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-2xl font-bold mt-2">
            {data.shiftStatus.activeShift}-{t(lang, 'shift')}
          </div>
          <div className={`text-xs mt-1 ${subText}`}>
            {data.totalEntries ?? 0} сабак жазуусу
          </div>
        </div>

        <div className={`p-4 rounded-2xl border ${card}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${subText}`}>{t(lang, 'currentLesson')}</span>
            <Activity className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold mt-2">
            {data.activeLessonsCount ? `${data.activeLessonsCount} класс` : data.shiftStatus.isHoliday ? t(lang, 'holiday') : t(lang, 'noLesson')}
          </div>
          <div className={`text-xs mt-1 ${subText}`}>
            {data.warningsCount ? `${data.warningsCount} эскертүү` : data.shiftStatus.now.dateStr}
          </div>
        </div>

        <div className={`p-4 rounded-2xl border ${card}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${subText}`}>{t(lang, 'connectedMonitors')}</span>
            <Monitor className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-bold mt-2">
            {data.connectedMonitors} / {data.monitors.length}
          </div>
          <div className={`text-xs mt-1 ${subText}`}>Smart Display</div>
        </div>

        <div className={`p-4 rounded-2xl border ${card}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${subText}`}>{t(lang, 'connectedAudio')}</span>
            <Volume2 className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-2xl font-bold mt-2">
            {data.connectedAudioDevices} / {data.audioDevices.length}
          </div>
          <div className={`text-xs mt-1 ${subText}`}>Smart Bell</div>
        </div>

        <div className={`p-4 rounded-2xl border ${card}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${subText}`}>{t(lang, 'nextBell')}</span>
            <Bell className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold mt-2 font-mono">
            {data.shiftStatus.nextBell ? data.shiftStatus.nextBell.time : '—'}
          </div>
          <div className={`text-xs mt-1 ${subText}`}>
            {data.shiftStatus.nextBell
              ? `${formatCountdown(data.shiftStatus.nextBell.secondsRemaining)} калды`
              : 'Бүттү'}
          </div>
        </div>
      </div>

      {/* Device Status Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className={`p-5 rounded-2xl border ${card}`}>
          <h3 className="font-bold text-base mb-4 flex items-center gap-2">
            <Monitor className="w-5 h-5 text-indigo-500" />
            {t(lang, 'monitors')}
          </h3>
          <div className="space-y-3">
            {data.monitors.map(m => (
              <div
                key={m.id}
                className={`flex items-center justify-between p-3 rounded-xl border ${
                  dark ? 'bg-slate-800/50 border-slate-700/60' : 'bg-slate-50 border-slate-200/80'
                }`}
              >
                <div>
                  <div className="font-semibold text-sm">{m.name}</div>
                  <div className={`text-xs ${subText}`}>{m.location}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                      m.online
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : 'bg-slate-500/15 text-slate-400'
                    }`}
                  >
                    {m.online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                    {m.online ? t(lang, 'online') : t(lang, 'offline')}
                  </span>
                  <a
                    href={`/display/${m.monitor_number}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-indigo-500 hover:underline"
                  >
                    /display/{m.monitor_number}
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className={`p-5 rounded-2xl border ${card}`}>
          <h3 className="font-bold text-base mb-4 flex items-center gap-2">
            <Volume2 className="w-5 h-5 text-blue-500" />
            {t(lang, 'audioDevices')}
          </h3>
          <div className="space-y-3">
            {data.audioDevices.map(a => (
              <div
                key={a.id}
                className={`flex items-center justify-between p-3 rounded-xl border ${
                  dark ? 'bg-slate-800/50 border-slate-700/60' : 'bg-slate-50 border-slate-200/80'
                }`}
              >
                <div>
                  <div className="font-semibold text-sm">{a.name}</div>
                  <div className={`text-xs ${subText}`}>{a.zone_name}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                      a.online
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : 'bg-slate-500/15 text-slate-400'
                    }`}
                  >
                    {a.online ? t(lang, 'online') : t(lang, 'offline')}
                  </span>
                  <a
                    href={`/audio/${a.device_number}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-blue-500 hover:underline"
                  >
                    /audio/{a.device_number}
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Activity Logs & Recent Bells */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className={`p-5 rounded-2xl border ${card}`}>
          <h3 className="font-bold text-base mb-3">{t(lang, 'recentBells')}</h3>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {data.recentBells.map(b => (
              <div
                key={b.id}
                className={`flex items-center justify-between text-xs p-2.5 rounded-lg ${
                  dark ? 'bg-slate-800/40' : 'bg-slate-50'
                }`}
              >
                <div>
                  <span className="font-semibold">
                    {b.shift > 0 ? `${b.shift}-смена, ${b.lesson_number}-сабак` : b.bell_type.toUpperCase()}
                  </span>{' '}
                  <span className={subText}>({b.scheduled_time})</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-semibold ${
                    b.status === 'played'
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : b.status === 'stopped'
                      ? 'bg-rose-500/15 text-rose-500'
                      : 'bg-amber-500/15 text-amber-500'
                  }`}
                >
                  {b.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className={`p-5 rounded-2xl border ${card}`}>
          <h3 className="font-bold text-base mb-3">{t(lang, 'recentLogs')}</h3>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {data.recentLogs.map(l => (
              <div key={l.id} className={`text-xs p-2.5 rounded-lg ${dark ? 'bg-slate-800/40' : 'bg-slate-50'}`}>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-indigo-500 uppercase">{l.category}</span>
                  <span className={`font-mono ${subText}`}>{l.created_at.slice(11, 19)}</span>
                </div>
                <div className="mt-0.5">{l.message}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
