# Backoffice runtime contract for vps-ops / Coolify

This application supplies a tested image and runtime contract. Private **vps-ops** owns
Coolify, production composition, proxy/TLS, networks, secret provisioning, monitoring,
release selection, backups and deployment. Production deployment and image publication
are not authorized by a source merge. The portfolio remains on Hostinger Business.

## Artifact and startup

This repository owns `infra/docker/app/Dockerfile`. Always use repository-root build
context (`.`) with its explicit `-f` path. Its colocated `Dockerfile.dockerignore`
takes precedence over the deny-default root `.dockerignore` and admits only application
build inputs. The API owns the separate canonical PostgreSQL/pgvector recipe and its
reviewed context; this repository consumes an immutable source handoff for tests.
Neither context admits environment files or keys.
See [Docker build-context precedence](https://docs.docker.com/build/concepts/context/#filename-and-location).

Build `docker buildx build --load -f infra/docker/app/Dockerfile --platform linux/amd64 -t portfolio-backoffice:rc .`.
The application Dockerfile pins its Node 24.22.3 builder and distroless Node 24 Debian 13 nonroot
runtime by digest (builder reports Node 24.22.3). Local builds require Docker Buildx/BuildKit. CI installs a SHA-pinned Buildx action.
It uses `npm ci`, Next standalone output,
`.next/static`, public assets and a non-root runtime (UID/GID 65532). Linux amd64 is the
verification target; arm64 is unverified. Build needs dependency and build-time font
network access. Authentication and operational secrets are runtime-only, never build args.

Intended image name: `ghcr.io/gonzalomartinperez/portfolio-backoffice`.
Visibility/access require separate approval; public source does not determine package
visibility. vps-ops must select a verified immutable digest, not rebuild source on the VPS.
Its agent verifies the exact supported Coolify prebuilt-image workflow.

Startup: exec-form `node server.js`, `/app`, `0.0.0.0:3000`. Keep port 3000 private.
The runtime contains no shell or npm; do not configure a shell-based Coolify health
command or `npm start`. Its entrypoint is deliberately empty, so the migration command
below replaces CMD directly. Use the image's exec-form Node probe, an external HTTP
probe or a Compose `test: ["CMD", "node", ...]`. Coolify's dashboard HTTP checks require
curl/wget inside the container; do not enable those for this image. Verify image-health
inheritance and routing in the exact selected Coolify version; do not assume dashboard
CMD accepts exec-form without a shell. See [official health checks](https://coolify.io/docs/applications/configuration/health-checks).
Migrations are explicit, not run automatically at startup. Required configuration is
validated before authentication initialization. Missing configuration or database access
makes readiness fail; no secrets or SQL errors are returned to the browser.

- `GET /api/health` reports process liveness with `status: "alive"`, `application`, `version`
  and `revision`.
- `GET /api/ready` checks configuration and authentication schema/database readiness.
  It returns 200 with `status: "ready"` or 503 with `status: "unavailable"`. Both responses
  include `version`, `revision` and `schema_version`, the latest SQL migration ID expected
  by the application. It does not certify OAuth providers or the private operational API.
- Both endpoints send `Cache-Control: no-store` and use `APP_VERSION` for the release
  version and `APP_REVISION` for the git commit. Each field defaults to `"unknown"` when
  its variable is unset or empty. The image always sets both: CI passes the package version
  and commit SHA, and a local build without arguments reports `0.0.0` and `unknown`.
- Docker health checks readiness every 30s, timeout 5s (HTTP abort4s), start period20s,
  retries3. Use it for traffic admission. Monitor liveness separately; dependency failure
  is not sufficient justification for a repeated restart loop.
- SIGTERM reaches Node directly. Use a measured termination grace period, starting with
  20s for local verification; active requests may be interrupted. No zero-downtime guarantee.

## Runtime configuration

| Variable | Type / requirement | Handling |
| --- | --- | --- |
| `BACKOFFICE_ORIGIN` | Required exact HTTPS origin; HTTP only for loopback fixtures | OAuth callbacks and trusted origin. No paths, credentials, queries or wildcard origins. |
| `BACKOFFICE_DATABASE_URL` | Required PostgreSQL connection URI | Secret; dedicated IAM database/user, bounded pool, separate from API data. |
| `BETTER_AUTH_SECRET` | Required secret, at least 32 characters | Session/OAuth protection; rotation can invalidate sessions and requires reviewed recovery. |
| `BACKOFFICE_OWNER_EMAIL` | Required verified email | Owner admission; not an unrestricted first-user bootstrap. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Required provider configuration | Secret value stays server-side; register the exact callback origin. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Required provider configuration | Secret value stays server-side; no email/password fallback. |
| `OPERATIONS_API_ORIGIN` | Optional exact private HTTP(S) origin | Server-only endpoint location; absent means unconfigured. Never a browser/public variable. |
| `OPERATIONS_READ_TOKEN` | Optional secret paired with operational origin | Read-only private service credential; never forwarded to browser. |
| `OPERATIONS_GRAFANA_URL` | Optional approved HTTPS `/d/<uid>/<slug>` dashboard URL | Runtime link only; no credentials/query/fragment, no iframe, datasource request or availability claim. Exact loopback HTTP is local-only. Invalid values hide the link. |
| `FEEDBACK_OVERVIEW_ENABLED` | Optional runtime boolean, default false | Enables only the private current-rating view; requires the compatible API flag and token. No collection or training activation. |
| `OPERATIONS_SOURCE_MODE` | Omit in production | `fixture` labels synthetic local evidence; production must never substitute fixtures. |
| `PORT`, `HOSTNAME` | Image defaults 3000 and 0.0.0.0 | Retain defaults; health check targets 3000. |
| `NODE_ENV`, `NEXT_TELEMETRY_DISABLED` | Image sets production and 1 | Next/Better Auth product telemetry disabled. |

Configuration is read server-side at runtime; changes require a process restart, not an
image rebuild. No `NEXT_PUBLIC_*` configuration is needed for the backoffice. `.env.example`
is a schema of safe placeholders. Environment injection is supported; file-based secrets
must be injected as environment values by the platform, not custom application tooling.
Do not bake environment files into images or print values in logs/artifacts.

Host-scoped HttpOnly session cookies, Secure on HTTPS and SameSite=Lax, use no parent-domain
cookie sharing. Exact trusted-origin and provider state checks remain required. Explicit
account linking is available; implicit linking and open registration are disabled.
See [authentication](../explanation/authentication.md) for admission, invitations and revocation.

## Migration, storage and compatibility

Run the tested image with `node scripts/auth-migrate.ts` before admitting traffic.
It applies the official Better Auth migrations and the repository IAM SQL
(`migrations/0001_access.sql`, then `migrations/0002_audit.sql`) through the ledgered runner of
[ADR 0016](../decisions/0016-versioned-migrations.md): applied files are recorded in
`schema_migrations` and skipped, an edited applied file stops the run, and a database created
before the ledger is adopted on the first run (the files are idempotent). Use a dedicated
PostgreSQL connection, backup first and serialize migration execution in vps-ops. The
first migration is initial schema creation and `0002_audit.sql` extends the audit table
(new columns, nullable actor, append-only trigger; it is idempotent); multi-version migration/rollback compatibility
has not been validated. Image rollback does not reverse database migrations. Do not run
fixture-session or integration reset tools against production.
Coolify's generic pre-deployment command can run in the previous container. It is not
proof that the selected new-image migration was executed; vps-ops must orchestrate and
record an exact-digest one-off migration before readiness admission.

No persistent container data is required. PostgreSQL stores IAM records, sessions,
encrypted OAuth credentials and audit records; vps-ops owns encrypted off-server backup,
retention and restoration testing. Read-only root uses ephemeral `/tmp` and, when required
by Next assets, `/app/.next/cache` owned by UID/GID65532. The verified local/CI profile
uses 32 MiB tmpfs at each path (mode 0700), 512 MiB memory with no additional swap,
0.75 CPU, 128 PIDs, all capabilities dropped and no-new-privileges. Tmpfs usage counts
toward memory. The local log driver is bounded to 10 MB x 3 files and shutdown timeout
is 20s. These are tested starting limits, not a measured VPS capacity guarantee.
vps-ops owns the effective Coolify resource, restart and compatible logging policies.

BuildKit caches npm downloads without copying them into runtime. A deny-by-default
build-context allowlist excludes local configuration, test sessions and unrelated files.
The build adds only the authentication migration's dependency closure with published
`@vercel/nft`; the existing TypeScript 6 compiler API transforms TypeScript for tracing
only. Original erasable TypeScript runs on Node 24. Neither tracer nor compiler is shipped.
Unknown required imports fail packaging; reviewed optional pg drivers and disabled
instrumentation are narrow exceptions. `runtime-trace.json` records the added file count
and bytes. Production never installs dependencies or rebuilds on startup. Release metadata is
generated by CI outside the runtime image; the image contains only application and
migration requirements, not the publication helper or historical contract metadata.

The backoffice owns `/api/auth/*`, `/api/operations`, `/api/health` and `/api/ready`.
**Do not route all `/api/*` to FastAPI on the backoffice origin.** At the proposed `https://assistant.gonzalomartinperez.com` origin, route only
`/api/v1/*` to FastAPI, preserving its prefix; all other application paths belong to
Next. Never publish `/internal/ops/*`. Portfolio requests remain cross-origin and need
the API's exact credentialed CORS/CSRF policy. vps-ops verifies this route selection. No iframe is required. Backoffice responses deny
framing and exclude shared caches. Effective Coolify/proxy headers must preserve these
policies without exposing private operational routes.

The consumed private operations schema/example revision is
`d30d36857c9053693c7817d967a7b38b97d9f12a`. Its provenance and generated types live
in `contracts/assistant-api/`. PBO-M3-10 removed the historical public-chat snapshot.
See [API procedure](../how-to/refresh-contract.md).
Current browser acceptance uses deterministic operational fixtures; deployed OAuth/API
pairing remains a separate vps-ops gate.
The adapter uses no-store, a five-second timeout, no redirects, bounded UTF-8 JSON and
strict field validation. Browser responses never include raw backend errors.

## Network, logging and acceptance

Required outbound access: private IAM PostgreSQL, Google/GitHub OAuth endpoints and the
future private operations API. No model-provider key or direct model call belongs here.
OpenTelemetry collectors/storage and shared monitoring are vps-ops/API responsibilities.
Operational payloads must exclude prompts, answers, credentials and arbitrary attributes.
Next/pg errors use generic safe messages; no request-body/session logging is added.
Proxy logs must redact invitation tokens and OAuth callback query strings, and never
capture cookies, authorization headers or provider callback bodies.

Smoke the exact digest: apply migrations to an isolated test database; verify health and
readiness, anonymous redirects and 401s; establish a signed fixture session; check owner
and viewer permissions, static assets, unavailable operational state and safe refresh.
Then verify real Google/GitHub callbacks over HTTPS, exact origins, session expiry,
revocation, effective cache/framing headers and graceful restart through Coolify.
Fixture sessions are credentials: private ignored files only, never uploaded as artifacts.

No VPS resource guarantee, live OAuth result or successful production deployment is
claimed. Remaining owner/ops decisions: approved origin, OAuth registrations, package
visibility, registry access, compatible digests, secret delivery, measured limits,
backup/restore evidence, migration recovery and proxy validation. Shared production
configuration is not maintained here. Historical chat proxy fixtures were retired after
verified native migration to the portfolio; immutable baseline evidence remains in Git.

## Monitoring integration ownership

The [container evidence](../verification/archive/container-readiness.md) records image footprint,
bounded synthetic workload, idle SIGTERM, dependency and OS scan results. CI scans all
runtime severities, retains the full report, and rejects HIGH/CRITICAL findings including
unfixed ones. Medium/low findings are visible, not waived by a clean npm audit. Rescan
the selected digest before production: vulnerability intelligence changes over time.
The vps-ops master handoff distinguishes application
evidence from API-owner and infrastructure work still required.

Prometheus/Grafana are approved design choices for private technical monitoring;
installation and effective access controls belong to vps-ops. The application neither
embeds Grafana nor connects browsers directly to a metrics datasource. An optional `OPERATIONS_GRAFANA_URL` exposes a reviewed dashboard link to authenticated
viewers. Its destination is not secret; Grafana must authenticate and authorize viewers
independently. The application makes no request to that URL. Leave it unset until approved.
Real dashboard data requires configuring the pinned private API summary; the durable
backend accounting ledger, not Prometheus counters, determines estimated spend/budget.
See [monitoring contract request](deployment-contract.md).

## Shared runtime baseline

See [runtime-baseline.md](runtime-baseline.md) for the2026-10-13 shared cohort and image
acceptance. Actual committed locks and Dockerfiles supersede historical version/size samples;
no production publication, deployment or live OAuth/provider check is implied.

## Shared project PostgreSQL artifact

The canonical database recipe is owned by
[API source 5d882dd](https://github.com/gonzalomartinperez/portfolio-assistant-api/blob/5d882dd417e9bdcf5b6ec1c864be31a9a27c57d3/infra/docker/postgres/Dockerfile).
It supplies PostgreSQL18.6 and portable pgvector0.8.7 on immutable Alpine3.24,
with UID/GID70. The API also owns the unchanged bootstrap and HBA resources;
this repository retains its IAM migrations and grants. Private vps-ops confirmed
replacement source ownership before the two legacy IAM recipe files and their
Dependabot discovery were retired. This is not production artifact selection.
There is one vector-capable engine per production project, with separate assistant
and IAM databases and roles; no second IAM-only engine is introduced.
The persistent parent mount is `/var/lib/postgresql`, PGDATA `/var/lib/postgresql/18/docker`.
Initialize only a NEW volume's ownership before nonroot startup; no automatic recursive
repair or reuse of PostgreSQL17 or Debian-owned data directories. Existing data needs separately verified
logical migration/restore, libc/locale/collation review and independent IAM secret recovery.

Production database provisioning (roles, volumes, recovery drills, resource limits) is owned by
the API's canonical recipe and private vps-ops. Production runtime roles must not use a
fixture's superuser privileges.

CI no longer clones or builds the API repository (master plan PBO-M1-4). Integration tests
start a throwaway, digest-pinned `postgres:18.x-trixie` container with Testcontainers
(`scripts/postgres-image.ts`), provision restricted IAM roles that mirror the
production shape, apply this repository's migrations and `runtime-grants.sql`, and assert the
runtime role cannot inherit owners, run DDL or exceed its pool. The container and browser jobs
use the same digest as a job-scoped service container on a private network with no published
port. These fixtures are ephemeral test infrastructure, not a production artifact: they hold
only public synthetic values, so scanner findings in the test image (for example the unfixed
Debian libxml2 issue below) do not gate them. The application image keeps its all-HIGH/CRITICAL
gate.

The original Debian image remains rejected as a production IAM artifact for CVE-2026-6653; its
[hosted failure and bounded diagnosis](../verification/archive/iam-postgres-security-2026-10-18.md)
are preserved. The replacement's [source and acceptance handoff](../verification/archive/shared-postgres-adoption-2026-10-18.md)
separates API verification from this repository's exact-image/66-browser acceptance.
Alpine3.24 main support ends2028-06-01, independently of PostgreSQL18's support
window; community packages have their own shorter cadence. No LTS or zero-vulnerability
claim follows from the base choice. Publication, live OAuth, cross-distribution
data migration and production selection remain separate requirements.

## Optional private product counts

`PRODUCT_ANALYTICS_ENABLED=false` (runtime boolean) gates only the `/analytics`
server-side read. Enable with exact `true` only for separately approved testing.
The existing private API origin/token are reused; no new service, persistent path,
IAM migration or public endpoint is added here. API migration 007 is separate.
See [product analytics](../explanation/product-analytics.md) and [privacy limits](../explanation/privacy-review.md).
Public collection and production rollout remain independently disabled.

## Canonical project identity

Repository `gonzalomartinperez/portfolio-backoffice` retains GitHub ID1389594043.
See [ADR006](../decisions/0006-project-backoffice.md). Health `application` still reports
`portfolio-assistant-backoffice` for compatibility. Cookie/authentication names,
IAM tables, persistent data, environment variables, ports and planned hostnames are
unchanged. A repository rename does not migrate infrastructure or authorize a new
registry package; visibility/access/digests must still be approved independently.

## Deployment authorization and vulnerability policy

Owner decision, 2026-10-19: dependency/image CVEs are advisory for deployment,
not a deployment veto. Preserve findings, maintenance priorities and original
failed scanner receipts; do not describe the stack as clean or repaired. Existing
source CI is unchanged. Artifact identity, inventory completeness, secret handling,
health, ports and data safety remain mandatory technical checks. The VPS is not yet
purchased/provisioned and future owner activation is required. vps-ops/Coolify owns
production selection and execution; neither publication nor deployment is enabled.
This policy does not relabel historical acceptance or replace runtime verification.

Owner decision, 2026-12-07 (G7): for the image built from this repository the blocking
Grype gate in source CI (`--only-fixed --fail-on high`, with dated ignores that carry a reason)
replaces the word "advisory": a fixable high or critical finding fails the build. The
paragraph above still describes deployment authority, which stays with the owner and vps-ops.

## Optional feedback summary

See [rating semantics and compatibility](../explanation/feedback-and-improvement.md). The consumed
schema is pinned to API `bb36012eef55e85f7e0cf78df1845f38ef13da63`; the independent
operations and product contract pins remain unchanged. Set
`FEEDBACK_OVERVIEW_ENABLED=true` on both compatible applications only after approval.
This is an aggregate-only read using the existing private token/origin. It adds no
migration, persistent path, service, host port or provider access. The API's Neo4j
findings remain documented and advisory for deployment under the current owner
policy above. Source CI does not imply production acceptance or activation authority.

## Optional project-scoped PostgreSQL allocation

The API-owned application bootstrap is committed at
[`dc49b8ef2750af0d3e306e9a9958b819b07f6690`](https://github.com/gonzalomartinperez/portfolio-assistant-api/blob/dc49b8ef2750af0d3e306e9a9958b819b07f6690/docs/adrs/005-project-postgres-consolidation.md).
It prepares a common engine with **separate** `portfolio_assistant` and
`portfolio_iam` databases. This is a local application compatibility handoff,
not approval to replace production resources. Keep this repository's legacy
PostgreSQL fixture recipe until vps-ops accepts the replacement.

Use `portfolio_iam_migrator` only for the explicit image task:

```sh
# Deliver the migrator URL via a protected environment/secret file, never argv.
node scripts/auth-migrate.ts --project-grants
```

The same `BACKOFFICE_DATABASE_URL` variable points to the migrator for this one-off
task and to **`portfolio_iam_runtime`** for the normal server. No new public build
variable or secret format is introduced. The CLI executes the official Better
Auth migration and repository access migration, then applies the exact
`migrations/runtime-grants.sql` resource from the image. Runtime has DML on seven
named tables (including the database-backed `rateLimit`), `SELECT, INSERT` only on
`backoffice_access_audit` and `USAGE` on its sequence;
it has no owner membership, DDL, TEMP or cross-database CONNECT. It cannot migrate.
Do not grant all tables or use the provisioning identity to run the web server.
The shared PostgreSQL needs the updated `runtime-grants.sql` applied by the cluster owner
(vps-ops) together with migration `0002_audit.sql`: the file revokes the former
`UPDATE, DELETE` on the audit table, so re-applying it on an existing database narrows the
grant. Until it is applied the previous grants remain, and the trigger from `0002_audit.sql`
still rejects row rewrites.

A local dual-application proof ran the existing fake-OAuth membership/revocation
flows against this restricted runtime, tested its actual five-connection pool,
and recovered both databases independently and into a fresh cluster. API owns
that maintained fixture runner; this source checkout remains an explicit input,
not a runtime cross-repository import. Source/fixture evidence and remaining
production gates are recorded in the pinned ADR. Reapply exact grants after
logical restore and review every new migration's required object privileges.

Origin and CSRF enforcement are explicitly enabled even when Better Auth detects
a test environment. Test fixtures do not authorize live OAuth or production TLS.
