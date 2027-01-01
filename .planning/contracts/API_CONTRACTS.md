# MFG VisualIQ API Contracts

These are boundaries, not implementation claims. Owners must keep schemas typed and versioned under `/api/v1`.

## Core endpoints

- `GET /api/v1/health`
- `GET /api/v1/dashboard`
- `GET /api/v1/assets`
- `GET /api/v1/assets/{asset_id}`
- `GET /api/v1/assets/{asset_id}/components`
- `POST /api/v1/asset-jobs`
- `GET /api/v1/asset-jobs`
- `GET /api/v1/asset-jobs/{job_id}`
- `GET/POST/DELETE /api/v1/knowledge/documents`
- `GET /api/v1/knowledge/search`
- `POST /api/v1/copilot/chat`
- `GET /api/v1/copilot/runs/{run_id}`
- `GET/POST/PATCH /api/v1/work-orders`
- `POST /api/v1/work-orders/{id}/approve`
- `POST /api/v1/work-orders/{id}/reject`
- `GET /api/v1/integrations`
- `POST /api/v1/integrations/{id}/test`
- `GET /api/v1/settings/about`

## Non-negotiable response rules

- Every business endpoint enforces authenticated role and plant scope.
- Citation IDs must reference retrieved stored chunks; generated citations are invalid.
- Copilot returns an abstention when approved evidence is insufficient.
- Mock/simulated status is explicit in the response.
- Uploads are stored outside the frontend public directory with generated names.
