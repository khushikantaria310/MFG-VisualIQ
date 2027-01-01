import { ArrowUpRight, CheckCircle2, Circle, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';

import {
  useDashboard,
  type AlertCounts,
  type Dashboard,
  type DashboardCounts,
  type DashboardQuickAction,
  type WorkOrderCounts,
} from '@/api/dashboard';
import { RequestState } from '@/components/assets/RequestState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

const KPI_ITEMS: {
  key: keyof DashboardCounts;
  label: string;
  hint: string;
}[] = [
  { key: 'assets', label: 'Active assets', hint: 'Seeded assets in scope' },
  { key: 'open_alerts', label: 'Open alerts', hint: 'Across all alert tiers' },
  {
    key: 'open_work_orders',
    label: 'Open work orders',
    hint: 'Not yet closed or dismissed',
  },
  {
    key: 'pending_approvals',
    label: 'Pending approvals',
    hint: 'Awaiting an approver decision',
  },
  { key: 'documents', label: 'Documents', hint: 'Visible knowledge documents' },
  { key: 'active_rules', label: 'Active rules', hint: 'Enabled telemetry rules' },
];

const SETUP_ITEMS: {
  key: keyof Dashboard['setup'];
  label: string;
  detail: string;
}[] = [
  {
    key: 'has_team',
    label: 'Team ready',
    detail: 'At least two active users',
  },
  {
    key: 'has_asset_types_ready',
    label: 'Asset types ready',
    detail: 'At least one type and document',
  },
  {
    key: 'has_assets',
    label: 'Assets registered',
    detail: 'At least one active asset',
  },
  {
    key: 'has_rules',
    label: 'Rules configured',
    detail: 'At least one telemetry rule',
  },
];

const WORK_ORDER_LABELS: Record<keyof WorkOrderCounts, string> = {
  DRAFT: 'Draft',
  PENDING_APPROVAL: 'Pending approval',
  OPEN: 'Open',
  AUTO_APPROVED: 'Auto-approved',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'On hold',
  SUBMITTED_QA: 'Submitted for QA',
  CLOSED: 'Closed',
  DISMISSED: 'Dismissed',
};

const ALERT_LABELS: Record<keyof AlertCounts, string> = {
  EMERGENCY_4H: 'Emergency (4h)',
  WARNING_24H_AUTO: 'Warning (24h auto)',
  INSPECTION_ALERT: 'Inspection alert',
};

// Routes rendered as full modules today. The API advertises upcoming modules too.
const IMPLEMENTED_ROUTES = new Set(['/assets', '/studio']);

const timestampFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function formatTimestamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return timestampFormatter.format(date);
}

function humanize(value: string) {
  const text = value.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function BreakdownCard({
  title,
  description,
  rows,
}: {
  title: string;
  description: string;
  rows: { label: string; value: number }[];
}) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);

  return (
    <section aria-label={title}>
      <Card className="h-full">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-3">
            {rows.map((row) => {
              const percent = total > 0 ? Math.round((row.value / total) * 100) : 0;
              return (
                <li key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-ink-muted">{row.label}</span>
                    <span className="font-mono text-xs text-ink">{row.value}</span>
                  </div>
                  <div
                    className="h-1.5 overflow-hidden rounded-full bg-panel-strong"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          {total === 0 ? (
            <p className="mt-4 text-xs text-ink-muted">
              No records in this scope yet.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}

function runLabel(run: Record<string, unknown>, index: number) {
  for (const key of ['title', 'summary', 'question']) {
    const value = run[key];
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
  }
  const id = run.id ?? run.run_id;
  return typeof id === 'string' || typeof id === 'number'
    ? `Run ${id}`
    : `Run ${index + 1}`;
}

function QuickActionCard({ action }: { action: DashboardQuickAction }) {
  const pending = !IMPLEMENTED_ROUTES.has(action.route);

  return (
    <Link
      to={action.route}
      className="flex h-full items-center gap-3 rounded-lg border border-line bg-canvas-raised/60 px-4 py-3 text-sm transition-colors hover:border-line-strong hover:bg-panel-strong focus-visible:outline-2 focus-visible:outline-accent"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-ink">{action.label}</p>
        <p className="mt-0.5 truncate font-mono text-[11px] text-ink-subtle">
          {action.route}
        </p>
      </div>
      {pending ? <Badge variant="outline">Module pending</Badge> : null}
      <ArrowUpRight className="size-4 shrink-0 text-accent" aria-hidden="true" />
    </Link>
  );
}

export default function OverviewPage() {
  const { data, error, retry } = useDashboard();

  const scopeLabel = data
    ? data.plant_id === null
      ? 'Organization-wide'
      : `Plant #${data.plant_id}`
    : null;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Operations overview"
        title="Overview"
        description="Seeded demo plant metrics, maintenance status, recent activity, and quick actions for your current scope."
        actions={
          data ? (
            <>
              <Badge variant="info">{scopeLabel}</Badge>
              <Button size="sm" variant="secondary" onClick={retry}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Refresh
              </Button>
            </>
          ) : null
        }
      />

      {!data ? (
        <RequestState error={error} retry={retry} />
      ) : (
        <>
          {data.is_demo ? (
            <div
              role="note"
              aria-label="Dashboard demo notice"
              className="flex items-start gap-3 rounded-xl border border-warning/25 bg-warning/5 px-4 py-3 text-sm text-warning"
            >
              <span
                className="mt-1.5 inline-flex size-1.5 shrink-0 rounded-full bg-warning"
                aria-hidden="true"
              />
              <p>{data.demo_notice}</p>
            </div>
          ) : null}

          <section aria-label="Key metrics">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {KPI_ITEMS.map((item) => (
                <Card key={item.key} data-testid={`kpi-${item.key}`}>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
                      {item.label}
                    </p>
                    <p className="mt-2 text-2xl font-semibold text-ink">
                      {data.counts[item.key]}
                    </p>
                    <p className="mt-1 text-xs text-ink-subtle">{item.hint}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-3">
            <BreakdownCard
              title="Asset status"
              description="Active and inactive assets in scope."
              rows={[
                { label: 'Active', value: data.status_breakdown.assets.active },
                { label: 'Inactive', value: data.status_breakdown.assets.inactive },
              ]}
            />
            <BreakdownCard
              title="Work order status"
              description="Maintenance work orders by lifecycle state."
              rows={(
                Object.keys(WORK_ORDER_LABELS) as (keyof WorkOrderCounts)[]
              ).map((key) => ({
                label: WORK_ORDER_LABELS[key],
                value: data.status_breakdown.work_orders[key],
              }))}
            />
            <BreakdownCard
              title="Open alerts by tier"
              description="Open inspection and telemetry alerts."
              rows={(
                Object.keys(ALERT_LABELS) as (keyof AlertCounts)[]
              ).map((key) => ({
                label: ALERT_LABELS[key],
                value: data.status_breakdown.alerts[key],
              }))}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <section aria-label="Recent activity">
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>Recent activity</CardTitle>
                  <CardDescription>
                    Latest scoped audit entries, newest first.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {data.recent_activity.length === 0 ? (
                    <p className="text-sm text-ink-muted">
                      No recent activity in this scope yet.
                    </p>
                  ) : (
                    <ol className="space-y-3">
                      {data.recent_activity.map((entry) => (
                        <li
                          key={entry.id}
                          className="border-t border-line pt-3 first:border-t-0 first:pt-0"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="text-sm font-medium text-ink wrap-anywhere">
                              {entry.summary ||
                                `${humanize(entry.entity)} — ${humanize(entry.action)}`}
                            </p>
                            <time
                              dateTime={entry.created_at}
                              className="text-xs whitespace-nowrap text-ink-subtle"
                            >
                              {formatTimestamp(entry.created_at)}
                            </time>
                          </div>
                          <p className="mt-1 text-xs text-ink-muted">
                            {entry.user_name || 'System'}
                            {' · '}
                            {entry.plant_id === null
                              ? 'Organization-wide'
                              : `Plant #${entry.plant_id}`}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </CardContent>
              </Card>
            </section>

            <div className="space-y-4">
              <section aria-label="Workspace setup">
                <Card>
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle>Workspace setup</CardTitle>
                      <Badge
                        variant={data.setup.all_done ? 'success' : 'outline'}
                      >
                        {data.setup.all_done ? 'Complete' : 'In progress'}
                      </Badge>
                    </div>
                    <CardDescription>
                      Foundational demo data readiness for this scope.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <ul className="space-y-3">
                      {SETUP_ITEMS.map((item) => {
                        const done = data.setup[item.key];
                        return (
                          <li key={item.key} className="flex items-start gap-3">
                            {done ? (
                              <CheckCircle2
                                className="mt-0.5 size-4 shrink-0 text-success"
                                aria-hidden="true"
                              />
                            ) : (
                              <Circle
                                className="mt-0.5 size-4 shrink-0 text-ink-subtle"
                                aria-hidden="true"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-ink">
                                {item.label}
                              </p>
                              <p className="text-xs text-ink-muted">
                                {item.detail}
                              </p>
                            </div>
                            <Badge variant={done ? 'success' : 'default'}>
                              {done ? 'Ready' : 'Pending'}
                            </Badge>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="border-t border-line pt-3 text-xs text-ink-muted">
                      {data.counts.users} active users · {data.counts.plants}{' '}
                      plants · {data.counts.asset_types} asset types
                    </p>
                  </CardContent>
                </Card>
              </section>

              <section aria-label="Quick actions">
                <Card>
                  <CardHeader>
                    <CardTitle>Quick actions</CardTitle>
                    <CardDescription>
                      Jump to a module in the VisualIQ workspace.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {data.quick_actions.length === 0 ? (
                      <p className="text-sm text-ink-muted">
                        No quick actions available for this scope.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {data.quick_actions.map((action) => (
                          <li key={action.id}>
                            <QuickActionCard action={action} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </section>

              <section aria-label="Recent Copilot and agent runs">
                <Card>
                  <CardHeader>
                    <CardTitle>Recent Copilot and agent runs</CardTitle>
                    <CardDescription>
                      Scoped trace summaries appear here once agent runs are
                      recorded.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {data.recent_runs.length === 0 ? (
                      <p className="text-sm text-ink-muted">
                        No Copilot or agent runs recorded in this scope yet.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {data.recent_runs.map((run, index) => {
                          const status =
                            typeof run.status === 'string' ? run.status : null;
                          return (
                            <li
                              key={index}
                              className="flex items-center justify-between gap-3 text-sm"
                            >
                              <span className="min-w-0 wrap-anywhere">
                                {runLabel(run, index)}
                              </span>
                              {status ? <Badge>{status}</Badge> : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
