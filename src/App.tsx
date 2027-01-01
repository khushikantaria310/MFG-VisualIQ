import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

import { AppShell } from '@/app/AppShell';
import { NAVIGATION_ITEMS } from '@/app/navigation';
import { ModulePlaceholderPage } from '@/pages/ModulePlaceholderPage';
import { NotFoundPage } from '@/pages/NotFoundPage';

const OverviewPage = lazy(() => import('@/pages/OverviewPage'));
const AssetsPage = lazy(() => import('@/pages/AssetsPage'));
const AssetDetailPage = lazy(() => import('@/pages/AssetDetailPage'));
const StudioPage = lazy(() => import('@/pages/StudioPage'));
const KnowledgePage = lazy(() => import('@/pages/KnowledgePage'));
const CopilotPage = lazy(() => import('@/pages/CopilotPage'));
const MaintenancePage = lazy(() => import('@/pages/MaintenancePage'));
const IntegrationsPage = lazy(() => import('@/pages/IntegrationsPage'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<Suspense fallback="Loading overview…"><OverviewPage /></Suspense>} />
        <Route path="/assets" element={<Suspense fallback="Loading assets…"><AssetsPage /></Suspense>} />
        <Route path="/assets/:id" element={<Suspense fallback="Loading asset…"><AssetDetailPage /></Suspense>} />
        <Route path="/studio" element={<Suspense fallback="Loading studio…"><StudioPage /></Suspense>} />
        <Route path="/knowledge" element={<Suspense fallback="Loading knowledge…"><KnowledgePage /></Suspense>} />
        <Route path="/copilot" element={<Suspense fallback="Loading copilot…"><CopilotPage /></Suspense>} />
        <Route path="/maintenance" element={<Suspense fallback="Loading maintenance…"><MaintenancePage /></Suspense>} />
        <Route path="/integrations" element={<Suspense fallback="Loading integrations…"><IntegrationsPage /></Suspense>} />
        <Route path="/settings" element={<Suspense fallback="Loading settings…"><SettingsPage /></Suspense>} />
        {NAVIGATION_ITEMS.filter(
          (item) => !['assets', 'overview', 'studio', 'knowledge', 'copilot', 'maintenance', 'integrations', 'settings'].includes(item.id),
        ).map((item) => (
          <Route
            key={item.id}
            path={item.path}
            element={<ModulePlaceholderPage module={item} />}
          />
        ))}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
