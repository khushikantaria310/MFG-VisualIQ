import { request, useResource } from '@/api/assets';

export type IntegrationStatus = 'mock_connected' | 'configured' | 'not_configured' | string;

export interface IntegrationItem {
  id: string;
  name: string;
  category: 'erp' | 'cmms' | 'ai' | 'search' | 'storage' | string;
  status: IntegrationStatus;
  mode: string;
  mock: boolean;
  configured: boolean;
  available: boolean;
  summary: string;
  detail: string;
  check_label: string;
}

export interface IntegrationsResponse {
  items: IntegrationItem[];
  generated_at: string;
}

export interface IntegrationCheck {
  id: string;
  name: string;
  status: IntegrationStatus;
  ok: boolean;
  simulated: boolean;
  check_mode: 'mock' | 'configuration' | 'local' | string;
  message: string;
  checked_at: string;
}

export interface ProviderState {
  mode: 'local_demo_ai' | 'azure_configured' | string;
  label: string;
  detail: string;
  azure_openai_configured: boolean;
  azure_ai_search_configured: boolean;
}

export interface DataLocation {
  database: string;
  vector_mode: string;
  storage: string;
  uploads: string;
}

export interface StackItem {
  name: string;
  role: string;
}

export interface NoMachineControl {
  supported: boolean;
  message: string;
}

export interface AboutInfo {
  app_name: string;
  version: string;
  poc_mode: boolean;
  environment: string;
  provider_state: ProviderState;
  data_location: DataLocation;
  stack: StackItem[];
  limitations: string[];
  no_machine_control: NoMachineControl;
}

export function useIntegrations() {
  return useResource<IntegrationsResponse>('integrations');
}

export function runIntegrationTest(integrationId: string) {
  return request<IntegrationCheck>(
    `integrations/${encodeURIComponent(integrationId)}/test`,
    { method: 'POST' },
  );
}

export function useAbout() {
  return useResource<AboutInfo>('settings/about');
}

export function integrationStatusLabel(status: IntegrationStatus) {
  if (status === 'mock_connected') return 'Mock connected';
  if (status === 'configured') return 'Configured';
  if (status === 'not_configured') return 'Not configured';
  return status;
}

export function integrationStatusVariant(status: IntegrationStatus) {
  if (status === 'mock_connected') return 'demo' as const;
  if (status === 'configured') return 'success' as const;
  return 'outline' as const;
}

export function integrationModeLabel(mode: string) {
  if (mode === 'mock') return 'Mock adapter';
  if (mode === 'local') return 'Local storage';
  if (mode === 'azure') return 'Azure configuration';
  if (mode === 'local_demo_ai') return 'Local demo AI mode';
  if (mode === 'local_search') return 'Local retrieval';
  return mode;
}
