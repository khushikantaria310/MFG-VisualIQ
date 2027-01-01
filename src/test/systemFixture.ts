import type { AboutInfo, IntegrationsResponse } from '@/api/integrations';

export function integrationsFixture(
  overrides: Partial<IntegrationsResponse> = {},
): IntegrationsResponse {
  return {
    generated_at: '2027-01-01T10:30:00+00:00',
    items: [
      {
        id: 'erp_bom',
        name: 'ERP / BOM',
        category: 'erp',
        status: 'mock_connected',
        mode: 'mock',
        mock: true,
        configured: false,
        available: true,
        summary: 'Local mock adapter for ERP and BOM context.',
        detail: 'Mock connected — no external ERP/BOM system is contacted and no writes are sent.',
        check_label: 'Test mock adapter',
      },
      {
        id: 'cmms',
        name: 'CMMS',
        category: 'cmms',
        status: 'mock_connected',
        mode: 'mock',
        mock: true,
        configured: false,
        available: true,
        summary: 'Local mock adapter for maintenance-system context.',
        detail: 'Mock connected — no external CMMS is contacted and no maintenance writes are sent.',
        check_label: 'Test mock adapter',
      },
      {
        id: 'azure_openai',
        name: 'Azure OpenAI',
        category: 'ai',
        status: 'not_configured',
        mode: 'local_demo_ai',
        mock: false,
        configured: false,
        available: false,
        summary: 'Optional provider for future Copilot responses.',
        detail:
          'Not configured. Local demo AI mode is active; set AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, AZURE_OPENAI_API_VERSION, and AZURE_OPENAI_DEPLOYMENT to configure.',
        check_label: 'Check configuration',
      },
      {
        id: 'azure_ai_search',
        name: 'Azure AI Search',
        category: 'search',
        status: 'not_configured',
        mode: 'local_search',
        mock: false,
        configured: false,
        available: false,
        summary: 'Optional hosted search backend for future retrieval.',
        detail:
          'Not configured. Local scoped retrieval remains active; set AZURE_AI_SEARCH_ENDPOINT and AZURE_AI_SEARCH_API_KEY to configure.',
        check_label: 'Check configuration',
      },
      {
        id: 'local_storage',
        name: 'Local storage',
        category: 'storage',
        status: 'configured',
        mode: 'local',
        mock: false,
        configured: true,
        available: true,
        summary: 'Server-side local storage for uploads and intake files.',
        detail:
          'Local storage is outside the public frontend directory and uses generated storage names.',
        check_label: 'Test local storage',
      },
    ],
    ...overrides,
  };
}

export function aboutFixture(overrides: Partial<AboutInfo> = {}): AboutInfo {
  return {
    app_name: 'MFG VisualIQ',
    version: '1.0.0',
    poc_mode: true,
    environment: 'Local proof-of-concept',
    provider_state: {
      mode: 'local_demo_ai',
      label: 'Local demo AI mode',
      detail:
        'Azure OpenAI is not configured; deterministic local demo AI mode is used when available.',
      azure_openai_configured: false,
      azure_ai_search_configured: false,
    },
    data_location: {
      database: 'sqlite',
      vector_mode: 'sqlite_numpy',
      storage: 'Local backend storage directory (outside the public frontend bundle).',
      uploads: 'Server-generated filenames; uploaded files are not served publicly.',
    },
    stack: [
      { name: 'FastAPI', role: 'Backend API and OpenAPI documentation' },
      { name: 'SQLAlchemy + Alembic', role: 'Persistence and schema migrations' },
      { name: 'React + Vite + TypeScript', role: 'VisualIQ workspace frontend' },
      { name: 'Three.js / React Three Fiber', role: 'Illustrative 3D asset viewer' },
    ],
    limitations: [
      'Proof of concept only; not hardened or certified for production operations.',
      'Demo telemetry and simulated workflow timing are not live plant telemetry.',
      'Asset Studio intake is simulated and does not generate engineering CAD.',
      'ERP/BOM and CMMS integrations are mock adapters; no real external writes occur.',
    ],
    no_machine_control: {
      supported: false,
      message:
        'No machine control: this POC does not connect to live plant controls, PLCs, or equipment and cannot start, stop, or command machines.',
    },
    ...overrides,
  };
}
