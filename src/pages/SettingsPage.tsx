import { RefreshCw, ShieldAlert } from 'lucide-react';

import { useAbout } from '@/api/integrations';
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

function configuredLabel(configured: boolean) {
  return configured ? 'Configured' : 'Not configured';
}

export default function SettingsPage() {
  const about = useAbout();
  const data = about.data;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Workspace information"
        title="Settings/About"
        description="Review proof-of-concept mode, provider state, data location, version, stack, limitations, and safety boundaries."
        actions={
          data ? (
            <>
              <Badge variant="demo">POC mode</Badge>
              <Button size="sm" variant="secondary" onClick={about.retry}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Refresh
              </Button>
            </>
          ) : null
        }
      />

      {!data ? (
        <RequestState error={about.error} retry={about.retry} />
      ) : (
        <>
          <div
            role="note"
            aria-label="POC mode notice"
            className="flex items-start gap-3 rounded-xl border border-warning/25 bg-warning/5 px-4 py-3 text-sm text-warning"
          >
            <span
              className="mt-1.5 inline-flex size-1.5 shrink-0 rounded-full bg-warning"
              aria-hidden="true"
            />
            <p>
              POC mode — this workspace is a proof of concept. Demo telemetry,
              simulated workflows, and mock integrations are labelled honestly;
              do not use it as a certified production system.
            </p>
          </div>

          <section aria-label="No machine control">
            <Card className="border-danger/30">
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <ShieldAlert className="size-4 text-danger" aria-hidden="true" />
                      No machine control
                    </CardTitle>
                    <CardDescription>
                      Safety boundary for this proof-of-concept deployment.
                    </CardDescription>
                  </div>
                  <Badge variant={data.no_machine_control.supported ? 'success' : 'demo'}>
                    {data.no_machine_control.supported ? 'Supported' : 'Not supported'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-ink">{data.no_machine_control.message}</p>
              </CardContent>
            </Card>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section aria-label="Application and version">
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>Application &amp; version</CardTitle>
                  <CardDescription>Build and environment details.</CardDescription>
                </CardHeader>
                <CardContent>
                  <dl className="space-y-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <dt className="text-ink-muted">Application</dt>
                      <dd className="font-medium text-ink">{data.app_name}</dd>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <dt className="text-ink-muted">Version</dt>
                      <dd className="font-mono text-ink">{data.version}</dd>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <dt className="text-ink-muted">POC mode</dt>
                      <dd className="text-ink">{data.poc_mode ? 'Enabled' : 'Disabled'}</dd>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <dt className="text-ink-muted">Environment</dt>
                      <dd className="text-right text-ink">{data.environment}</dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>
            </section>

            <section aria-label="Provider state">
              <Card className="h-full">
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <CardTitle>Provider state</CardTitle>
                      <CardDescription>Configured AI and search providers.</CardDescription>
                    </div>
                    <Badge variant={data.provider_state.mode === 'local_demo_ai' ? 'demo' : 'success'}>
                      {data.provider_state.label}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-sm text-ink-muted">{data.provider_state.detail}</p>
                  <dl className="space-y-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <dt className="text-ink-muted">Azure OpenAI</dt>
                      <dd className="text-ink">
                        {configuredLabel(data.provider_state.azure_openai_configured)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <dt className="text-ink-muted">Azure AI Search</dt>
                      <dd className="text-ink">
                        {configuredLabel(data.provider_state.azure_ai_search_configured)}
                      </dd>
                    </div>
                  </dl>
                  <p className="text-xs text-ink-subtle">
                    Provider state reflects environment configuration only; live
                    connectivity is not assumed or claimed.
                  </p>
                </CardContent>
              </Card>
            </section>

            <section aria-label="Data location">
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>Data location</CardTitle>
                  <CardDescription>Where this POC keeps workspace and file data.</CardDescription>
                </CardHeader>
                <CardContent>
                  <dl className="space-y-3 text-sm">
                    <div>
                      <dt className="text-xs text-ink-subtle">Database</dt>
                      <dd className="mt-0.5 font-mono text-ink">{data.data_location.database}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-subtle">Vector mode</dt>
                      <dd className="mt-0.5 font-mono text-ink">{data.data_location.vector_mode}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-subtle">File storage</dt>
                      <dd className="mt-0.5 text-ink">{data.data_location.storage}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-subtle">Uploads</dt>
                      <dd className="mt-0.5 text-ink">{data.data_location.uploads}</dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>
            </section>

            <section aria-label="Technology stack">
              <Card className="h-full">
                <CardHeader>
                  <CardTitle>Technology stack</CardTitle>
                  <CardDescription>Core components used in this workspace.</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-3">
                    {data.stack.map((item) => (
                      <li key={item.name}>
                        <p className="text-sm font-medium text-ink">{item.name}</p>
                        <p className="text-xs text-ink-muted">{item.role}</p>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </section>

            <section aria-label="POC limitations" className="lg:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle>POC limitations</CardTitle>
                  <CardDescription>Known boundaries for this demonstration workspace.</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="list-disc space-y-2 pl-5 text-sm text-ink-muted marker:text-accent">
                    {data.limitations.map((limitation) => (
                      <li key={limitation}>{limitation}</li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
