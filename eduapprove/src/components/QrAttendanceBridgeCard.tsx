'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  QrCode,
  RefreshCw,
  LogIn,
  LogOut,
  CheckCircle2,
  Clock,
  ExternalLink,
  Wifi,
  WifiOff,
  Users,
  FileCheck2,
  ShieldCheck
} from 'lucide-react';
import { useEduApprove } from '@/context/EduApproveContext';

interface SyncedQrPayload {
  connected: boolean;
  edusphereUrl: string;
  monitorNumber: number;
  rawQrToken: string;
  qr: {
    available: boolean;
    reason?: string;
    displayUid?: string;
    schoolCode?: string;
    qrDataUrl?: string;
    scanUrl?: string;
    issuedAtMs?: number;
    expiresAtMs?: number;
    ttlSeconds?: number;
    summary?: {
      scheduledCount: number;
      arrivedCount: number;
      pendingCount: number;
      checkedOutCount: number;
      availabilityStart: string;
      availabilityEnd: string;
      isOpen: boolean;
    };
  } | null;
  report: {
    stats: {
      date: string;
      totalScheduled: number;
      arrived: number;
      early: number;
      onTime: number;
      late: number;
      notRegistered: number;
      excused: number;
      checkedOut: number;
    };
    rows: Array<{
      teacher_id: number;
      full_name: string;
      username: string;
      phone: string;
      scheduled_start: string | null;
      scheduled_end: string | null;
      check_in_time: string | null;
      check_out_time: string | null;
      computed_status: string;
    }>;
  } | null;
  teachers: Array<{
    teacher_id: number;
    full_name: string;
    short_name: string;
    username: string;
    phone: string;
    has_account: boolean;
  }>;
}

const STATUS_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  early: { label: 'Эрте келди', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-400/40' },
  on_time: { label: 'Өз убагында', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-400/40' },
  late: { label: 'Кечикти', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-400/40' },
  excused: { label: 'Себептүү', cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-400/40' },
  pending: { label: 'Күтүлүүдө', cls: 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700' }
};

export const QrAttendanceBridgeCard: React.FC = () => {
  const { pushToast, documents, navigate } = useEduApprove();
  const [monitorNumber, setMonitorNumber] = useState<number>(1);
  const [data, setData] = useState<SyncedQrPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [selectedTeacherId, setSelectedTeacherId] = useState<number>(0);
  const [secondsLeft, setSecondsLeft] = useState<number>(60);

  const fetchSyncedQr = useCallback(async (mon = monitorNumber) => {
    try {
      setLoading(true);
      const res = await fetch(`/api/edusphere/qr-attendance?monitor=${mon}`, { cache: 'no-store' });
      const json = (await res.json()) as SyncedQrPayload;
      setData(json);
      if (json.qr?.expiresAtMs) {
        const rem = Math.max(0, Math.ceil((json.qr.expiresAtMs - Date.now()) / 1000));
        setSecondsLeft(rem);
      }
      if (!selectedTeacherId && json.teachers?.length > 0) {
        const defaultTr =
          json.teachers.find(t => t.full_name.includes('Маматкодирова')) ||
          json.teachers.find(t => t.full_name.includes('Мирталифов')) ||
          json.teachers[0];
        if (defaultTr) setSelectedTeacherId(defaultTr.teacher_id);
      }
    } catch {
      // handled via data.connected
    } finally {
      setLoading(false);
    }
  }, [monitorNumber, selectedTeacherId]);

  useEffect(() => {
    fetchSyncedQr(monitorNumber);
    const poll = setInterval(() => fetchSyncedQr(monitorNumber), 15000);
    return () => clearInterval(poll);
  }, [monitorNumber, fetchSyncedQr]);

  // 1-second live countdown synchronized with Smart TV 60s QR expiration
  useEffect(() => {
    const tmr = setInterval(() => {
      setSecondsLeft(prev => {
        if (prev <= 1) {
          fetchSyncedQr(monitorNumber);
          return 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(tmr);
  }, [monitorNumber, fetchSyncedQr]);

  const handleInstantQrScan = async (scanType: 'check_in' | 'check_out') => {
    if (!data?.teachers || !selectedTeacherId) return;
    const teacher = data.teachers.find(t => t.teacher_id === selectedTeacherId) || data.teachers[0];
    if (!teacher) return;

    setSubmitting(true);
    try {
      const username =
        teacher.username ||
        `t_${teacher.teacher_id}`;
      const res = await fetch('/api/edusphere/qr-attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'qr_scan',
          scanType,
          teacherId: teacher.teacher_id,
          username,
          password: 'teacher123',
          rawQrToken: data.rawQrToken,
          monitorNumber
        })
      });
      const json = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !json.ok) {
        pushToast({
          title: 'QR Давомат билдирүүсү',
          description: json.error || 'Каттоо учурунда ката кетти',
          variant: 'warning'
        });
      } else {
        pushToast({
          title: `${teacher.full_name}: ${scanType === 'check_in' ? 'Кирүү (Check-IN)' : 'Чыгуу (Check-OUT)'} катталды!`,
          description: `EduSphere Smart TV Монитор #${monitorNumber} жана EduApprove синхрондоштурулду`,
          variant: 'success'
        });
      }
      await fetchSyncedQr(monitorNumber);
    } finally {
      setSubmitting(false);
    }
  };

  const summary = data?.qr?.summary;
  const stats = data?.report?.stats;
  const rows = data?.report?.rows || [];

  return (
    <section className="rounded-3xl bg-white dark:bg-slate-900 border-2 border-indigo-500/30 dark:border-indigo-500/40 p-5 lg:p-6 shadow-md space-y-5">
      {/* Top Bar: Bridge Status & Monitor Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#6366F1] to-[#10B981] text-white flex items-center justify-center shadow-md shrink-0">
            <QrCode className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                EduSphere ↔ EduApprove Бирдиктүү QR Давомат & Документ Көпүрөсү
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                  data?.connected
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                }`}
              >
                {data?.connected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                <span>{data?.connected ? 'Real-Time Туташкан (Port 3000 ↔ 3001)' : 'Туташуу текшерилүүдө'}</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Smart TV экрандагы 60 секунддук QR-код, мугалимдердин мобилдик `/attend` давоматы жана EduApprove документ тапшыруу статусу бирдиктүү базага туташтырылды.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {[1, 2, 3].map(m => (
            <button
              key={m}
              type="button"
              onClick={() => setMonitorNumber(m)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                monitorNumber === m
                  ? 'bg-[#6366F1] text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              TV Монитор #{m}
            </button>
          ))}
          <button
            type="button"
            onClick={() => fetchSyncedQr(monitorNumber)}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            title="Жаңыртуу"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#6366F1]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main 3-Column Connected Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Col 1 (4 cols): Live Scannable 60-Second Smart TV QR Code */}
        <div className="xl:col-span-4 p-4 rounded-2xl bg-[#0B1633] text-white border border-slate-800 flex flex-col items-center text-center space-y-3">
          <div className="w-full flex items-center justify-between text-xs">
            <span className="font-bold text-indigo-300">
              Smart TV Монитор #{monitorNumber} ({data?.qr?.displayUid || 'DSP-01'})
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[11px] font-bold">
              00:{String(secondsLeft).padStart(2, '0')}
            </span>
          </div>

          {data?.qr?.qrDataUrl ? (
            <div className="p-2.5 bg-white rounded-2xl shadow-lg">
              <img
                src={data.qr.qrDataUrl}
                alt="Live EduSphere Attendance QR"
                className="w-44 h-44 object-contain"
              />
            </div>
          ) : (
            <div className="w-44 h-44 rounded-2xl bg-slate-800 flex items-center justify-center text-xs text-slate-400 p-4">
              {data?.qr?.reason === 'closed'
                ? `Давомат убактысы: ${summary?.availabilityStart || '06:00'}–${summary?.availabilityEnd || '18:00'}`
                : 'QR код жүктөлүүдө...'}
            </div>
          )}

          {/* Countdown Progress Bar */}
          <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-400 to-indigo-400 transition-all duration-500"
              style={{ width: `${Math.min(100, Math.round((secondsLeft / 60) * 100))}%` }}
            />
          </div>

          <div className="w-full grid grid-cols-3 gap-2 pt-1 text-xs">
            <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30">
              <div className="text-[10px] text-emerald-200">Катталды</div>
              <div className="text-base font-extrabold text-emerald-300">
                {stats?.arrived ?? summary?.arrivedCount ?? 0}
              </div>
            </div>
            <div className="p-2 rounded-xl bg-blue-500/15 border border-blue-500/30">
              <div className="text-[10px] text-blue-200">Күтүлүүдө</div>
              <div className="text-base font-extrabold text-blue-300">
                {stats?.notRegistered ?? summary?.pendingCount ?? 0}
              </div>
            </div>
            <div className="p-2 rounded-xl bg-indigo-500/15 border border-indigo-500/30">
              <div className="text-[10px] text-indigo-200">Чыкты</div>
              <div className="text-base font-extrabold text-indigo-300">
                {stats?.checkedOut ?? summary?.checkedOutCount ?? 0}
              </div>
            </div>
          </div>

          {data?.qr?.scanUrl && (
            <div className="w-full flex items-center justify-between gap-2 pt-1 text-[11px]">
              <a
                href={data.qr.scanUrl}
                target="_blank"
                rel="noreferrer"
                className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold flex items-center justify-center gap-1.5"
              >
                <span>Мобилдик /attend барагын ачуу</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href={`${data.edusphereUrl}/display/${monitorNumber}?highlight=1`}
                target="_blank"
                rel="noreferrer"
                className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold"
                title="Smart TV Экранды ачуу"
              >
                TV #{monitorNumber}
              </a>
            </div>
          )}
        </div>

        {/* Col 2 (4 cols): Instant 1-Click Teacher QR Check-IN & Check-OUT Simulator */}
        <div className="xl:col-span-4 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#6366F1]" />
              <span>QR Код аркылуу түз каттоо (Check-IN / OUT)</span>
            </span>
          </div>

          <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
            Мугалимди тандап, учурдагы активдүү 60 секунддук QR токен аркылуу дароо <strong>Кирүү (Check-IN)</strong> же{' '}
            <strong>Чыгуу (Check-OUT)</strong> аткарыңыз. Натыйжа ошол замат Smart TV экрандагы «Катталды» эсептегичин жаңыртат.
          </p>

          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300">Мугалимди тандаңыз:</label>
            <select
              value={selectedTeacherId}
              onChange={e => setSelectedTeacherId(Number(e.target.value))}
              className="w-full mt-1 px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-bold"
            >
              {(data?.teachers || []).map(t => (
                <option key={t.teacher_id} value={t.teacher_id}>
                  {t.full_name} {t.username ? `(${t.username})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={submitting || !data?.rawQrToken}
              onClick={() => handleInstantQrScan('check_in')}
              className="py-3 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Кирүү (Check-IN)</span>
            </button>

            <button
              type="button"
              disabled={submitting || !data?.rawQrToken}
              onClick={() => handleInstantQrScan('check_out')}
              className="py-3 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Чыгуу (Check-OUT)</span>
            </button>
          </div>

          <div className="p-3 rounded-xl bg-indigo-50/80 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-1 text-[11px]">
            <div className="font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center justify-between">
              <span>Документ QR текшерүүсү менен байланыш:</span>
              <button
                type="button"
                onClick={() => navigate('public-qr-verify')}
                className="text-[#6366F1] dark:text-indigo-300 underline font-bold cursor-pointer"
              >
                Документ QR →
              </button>
            </div>
            <div className="text-indigo-800/90 dark:text-indigo-200/80">
              Тастыкталган документтер: <strong>{documents.filter(d => d.status === 'APPROVED').length}</strong> • Ар бир мугалимдин давоматы жана документ тапшыруусу бирдиктүү ID менен байланган.
            </div>
          </div>
        </div>

        {/* Col 3 (4 cols): Live Connected Attendance & Document Status Feed */}
        <div className="xl:col-span-4 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
              <Users className="w-4 h-4 text-emerald-500" />
              <span>Бүгүнкү QR Давомат & Документтер</span>
            </span>
            <span className="font-mono text-[11px] text-slate-400">{stats?.date || 'Бүгүн'}</span>
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-700/70 pr-1">
            {rows.slice(0, 10).map(r => {
              const badge = STATUS_BADGE_MAP[r.computed_status] || STATUS_BADGE_MAP.pending;
              const teacherDoc = documents.find(d =>
                d.authorName.toLowerCase().includes(r.full_name.split(' ')[0].toLowerCase())
              );
              return (
                <div key={r.teacher_id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">{r.full_name}</div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                      <span className="font-mono">
                        {r.check_in_time ? `Кирди: ${r.check_in_time}` : `График: ${r.scheduled_start || '08:00'}`}
                        {r.check_out_time ? ` • Чыкты: ${r.check_out_time}` : ''}
                      </span>
                      {teacherDoc && (
                        <button
                          type="button"
                          onClick={() => navigate('document-details', teacherDoc.id)}
                          className="inline-flex items-center gap-0.5 text-[#6366F1] dark:text-indigo-400 font-bold hover:underline cursor-pointer"
                        >
                          <FileCheck2 className="w-3 h-3" />
                          <span>{teacherDoc.docNumber}</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold shrink-0 ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
