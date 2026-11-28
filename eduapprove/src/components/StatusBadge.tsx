'use client';

import React from 'react';
import {
  CheckCircle2,
  Clock,
  FileEdit,
  Send,
  RotateCcw,
  RefreshCw,
  ShieldAlert,
  XCircle,
  Archive,
  AlertTriangle
} from 'lucide-react';
import { STATUS_LABELS, type DocumentStatus, type Locale } from '@/lib/i18n';

const STATUS_STYLE: Record<
  DocumentStatus,
  { cls: string; icon: React.ComponentType<{ className?: string }> }
> = {
  DRAFT: {
    cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    icon: FileEdit
  },
  SUBMITTED: {
    cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
    icon: Send
  },
  IN_REVIEW: {
    cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
    icon: Clock
  },
  RETURNED: {
    cls: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    icon: RotateCcw
  },
  RESUBMITTED: {
    cls: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30',
    icon: RefreshCw
  },
  PENDING_DIRECTOR: {
    cls: 'bg-violet-50 text-violet-800 border-violet-300 dark:bg-violet-500/20 dark:text-violet-200 dark:border-violet-500/40',
    icon: ShieldAlert
  },
  APPROVED: {
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
    icon: CheckCircle2
  },
  REJECTED: {
    cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    icon: XCircle
  },
  ARCHIVED: {
    cls: 'bg-slate-200/80 text-slate-700 border-slate-300 dark:bg-slate-800/90 dark:text-slate-400 dark:border-slate-700',
    icon: Archive
  }
};

export const StatusBadge: React.FC<{
  status: DocumentStatus;
  isOverdue?: boolean;
  locale: Locale;
}> = ({ status, isOverdue, locale }) => {
  const cfg = STATUS_STYLE[status];
  const Icon = cfg.icon;

  return (
    <div className="inline-flex items-center gap-1.5 flex-wrap">
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${cfg.cls}`}
      >
        <Icon className="w-3.5 h-3.5 shrink-0" />
        <span>{STATUS_LABELS[locale][status]}</span>
      </span>

      {/* Separate computed OVERDUE indicator — never replaces primary status (Section 11) */}
      {isOverdue && status !== 'APPROVED' && status !== 'ARCHIVED' && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          OVERDUE • {STATUS_LABELS[locale].OVERDUE}
        </span>
      )}
    </div>
  );
};
