'use client';

import {
  Building2,
  CalendarRange,
  Database,
  KeyRound,
  LifeBuoy,
  Server,
  ShieldCheck,
  UserPlus,
  UsersRound,
} from '@sparktrack/ui';
import { DataTable, EmptyState, KpiTile, Panel, StatusChip, type StatusTone } from '../../../../components/console/primitives';

export interface OverviewCohort {
  id: string;
  title: string;
  programmeType: string;
  organisationName: string | null;
  startDate: string;
  endDate: string;
  maxCapacity: number;
  currentEnrolmentCount: number;
  isActive: boolean;
}

export interface OverviewTicket {
  id: string;
  ticketReference: string;
  priority: string;
  status: string;
  subject: string;
  category: string;
  createdAt: string;
}

export interface OverviewHealth {
  status: string;
  database: string;
  redis: string;
  ledgerBlockCount: number;
  ledgerIntegrityValid: boolean;
  timestamp: string;
}

const fmtDate = (d: string) => {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '—' : t.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

function cohortStatus(c: OverviewCohort): { tone: StatusTone; label: string } {
  const now = Date.now();
  if (!c.isActive) return { tone: 'neutral', label: 'Inactive' };
  if (new Date(c.endDate).getTime() < now) return { tone: 'neutral', label: 'Completed' };
  if (new Date(c.startDate).getTime() > now) return { tone: 'info', label: 'Upcoming' };
  return { tone: 'ok', label: 'Running' };
}

function serviceTone(v: string | undefined): StatusTone {
  const s = (v ?? '').toLowerCase();
  if (!s) return 'neutral';
  if (/(ok|up|healthy|connected|live)/.test(s)) return 'ok';
  if (/(degraded|fallback|unconfigured|disabled)/.test(s)) return 'warn';
  return 'crit';
}

const PRIORITY_TONE: Record<string, StatusTone> = { URGENT: 'crit', HIGH: 'crit', MEDIUM: 'warn', NORMAL: 'info', LOW: 'neutral' };

export function AdminOverview({
  cohorts,
  organisationsCount,
  accountsCount,
  tickets,
  health,
  activeApiKeys,
  onNavigate,
}: {
  cohorts: OverviewCohort[];
  organisationsCount: number;
  accountsCount: number;
  tickets: OverviewTicket[];
  health: OverviewHealth | null;
  activeApiKeys: number;
  onNavigate: (tab: 'cohorts' | 'partners' | 'enrolment' | 'tickets' | 'staging') => void;
}) {
  const openTickets = tickets.filter((t) => t.status !== 'RESOLVED');
  const enrolled = cohorts.reduce((n, c) => n + c.currentEnrolmentCount, 0);
  const capacity = cohorts.reduce((n, c) => n + c.maxCapacity, 0);
  const fill = capacity ? Math.round((enrolled / capacity) * 100) : 0;

  return (
    <section className="space-y-5" aria-label="Operations overview">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Active cohorts" value={cohorts.filter((c) => cohortStatus(c).label === 'Running').length} sub={`${cohorts.length} total`} tone="blue" icon={<CalendarRange className="h-4 w-4" />} onClick={() => onNavigate('cohorts')} />
        <KpiTile label="Learners enrolled" value={enrolled} sub={capacity ? `${fill}% of ${capacity} seats` : 'No seats yet'} tone="cyan" icon={<UsersRound className="h-4 w-4" />} onClick={() => onNavigate('enrolment')} />
        <KpiTile label="Partner organisations" value={organisationsCount} sub={`${accountsCount} staff & mentor accounts`} tone="violet" icon={<Building2 className="h-4 w-4" />} onClick={() => onNavigate('partners')} />
        <KpiTile
          label="Open support tickets"
          value={openTickets.length}
          sub={openTickets.length ? `${openTickets.filter((t) => ['URGENT', 'HIGH'].includes(t.priority)).length} high priority` : 'Queue is clear'}
          tone={openTickets.length ? 'amber' : 'green'}
          icon={<LifeBuoy className="h-4 w-4" />}
          onClick={() => onNavigate('tickets')}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <div className="min-w-0 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-[var(--console-text)]">Programme cohorts</h2>
            <button type="button" onClick={() => onNavigate('cohorts')} className="text-[12px] font-semibold text-blue-500 hover:underline">Manage cohorts →</button>
          </div>
          <DataTable
            rows={cohorts}
            rowKey={(c) => c.id}
            pageSize={6}
            searchPlaceholder="Filter cohorts…"
            empty={<EmptyState title="No cohorts yet" description="Create your first programme cohort to start enrolling learners." action={<button type="button" onClick={() => onNavigate('cohorts')} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-bold text-white">Create cohort</button>} />}
            columns={[
              { key: 'title', header: 'Cohort', value: (c) => c.title, render: (c) => (<div className="min-w-0"><p className="truncate font-semibold">{c.title}</p><p className="truncate text-[11px] text-[var(--console-muted)]">{c.organisationName ?? 'SparkTrack direct'} · {c.programmeType.replace(/_/g, ' ').toLowerCase()}</p></div>) },
              { key: 'status', header: 'Status', value: (c) => cohortStatus(c).label, render: (c) => { const s = cohortStatus(c); return <StatusChip tone={s.tone}>{s.label}</StatusChip>; } },
              { key: 'dates', header: 'Runs', value: (c) => c.startDate, render: (c) => <span className="whitespace-nowrap text-[var(--console-muted)]">{fmtDate(c.startDate)} – {fmtDate(c.endDate)}</span> },
              {
                key: 'fill', header: 'Seats', align: 'right', value: (c) => c.currentEnrolmentCount / Math.max(1, c.maxCapacity),
                render: (c) => {
                  const pct = Math.min(100, Math.round((c.currentEnrolmentCount / Math.max(1, c.maxCapacity)) * 100));
                  return (
                    <div className="ml-auto flex w-[120px] items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--console-surface-2)]"><div className={`h-full rounded-full ${pct >= 90 ? 'bg-amber-500' : 'bg-blue-500'}`} style={{ width: `${pct}%` }} /></div>
                      <span className="w-12 text-right tabular-nums">{c.currentEnrolmentCount}/{c.maxCapacity}</span>
                    </div>
                  );
                },
              },
            ]}
          />
        </div>

        <div className="space-y-5">
          <Panel
            title="Platform health"
            description={health ? `Checked ${new Date(health.timestamp).toLocaleTimeString()}` : 'Waiting for the API…'}
            actions={<button type="button" onClick={() => onNavigate('staging')} className="text-[12px] font-semibold text-blue-500 hover:underline">Details →</button>}
            bodyClassName="p-0"
          >
            <ul className="divide-y divide-[var(--console-border)] text-[12.5px]">
              {[
                { icon: Server, label: 'API', value: health?.status ?? 'unreachable' },
                { icon: Database, label: 'Database', value: health?.database },
                { icon: Server, label: 'Cache / rate limits', value: health?.redis },
                { icon: ShieldCheck, label: 'Evidence ledger', value: health ? (health.ledgerIntegrityValid ? `verified · ${health.ledgerBlockCount} blocks` : 'integrity check failed') : undefined },
                { icon: KeyRound, label: 'Partner API keys', value: `${activeApiKeys} active` },
              ].map((row) => {
                const Icon = row.icon;
                const tone = row.label === 'Partner API keys' ? 'info' : row.label === 'Evidence ledger' ? (health?.ledgerIntegrityValid ? 'ok' : health ? 'crit' : 'neutral') : serviceTone(row.value);
                return (
                  <li key={row.label} className="flex items-center gap-3 px-4 py-2.5">
                    <Icon className="h-4 w-4 text-[var(--console-muted)]" />
                    <span className="flex-1 text-[var(--console-text)]">{row.label}</span>
                    <StatusChip tone={tone}>{row.value ?? 'unknown'}</StatusChip>
                  </li>
                );
              })}
            </ul>
          </Panel>

          <Panel title="Support queue" description="Newest open requests" bodyClassName="p-0" actions={<button type="button" onClick={() => onNavigate('tickets')} className="text-[12px] font-semibold text-blue-500 hover:underline">Open queue →</button>}>
            {openTickets.length === 0 ? (
              <div className="p-4"><EmptyState title="No open tickets" description="Requests from parents, schools and partners will appear here." /></div>
            ) : (
              <ul className="divide-y divide-[var(--console-border)]">
                {openTickets.slice(0, 5).map((t) => (
                  <li key={t.id} className="flex items-start gap-3 px-4 py-2.5">
                    <StatusChip tone={PRIORITY_TONE[t.priority] ?? 'neutral'}>{t.priority.toLowerCase()}</StatusChip>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium text-[var(--console-text)]">{t.subject}</p>
                      <p className="text-[11px] text-[var(--console-muted)]">{t.ticketReference} · {t.category.replace(/_/g, ' ').toLowerCase()} · {fmtDate(t.createdAt)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Quick actions">
            <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-1">
              {[
                { label: 'Launch a cohort', icon: CalendarRange, tab: 'cohorts' as const },
                { label: 'Register a school or partner', icon: Building2, tab: 'partners' as const },
                { label: 'Enrol a learner / assign mentor', icon: UserPlus, tab: 'enrolment' as const },
              ].map((a) => {
                const Icon = a.icon;
                return (
                  <button key={a.label} type="button" onClick={() => onNavigate(a.tab)} className="flex items-center gap-2.5 rounded-lg border border-[var(--console-border)] px-3 py-2 text-left text-[12.5px] font-medium text-[var(--console-text)] transition hover:border-blue-500/50 hover:bg-[var(--console-surface-2)]">
                    <Icon className="h-4 w-4 text-blue-500" /> {a.label}
                  </button>
                );
              })}
            </div>
          </Panel>
        </div>
      </div>
    </section>
  );
}
