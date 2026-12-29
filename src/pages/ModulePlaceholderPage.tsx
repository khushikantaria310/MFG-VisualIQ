import type { NavigationItem } from '@/app/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export interface ModulePlaceholderPageProps {
  module: NavigationItem;
}

export function ModulePlaceholderPage({
  module,
}: ModulePlaceholderPageProps) {
  const Icon = module.icon;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        eyebrow="VisualIQ workspace"
        title={module.label}
        description={module.summary}
        actions={<Badge variant="outline">Shell only</Badge>}
      />
      <Card>
        <CardHeader>
          <div className="flex items-start gap-4">
            <div
              className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent"
              aria-hidden="true"
            >
              <Icon className="size-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <CardTitle>Module shell ready</CardTitle>
              <CardDescription>{module.placeholder}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm leading-relaxed text-ink-muted">
            P1 establishes the VisualIQ shell, navigation, design tokens, and
            shared UI primitives. This module has no data or workflows wired
            yet.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
