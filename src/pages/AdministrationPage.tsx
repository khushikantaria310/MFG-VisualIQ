import { Building2, Boxes, Cog, ListFilter, Bell } from 'lucide-react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { canManage, useCurrentUser } from '@/api/auth';
import { RequestState } from '@/components/assets/RequestState';
import { PlantManager } from '@/components/administration/PlantManager';
import { MachineTypeManager } from '@/components/administration/MachineTypeManager';
import { AssetManager } from '@/components/administration/AssetManager';
import { RuleManager } from '@/components/administration/RuleManager';
import { InspectionAlerts } from '@/components/maintenance/InspectionAlerts';
import { NotFoundPage } from './NotFoundPage';

const sections = [
  ['plants', 'Plants', Building2], ['machine-types', 'Machine Types', Cog], ['assets', 'Assets', Boxes],
  ['rules', 'Rules', ListFilter], ['alerts', 'Inspection Alerts', Bell],
] as const;

export default function AdministrationPage() {
  const location = useLocation();
  const session = useCurrentUser();
  if (!session.data) return <RequestState {...session} />;
  if (!canManage(session.data)) return <p role="alert">Administration requires Admin or assigned Plant Admin access.</p>;
  const admin = session.data.role === 'admin';
  return <div className="mx-auto min-w-0 max-w-7xl space-y-5 wrap-anywhere">
    <nav aria-label="Administration sections" className="flex flex-wrap gap-1 border-b border-line pb-3">
      {sections.map(([path, label, Icon]) => <NavLink key={path} to={'/administration/' + path}
        className="inline-flex items-center gap-2 rounded-lg border border-transparent px-3 py-2 text-sm font-medium text-ink-muted hover:bg-panel aria-[current=page]:border-accent/25 aria-[current=page]:bg-accent/10 aria-[current=page]:text-accent">
        <Icon size={16} />{label}
      </NavLink>)}
    </nav>
    {location.state?.notice && <p role="status" className="text-sm text-success">{location.state.notice}</p>}
    <Routes>
      <Route index element={<Navigate replace to="/administration/plants" />} />
      <Route path="plants/:id?" element={<PlantManager admin={admin} />} />
      <Route path="machine-types/:id?" element={<MachineTypeManager admin={admin} />} />
      <Route path="assets/:id?" element={<AssetManager />} />
      <Route path="rules/:id?" element={<RuleManager />} />
      <Route path="rules/:id/edit" element={<RuleManager />} />
      <Route path="alerts" element={<InspectionAlerts />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  </div>;
}
