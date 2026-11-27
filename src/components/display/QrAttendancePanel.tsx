import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QrCode, ShieldCheck, Wifi, WifiOff, Clock, Lock } from 'lucide-react';

interface PublicAttendanceSummary {
  scheduledCount: number;
  arrivedCount: number;
  pendingCount: number;
  checkedOutCount: number;
  availabilityStart: string;
  availabilityEnd: string;
  isOpen: boolean;
}

interface QrPayload {
  available: boolean;
  reason: 'ok' | 'closed' | 'disabled';
  qrDataUrl?: string;
  issuedAtMs?: number;
  expiresAtMs?: number;
  ttlSeconds: number;
  serverEpochMs: number;
  availabilityStart?: string;
  availabilityEnd?: string;
  summary: PublicAttendanceSummary;
}

export const QrAttendancePanel: React.FC<{
  monitorNumber: number;
  connected: boolean;
  clockOffsetMs: number;
  refreshTick: number;
}> = ({ monitorNumber, connected, clockOffsetMs, refreshTick }) => {
  const [qr, setQr] = useState<QrPayload | null>(null);
  const [summary, setSummary] = useState<PublicAttendanceSummary | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(60);
  const [fetchError, setFetchError] = useState<boolean>(false);
  const renewingRef = useRef<boolean>(false);

  const fetchNewQr = useCallback(async () => {
    if (renewingRef.current) return;
    renewingRef.current = true;
    try {
      const res = await fetch(`/api/public/display/${monitorNumber}/qr`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as QrPayload;
      setQr(json);
      setSummary(json.summary);
      setFetchError(false);
      if (json.available && json.expiresAtMs) {
        const left = Math.max(0, Math.min(json.ttlSeconds - 1, Math.floor((json.expiresAtMs - json.serverEpochMs) / 1000)));
        setRemainingSec(left);
      } else {
        setRemainingSec(0);
      }
    } catch {
      setFetchError(true);
    } finally {
      renewingRef.current = false;
    }
  }, [monitorNumber]);

  const fetchSummaryOnly = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/display/${monitorNumber}/attendance-summary`, { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as { summary: PublicAttendanceSummary };
      setSummary(json.summary);
      setFetchError(false);
    } catch {
      // keep last known aggregate
    }
  }, [monitorNumber]);

  // Initial load & reconnect recovery
  useEffect(() => {
    fetchNewQr();
  }, [fetchNewQr, connected]);

  // Real-time aggregate update when a teacher checks in/out
  useEffect(() => {
    if (refreshTick > 0) {
      fetchSummaryOnly();
    }
  }, [refreshTick, fetchSummaryOnly]);

  // 1-second countdown (00:59 -> 00:00) & automatic 60s QR rotation without page refresh
  useEffect(() => {
    const timer = setInterval(() => {
      const serverNowMs = Date.now() + clockOffsetMs;

      if (!qr || !qr.available || !qr.expiresAtMs) {
        // Retry every 15 seconds if closed/offline so availability window opening is detected promptly
        if (Math.floor(serverNowMs / 1000) % 15 === 0) {
          fetchNewQr();
        }
        return;
      }

      const rawLeft = Math.floor((qr.expiresAtMs - serverNowMs) / 1000);
      if (rawLeft <= 0) {
        setRemainingSec(0);
        fetchNewQr();
      } else {
        setRemainingSec(Math.min(qr.ttlSeconds - 1, rawLeft));
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [qr, clockOffsetMs, fetchNewQr]);

  const ttl = Math.max(1, qr?.ttlSeconds || 60);
  const progressPct = qr?.available ? Math.max(0, Math.min(100, (remainingSec / ttl) * 100)) : 0;
  const countdownText = `00:${String(Math.max(0, Math.min(59, remainingSec))).padStart(2, '0')}`;
  const isClosed = qr?.available === false && qr.reason === 'closed';
  const isDisabled = qr?.available === false && qr.reason === 'disabled';
  const isOffline = !connected && fetchError;

  return (
    <aside className="h-full min-h-0 rounded-xl border border-slate-800 bg-[#0B1633] p-2.5 xl:p-3.5 flex flex-col justify-between overflow-hidden">
      {/* Panel Header */}
      <div className="space-y-1 shrink-0">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="w-6 h-6 xl:w-7 xl:h-7 rounded-lg bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center shrink-0">
              <QrCode className="w-3.5 h-3.5 xl:w-4 xl:h-4 text-indigo-300" />
            </div>
            <h2 className="text-xs xl:text-sm font-extrabold text-white leading-tight">
              Мугалимдерди каттоо
            </h2>
          </div>
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${
              connected && !fetchError
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
            }`}
          >
            {connected && !fetchError ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {connected && !fetchError ? 'Онлайн' : 'Оффлайн'}
          </span>
        </div>
        <p className="text-[11px] xl:text-xs text-indigo-200/90 font-medium text-center">
          QR кодду сканерлеңиз
        </p>
      </div>

      {/* Dynamic QR Code Box */}
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center py-1.5">
        {isOffline ? (
          <div className="w-full rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 text-center space-y-1.5">
            <WifiOff className="w-8 h-8 text-amber-300 mx-auto" />
            <div className="text-xs xl:text-sm font-bold text-amber-200">Каттоо убактылуу жабык</div>
            <div className="text-[10px] xl:text-xs text-amber-100/80">
              Сервер менен байланыш калыбына келтирилүүдө...
            </div>
          </div>
        ) : isClosed || isDisabled ? (
          <div className="w-full rounded-xl bg-slate-900/90 border border-slate-700 p-3 xl:p-4 text-center space-y-2">
            <Lock className="w-8 h-8 xl:w-10 xl:h-10 text-slate-400 mx-auto" />
            <div className="text-xs xl:text-sm font-bold text-slate-200">Каттоо убактылуу жабык</div>
            {isClosed && (
              <div className="text-[10px] xl:text-xs text-slate-400 font-mono">
                Иштөө убактысы: {qr?.availabilityStart || summary?.availabilityStart || '06:00'}–
                {qr?.availabilityEnd || summary?.availabilityEnd || '18:00'}
              </div>
            )}
          </div>
        ) : qr?.qrDataUrl ? (
          <div className="w-full flex flex-col items-center gap-2 min-h-0">
            <div className="bg-white p-2 xl:p-2.5 rounded-2xl shadow-lg shadow-black/40 border-2 border-indigo-400/50 max-w-full flex items-center justify-center">
              <img
                src={qr.qrDataUrl}
                alt="Мугалимдерди каттоо QR"
                className="w-[155px] h-[155px] xl:w-[220px] xl:h-[220px] max-w-full object-contain block"
              />
            </div>

            {/* Countdown + Progress Bar */}
            <div className="w-full space-y-1">
              <div className="flex items-center justify-between text-[11px] xl:text-xs">
                <span className="text-slate-300 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-indigo-300" />
                  Код жаңыртылат
                </span>
                <span
                  className={`font-mono font-extrabold text-xs xl:text-sm ${
                    remainingSec <= 10 ? 'text-amber-300' : 'text-emerald-300'
                  }`}
                >
                  {countdownText}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-700 ease-linear ${
                    remainingSec <= 10 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="text-xs text-slate-400 text-center">QR жүктөлүүдө...</div>
        )}
      </div>

      {/* Aggregate Teacher Attendance Statistics ONLY (Zero personal info!) */}
      <div className="space-y-1.5 shrink-0 pt-1.5 border-t border-slate-800/90">
        <div className="grid grid-cols-2 gap-1.5">
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-2 py-1.5 xl:py-2 text-center">
            <div className="text-[10px] xl:text-[11px] font-semibold text-emerald-200 leading-tight">
              Катталды
            </div>
            <div className="text-lg xl:text-2xl font-mono font-extrabold text-emerald-300 leading-tight mt-0.5">
              {summary?.arrivedCount ?? 0}
            </div>
          </div>
          <div className="rounded-xl bg-blue-500/15 border border-blue-500/35 px-2 py-1.5 xl:py-2 text-center">
            <div className="text-[10px] xl:text-[11px] font-semibold text-blue-200 leading-tight">
              Күтүлүүдө
            </div>
            <div className="text-lg xl:text-2xl font-mono font-extrabold text-blue-300 leading-tight mt-0.5">
              {summary?.pendingCount ?? 0}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
          <ShieldCheck className="w-3 h-3 text-indigo-400 shrink-0" />
          <span className="truncate">
            Иштөө убактысы: {summary?.availabilityStart || '06:00'}–{summary?.availabilityEnd || '18:00'}
          </span>
        </div>
      </div>
    </aside>
  );
};
