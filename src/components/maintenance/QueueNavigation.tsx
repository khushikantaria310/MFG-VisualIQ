import { Link } from 'react-router-dom';
import type { UserRole } from '@/api/auth';

export function QueueNavigation({ role, active }: { role: UserRole; active: string }) {
  const links = [['', 'All orders']];
  if (role === 'technician') links.push(['assigned', 'Assigned to me'], ['available', 'Available work'], ['progress', 'In progress']);
  if (role === 'approver') links.push(['pending', 'Pending approval']);
  if (role === 'approver' || role === 'technician') {
    links.push(['qa', 'Submitted for QA'], ['hold', 'On hold'], ['history', role === 'approver' ? 'Completed and dismissed' : 'History']);
  }
  links.push(['alerts', 'Inspection Alerts']);
  return <nav aria-label="Maintenance queues" className="flex flex-wrap gap-2">
    {links.map(([id, label]) => <Link key={id} to={'/maintenance' + (id ? '?queue=' + id : '')}
      aria-current={active === id ? 'page' : undefined}
      className="rounded-lg border border-line bg-panel px-3 py-2 text-sm font-medium text-ink-muted hover:border-accent/40 aria-[current=page]:border-accent/40 aria-[current=page]:bg-accent/10 aria-[current=page]:text-accent">
      {label}
    </Link>)}
  </nav>;
}
