import { ApiError, request, useResource } from '@/api/assets';

export interface CurrentUser {
  id: number;
  org_id: number;
  plant_id: number | null;
  email: string;
  full_name: string;
  role: 'admin' | 'plant_admin' | 'technician' | 'approver';
}

export interface AssetJobStage {
  key: string;
  label: string;
  status: 'complete' | 'skipped' | string;
  detail: string;
}

export interface AssetJobTaskPackage {
  filename: string;
  media_type: string;
  content: string;
}

export interface AssetJob {
  id: string;
  org_id: number;
  plant_id: number | null;
  created_by: number;
  created_by_name: string;
  name: string;
  notes: string | null;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  status: 'ready' | string;
  simulated: boolean;
  cad_generated: boolean;
  script_execution: boolean;
  created_at: string;
  lifecycle: AssetJobStage[];
  task_package: AssetJobTaskPackage;
}

export interface AssetJobList {
  items: AssetJob[];
}

export function useCurrentUser() {
  return useResource<CurrentUser>('auth/me');
}

export function useAssetJobs() {
  return useResource<AssetJobList>('asset-jobs');
}

export function createAssetJob(form: FormData) {
  return request<AssetJob>('asset-jobs', { method: 'POST', body: form });
}

export function studioErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Sign in to upload or view Asset Studio intake jobs.';
    }
    if (error.status === 403) {
      return error.code === 'forbidden_plant'
        ? 'This plant is outside your assigned scope.'
        : 'Image intake requires an Admin or Plant Admin role.';
    }
    if (error.status === 413) {
      return 'The image is larger than the 10 MB limit.';
    }
    if (error.status === 422) {
      return 'Check the image file and asset details, then try again.';
    }
    return error.message;
  }
  return 'Backend offline or unreachable.';
}
