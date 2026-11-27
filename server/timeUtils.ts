import { TIMEZONE } from './config.js';

export interface BishkekDateTime {
  dateStr: string;      // YYYY-MM-DD
  timeStr: string;      // HH:MM:SS
  hhmm: string;         // HH:MM
  hours: number;
  minutes: number;
  seconds: number;
  dayOfWeek: number;    // 0 = Sunday, 1 = Monday ... 6 = Saturday
  iso: string;
}

const dtf = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
  weekday: 'short'
});

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6
};

export function getBishkekNow(date = new Date()): BishkekDateTime {
  const parts = dtf.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const year = map.year;
  const month = map.month;
  const day = map.day;
  const hourNum = Number(map.hour) % 24;
  const minNum = Number(map.minute);
  const secNum = Number(map.second);
  const hh = String(hourNum).padStart(2, '0');
  const mm = String(minNum).padStart(2, '0');
  const ss = String(secNum).padStart(2, '0');

  return {
    dateStr: `${year}-${month}-${day}`,
    timeStr: `${hh}:${mm}:${ss}`,
    hhmm: `${hh}:${mm}`,
    hours: hourNum,
    minutes: minNum,
    seconds: secNum,
    dayOfWeek: WEEKDAY_MAP[map.weekday] ?? 1,
    iso: `${year}-${month}-${day}T${hh}:${mm}:${ss}+06:00`
  };
}

export function timeToSeconds(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 3600 + (m || 0) * 60;
}

export function secondsFromBishkekNow(now: BishkekDateTime): number {
  return now.hours * 3600 + now.minutes * 60 + now.seconds;
}
