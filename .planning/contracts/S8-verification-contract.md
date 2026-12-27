# S8 Verification Contract

**Status:** PROPOSED FOR REVIEW | **Owner:** Shaman | **Reviewers:** Pragathi, Khushi | **Date:** 2026-12-16 | **Version:** 0.1.1

---

## Changelog (v0.1 -> v0.1.1)

- Bumped version to `0.1.1` and date to `2026-12-16`.
- Verified staged frontend configs in `_source/` (`tsconfig.json`, `tsconfig.node.json`, `eslint.config.js`, `vite.config.ts`, `vitest.config.ts`, `index.html`); mapped each `package.json` script to its backing config and removed "absent" notes.
- Added Python version note: target remains `3.12+` (`README.md:15`); staged backend installs and passes on Python `3.14.4` (verified by author).
- Added `PROPOSED` recommendation and open question for a `chore: frontend scaffold` PR before P1/S4/S5 (Owner: Pragathi, Shaman).

---

## 1. Purpose and consumers

Written definition of "done" for all Shaman foundation PRs (`S1`–`S8`) [`PR-PLAN.md` S8; `REQUIREMENTS.md` QUAL-01..03]. Consumers: **Shaman** (author), **Pragathi** (P8 release), **Khushi** (K8 eval/tests).

## 2. Decisions

| Decision | Choice | Needs sign-off from |
|---|---|---|
| S1 baseline reporting | Report exact `14 of 17, 3 deferred` pytest split and `ruff` clean [`S1-foundation-contract.md`] | Khushi, Pragathi |
| Python baseline | Project target stays `3.12+` [`README.md:15`]; staged backend installs & passes on Python `3.14.4` (author-verified) | Pragathi, Khushi |
| Frontend scaffold (`PROPOSED`) | Land one small `chore: frontend scaffold` PR first, then P1 builds shell and S4/S5 build on it | Pragathi, Shaman |
| Verification honesty | Only executed commands with pasted output count as verified [`PR-PLAN.md` Rule 6; `STATE.md`] | Pragathi, Khushi |
| Pre-merge sync | Sync branch with `main` and re-run all checks before merge [`PR-PLAN.md` Rule 4] | Pragathi, Khushi |

## 3. Required checks & Windows PowerShell commands

Backend checks run from `backend/` (Python `.venv`); frontend checks run from repo root / `frontend/` using `_source/package.json` and its staged configs:

| Check | Exact PowerShell command | Backing config / source |
|---|---|---|
| Backend lint | `.\.venv\Scripts\ruff.exe check app tests` | [`_source/backend/ruff.toml`, `_source/README.md:84`] |
| Backend tests (SQLite) | `.\.venv\Scripts\pytest.exe -v` | [`_source/backend/pytest.ini`, `tests/conftest.py`] |
| Empty SQLite migrate | `$env:DATABASE_URL="sqlite:///./verify_empty.db"; .\.venv\Scripts\alembic.exe upgrade head` | [`alembic.ini`, `alembic/env.py`, `.env.example`] |
| PostgreSQL migrate | `$env:DATABASE_URL="postgresql+psycopg://postgres:postgres@localhost:5432/mfg_visualiq"; .\.venv\Scripts\alembic.exe upgrade head` | [`alembic/env.py`, `.env.example`] |
| Seed idempotence (2x) | `.\.venv\Scripts\python.exe -m app.seed --demo; .\.venv\Scripts\python.exe -m app.seed --demo` | [`app/seed.py:513`, `S1`] |
| Health check | `Invoke-RestMethod http://127.0.0.1:8000/api/v1/health` | [`app/main.py:100`, `S1`] |
| Frontend `typecheck` | `npm run typecheck` (`tsc --noEmit`) | [`_source/package.json:10`, `tsconfig.json`, `tsconfig.node.json`] |
| Frontend `lint` | `npm run lint` (`eslint src`) | [`_source/package.json:11`, `eslint.config.js`] |
| Frontend `build` | `npm run build` (`tsc -b && vite build`) | [`_source/package.json:8`, `tsconfig.json`, `vite.config.ts`, `index.html`] |
| Frontend `test` (Vitest) | `npm test` (`vitest run`) | [`_source/package.json:12`, `vitest.config.ts`, `src/test/setup.ts`] |

## 4. Test ownership matrix (S1 baseline: `14 of 17, 3 deferred`)

| Test file (`_source/backend/tests/`) | Owner | Stays in S1 | Moves to Khushi | Notes |
|---|---|---|---|---|
| `test_auth.py` | Shaman | 4 | 0 | Auth, signup, rate limit, forced password change |
| `test_assets_and_rules.py` | Shaman | 1 | 0 | Asset types, parts, docs upload, assets, rules |
| `test_roles_and_quotas.py` | Shaman | 2 | 0 | Admin RBAC and plan quotas |
| `test_phase_a_rbac_and_schema.py` | Shaman (3) / Khushi (1) | 3 | 1 | `test_ollama_startup_check_falls_back_to_mock` moves to Khushi |
| `test_phase_b_admin.py` | Shaman | 1 | 0 | Explode vectors, NIS asset, docs, 3-tier rules |
| `test_phase_c_telemetry_and_escalation.py` | Shaman | 2 | 0 | Telemetry replay, injection, dedup, fast-forward |
| `test_phase_d_workflows.py` | Shaman | 1 | 0 | Tier 1/2/3 WO lifecycles & plant RBAC |
| `test_phase_e_ai_and_rag.py` | Khushi | 0 | 2 | Both AI router & RAG tests move to Khushi |

- **Reporting rule:** Every S-PR reports `pytest` (`passed/total`, e.g., S1 `"14 of 17, 3 deferred"`), `ruff` result (`0 errors`), and applicable frontend checks (`typecheck`, `lint`, `build`, `vitest`).

## 5. PR template, merge sync, and verification rule

- **PR template [`PR-PLAN.md` Rule 3]:** Task codes (`S1`..`S8`), changed files, dependency status, exact test commands with real pasted output, and honest limitations.
- **Sync before merge [`PR-PLAN.md` Rule 4]:** Merge/rebase `main` into `feat/shaman` and re-run every check in Section 3 before merging.
- **Not verified rule [`PR-PLAN.md` Rule 6; `STATE.md`]:** Anything not executed locally is unverified; nothing is done because a plan exists.

## 6. Done criteria for S8

- [ ] `ruff`, `pytest` (SQLite + PG), `alembic upgrade head`, 2x seed, and `/api/v1/health` pass on `backend/` [`PR-PLAN.md` S8]
- [ ] Frontend `typecheck`, `lint`, `build`, and `vitest` pass after scaffold + `S4`/`S5` land [`PR-PLAN.md` S8]
- [ ] All commands in Section 3 exist in repo configs and are documented in root `README.md` / `backend/README.md`

## 7. Honest limitations

- Frontend configs (`package.json`, `tsconfig*.json`, `eslint.config.js`, `vite.config.ts`, `vitest.config.ts`, `index.html`) are currently staged in `_source/` only and not yet at repo root.
- Playwright E2E (`test:e2e`) requires both backend (`:8000`) and frontend (`:5173`) running and is owned by Pragathi (`P8`) [`PR-PLAN.md`].

## 8. Open questions

1. **UNKNOWN — Frontend scaffold PR & root location (`PROPOSED` `chore: frontend scaffold`) (Owner: Pragathi, Shaman):** Confirm who transplants `package.json`, `vite.config.ts`, `tsconfig.json`, `tsconfig.node.json`, `eslint.config.js`, `vitest.config.ts`, and `index.html` into the new repo (root vs `frontend/`) before `P1`/`S4`/`S5`.

## Sign-off

| Reviewer | What they confirm | Status | Date |
|---|---|---|---|
| Pragathi | Frontend script/config matrix, `chore: frontend scaffold` PR plan, PR template, and README alignment | | |
| Khushi | Test ownership split (`14 / 3`), Python 3.12+/3.14.4 note, and deferred AI/Ollama tests | | |

## Evidence log

- `.planning/PR-PLAN.md`, `REQUIREMENTS.md`, `STATE.md`, `README.md`, `contracts/S1-foundation-contract.md`
- `_source/package.json`, `tsconfig.json`, `tsconfig.node.json`, `eslint.config.js`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `README.md`, `backend/tests/*.py`
