'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Inbox, Search, TrendingDown, TrendingUp, cn } from '@sparktrack/ui';

/* ---------- Page header ---------- */

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-500">{eyebrow}</p>}
        <h1 className="mt-1 text-[22px] font-bold tracking-tight text-[var(--console-text)]">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-[13px] text-[var(--console-muted)]">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 [&_button]:h-9 [&_button]:rounded-lg [&_button]:px-3 [&_button]:text-[12px]">{actions}</div>}
    </div>
  );
}

/* ---------- Panel (card) ---------- */

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('rounded-xl border border-[var(--console-border)] bg-[var(--console-surface)]', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--console-border)] px-4 py-3">
          <div>
            {title && <h2 className="text-[13px] font-semibold text-[var(--console-text)]">{title}</h2>}
            {description && <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">{description}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={cn('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

/* ---------- KPI tile ---------- */

type Tone = 'blue' | 'cyan' | 'green' | 'amber' | 'red' | 'violet';
const TONE: Record<Tone, string> = {
  blue: 'from-blue-500/20 text-blue-500',
  cyan: 'from-cyan-400/20 text-cyan-500',
  green: 'from-emerald-500/20 text-emerald-500',
  amber: 'from-amber-500/20 text-amber-500',
  red: 'from-red-500/20 text-red-500',
  violet: 'from-violet-500/20 text-violet-500',
};

export function KpiTile({
  label,
  value,
  sub,
  delta,
  tone = 'blue',
  icon,
  spark,
  onClick,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  delta?: number | null;
  tone?: Tone;
  icon?: ReactNode;
  /** Optional small series for a sparkline. */
  spark?: number[];
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'group relative overflow-hidden rounded-xl border border-[var(--console-border)] bg-[var(--console-surface)] p-4 text-left',
        onClick && 'transition hover:border-blue-500/50',
      )}
    >
      <div className={cn('pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br to-transparent blur-xl', TONE[tone])} />
      <div className="relative flex items-start justify-between gap-2">
        <p className="text-[12px] font-medium text-[var(--console-muted)]">{label}</p>
        {icon && <span className={cn('opacity-90', TONE[tone].split(' ')[1])}>{icon}</span>}
      </div>
      <div className="relative mt-2 flex items-end justify-between gap-3">
        <p className="text-[28px] font-bold leading-none tracking-tight tabular-nums text-[var(--console-text)]">{value}</p>
        {spark && spark.length > 1 && <Sparkline values={spark} className={TONE[tone].split(' ')[1]} />}
      </div>
      <div className="relative mt-2 flex items-center gap-2 text-[11px]">
        {typeof delta === 'number' && (
          <span className={cn('inline-flex items-center gap-0.5 font-semibold', delta >= 0 ? 'text-emerald-500' : 'text-red-500')}>
            {delta >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {Math.abs(delta)}%
          </span>
        )}
        {sub && <span className="text-[var(--console-muted)]">{sub}</span>}
      </div>
    </Tag>
  );
}

export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const w = 72;
  const h = 26;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - ((v - min) / span) * (h - 4) - 2}`).join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={className} aria-hidden="true">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/* ---------- Status chip ---------- */

export type StatusTone = 'ok' | 'warn' | 'crit' | 'info' | 'neutral';
const STATUS: Record<StatusTone, string> = {
  ok: 'bg-emerald-500/12 text-emerald-600 ring-emerald-500/25 [--dot:#10b981]',
  warn: 'bg-amber-500/12 text-amber-600 ring-amber-500/25 [--dot:#f59e0b]',
  crit: 'bg-red-500/12 text-red-600 ring-red-500/25 [--dot:#ef4444]',
  info: 'bg-blue-500/12 text-blue-600 ring-blue-500/25 [--dot:#3b82f6]',
  neutral: 'bg-slate-500/12 text-[var(--console-muted)] ring-slate-500/25 [--dot:#8b9ab3]',
};

export function StatusChip({ tone = 'neutral', children }: { tone?: StatusTone; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset', STATUS[tone])}>
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--dot)]" aria-hidden="true" />
      {children}
    </span>
  );
}

/* ---------- Empty state ---------- */

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--console-border)] px-6 py-10 text-center">
      <Inbox className="h-8 w-8 text-[var(--console-muted)]" />
      <p className="mt-3 text-[13px] font-semibold text-[var(--console-text)]">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[12px] text-[var(--console-muted)]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ---------- Data table ---------- */

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Value used for sorting and search. */
  value?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right';
  width?: string;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  searchPlaceholder = 'Filter…',
  pageSize = 10,
  empty,
  toolbar,
  onRowClick,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  searchPlaceholder?: string;
  pageSize?: number;
  empty?: ReactNode;
  toolbar?: ReactNode;
  onRowClick?: (row: T) => void;
}) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = rows;
    if (needle) {
      out = rows.filter((r) =>
        columns.some((c) => String(c.value?.(r) ?? '').toLowerCase().includes(needle)),
      );
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col?.value) {
        out = [...out].sort((a, b) => {
          const av = col.value!(a) ?? '';
          const bv = col.value!(b) ?? '';
          const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
          return sort.dir === 'asc' ? cmp : -cmp;
        });
      }
    }
    return out;
  }, [rows, columns, q, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * pageSize, current * pageSize + pageSize);

  function toggleSort(key: string) {
    setSort((s) => (s?.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null));
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--console-border)] bg-[var(--console-surface)]">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--console-border)] px-3 py-2.5">
        <label className="flex h-8 min-w-[200px] flex-1 items-center gap-2 rounded-md border border-[var(--console-border)] bg-[var(--console-surface-2)] px-2.5 sm:max-w-xs">
          <Search className="h-3.5 w-3.5 text-[var(--console-muted)]" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
            placeholder={searchPlaceholder}
            className="h-full flex-1 bg-transparent text-[12px] outline-none placeholder:text-[var(--console-muted)]"
            aria-label={searchPlaceholder}
          />
        </label>
        <span className="text-[11px] text-[var(--console-muted)]">{filtered.length} of {rows.length}</span>
        <div className="ml-auto flex items-center gap-2">{toolbar}</div>
      </div>
      {rows.length === 0 ? (
        <div className="p-4">{empty ?? <EmptyState title="Nothing here yet" />}</div>
      ) : (
        <div className="console-scroll overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-[var(--console-surface-2)] text-[11px] uppercase tracking-[0.08em] text-[var(--console-muted)]">
                {columns.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    style={{ width: c.width }}
                    className={cn('whitespace-nowrap px-3 py-2 font-semibold', c.align === 'right' ? 'text-right' : 'text-left')}
                    aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {c.value ? (
                      <button type="button" onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 hover:text-[var(--console-text)]">
                        {c.header}
                        {sort?.key === c.key ? (
                          sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-50" />
                        )}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn('border-t border-[var(--console-border)] text-[var(--console-text)]', onRowClick && 'cursor-pointer hover:bg-[var(--console-surface-2)]')}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={cn('px-3 py-2.5 align-middle', c.align === 'right' && 'text-right tabular-nums')}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={columns.length} className="px-3 py-8 text-center text-[12px] text-[var(--console-muted)]">
                    No rows match “{q}”.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between border-t border-[var(--console-border)] px-3 py-2 text-[11px] text-[var(--console-muted)]">
          <span>Page {current + 1} of {pages}</span>
          <div className="flex gap-1">
            <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)} className="rounded-md border border-[var(--console-border)] px-2 py-1 disabled:opacity-40">Previous</button>
            <button type="button" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} className="rounded-md border border-[var(--console-border)] px-2 py-1 disabled:opacity-40">Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
