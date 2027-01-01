import type { AssetJob, CurrentUser } from '@/api/studio';

export const managerUser: CurrentUser = {
  id: 2,
  org_id: 1,
  plant_id: 1,
  email: 'plantadmin@example.com',
  full_name: 'Plant Admin',
  role: 'plant_admin',
};

export const technicianUser: CurrentUser = {
  id: 3,
  org_id: 1,
  plant_id: 1,
  email: 'technician@example.com',
  full_name: 'Technician',
  role: 'technician',
};

export function assetJobFixture(overrides: Partial<AssetJob> = {}): AssetJob {
  const id = '0123456789abcdef0123456789abcdef';
  return {
    id,
    org_id: 1,
    plant_id: 1,
    created_by: 2,
    created_by_name: 'Plant Admin',
    name: 'Cooling water pump — front view',
    notes: 'Inspect casing and coupling',
    original_filename: 'pump-reference.png',
    content_type: 'image/png',
    size_bytes: 1280,
    sha256: 'a'.repeat(64),
    status: 'ready',
    simulated: true,
    cad_generated: false,
    script_execution: false,
    created_at: '2027-01-01T10:30:00+00:00',
    lifecycle: [
      {
        key: 'received',
        label: 'Upload received',
        status: 'complete',
        detail: 'Reference image saved with a generated storage name.',
      },
      {
        key: 'validated',
        label: 'Image validated',
        status: 'complete',
        detail: 'Verified image/png signature and size.',
      },
      {
        key: 'packaged',
        label: 'Task package generated',
        status: 'complete',
        detail: 'Markdown intake package persisted with this job.',
      },
      {
        key: 'geometry',
        label: '3D geometry generation',
        status: 'skipped',
        detail: 'Simulated intake only: no scripts were executed and no engineering CAD was generated.',
      },
    ],
    task_package: {
      filename: 'asset-intake-task-01234567.md',
      media_type: 'text/markdown',
      content:
        '# Asset Studio intake task package\n\n- Asset name: Cooling water pump — front view\n- Not engineering CAD: no geometry was generated from the reference image.\n- No script execution: this job did not execute uploaded content.\n',
    },
    ...overrides,
  };
}
