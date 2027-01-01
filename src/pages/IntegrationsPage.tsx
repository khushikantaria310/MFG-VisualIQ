import { useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';

import { ApiError } from '@/api/assets';
import {
  integrationModeLabel,
  integrationStatusLabel,
  integrationStatusVariant,
  runIntegrationTest,
  useIntegrations,
  type IntegrationCheck,
  type IntegrationItem,
} from '@/api/integrations';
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

function formatTimestamp(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function checkResultLabel(result: IntegrationCheck) {
  if (result.simulated) return 'Simulated mock check';
  if (result.check_mode === 'local') return 'Local storage probe';
  return 'Configuration check';
}

export default function IntegrationsPage() {
  const integrations = useIntegrations();
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, IntegrationCheck>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function handleCheck(item: IntegrationItem) {
    setCheckingId(item.id);
    setErrors((current) => ({ ...current, [item.id]: '' }));
    try {
      const result = await runIntegrationTest(item.id);
      setResults((current) => ({ ...current, [item.id]: result }));
    } catch (error) {
      const message =
        error instanceof ApiError ? error.message : 'Backend offline or unreachable.';
      setErrors((current) => ({ ...current, [item.id]: message }));
    } finally {
      setCheckingId(null);
    }
  }

  const items = integrations.data?.items ?? [];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Platform connections"
        title="Integrations"
        description="Inspect local mock adapters, optional provider configuration, and storage checks without claiming live external connections."
        actions={
          integrations.data ? (
            <>
              <Badge variant="demo">POC integration status</Badge>
              <Button size="sm" variant="secondary" onClick={integrations.retry}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Refresh
              </Button>
            </>
          ) : null
        }
      />

      <div
        role="note"
        aria-label="Integration honesty notice"
        className="flex items-start gap-3 rounded-xl border border-warning/25 bg-warning/5 px-4 py-3 text-sm text-warning"
      >
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          Mock connected means a local adapter only. Not configured means optional
          provider credentials are absent. Checks report configuration or local
          storage behavior and never invent a live connection.
        </p>
      </div>

      {!integrations.data ? (
        <RequestState error={integrations.error} retry={integrations.retry} />
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p role="status" className="text-sm text-ink-muted">
              No integrations reported.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => {
            const result = results[item.id];
            const error = errors[item.id];
            const currentStatus = result?.status ?? item.status;
            const checking = checkingId === item.id;
            return (
              <section key={item.id} aria-label={item.name}>
                <Card className="flex h-full flex-col">
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <CardTitle>{item.name}</CardTitle>
                        <CardDescription>{item.summary}</CardDescription>
                      </div>
                      <Badge variant={integrationStatusVariant(currentStatus)}>
                        {integrationStatusLabel(currentStatus)}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={item.mock ? 'demo' : 'info'}>
                        {integrationModeLabel(item.mode)}
                      </Badge>
                      {item.mock ? <Badge variant="outline">No external writes</Badge> : null}
                    </div>
                    <p className="text-sm text-ink-muted">{item.detail}</p>

                    <div className="mt-auto space-y-3">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={checking}
                        aria-label={`${item.check_label} for ${item.name}`}
                        onClick={() => handleCheck(item)}
                      >
                        {checking ? 'Running check…' : item.check_label}
                      </Button>

                      {error ? (
                        <p role="alert" className="text-xs text-danger">
                          {error}
                        </p>
                      ) : null}

                      {result ? (
                        <div
                          role={result.ok ? 'status' : 'alert'}
                          className={`space-y-1.5 rounded-lg border px-3 py-2.5 text-xs ${
                            result.ok
                              ? 'border-success/25 bg-success/5 text-ink-muted'
                              : 'border-warning/25 bg-warning/5 text-warning'
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={result.ok ? 'success' : 'outline'}>
                              {result.ok ? 'Check passed' : 'Needs configuration'}
                            </Badge>
                            <Badge variant={result.simulated ? 'demo' : 'info'}>
                              {checkResultLabel(result)}
                            </Badge>
                            {result.simulated ? (
                              <span className="text-[11px] text-warning">Simulated</span>
                            ) : null}
                          </div>
                          <p>{result.message}</p>
                          <p className="text-[11px] text-ink-subtle">
                            Checked <time dateTime={result.checked_at}>{formatTimestamp(result.checked_at)}</time>
                          </p>
                        </div>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
