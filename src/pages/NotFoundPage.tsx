import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export function NotFoundPage() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <PageHeader
        eyebrow="404"
        title="Page not found"
        description="The requested route is not part of the VisualIQ workspace."
      />
      <Card>
        <CardHeader>
          <CardTitle>This route is not available</CardTitle>
          <CardDescription>
            Check the address or return to the Overview module to continue
            navigating the demo workspace.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link to="/" className={buttonVariants({ variant: 'secondary' })}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to Overview
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
