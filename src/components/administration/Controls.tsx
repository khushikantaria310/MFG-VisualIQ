import { useRef, type ReactNode, type ComponentProps } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import type { Page } from '@/api/administration';

export function Panel({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return <section className="min-w-0 space-y-4 rounded-xl border border-line bg-panel p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-base font-semibold">{title}</h2>{actions}
    </div>
    {children}
  </section>;
}

export function Field({ label, ...props }: ComponentProps<typeof Input> & { label: string }) {
  return <label className="grid min-w-0 content-start gap-1.5 text-xs font-medium text-ink-muted">
    {label}<Input {...props} />
  </label>;
}

export function Select({ label, children, ...props }: ComponentProps<'select'> & { label: string }) {
  return <label className="grid min-w-0 content-start gap-1.5 text-xs font-medium text-ink-muted">
    {label}
    <select className="h-10 w-full min-w-0 truncate rounded-lg border border-line bg-canvas-raised px-2 text-sm text-ink disabled:opacity-70"
      {...props}>{children}</select>
  </label>;
}

export function Feedback({ error, notice }: { error: string; notice: string }) {
  if (error) return <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</p>;
  return notice ? <p role="status" className="text-sm text-success">{notice}</p> : null;
}

export function ActionLink({ to, children, primary }: { to: string; children: ReactNode; primary?: boolean }) {
  return <Link to={to} className={buttonVariants({ variant: primary ? 'primary' : 'secondary', size: primary ? 'md' : 'sm' })}>{children}</Link>;
}

export function Confirm({ label, message, disabled, accept }: {
  label: string; message: string; disabled?: boolean; accept: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return <>
    <Button variant="danger" size="sm" disabled={disabled} onClick={() => ref.current?.showModal()}>{label}</Button>
    <dialog ref={ref} aria-label={label} className="m-auto w-[min(26rem,90vw)] space-y-5 rounded-xl border border-line bg-panel p-5 text-ink backdrop:bg-black/70">
      <h3 className="font-semibold">{label}</h3>
      <p className="text-sm text-ink-muted">{message}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => ref.current?.close()}>Cancel</Button>
        <Button variant="danger" disabled={disabled} onClick={() => { ref.current?.close(); accept(); }}>Confirm</Button>
      </div>
    </dialog>
  </>;
}

export function Status({ active }: { active: boolean }) {
  return <Badge variant={active ? 'success' : 'outline'}>{active ? 'Active' : 'Inactive'}</Badge>;
}

export function Pager({ data, change }: { data: Omit<Page<unknown>, 'items'>; change: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(data.total / data.page_size));
  return <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
    <span>{data.total} records · Page {data.page} of {pages}</span>
    <div className="flex gap-2">
      <Button size="sm" variant="secondary" aria-label="Previous page" disabled={data.page <= 1}
        onClick={() => change(data.page - 1)}><ChevronLeft size={16} /></Button>
      <Button size="sm" variant="secondary" aria-label="Next page" disabled={data.page >= pages}
        onClick={() => change(data.page + 1)}><ChevronRight size={16} /></Button>
    </div>
  </div>;
}
