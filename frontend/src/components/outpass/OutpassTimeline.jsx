import { Check, Clock, X, AlertTriangle } from 'lucide-react';
import { formatDateTimeIST } from '../../lib/format';

const STATE_STYLES = {
  DONE: {
    dot: 'bg-brand-700 text-white border-brand-700',
    line: 'bg-brand-700',
    title: 'text-slate-900',
    Icon: Check,
  },
  CURRENT: {
    dot: 'bg-white text-brand-700 border-brand-700 ring-4 ring-brand-100',
    line: 'bg-slate-200',
    title: 'text-brand-800',
    Icon: Clock,
  },
  WARNING: {
    dot: 'bg-amber-500 text-white border-amber-500 ring-4 ring-amber-100',
    line: 'bg-slate-200',
    title: 'text-amber-800',
    Icon: AlertTriangle,
  },
  FAILED: {
    dot: 'bg-red-700 text-white border-red-700 ring-4 ring-red-100',
    line: 'bg-slate-200',
    title: 'text-red-800',
    Icon: X,
  },
  UPCOMING: {
    dot: 'bg-slate-100 text-slate-400 border-slate-300',
    line: 'bg-slate-200',
    title: 'text-slate-500',
    Icon: null,
  },
};

export function OutpassTimeline({ steps = [] }) {
  if (!steps.length) return null;

  return (
    <ol className="relative space-y-0" aria-label="Outpass approval and movement timeline">
      {steps.map((step, index) => {
        const style = STATE_STYLES[step.state] || STATE_STYLES.UPCOMING;
        const Icon = style.Icon;
        const isLast = index === steps.length - 1;

        return (
          <li key={step.key} className="relative flex gap-4 pb-6 last:pb-0">
            {!isLast && (
              <span
                aria-hidden="true"
                className={`absolute left-[13px] top-7 bottom-0 w-0.5 ${style.line}`}
              />
            )}
            <div
              className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${style.dot}`}
            >
              {Icon ? <Icon className="h-3.5 w-3.5" strokeWidth={2.5} /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />}
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className={`text-sm font-semibold ${style.title}`}>{step.label}</p>
                {step.timestamp && (
                  <time className="text-xs text-surface-muted tabular-nums">
                    {formatDateTimeIST(step.timestamp)}
                  </time>
                )}
              </div>
              {step.note && <p className="mt-0.5 text-xs text-surface-muted">{step.note}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
