export function BrandLogo({ inverted = false, compact = false }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg overflow-hidden p-0.5 shadow-sm ${
          inverted ? 'bg-white' : 'bg-white ring-1 ring-slate-200'
        }`}
      >
        <img
          src="/rgukt-logo.jpg"
          alt="RGUKT Ongole Logo"
          className="h-full w-full object-contain rounded-md"
        />
      </div>
      {!compact && (
        <div className="leading-tight min-w-0">
          <div
            className={`text-[10px] font-bold uppercase tracking-wider truncate ${
              inverted ? 'text-brand-100' : 'text-brand-700'
            }`}
          >
            RGUKT Ongole
          </div>
          <div
            className={`text-base font-extrabold tracking-tight truncate ${
              inverted ? 'text-white' : 'text-slate-900'
            }`}
          >
            CampusPass
          </div>
        </div>
      )}
    </div>
  );
}

const TONE_CLASSES = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  info: 'bg-brand-50 text-brand-800 ring-brand-200',
  warning: 'bg-amber-50 text-amber-800 ring-amber-200',
  success: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  danger: 'bg-red-50 text-red-800 ring-red-200',
};

export function Badge({ tone = 'neutral', children, className = '' }) {
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE_CLASSES[tone] || TONE_CLASSES.neutral} ${className}`}>
      {children}
    </span>
  );
}

export function Alert({ tone = 'error', title, children, className = '' }) {
  const styles = {
    error: 'border-red-300 bg-red-50 text-red-900',
    success: 'border-brand-200 bg-brand-50 text-brand-900',
    info: 'border-brand-200 bg-white text-slate-800',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
  };
  return (
    <div role="alert" className={`rounded-lg border px-4 py-3 text-sm ${styles[tone] || styles.info} ${className}`}>
      {title && <div className="font-semibold mb-0.5">{title}</div>}
      <div>{children}</div>
    </div>
  );
}

export function Spinner({ size = 'md', className = '' }) {
  const dims = { sm: 'h-4 w-4 border-2', md: 'h-6 w-6 border-2', lg: 'h-9 w-9 border-[3px]' };
  return (
    <span aria-label="Loading" className={`inline-block animate-spin rounded-full border-brand-700 border-r-transparent ${dims[size] || dims.md} ${className}`} />
  );
}

export function StatCard({ label, value, icon: Icon, hint, tone = 'default' }) {
  const iconTone = {
    default: 'bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100',
    warning: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200',
    danger: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-200',
    neutral: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200',
  };
  return (
    <div className="card-panel p-4 flex items-center justify-between gap-3 hover:border-brand-200 transition-colors">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-surface-muted truncate">{label}</p>
        <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums leading-none">{value ?? '-'}</p>
        {hint && <p className="mt-1 text-[11px] text-surface-muted truncate">{hint}</p>}
      </div>
      {Icon && (
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconTone[tone] || iconTone.default}`}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
        </div>
      )}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description }) {
  return (
    <div className="flex flex-col items-center justify-center py-9 px-4 text-center">
      {Icon && (
        <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
          <Icon className="h-5 w-5" />
        </div>
      )}
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs text-surface-muted">{description}</p>}
    </div>
  );
}

export function PageLoader({ label = 'Loading CampusPass...' }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-surface-bg">
      <Spinner size="lg" />
      <p className="text-sm font-medium text-surface-muted">{label}</p>
    </div>
  );
}
