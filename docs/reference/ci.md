# Backoffice CI

The entry point is `.github/workflows/ci.yml`, named **ci** (master plan PBO-M1-3, ecosystem
standard 6.0-6.2). `classify` maps each pull request's changed files, branch and labels to
profiles in [`.github/ci-profile.json`](../../.github/ci-profile.json); each job runs only when
a selected profile names it, and `ci-gate` is the single fail-closed required check. Shared
jobs come from `gonzalomartinperez/engineering-standards`, pinned by commit SHA with the
release tag in a comment.

| Job ID | Source | Runs for | Responsibility |
| --- | --- | --- | --- |
| classify | shared `classify.yml` | always | Profiles and job list; fail closed (diff error, empty diff, unknown path or a changed profile map runs everything) |
| docs | shared `docs.yml` | every run (`base`) | markdownlint (`.markdownlint-cli2.jsonc`) and lychee offline link and fragment check |
| security | shared `security.yml` | every run (`base`) | zizmor, actionlint, gitleaks and dependency review with the licence allow-list |
| static | this repository | docs, harness, code, contract, workflow | Frozen installs, both `npm audit` runs, `npm run check` (format, lint, types, Vitest unit/contract/architecture tests with the coverage floors of `quality/ratchets/coverage.json`, docs, licences, skills, public-file and history secret scan) and generated-contract drift |
| database | this repository | code, contract, workflow | Unit and `integration` Vitest projects with coverage (`npm run test:coverage`, Testcontainers PostgreSQL 18, digest pinned); on pull requests the diff coverage gate (`scripts/diff-coverage.ts`) requires 90 % on auth and DAL code and 80 % elsewhere for changed executable `.ts` lines under `src/` outside `src/app/`. The gate also lists changed `.tsx` and `src/app/` lines that unit and integration tests never run in a non-failing notice |
| component | this repository | code, contract, workflow | The `component` Vitest project (Browser Mode, Playwright provider, headless Chromium and WebKit) against `tests/component/**/*.test.tsx`; browsers installed with `playwright install --with-deps --only-shell chromium webkit`; no PostgreSQL. A second step, `npm run test:component:coverage`, reruns the project in Chromium only with V8 coverage (the V8 provider needs the Chrome DevTools Protocol, which WebKit lacks) and uploads `component-coverage` (lcov and summary, seven days) |
| build | this repository | code, contract, workflow | Build the image once as a tarball artifact with its SHA-256; file-listing and secret checks before upload |
| scan | this repository | code, contract, workflow | Load that tarball; container-structure-test, dockle, Grype (fixable HIGH/CRITICAL fail) and a Syft CycloneDX SBOM artifact |
| container | this repository | code, contract, workflow | Load that tarball; migrated readiness, bounded runtime, anonymous workload and SIGTERM |
| browser | this repository | code, contract, workflow | Matrix of five jobs: shards 1-4 each load the tarball and run a quarter of the Playwright suite (`--shard=N/4`) against their own PostgreSQL service; shard 0 runs only the visual baseline |
| mutation | this repository | code, contract, workflow | StrykerJS on changed scoped files in pull requests; explicit no-op on other events |
| ci-gate | shared `ci-gate` action | always | Fails unless every selected job succeeded; a skipped job passes only when classify did not select it |

On pull requests, the component job measures changed executable `.tsx` lines under
`src/features/**/presentation/` and `src/shared/ui/` using `coverage/component/lcov.info`.
Phase 1 logs the `presentation` coverage percentage and uncovered lines in a report-only step.
Phase 2 will set the presentation threshold using the CI measurements.

Pushes to `develop` and `main`, merge groups, manual dispatch and calls from `release.yml`
always run everything. `deps-weekly` (Dependabot branches or the `deps-weekly` label),
`release` (`develop` into `main` or the `release` label) and `hotfix` profiles also run
everything. A docs-only change runs docs, security and static (about two minutes).
`tests/unit/ci-profile.test.ts` fails when a tracked file matches no profile, when the job
names in the map and the workflow disagree, or when `ci-gate` does not need every job.

## CI duration evidence

`node scripts/ci-duration.ts [--runs 30] [--write] [--enforce]` reads the last successful
`pull_request` runs of `ci.yml` and their jobs through the REST API (`gh api`, no GraphQL),
computes wall-clock p50 and p95 (run start to the last job completion, nearest rank) and the p50
of the longest runner queue wait, and compares them with the budgets of
`.github/ci-profile.json`. A run whose Browser tests job was not skipped counts as class `code` (profile `code` budget, 6 and 12
minutes); other runs count as `docs` (profile `docs` budget, 2 and 4 minutes). The committed
baseline is `quality/ratchets/ci-duration.json` (mode `report`; the field is informational): the
script prints the reading and fails only with `--enforce`, when p50 or p95 rise more than
`slackMinutes` over the baseline; `withinBudget: false` never fails by itself. `--write` keeps
the lower of the committed and the new value per class, so the baseline only falls; run it
after a verified speed-up in the same PR. The first reading (2026-12-06, last 30 successful PR
runs, before browser sharding) was `code` 24 runs p50 9.5 min and p95 26.2 min against 6 and 12,
and `docs` 6 runs p50 2.2 min and p95 5.9 min against 2 and 4. The p50 of the longest runner
queue wait was under a minute, so the time is the job chain itself (static, build, then the
browser job), with long tails from busy runner pools.

## Local browser lease and redacted history checks

`npm run security:check` scans tracked files and every reachable commit, so it needs full
history (`fetch-depth: 0` in CI; a shallow local clone fails closed). The managed browser
lifecycle owns ports 3107, 3108 and 8117 and private signed test sessions under `.artifacts`;
stop any manual preview first. Shared local Playwright caches must never be cleaned: set
`PLAYWRIGHT_SKIP_BROWSER_GC=1` or use an owned browser cache.

## Trust and permissions

Every workflow starts with `permissions: {}` and grants per job; checkouts never persist
credentials; every action and reusable workflow is pinned to a full commit SHA; no workflow
uses `pull_request_target` or `workflow_run` or checks out another repository. Own jobs run
`step-security/harden-runner` in audit mode. No repository secret or paid provider reaches PR
jobs: provider and embedding fixture modes and `ALLOW_PAID_AI=false` are explicit.
`tests/unit/ci-profile.test.ts` asserts these rules for every workflow file.

## Fixtures and retained evidence

The database job's test owns a throwaway PostgreSQL container (`scripts/postgres-image.ts`),
provisions restricted IAM roles, applies the repository migrations and grants, and never reads
a database URL from the environment. The container and browser jobs use the same digest as a
job-scoped service container on a private network (the browser job also publishes a random
host port for the host-side fixture server) and connect as the fixture superuser; restricted
runtime-role coverage lives in the database job. Testcontainers' Ryuk reaper is disabled in CI.
Test PostgreSQL images are ephemeral fixture infrastructure, not production artifacts;
production PostgreSQL is provisioned by vps-ops.

The container job verifies read-only non-root operation, bounded memory, PIDs and logs,
readiness, anonymous workload and idle SIGTERM. The scan job runs container-structure-test
(`infra/docker/app/structure-test.yaml`: user 65532, explicit command, labels, no shell, no
`.env` or `.artifacts`, migration runtime present), dockle (warnings fail), Grype (fixable HIGH
or CRITICAL fail, the ecosystem default, DR-12) and Syft (CycloneDX SBOM kept seven days), all
checksum-verified binaries. The browser job runs every interaction and
accessibility case in both operational fixture modes. Public CI uploads only synthetic UI
screenshots, for seven days; images, logs, environment files, sessions, invitation links,
traces, Playwright blob reports and database dumps are never uploaded.

### Browser sharding

The `browser` job is a matrix (`fail-fast: false`) so the Playwright suite no longer runs in one
~6.5 minute job. Shards 1-4 each install the image, start their own PostgreSQL service and
container, and run `--shard=N/4` for the available fixture and again for `operational failure`.
`fullyParallel` makes Playwright split by test, and the `setup` and `cleanup` dependency projects
run in every shard (they are not part of the partition). Shard 0 only runs the `visual-*`
projects in the pinned Playwright container, which need a fresh database. `ci-gate` still needs
the single job id `browser`, so the required context stays `ci-gate`; GitHub reports the matrix
as `Browser tests (0)` to `Browser tests (4)`.

Completeness is checked in the job, not assumed: each shard compares `playwright test --list
--shard=N/4` with the tests its blob report says it executed, and shard 1 also checks that the
four shard lists are disjoint and equal the unsharded list
(`scripts/check-browser-shards.ts`, tests in `tests/unit/check-browser-shards.test.ts`). To change
the shard count edit the `shard` matrix list and `SHARD_TOTAL` together.

### Browser journeys, projects and reports

Browser tests live in journey files under `tests/browser/` (`access-control`, `owner-overview`,
`preferences`, `workbench`, `mobile-overview`, `product-analytics`, `operational-failure`,
`privacy`, `accessibility`, `keyboard`, `reflow`); shared helpers are in
`tests/browser/support/`. Each test carries one role tag (`@anonymous`, `@owner`, `@viewer`)
and narrow-viewport journeys also carry `@mobile`.

- `setup` (`support/auth.setup.ts`) turns the private `.artifacts/fixture-sessions.json` into
  owner-only per-role storage state under `.artifacts/storage-state/` (git-ignored, never
  uploaded). Role projects depend on it; its `cleanup` teardown deletes that state at the end
  of the run.
- `chromium-`, `firefox-` and `webkit-` with `anonymous` (no storage state), `owner` and
  `viewer`: each test runs once per browser, in the project whose role matches its tag.
- `iphone-15` (WebKit) and `pixel-7` (Chromium) run the `@mobile` journeys as the viewer. Pull
  requests run the desktop projects plus `iphone-15`; the nightly runs every project, so
  `pixel-7` is nightly only. A narrow run is for example
  `npm run test:browser -- --project=iphone-15`.
- The unavailable-state fixture is selected with `--grep "operational failure"`, the available
  one with `--grep-invert "operational failure"`; the `setup` project still runs under both.
- On CI the reporters are `list` and `blob` (locally `list` and `html`), and traces are off.
  The blob reports stay on the runner, where each shard merges its own with
  `npx playwright merge-reports --reporter=json` for the completeness check below; they are not
  uploaded, because failure attachments (`error-context.md` page snapshots) can contain a
  fixture invitation link.
- `failOnFlakyTests` is on for runs targeting `main`, which includes the release pull request
  (`GITHUB_BASE_REF` or `GITHUB_REF` is main, or a `main` merge-queue ref), and when
  `PLAYWRIGHT_FAIL_ON_FLAKY=1`; on other pull requests a test that passes only on its one
  retry is reported as flaky without failing the run.

#### Accessibility matrix

`accessibility.spec.ts` runs axe (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`) once
per route state, looping over theme (dark, light) x locale (en, es) in `test.step`s. States:
`@anonymous` sign-in, sign-in denied error and `/privacy`; `/access/invitation` always
redirects to `/sign-in`, so one test only asserts that redirect, with and without a token;
`@viewer` `/`, `/analytics`, `/privacy`; `@owner` `/`, `/analytics`,
`/access` and `/access` with the revoke confirmation open. The two viewer operational-failure
states run only in the unavailable fixture (`--grep "operational failure"`). Each step asserts
no serious or critical violation, then no violation at all (`expectNoWcagViolations`).
`keyboard.spec.ts` covers the skip link, visible focus on primary controls and reduced motion;
`reflow.spec.ts` checks no horizontal overflow (document, body and elements in `main`, except
intentional scrollers) at 320 and 640 CSS px (400 % and 200 % zoom of
1280 px) plus 1920 px, in en and es. Dialog Escape and focus restoration stay in `access-control.spec.ts`.

### Visual regression baseline (pre-redesign)

`tests/browser/visual.spec.ts` (tag `@visual`) captures the **current** UI as the safety net for
M3-M4: overview, analytics, access, sign-in and privacy (EN and ES), each in dark and light at
390, 768 and 1440 px, full page, with reduced motion and CSS animations disabled
(`maxDiffPixelRatio` 0.002). The baselines in `tests/browser/__screenshots__/` are labelled
pre-redesign and are re-approved at M5. The `visual-*` projects exist only with `VISUAL=1`, and the
default role projects exclude `@visual`. The browser job runs them first, on the fresh fixture
database, inside the pinned image
`mcr.microsoft.com/playwright:v1.64.1-noble@sha256:2f05f8a7…` with host networking. Rendering is
therefore identical to the machine that generated the baselines. Diff images land under
`test-results/visual/` and are kept with the other synthetic screenshots.

To regenerate after an intended UI change, run the same image locally against a fresh isolated
fixture database and the local build (no `WEB_UPSTREAM`). Then review every changed PNG before
committing:

```sh
docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/tmp -e VISUAL=1 \
  -v "$PWD:/work" -w /work mcr.microsoft.com/playwright:v1.64.1-noble \
  npx --no-install playwright test --project="visual-*" --update-snapshots
```

The image is built once per run (PBO-M1-5, PBO-D9). The `build` job writes it as a Docker
tarball, records its SHA-256, rejects private or credential-like files in the exported
filesystem and runs a Trivy secret scan (application files; third-party `node_modules` are
covered by dependency review and osv-scanner), then uploads it as the one-day
`backoffice-image` artifact. The container and browser jobs download that artifact, verify
the SHA-256 and `docker load` it, so every runtime check tests the same bytes. The image holds
only public MIT source and synthetic values. BuildKit reads the `type=gha` cache on every
run; only pushes to `develop` write it.

## Image recipe

`infra/docker/app/Dockerfile` follows the ecosystem's canonical Next.js row: `NODE_IMAGE` and
`RUNTIME_IMAGE` build arguments pinned by digest (Node 26), `npm ci
--ignore-scripts`, a distroless non-root runtime (UID 65532) and OCI labels (title,
description, documentation, source, version, revision, created, licences). The build job
passes `APP_VERSION` (package.json), `APP_REVISION` (commit SHA) and `BUILD_DATE` (commit
time), all non-secret. hadolint 2.15.1 (checksum verified, `.hadolint.yaml`) lints the recipe
before the build. Deviations, justified: the healthcheck probes readiness (`/api/ready`) because
Coolify gates traffic on health, and the entrypoint stays empty so the vps-ops migration command
`node scripts/auth-migrate.ts` and `node server.js` remain explicit.

## Node runtime

The backoffice runs on Node 26 (LTS "Lithium", 26.13.1) in CI, in the builder image and in the
distroless runtime (E10, OD-77, PBO-M4-8). The informational `node-next` lane was green on every
`develop` run from 2026-11-14 to 2026-12-05 (21 days, above the two-week window) and was removed
in the flip PR. `npm ci` runs with the default engine check (`>=26 <27`).

## Scheduled jobs

`vuln-daily.yml` (shared, daily 07:00 ART) runs osv-scanner over every lockfile and a
compromised-action watch, updates one tracking issue silently and posts only the Monday
summary (OD-75). `scorecard.yml` runs OpenSSF Scorecard weekly. Scheduled workflows run from
the default branch, so they start when these files reach `main` (M7) unless the owner makes
`develop` the default branch. CodeQL uses GitHub's default setup (a repository setting).

## Nightly flake detector

`nightly.yml` runs every browser test five times without retries (`--repeat-each=5
--retries=0`) on chromium, firefox and webkit, because `retries: 1` on CI hides flakes.
`scripts/flaky-report.ts` classifies each test as stable, flaky or failing and uploads
`flaky-report.json` (30 days). A flaky test gets an issue and is quarantined the same day in
`tests/quarantine.json` (title, issue URL, `quarantinedOn`, `fixBy`). PR runs skip quarantined
titles; the nightly sets `PLAYWRIGHT_INCLUDE_QUARANTINE=1`, still runs them and reports them
apart without failing. The run fails on any other flaky or failing test, on a crash, and when
no test executed. An expired `fixBy` fails the unit suite. Fix or delete
within 7 days; the cap is min(2 % of tests, 5) entries. Like other scheduled workflows it
reads the default branch, so it also runs on every push to `develop` until `main` carries it,
and on pull requests that change the detector itself.

## Static quality ratchets

`npm run quality:static` runs after `npm run check` in the `static` job and measures these things
that may only improve. Baselines are committed; a count that rises, or a new location, fails.

- **knip** (`knip.json`, `npm run knip`): unused files, exports, types and dependencies. The
  counts per category are in `quality/ratchets/static.json`. Removing what knip reports is
  PBO-M3-1; this task only records the baseline.
- **Cognitive complexity**: Biome `noExcessiveCognitiveComplexity` at threshold 10 over `src/` and
  `scripts/`, run separately through `quality/biome-complexity.json` so it is not a failing lint
  rule. `static.json` lists the offending functions; the check compares the count, the new files
  and the per-file scores (line numbers are informational).
- **Design tokens** (`scripts/check-tokens.ts`): WCAG 2.2 contrast of the text and non-text
  pairs in `src/app/style.css` for both themes. Baseline ratios are in
  `quality/ratchets/tokens.json`; a pair already below the WCAG minimum is recorded with
  `"belowWcag": true` until the M5 redesign.
- **Design kit** (`scripts/check-kit.ts`, `npm run kit:check` inside `npm run check`, ADR 0012):
  verifies `kit.lock.json`, the upstream commit and SHA-256 of each file copied from
  `engineering-standards/design-kit` into `tokens/` and `src/design/` (never the generated
  `theme.css`). `quality/ratchets/kit.json` holds `adopted`: `false` until that kit exists (no lock
  may exist, the check reports "not adopted"); once `true`, a missing lock fails. `--source <dir>`
  compares the lock with a kit checkout.
- **Arbitrary values** (guard G10, `scripts/check-arbitrary-values.ts`, ADR 0011): reads every
  `ts`, `tsx`, `js` and `css` file under `src/` the way Tailwind scans it. A colour in a bracket
  value (hex, colour function or CSS colour name) and an arbitrary property (`[mask-type:alpha]`)
  always fail. Any other number-bearing arbitrary value (`py-[0.85rem]`, `z-[9999]`) passes only if
  `quality/ratchets/arbitrary-values.json` lists its file, exact value, occurrence count and
  reason; more occurrences, fewer occurrences and an entry that matches nothing all fail, so the
  allowlist only shrinks.

Ratchets only tighten: when a check prints a hint that a number fell, lower it in the JSON file
in the same PR (`node scripts/check-static-ratchets.ts --write` rewrites `static.json` and
refuses to raise a count). Property tests (`tests/unit/properties.test.ts`) run 100 cases per
property; set `FC_NUM_RUNS=1000` for the nightly run.

## Security tests

The `unit` project carries the PBO-M2-6 security suite (no database, no network; the shared seam
is `tests/security/auth-harness.ts`, a scripted Better Auth runtime):

- `tests/unit/authz-matrix.test.ts` enumerates every page, route handler method and `"use server"`
  export in `src/` (and fails if a Pages Router directory appears) and fails when
  `tests/security/authz-matrix.ts` lacks one or lists one that no longer exists. Each guarded
  surface must call its guard as its first await and have a behavioral probe. It runs the real
  `requireSession`, `authorize`, `inviteUser`, `revokeAccess` and `GET /api/operations` as
  anonymous, unverified-email, revoked, viewer and owner. Actions are keyed by module path and
  export name, and duplicate identities fail. Page bodies are not executed in unit tests:
  branch-dependent guards (for example behind a query parameter) are covered only by the
  first-await rule and the browser journeys.
- `tests/unit/action-pipeline.test.ts` is guard G9 (`scripts/check-actions.ts`): every `"use server"`
  export must `await authorize("<resource>:manage")` as a top-level statement before any other
  await, with negative fixtures for skipped, conditional, short-circuit, un-awaited, shadowed and
  read-permission forms. `tests/unit/dal.test.ts` proves every DAL loader authorizes before it reads.
- `tests/unit/security-headers.test.ts` pins the proxy and per-handler headers at the unit level
  (proxy and handler layers; it does not exercise the wire or the merged Next response). The
  proxy matcher is checked with Next's `unstable_doesMiddlewareMatch` against every enumerated
  page and route path.
- `tests/unit/dto-leak.test.ts` allowlists client-island props and the data loaders return.
- `tests/unit/log-redaction.test.ts` is the logging skeleton: literal-only `console` calls.
- `tests/unit/better-auth-advisories.test.ts` pins the Better Auth floor and mitigating config.

Origin and CSRF: the unit tests pin configuration only (`disableOriginCheck`/`disableCSRFCheck`
false, trusted origins, and no `serverActions` option so Next's same-origin Server Action check
stays). Hostile-Origin behavior is covered by `tests/integration/auth.test.ts` for one mutation,
`POST /api/auth/sign-out` with a foreign Origin (403), plus an invalid OAuth `state` callback.
Known gap: no test sends a hostile Origin to a Server Action, which relies on Next's built-in check.

## Nightly contract consumer check

`nightly.yml` compares four pinned schema SHA-256 hashes with the API's `develop` contracts
and replays available published examples through the backoffice runtime validators.
Schema drift means a snapshot refresh is due through the `web-refresh-contract` skill;
a rejected example fails the run. The JSON consumer report is retained for 14 days.
The paired-API PostgreSQL job remains a stub until the repository variable
`ASSISTANT_API_POSTGRES_DIGEST` is published. A set digest must be valid and fails closed
until the publishing task implements the paired run.

## Lighthouse and bundle budgets

The `budgets` job (code, contract and workflow profiles; required by `ci-gate`) loads the image
built once in the run, starts the fixture stack and runs `scripts/lighthouse-gate.ts`:
Lighthouse 13 with its default mobile settings (simulated throttling) in Playwright's Chromium,
five runs per route, median per metric. `/` and `/analytics` run as the viewer, `/access` as the
owner, `/sign-in` and `/privacy` anonymously (the private fixture session cookie is sent as a
request header and never written out). A run that ends on another path (authentication
failure) fails.

- `quality/ratchets/lighthouse.json`: performance, accessibility and best-practices scores,
  total blocking time, largest contentful paint and layout shift per route.
- `quality/ratchets/bundle.json`: script transfer bytes per route from Lighthouse's network
  records. Next 16 removed "First Load JS" from `next build` and recommends downloaded resource
  sizes instead, so this replaces the planned manifest-based `check-bundle.ts`.

Both are enforced from the first run on the ratchet baseline, the values measured on the CI
runner (PBO-M2-9); they tighten at M3 and M5. Allowed noise before a median is a regression:
performance 5 points, accessibility and best practices 0, total blocking time x1.5 + 50 ms,
largest contentful paint x1.25 + 100 ms, layout shift +0.02, script bytes +1 % + 512 B. A
ratchet route that was not measured fails. Independently of the ratchet, `/` above the absolute
170,000 B script budget (`ABSOLUTE_SCRIPT_BYTES`) fails, so relative noise cannot hide a breach. The job keeps only the numeric
`budget-summary` artifact (14 days). To record better values from that artifact:
`node scripts/lighthouse-gate.ts --from summary.json --write` (values only move in the
favourable direction). Locally: `npm run build`, an isolated fixture database as in the README,
then `npm run budgets -- --runs 1 --routes /,/sign-in`; local numbers are not comparable with
the runner.

## Required check

The only required context is `ci-gate`, enforced by the `standard-develop` and `standard-main`
rulesets. The transitional `Required checks` alias job was deleted after the ruleset switch.

## Release

`release.yml` (dispatch-only, from `develop` or `main`) runs three jobs. `verify` calls `ci.yml`,
which runs everything and builds the image tarball once. `attest` downloads that tarball and its
SBOM, checks the SHA-256 against `verify`'s output, and creates GitHub build-provenance and
CycloneDX SBOM attestations for the tarball (Build L2; verify with
`gh attestation verify backoffice-image.tar -R gonzalomartinperez/portfolio-backoffice`). The
subject is the tarball digest, not a registry digest, until a registry push exists (honest limit,
ci-cd.md section 6). `publish` runs only from `main` with `publication_authorized: true`, in the
`production` environment, and only when `vars.REGISTRY_PUBLICATION_ENABLED` is `true` (otherwise
it is skipped). It has no package permission and fails closed even when reached: registry publication and deployment stay off until MV (DR-13, PBO-D10), when
the owner activates them in one reviewed PR. No deployment controller exists here; private
vps-ops selects releases.

Release automation follows engineering-standards ADR 0003 (OD-78). A normal release PR on
`develop` bumps `package.json` and moves curated CHANGELOG `Unreleased` entries under
`## [X.Y.Z] - YYYY-MM-DD`. When that commit reaches `main`, `release-tag.yml` creates `vX.Y.Z`
on the pushed commit and a GitHub Release with that section as its notes, using `github.token`;
an existing release is a no-op. No GitHub App or PAT is needed. The first release after the
refactor is 2.0.0 (PBO-D14). The `production` environment does not exist yet: the owner creates
it with themselves as required reviewer and a `main`-only branch policy before MV (GitHub would
otherwise auto-create it unprotected). Immutable releases remain an owner repository setting;
the `v*` tag ruleset is applied with the standards rulesets script (PBO-M1-11).

Earlier CI designs and their evidence are recorded in
[paired-profile evidence](../verification/archive/paired-ci-profile-2026-10-18.md) and git history.

## Component tests

`npm run test:component` runs the `component` project in real Chromium and WebKit (Vitest Browser
Mode, `@vitest/browser-playwright`, `vitest-browser-react`). Locally, install the browsers once
with `npx playwright install chromium webkit`. The same components render on the `/__kit` gallery,
which the test server enables with `BACKOFFICE_KIT=enabled`; the runtime image and the deployment
contract never set it, so the route answers 404 in production.

## Scorecard

`npm run scorecard` aggregates committed `quality/ratchets/*.json` and optional coverage,
mutation, flaky, bundle, Lighthouse and axe JSON artifacts. It reuses the local static and
contrast checkers, including the same knip category and per-file complexity comparisons
as `quality:static`. Locally, only a tool spawn error with code `EPERM` or `ENOENT`
permits the labelled committed baseline; tool output never triggers fallback. When `CI`
is set, measurement errors return 2 without fallback. Readings
carry their source and threshold; absent inputs are named gaps, never zero. Bundle and Lighthouse
route readings regress at the budget gate's own limit (`limit()` and `NOISE` in
`scripts/lighthouse-gate.ts`), not at the raw ratchet; the reading keeps the raw ratchet. Evaluator
scores for P1–P6 and R1–R7 come from `quality/ratchets/scorecard.json` when available.

The command writes `scorecard.json` before returning 1 for a regression, including any
warn-mode ratchet older than 14 days or missing a valid `warnSince` date (future dates are invalid). Invalid flags
or malformed input, including an explicit path that does not exist, return 2; a successful evaluation returns 0. The nightly `scorecard`
job measures unit coverage, downloads the flaky report when available and retains the
scorecard artifact for 14 days, including when evaluation finds a regression.

Automatic probes (`scripts/scorecard/evidence.ts`) add readings where an axis had none: D5 the public-file secret scan (needs full git history, so the nightly job checks out
all history) and the presence of the threat model and control map, D7 the presence of the SLO document and the structured logger
(absent files are named gaps), D8 the docs and skills checks and the README length (80 to 180
lines). A probe is a reading with threshold 0 (lower is better), or a named gap when it cannot be
measured; a timeout or signal is a gap and a spawn failure follows the same `EPERM`/`ENOENT` rule as the
static tools. Without any probe result (fallback) D1, D5, D7 and D8 each carry a `probes` gap.
D1 runs `scripts/check-boundaries.ts` (every violation of the tree, exit 1) and D5 also runs
`scripts/container-policy.ts`, which checks each detached `docker run` (`-d`, `-itd`, `--detach`) of
every workflow against the tested hardening and resource profile (read-only, 512 MiB, 0.75 CPU,
128 PIDs, no capabilities, only `no-new-privileges`, local log driver with limits, 20 s stop
timeout, swap equal to memory), rejects repeated scalar flags, `--privileged`, `--cap-add`, a root
user, the host network and a Docker socket mount, and fails when it finds no detached container at all.

D4 reads `--ci-duration <file>`, the output of `node scripts/ci-duration.ts --out <file>`: p50 and
p95 per run class against the baseline of `quality/ratchets/ci-duration.json` plus its slack. While
that file is in `report` mode a rise is a named gap, in `enforce` mode a regression; being over the
profile budget is always a gap. Without the file D4 carries a `ci-duration` gap.

The nightly `scorecard` job produces the provenance file with `scripts/scorecard/provenance.ts`:
for the mutation report (`mutation.yml`) and the budget summary (`ci.yml`) it asks the REST API for
the latest successful run on the evaluated commit (push, schedule, manual or merge-queue event;
a pull-request run never counts), downloads that run's artifact, splits the budget
summary into the bundle and Lighthouse artifacts and records the `head_sha` the API reports for the
run. A commit without such a run, or with an expired or malformed artifact, leaves no file and no
entry (a named gap, the job continues); the axe results have no
producer artifact yet and stay a gap. The job also runs `ci-duration.ts --out` and passes the
result as `--ci-duration`. It needs `actions: read`.

Same-commit evidence: `--provenance <file>` takes `{ "mutation": "<sha>", "bundle": "<sha>" }`
and the run compares each entry with `--commit`. A `mutation`, `bundle`, `lighthouse` or `a11y`
artifact whose recorded commit is missing or different is dropped, recorded as an
`<artifact>.evidence-commit` regression (exit 1) and a named gap, so stale evidence never yields
a verdict. `coverage` and `flaky` are produced in the same job and need no entry.

Scorecard artifact formats:

- `--bundle`: `{ "routes": { "/": { "bytes": 1234 } } }`; every numeric metric is lower-is-better.
- `--lighthouse`: `{ "routes": { "/": { "performance": 90, "tbt": 120 } } }`.
  `tbt`, `cls`, `lcp`, `fcp`, `si`, `ttfb` and metric names ending in `Ms` or `Bytes`
  are lower-is-better; other metrics are higher-is-better. Use consistent units in artifacts
  and baselines.
- `--a11y`: `{ "violations": 2 }` (the serious/critical count), or an axe-style array
  such as `[{ "impact": "serious" }, { "impact": "minor" }]`. Arrays count only
  `serious` and `critical` impacts.

Bundle and Lighthouse ratchets use
`{ "baseline": { "routes": { "/": { "bytes": 1234 } } } }`, with the same route and
metric keys as the artifact. A baseline route or metric absent from a supplied artifact
is a regression; omitting the artifact flag produces a gap. Any ratchet may carry
`"mode": "warn"` with `"warnSince": "2026-11-14"` (UTC `YYYY-MM-DD`). Warn mode
adds an age check that passes through day 14 and regresses thereafter, or for invalid,
missing or future dates; metric regressions still fail. Output reading statuses are
`pass` and `regression`, with unavailable evidence listed separately as gaps.

## Mutation testing

`npm run mutation` runs StrykerJS over framework-free domain/application logic, adapter
validators and mappers, shared HTTP logic and authentication configuration. UI glue, TSX,
`src/app` and the PostgreSQL store are excluded. A dedicated Vitest configuration runs only
relevant unit tests, excluding process-spawning guard suites.

Pull requests run incrementally on changed files in this scope. Other events run the selected
job with an explicit no-op summary so the fail-closed aggregator can succeed. Thresholds are
high 85%, low 75% and break 70%; `npm run mutation:gate` additionally requires the combined
auth domain/application permission module to reach 85%. An absent permission subset in an
incremental report has no mutants to assess and is treated as 100 % by the local gate.

Pull request runs mutate whole changed files with concurrency 4 (60-minute timeout): touching
one line of a weak file can fail on that file's older survivors. Changed-line ranges are a later
refinement. A report whose changed files contain no mutants (type-only modules) passes with
`--allow-empty`. Pull requests to `main` (release and hotfix) rely on the full run instead.

The full run is `.github/workflows/mutation.yml`: weekly, on pushes to `develop` that change
mutated code or its unit tests (the schedule reads the default branch, `main`, until M7), on
manual dispatch and on pull requests that change the workflow. It mutates the whole scope with
concurrency 4 (budget 90 minutes) and runs
`npm run mutation:gate -- --full --ratchet quality/ratchets/mutation.json`, which adds the
committed floors to the fixed thresholds. The baseline, measured on the runner on 2026-11-14
over 1,591 mutants in about 3 minutes (CI run 43646475028): overall 74.73 % (floor 74 from 2026-12-05, PBO-M3-12, after two
green develop full runs measured 74.73 again; it was 72. It stays below the 75 "low" mark, so
reaching that is M3+ test work) and permission module 98.94 % (floor 85). On 2026-12-07 (PBO-M6B) three green develop full runs measured 88.81 % overall and 100 % permission over 1,501 mutants, and the floors rose to 88 and 98. No-coverage
mutants count against the score; compile errors, runtime errors, ignored and pending mutants do
not. JSON and HTML reports stay under ignored `reports/mutation/`; the workflow keeps the JSON
report for 14 days.

TypeScript 7 has no JavaScript compiler API: no Stryker checker is enabled and `tsconfigFile`
intentionally names a nonexistent file to skip Stryker's incompatible preprocessor. Type-invalid
mutants are not filtered before execution. See [ADR 008](../decisions/0008-vitest-test-runner.md).
