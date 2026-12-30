# S4 and S5 · Asset inspection

## Review scope

The branch includes the five unpushed S2 commits. Review the viewer and explorer separately with `git diff 1594a3e...HEAD`. No migration or new API endpoint is required.

- **Pragathi** — `src/App.tsx` lazy-loads the two asset routes. The navigation lookup recognizes asset detail URLs. The shell, navigation entries and global tokens are unchanged. The superseded placeholder assertion now has an asset-specific route test. Vitest excludes only the staged source in addition to its defaults. Vite proxies relative API calls to port 8001 by default. Set `VISUALIQ_API_TARGET` before starting Vite to override it.
- **Dependencies** — npm manifest and lock add Three 0.180.0, Fiber 9.4.0, Drei 10.7.7 and development types 0.180.0. P1 direct versions are unchanged. The detail chunk loads only when visiting an asset.
- **Khushi** — supply the render prop of `CopilotContextSlot` for K6. The context includes assetId, assetName, modelKey, componentId, typePartId and partLabel. The last three are nullable. A component ID is local to its asset type. The slot currently displays integration status only.
- **Authentication** — the development form uses the real login endpoint on 401. Production expects a session from shared authentication. Filter options are derived from authorized asset pages of up to 100 records. A server-side facets endpoint could reduce requests for large inventories.

## S4 scene and data

| Machine | Root components | Children |
|---|---|---|
| NIS-01 | baseFrame, adapterBracket, pumpVolute, electricMotor | pumpVolute → impeller, seal. adapterBracket → shaft, bearings, coupling |
| PUMP-1 | mountingBase, pumpCasing, portPlugs, electricMotor | None |
| MACHINE2034 | tubularFrame, hopperAndTray, leftPumpUnit, rightPumpUnit, sanitaryPiping, controlSwitchBox | None |

The NIS overlay follows the X axis through the measured adapter rims. Its geometry and offsets are illustrative. The unmodified GLBs retain their original material keys. The viewer applies VisualAi finishes without writing to the GLB cache. Explode offsets are absolute model-space displacements. Logical children remain selectable when a shell is hidden.

The database fixture upgrades the existing 14-part catalog to 19 parts. Existing database IDs, labels, linked rules, documents and knowledge chunks survive repeated seeds. The S1 and S3 verification scripts now expect the expanded catalog. They were not used to mutate a populated database.

## PostgreSQL development synchronization

The operator confirmed that the PostgreSQL development database synchronized successfully. A verified backup was created before synchronization. The catalog grew from 14 to 19 components, with 9 on NIS-01. All existing component IDs were preserved.

All four authenticated roles passed verification. Idempotence and protected-record checks passed across 18 tables. The transaction committed successfully, and temporary credentials were removed.

## Reproduce from the repository root

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
node scripts/verify-assets.mjs
Set-Location backend
$env:TEST_USE_POSTGRES = '0'
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -m alembic heads
```

The browser check uses installed Chrome and reads Playwright from the sibling VisualAi installation. Set `PLAYWRIGHT_PATH` to another installed Playwright package directory if needed. It starts its own loopback backend with temporary SQLite storage and random test credentials, then closes its servers. Screenshots default to ignored `dist/inspection`. Pass a separate output directory as the first argument to retain them across builds.

For a separately provisioned **disposable** PostgreSQL 17 cluster with a fresh plantguard_test database, loopback port 5433 and a private libpq passfile already configured, run the following from backend.

```powershell
$env:TEST_USE_POSTGRES = '1'
try {
  .\.venv\Scripts\python.exe -m pytest -q --disposable-postgres=postgresql+psycopg://postgres@127.0.0.1:5433/plantguard_test
} finally {
  Remove-Item Env:TEST_USE_POSTGRES
}
```

## Acceptance evidence

| Check | Result |
|---|---|
| S4 viewer, unchanged GLB hashes, procedural mixer, five NIS internals and hierarchy | PASS |
| Orbit, zoom, fit, reset, explode, visibility, tree and mesh selection, fallback and labels | PASS |
| S5 list, filters, pagination, four tabs, keyboard selection, linked metadata and context | PASS |
| Four-role login and component reads, scoped access, stale responses, empty and error states | PASS |
| Responsive Chrome captures at 1440×900, 1366×768, 1024×768 and 390×844 | PASS |
| SQLite and disposable PostgreSQL regressions, including populated upgrade and K1 | PASS · 91 each |
| Frontend tests (39), typecheck, lint, build, Ruff, pip check, Alembic head 0005 | PASS |

Chrome ran WebGL through SwiftShader. The development canvas records renderer calls after rendering and resets counters for the next frame. The peak includes initialization and environment passes. Values may vary with frame scheduling.

| Model | Assembled | Exploded | Observed peak |
|---|---:|---:|---:|
| NIS | 31 | 29 | 84 |
| CHLF | 6 | 4 | 59 |
| Mixer | 31 | 29 | 51 |

Isolated impeller and bearings measured 3 and 6 calls. The limit is 95. No physical GPU throughput claim is made. The browser fixture contains no documents, so the Documents capture shows empty scopes. Automated tests verify scoped links and linked records. Production sign-in and live Copilot remain outside scope.

The duplicate Three.js warning in Vitest was resolved. The production bundle-size warning remains non-blocking.
