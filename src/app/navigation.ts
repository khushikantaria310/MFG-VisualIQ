import {
  Bot,
  Boxes,
  ImagePlus,
  LayoutDashboard,
  SlidersHorizontal,
  Library,
  Plug,
  Settings,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export type ModuleId =
  | 'administration'
  | 'overview'
  | 'assets'
  | 'studio'
  | 'knowledge'
  | 'copilot'
  | 'maintenance'
  | 'integrations'
  | 'settings';

export interface NavigationItem {
  id: ModuleId;
  label: string;
  path: string;
  icon: LucideIcon;
  summary: string;
  placeholder: string;
}

export const NAVIGATION_ITEMS: readonly NavigationItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    path: '/',
    icon: LayoutDashboard,
    summary:
      'Operational overview of demo assets, maintenance activity, and workspace status.',
    placeholder:
      'Seeded metrics, activity feeds, status breakdowns, and quick actions will appear here once the Overview module is implemented.',
  },
  {
    id: 'assets',
    label: 'Asset Explorer',
    path: '/assets',
    icon: Boxes,
    summary:
      'Explore demo plant equipment, component hierarchy, and illustrative asset metadata.',
    placeholder:
      'Asset search, filters, component detail, and the interactive pump viewer will appear here once the Asset Explorer module is implemented.',
  },
  {
    id: 'studio',
    label: 'Asset Studio',
    path: '/studio',
    icon: ImagePlus,
    summary:
      'Intake reference images for simulated asset-creation task packages.',
    placeholder:
      'Validated image intake, simulated job status, and copyable task packages will appear here once the Asset Studio module is implemented.',
  },
  {
    id: 'knowledge',
    label: 'Knowledge Hub',
    path: '/knowledge',
    icon: Library,
    summary:
      'Manage local maintenance documents and inspect ingestion and approval status.',
    placeholder:
      'Document upload, indexing status, and local search results will appear here once the Knowledge Hub module is implemented.',
  },
  {
    id: 'copilot',
    label: 'Manufacturing Copilot',
    path: '/copilot',
    icon: Bot,
    summary:
      'Ask equipment questions and inspect grounded answers with visible citations.',
    placeholder:
      'Grounded Copilot answers, citations, and component context will appear here once the Copilot module is implemented.',
  },
  {
    id: 'maintenance',
    label: 'Maintenance Center',
    path: '/maintenance',
    icon: Wrench,
    summary:
      'Prepare and review maintenance work orders and their approval history.',
    placeholder:
      'Work-order drafts, approval actions, and maintenance history will appear here once the Maintenance Center module is implemented.',
  },
  {
    id: 'integrations',
    label: 'Integrations',
    path: '/integrations',
    icon: Plug,
    summary:
      'Inspect configured and mock integration status without implying live connections.',
    placeholder:
      'Integration status cards and honest mock or real connection checks will appear here once the Integrations module is implemented.',
  },
  {
    id: 'settings',
    label: 'Settings/About',
    path: '/settings',
    icon: Settings,
    summary:
      'Review POC mode, provider state, data location, version, and limitations.',
    placeholder:
      'Environment details, provider state, limitations, and the no-machine-control notice will appear here once the Settings/About module is implemented.',
  },
];

const administration: NavigationItem = {
  id: 'administration', label: 'Administration', path: '/administration', icon: SlidersHorizontal,
  summary: 'Manage facilities, equipment, monitoring rules and inspection alerts.',
  placeholder: '',
};

export function navigationFor(manager: boolean) {
  return manager ? [...NAVIGATION_ITEMS.slice(0, 2), administration, ...NAVIGATION_ITEMS.slice(2)] : NAVIGATION_ITEMS;
}

export function getNavigationItem(pathname: string) {
  if (pathname === administration.path || pathname.startsWith(administration.path + '/')) return administration;
  if (/^\/assets\/[^/]+\/?$/.test(pathname)) return NAVIGATION_ITEMS.find((item) => item.id === 'assets');
  return NAVIGATION_ITEMS.find((item) => item.path === pathname);
}
