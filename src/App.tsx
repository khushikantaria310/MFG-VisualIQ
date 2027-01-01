import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

import { AppShell } from '@/app/AppShell';
import { NAVIGATION_ITEMS } from '@/app/navigation';
import { ModulePlaceholderPage } from '@/pages/ModulePlaceholderPage';
import { NotFoundPage } from '@/pages/NotFoundPage';

const OverviewPage = lazy(() => import('@/pages/OverviewPage'));
const AssetsPage = lazy(() => import('@/pages/AssetsPage'));
const AssetDetailPage = lazy(() => import('@/pages/AssetDetailPage'));

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<Suspense fallback="Loading overview…"><OverviewPage /></Suspense>} />
        <Route path="/assets" element={<Suspense fallback="Loading assets…"><AssetsPage /></Suspense>} />
        <Route path="/assets/:id" element={<Suspense fallback="Loading asset…"><AssetDetailPage /></Suspense>} />
        {NAVIGATION_ITEMS.filter((item) => item.id !== 'assets' && item.id !== 'overview').map((item) => (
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
