# Progress log

Milestone log for the master refactor of `portfolio-backoffice`. The "In-flight tasks" section and the Current state are updated by the PR that merges each task; the Milestone log and the ecosystem table change only at milestones (safe points). A drift check compares the nine-row table below with the other repos. A milestone is reached only when `develop` is green on the full `release` CI profile, no refactor PR is left half-done, this file is updated, and the annotated tag `checkpoint/M<n>` is pushed on `develop`.

## Current state

| Field | Value |
|---|---|
| Milestone | **M3** Phase A polish: PBO-M3-1 to PBO-M3-10 and PBO-M3-12 merged on `develop`; PBO-M3-11 (API ticket) not done, so `checkpoint/M3` is not tagged. M4 is well advanced on `develop` (rows in the task table below) |
| Date | 2026-12-08 |
| `develop` SHA | `2e2972f` (tip when this reconcile was written, merge of #211; `develop` is the default branch) |
| `main` SHA | `0df93abfdb9e63ebe74322533fd5cd148a41aa2a` (untouched until M7) |
| Next item | **PBO-M3-11** (open the API ticket for the historical operations contract, PBO-D17; record the URL here), then re-score and tag `checkpoint/M3`. M4 remainder in [roadmap.md](roadmap.md): PBO-M4-3 (operations and analytics use cases) and PBO-M4-9 (TSDoc check). The only open PR is #151 (the weekly Dependabot group, merged by the owner only). The 2026-12-07 owner decisions G1-G9 are recorded in [owner-decisions.md](owner-decisions.md) |
| Known issues | Coverage floors (`quality/ratchets/coverage.json`, unit project over `src/`) are lines 60, branches 57, functions 53, statements 60 (raised in #217), still under the 80 % target; the latest green `develop` CI run measured 67.61 / 64.85 / 60.86 / 68.18 (lines / branches / functions / statements, unit plus integration). Mutation: floors overall 88 and permission 98 (`quality/ratchets/mutation.json`, recorded 88.81 over 1,501 mutants); the latest full run measured 94.33 % over 1,234 mutants (the count fell with the validator and feedback refactors, `stryker.config.json` is unchanged), so the recorded value lags until the next ratchet rebaseline. Lighthouse TBT on the runner varies about 2x between runs on unchanged routes, so the gate uses a x1.5 + 50 ms margin. Full visual baselines are labelled pre-redesign and must be re-approved at M5. The full-run mutation, nightly flake detector and scorecard read the default branch, which is now `develop`; the nightly flake detector has failed on its latest `develop` runs (its "Classify flaky tests" step, not yet triaged here). harden-runner's StepSecurity API occasionally times out (the gate fails closed; re-run failed jobs). `file-index.csv` predates the M1 moves |
| Owner inputs | 1. PBO-D16: enable GitHub private vulnerability reporting. 2. CodeQL default setup. 3. Immutable releases and a protected `production` environment before the first release. 4. MV: VPS purchase and activation authorization. Resolved since M1: default branch is `develop`; release automation without a GitHub App (OD-78, #133); LGPL for the `@img/sharp-*` binaries (OD-80, #132). Commands: [`docs/reference/repository-settings.md`](../reference/repository-settings.md) |

## External blockers

| Blocker | Evidence | Unblock condition |
|---|---|---|
| Image gates (`grype --only-fixed --fail-on high`) failed on the upstream runtime base: `libssl3t64 3.5.9-1~deb13u1`, fixed in `3.5.10-1~deb13u1` (eight High CVEs, 2026-12-05). The pinned `gcr.io/distroless/nodejs24-debian13:nonroot` digest had no fixed base yet. Earlier the same gate failed on libc6 deb13u4, cleared by #163 | **RESOLVED by #169** (merged, `a501bfe`): a local `libssl` stage in `infra/docker/app/Dockerfile` patches `libssl3t64 3.5.10` into the runtime. The gate is not weakened and no ignore entry is added. **Removal date:** when the upstream distroless digest ships `libssl3t64` 3.5.10 or later, re-pin it and delete the `libssl` stage and its two `COPY` lines (the Dockerfile comment names them); until then the patch layer is deliberate drift |

## In-flight tasks

Updated on each task merge (the same PR that sets the roadmap row to `done (PR #, SHA)`). RESUME: `git log --oneline --grep 'PBO-M<n>-'`, `gh pr list --state all --search 'PBO-M<n>-'`, then the first `todo` row in [roadmap.md](roadmap.md).

| Task ID | Branch | PR | Status | Note |
|---|---|---|---|---|
| PBO-M1-1 | `chore/m1-standards-lock` | #129 | merged | engineering-standards v1.0.0 lock, shared templates, drift workflow |
| PBO-M1-2 | `chore/m1-dependabot-weekly` | #128 | merged | proven weekly group, deps-weekly-guard (PR-author check, not `github.actor`) |
| PBO-M1-3 | `ci/m1-ci-gate-classify` | #122 | merged | classify, `ci-profile.json`, `ci-gate` plus `Required checks` alias, shared security and docs jobs, vuln-daily, Scorecard |
| PBO-M1-4 | `chore/m1-testcontainers-postgres` | #118 | merged | Testcontainers PostgreSQL 18; no sibling-repo clone |
| PBO-M1-5 | `ci/m1-build-once` | #123 | merged | image tarball built once and shared |
| PBO-M1-6 | `chore/m1-check-command` | #119 | merged | `npm run check`, pre-commit hook, AGENTS commands test |
| PBO-M1-7 | `ci/m1-container-dockerfile`, `ci/m1-image-gates`, `ci/m1-node26-matrix` | #124, #125, #127 | merged | canonical Dockerfile and hadolint; structure test, dockle, Grype, SBOM; informational Node 26 job |
| PBO-M1-8 | `ci/m1-release` | #126 | merged | verify, attest, gated publish; release-please config |
| PBO-M1-9 | `chore/m1-biome-preset` | #121 (and #117) | merged | Biome 2.6.7 preset and one mechanical reformat |
| PBO-M1-10 | `chore/m1-skills-canonical` | #120 | merged | canonical `.agents/skills`, metadata, evals, short AGENTS.md |
| PBO-M1-11 | `docs/m1-repository-settings` | #130 | merged, owner steps parked | runbook and CODEOWNERS |
| PBO-M2-1 | `test/m2-vitest-port`, `test/m2-diff-coverage` | #134, #135 | merged | Vitest 5 (unit, integration), coverage floors in `quality/ratchets/coverage.json`, diff coverage gate |
| PBO-M2-2 | `test/m2-component-project` | #140 | merged | Browser Mode component project (Chromium, WebKit), `/__kit` (404 in the image) |
| PBO-M2-3 | `test/m2-playwright-journeys` | #141 | merged | eight journey files, per-role and device projects, blob reports kept on the runner, untagged tests fail |
| PBO-M2-4 | `test/m2-visual-baseline` | #147 | merged | 54 pre-redesign baselines in the pinned Playwright image, run first in the browser job |
| PBO-M2-5 | `test/m2-axe-matrix` | #148 | merged | axe WCAG 2.2 AA on every state x theme x locale (0 violations), keyboard and reflow |
| PBO-M2-6 | `test/m2-security-matrix` | #142 | merged | authz matrix (fails both ways), headers, DTO leak, log redaction, better-auth advisories |
| PBO-M2-7 | `test/m2-mutation` | #146 | merged | Stryker incremental on PRs, full scoped run (runner: 74.73 / permission 98.94 in about 3 min) |
| PBO-M2-8 | `test/m2-flake-detector` | #136 | merged | nightly `--repeat-each=5`, flaky report, `tests/quarantine.json` |
| PBO-M2-9 | `test/m2-budgets` | #143 | merged | Lighthouse 13 median of 5 and script bytes, enforced on the runner baseline |
| PBO-M2-10 | `test/m2-static-quality` | #138 | merged | knip, complexity and token ratchets, fast-check properties |
| PBO-M2-11 | `test/m2-scorecard`, `docs/m2-progress` | #144 | merged | `scripts/scorecard/run.ts`, nightly job; first evaluator run ([record](evaluator-run-2026-11-14.md)) |
| PBO-M2-12 | `test/m2-contract-consumer` | #137 | merged | nightly contract consumer check, paired-API stub until the digest exists |
| PBO-M2-13 | `spike/m2-lighthouse` | #145 (closed, spike) | done | result in the scorecard notes below |
| PBO-M3-1 | `chore/m3-knip-findings` | #150 | merged (`bbbfc1f`) | knip findings and lint info removed |
| PBO-M3-2 | `perf/m3-server-chart` | #154 | merged (`1487cdc`) | overview breakdown server-rendered, so `/` ships no chart library |
| PBO-M3-3 | `feat/m3-audit-trail` | #159 | merged (`44d91f9`) | migration `0002`, runtime role `INSERT, SELECT` only on the audit table |
| PBO-M3-4 | `feat/m3-csp-nonce` | #165 | merged (`5f1df05`) | per-request nonce CSP, HSTS, server-rendered theme cookie (ADR 0015) |
| PBO-M3-5 | `feat/m3-route-states` | #158 (via #164 and #165) | merged (`0161d41`) | route-level `loading`, `error`, `not-found` and per-section streaming; the content reached `develop` through the stacked chain, not as a separate squash |
| PBO-M3-6 | `feat/m3-ready-version` | #152 | merged (`7a90e0f`) | health and readiness report `version` (`APP_VERSION`) and `revision` (`APP_REVISION`); readiness adds `schema_version`, pinned to the latest migration by a unit test |
| PBO-M3-7 | `feat/m3-locale` | #164 | merged (`a391c2d`) | one `es-419` locale, UTC dates, server-rendered document language |
| PBO-M3-8 | `chore/m3-local-fonts` | #155 | merged (`b6ca40a`) | fonts self-hosted with `next/font/local` |
| PBO-M3-9 | `docs/m3-diataxis`, `docs/m3-readme` | #161, #162 | merged (`56ff5d3`, `4734ac0`) | Diataxis layout, ADRs under `docs/decisions`, archived evidence, README rewrite and its check |
| PBO-M3-10 | `chore/m3-contracts-snapshot` | #156 | merged (`7194848`) | contracts snapshot under `contracts/assistant-api` with a SHA-256 manifest |
| PBO-M3-11 | none yet | none | todo | API ticket for the historical operations contract (PBO-D17); not opened |
| PBO-M3-12 | `chore/pbo-m3-12-ratchets` | #172 | merged (`356a7d1`, 2026-12-06) | ratchet rebaseline and absolute 170 KB gate; floors raised again by #217 (2026-12-08) |
| PBO-M4-1 | `refactor/pbo-m4-1-*` | #191, #193 | merged (`f1a5e05` 2026-12-07, `3b1c78f` 2026-12-08) | typed env module (one reader of `process.env` in `src`), composition root, guards G1 and G2 |
| PBO-M4-2 | `refactor/pbo-m4-2-*` | #206 | merged (2026-12-08) | Data Access Layer, permission lattice and action pipeline |
| PBO-M4-3 | `refactor/pbo-m4-3-*` | #207 | partly merged (2026-12-08) | `listAccess` use case, feedback feature split and `Metric<T>`; operations and analytics use cases (`getOverview`, `listRuns`, `getRun`, `getUsage`) are not done |
| PBO-M4-4 | `feat/*-ajv` | #168, #195, #197, #199 | merged (#168 2026-12-05; #197 2026-12-06; #195, #199 2026-12-08) | Ajv validators for the feedback, operations and product analytics v1 and v2 contracts |
| PBO-M4-5 | `feat/pbo-m4-5-*` | #210, #211 | merged (`67bffb8` 2026-12-07, `2e2972f` 2026-12-08) | versioned forward-only migrations with a ledger; access store split, audit feature, ADR 0014 |
| PBO-M4-6 | `refactor/pbo-m4-6-*` | #209 | merged (`0ef3d17`, 2026-12-08) | guards G2-G6 and G8-G10, subpath imports |
| PBO-M4-7 | `feat/pbo-m4-7-*` | #213 | merged (`c4c0d92`, 2026-12-08) | Tailwind 4 design system, DTCG tokens, owned primitives |
| PBO-M4-8 | `chore/m4-node26` | #167 | merged (`15e72c3`, 2026-12-08) | Node 26 flip: `.nvmrc` 26.13.1, `engines` `>=26 <27`, Dockerfile builder and distroless runtime on Node 26 (digests), `@types/node` 26.6.11, informational `node-next` job removed |
| PBO-M4-9 | `docs/*` | #200, #212 | partly merged | ADRs 0008 to 0012 and 0014 to 0017 exist under `docs/decisions`; the TSDoc requirement and its lint rule are not verified here |
| PBO-M3 D7 | `feat/*-observability` | #179, #185 | merged (`c4c0d92`, 2026-12-08) | structured JSON logger with redaction, request id in the proxy, SLO reference |

## Scorecard snapshot (rubrics v2; P and R from the first independent evaluator run, D still planner estimates until the nightly scorecard covers them)

| Axis | Score | | Axis | Score | | Axis | Score |
|---|---|---|---|---|---|---|---|
| D1 Architecture | 72 prov. | | P1 Visual design | 72 | | R1 First screen | 78 |
| D2 Code quality | 78 prov. | | P2 Interaction | 70 | | R2 Proof | 62 |
| D3 Tests | 66 prov. | | P3 Accessibility | 88 | | R3 Writing | 74 |
| D4 CI/CD | 68 prov. | | P4 Responsive | 72 | | R4 Credibility | 88 |
| D5 Security | 62 prov. | | P5 Theme parity | 86 | | R5 Calls to action | 50 |
| D6 Performance | 55 prov. | | P6 Consistency | 62 | | R6 Polish | 82 |
| D7 Observability | 38 (2026-11-09 baseline; see note) | | | | | R7 Differentiation | 72 |
| D8 Docs and DX | 72 prov. | | | | | | |

D7 note: 38 is the 2026-11-09 planner baseline. The logger (#179), request id (#185) and SLO reference have merged since, but no nightly scorecard reading of D7 is recorded here, so the value is not updated.

The evaluator scores are in `quality/ratchets/scorecard.json`, with the method, evidence and named gaps in [evaluator-run-2026-11-14.md](evaluator-run-2026-11-14.md). The nightly `scorecard` job reports them with the automatic readings.

Measured at M2 (2026-11-14):
- **Unit tests:** 239 in 44 files (from 142). Unit coverage: lines 56.6, branches 52.1, functions 51.8. Floors are recorded per source file, loaded or not; the pre-port 88.3 is not comparable.
- **Mutation:** 1,591 mutants, overall 74.73 %, permission module 98.94 % (runner, about 3 min).
- **Accessibility:** axe WCAG 2.2 AA reports 0 violations on every route state x theme x locale in Chromium and WebKit.
- **Lighthouse on the CI runner** (median of 5, mobile):

  | Route | Performance | TBT | Script bytes |
  |---|---|---|---|
  | `/` | 90 | 304 ms | 266,569 |
  | `/analytics` | 90 | | |
  | `/access` | 96 | | |
  | `/sign-in` | 98 | | 150,923 |
  | `/privacy` | 96 | | |

  Accessibility and best practices are 100 on every route. The audit's `/` mobile 60 came from a loaded workstation.
- **Visual:** 54 baselines.
- **Browser job:** about 6 min including the visual step and the accessibility matrix. Budgets job about 4 min.

**PBO-M2-13 spike** (#145, CI runner, median of 5): server-rendering the overview chart instead of the Recharts island moved `/` from performance 90 to 97, TBT from 304 to 69 ms and script bytes from 266,569 to 155,154 (-111 KB). The M3 targets (`/` 85, sign-in 90) are reachable, and are already met with Recharts on the runner profile. Server-rendering the overview chart also meets the 170 KB script budget on `/`. The M3 gate is set from this (Next item).

## Ecosystem status (nine repos, copied from the tracker; update only at milestones)

| Repo | Milestone reached | Date | `develop` SHA (`main` SHA for main-only repos) | Resume pointer |
|---|---|---|---|---|
| portfolio | planning (not re-verified here; see the ecosystem tracker) | 2026-11-09 | `0a1ff56` (`origin/develop`) | `docs/master-plan/RESUME.md` |
| portfolio-assistant-api | planning (not re-verified here; see the ecosystem tracker) | 2026-11-09 | `e749ca7` (`origin/develop`) | `docs/master-plan/RESUME.md` |
| portfolio-backoffice | M2 reached; M3 nearly done (PBO-M3-11 open), M4 mostly merged (last pushed tag `checkpoint/M1`) | 2026-12-08 | `2e2972f` (`origin/develop`) | `docs/master-plan/RESUME.md` |
| pequeverso | planning (not re-verified here; see the ecosystem tracker) | 2026-11-09 | `cbf519c` (`origin/develop`) | `docs/master-plan/RESUME.md` |
| pequeverso-assistant-api | planning (not re-verified here; see the ecosystem tracker) | 2026-11-09 | `6912579` (`origin/develop`) | `docs/master-plan/RESUME.md` |
| pequeverso-backoffice | planning (not re-verified here; see the ecosystem tracker) | 2026-11-09 | `4d4fb96` (`origin/develop`) | `docs/master-plan/RESUME.md` |
| vps-ops | planning (not re-verified here; see the ecosystem tracker) | 2026-11-09 | `f52c3e6` (`origin/main`) | `docs/master-plan/RESUME.md` |
| pequeverso-marketing | planning (not re-verified here; see the ecosystem tracker) | 2026-11-09 | `7d26bf4` (`origin/main`) | `docs/master-plan/RESUME.md` |
| dropshipping-ops | planning (not re-verified here; see the ecosystem tracker) | 2026-11-09 | `8ff0283` (`origin/main`) | `docs/master-plan/RESUME.md` |

The ecosystem tracker (`engineering-standards/progress/ecosystem.md`, or `vps-ops` until that repo exists) is the source; SHAs are `git rev-parse origin/<branch>` after `git fetch -q` on 2026-11-09 (the portfolio-backoffice row was refreshed on 2026-12-05) (`main` for the main-only repos `vps-ops`, `pequeverso-marketing`, `dropshipping-ops`, OD-12).

## Milestone log

| Milestone | Date | `develop` SHA | Scorecard snapshot | What changed | Next item | Known issues | Pending decisions |
|---|---|---|---|---|---|---|---|
| M0 | 2026-11-09 (baseline recorded; closes on merge of the plan PR) | `e356b13` | baseline above | Audit measured; plan v2 written; v1 replaced in place | PBO-M1-1 | see Current state | see Current state |
