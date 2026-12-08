# Backoffice architecture

The root page is a protected, dynamic Server Component. Server-only
`server/operations.ts` composes a bounded HTTP adapter and the application read.
Presentation receives allowlisted view data, never private URLs, tokens or diagnostics.

- `operations/domain`: pure operational models and available, unconfigured or unavailable results.
- `operations/application`: a small read port; no React, Next or concrete networking.
- `operations/adapters`: private HTTP policy, bounded UTF-8 JSON and explicit wire mapping.
- `operations/presentation`: server dashboard and intentional client preference controls.
- `feedback/*`: the assistant-feedback summary, split out of operations (own domain, read use case `getFeedback`, bounded HTTP adapter, Ajv validator, server presentation).
- `auth/domain`, `auth/application`: pure locale/access/permission policy (including the invitation status rule, with the clock passed in) and narrow access, directory (`listAccess`) and browser-session ports.
- `shared/metric`: `Metric<T>` (available or unavailable, never zero) and `ratio`, the only shared module the pure layers may import (guard test in `tests/unit/boundaries.test.ts`).
- `auth/adapters`, `auth/presentation`: PostgreSQL/SDK mapping and account UI.
- `audit/*`: the append-only access audit (event types, `AuditTrail` port, keyed actor hash, PostgreSQL trail).
- `server`: private configuration, the composition root and the Data Access Layer.
- `server/dal`: the only door to protected data (see below).
- `shared/ui`: owned semantic primitives.

Dependency tests inspect static, dynamic and type-only imports. Pure layers cannot depend
on frameworks/platform globals, and client components cannot import authentication
infrastructure. The native checker covers application, tooling, tests and generated routes.

Google/GitHub admission requires verified configured-owner or invited-viewer identity.
Every protected page, API and action checks live database membership; hiding a control
never authorizes an operation. IAM storage is separate from conversation data. Explicit
linking, atomic invitations and revocation are documented in [authentication](authentication.md).

Operational reads use no-store, bounded time/body, no redirects and safe failures. Missing
or rejected data stays unavailable. No model call, generation retry, transcript storage
or browser service token exists here. The [backend request](../reference/deployment-contract.md) records the original requirements.
The API now publishes a committed private contract, linked from README; production
configuration and paired authenticated-browser verification remain separate acceptance tasks.

[ADR 004](../decisions/0004-native-chat-and-private-operations.md) defines ownership. The portfolio
owns one native conversation feature for compact, maximized, mobile and page presentations.
Its verified implementation is committed at `7753d39`; 31 assistant unit/network checks
and 68 browser scenarios passed before the old chat and iframe were retired here.

Former implementation source and detailed streaming architecture remain available at
[frontend baseline aed8ea7](https://github.com/gonzalomartinperez/portfolio-assistant-backoffice/tree/aed8ea710c8b847ddc9066aaef5ce48d3793b494).
Historical screenshots remain labeled. Retired chat coverage now belongs to the portfolio;
backoffice authentication, operations, dependency policy and boundary checks remain here.

## Data Access Layer and action pipeline

`server/dal/` is where authorization is enforced, next to the data, so a layout check is never the
only gate. `session.ts` resolves the live session (`getSession`, memoized per request; the cookie
cache stays disabled) and `requireSession` redirects anonymous requests. `authorize.ts` exports
`authorize(permission)`: a live session whose role holds the permission, otherwise a redirect.
The permission lattice is pure domain code in `auth/domain/permissions.ts`. One loader per view
(`overview.ts`, `feedback.ts`, `analytics.ts`, `access.ts`) calls `authorize` first and then the container, so
pages and route handlers import `server/dal` for protected reads and never an adapter or the
store (guard G2 enforces the page side from PBO-M4-6). `check(permission)` is the non-redirecting
form for route handlers, which answer 401, 403 or 503 instead of redirecting; `getSession` is
memoized per React render only, so routes and actions look the session up once more, which is safe
because the use case rechecks membership inside the write transaction. The lowest-level readers (`server/operations.ts`, `server/analytics.ts`) stay free of
session logic so their payload and privacy tests keep running without a session.

Every Server Action follows one pipeline: validate input, `await authorize(permission)`, call the
use case (which still rechecks the owner inside the write transaction), then revalidate. Guard
G9 (`scripts/check-actions.ts`, `tests/unit/action-pipeline.test.ts`) enumerates the `"use server"`
modules and fails when an exported action does not `await authorize(...)` as a top-level
statement, with negative fixtures for the skipped, conditional, un-awaited and impostor forms.

## Guards G2 to G10

`scripts/guards.ts` holds the rules that are not about layers, run for every file under `src/` by
`check-boundaries.ts` and tested with negative fixtures in `tests/unit/guards.test.ts`. G2: pages and
routes import protected data only from `server/dal` (plus typed settings, build info, the kit switch,
the auth route body and the session request helpers; never `getAuthRuntime`). G3: a presentation file
imports another feature only through its `entry`. G4: server code and adapters never import
presentation (the report selection helper moved to `analytics/application`). G5: `pg`, `better-auth`,
`ajv` and `recharts` stay in their layers. G6: only an allowlisted set of files declares
`"use client"`, and presentation files over 200 lines are ratcheted. G8: every non-builtin import is a
declared package. G10 counts colour literals per file (report mode, ratcheted; the token pipeline in
M4-7 drives it to zero). `quality/ratchets/guards.json` holds the two ratchets, which only fall.
Relative imports may climb one level; deeper ones use the `#server/*`, `#shared/*` and `#features/*`
subpath imports (`package.json` `imports`, resolved by TypeScript 7 with no extra config).
`noImplicitOverride` is on.

## Access management without framework coupling

`auth/domain/access.ts` owns access values, revocation targets and email policy.
`auth/application/manage-access.ts` owns invitation/revocation operations and the narrow
`AccessManagementPort`. They import neither React/Next nor Better Auth, PostgreSQL,
FormData, environment variables or concrete adapters. Discriminated outcomes distinguish
success, invalid input, forbidden access and unavailable persistence.

`server/auth/actions.ts` is a Next transport boundary: authorize against live membership, decode FormData,
call the injected operation, format the approved invitation destination and revalidate
only after success. `server/auth/session.ts` / `server/auth/runtime.ts` compose the session and PostgreSQL
adapters. `auth/adapters/store.ts` implements the port structurally and reauthorizes the owner inside
each write transaction. An actor snapshot or a use-case check never replaces that check.
OAuth admission, single-use invitations, audit writes and session deletion remain atomic.
The store composes three table-scoped modules under `auth/adapters/pg/` (`membership-store`,
`invitation-store`, `session-store`) that take the caller's connection, `admission.ts` (the admission decision) and `transaction.ts`,
the one place that begins, commits and rolls back. The access audit is its own feature,
`features/audit`: a port in `application`, event types in `domain` and the PostgreSQL trail with the
keyed actor hash in `adapters` ([ADR 0014](../decisions/0014-append-only-access-audit-feature.md)).
No generic repository class or service locator is introduced.

```mermaid
flowchart LR
    ACTION[Next Server Action] --> USECASE[Access application operations]
    USECASE --> DOMAIN[Pure access policy and values]
    STORE[PostgreSQL access adapter] --> PORT[Application-owned port]
    USECASE --> PORT
    ROOT[Server composition] --> ACTION
    ROOT --> STORE
```

## Architectural CI contract

`npm test` runs dependency tests in the existing required static job. The AST guards
cover every feature core, static/dynamic/type-only and import-equals dependencies in `.ts`, `.tsx`, `.mts` and
`.cts`,
relative paths, cycles and transitive client-to-server imports. Explicit `use server`
modules with async-only runtime exports are RPC boundaries; traversal stops there,
while invalid value exports remain private. Next independently validates exports.
The production build still enforces `server-only`. Pure application modules may not
perform direct browser/environment/network access; adapters may not import feature
presentation or entry composition. Negative fixtures exercise the actual checker.

Every collected source file must have an explicit placement, even when it has no
imports. Feature files belong to `domain`, `application`, `adapters`, `presentation`
or an exact `entry.ts`/`entry.tsx` composition module (including `.mts`/`.cts`).
The other owned locations are `app`, `server`, `shared/ui`, `shared/http`,
`shared/accessibility` and the exact `src/proxy.ts` framework entry. Unknown roots,
feature layers and shared groups fail both the per-file and graph checks. Adding
a location requires an intentional classifier update and positive/negative probes;
renaming an adapter directory cannot silently remove its dependency checks.

These checks are a regression guard, not a sandbox or a substitute for authorization
and behavioral review. Computed imports in pure/presentation layers are rejected;
module-graph resolution supports relative imports and the conventional @/ source
prefix, including negative fixtures. No path alias is needed by runtime source.
Adding aliases/reexports or a new composition mechanism requires corresponding guard
coverage. Client code must never receive secrets even when its import graph is valid.
See [engineering coordination](../master-plan/README.md) for standards and ownership.

Owned source still prefers `.ts`/`.tsx` per CONTRIBUTING; the guard and primary checker
cover `.mts`/`.cts` defensively so an alternate TypeScript module suffix cannot evade CI.

## Project-wide composition

[ADR006](../decisions/0006-project-backoffice.md) establishes the canonical project name and
website/assistant separation. `analytics` owns its domain, read port, validated
adapter and presentation; `operations` remains assistant execution/availability.
The server route composes both after live authorization and runs their reads in
parallel. No browser/service-token or domain/generated-schema boundary is relaxed.

## Browser session and migration composition

The small client entry in `features/auth/entry.tsx` wires three auth controls to a
`BrowserSessionPort`. The SDK adapter maps unknown results to success/failure and
owns reviewed callback paths; views retain pending/error rendering. No raw SDK
error reaches the UI and no generation or authentication retry is introduced.
Server routes pass serializable locale/label props only.

`src/server/auth/config.ts` and `runtime.ts` are private but CLI-safe: the migration
script must import them with plain Node, without `next/headers` or `server-only`.
Request-specific session composition retains its marker. AST checks enforce the
whole server directory even when its files have no marker. The runtime trace
allowlist admits only config/runtime, the access store/domain and existing SQL;
request modules, views and fixture-session tooling are excluded. No IAM SQL,
cookie namespace, database name or wire schema changes in this source move.

## Diagrams

| Question | Suitable view | Orientation |
| --- | --- | --- |
| Who calls what, across which boundary? | System context / components | Left-to-right for a short request pipeline |
| What happens in time? | UML sequence | Actors across; time down |
| Which decision or release gate follows? | Activity / flow | Top-to-bottom for long phases and gates |
| Which legal transition or relationship matters? | State / class UML | Match the actual model; avoid decorative taxonomy |

Cards identify components; dashed frames identify trust boundaries. Solid arrows are
requests/synchronization; dashed arrows return data. A two-ended arrow identifies a
read/lookup exchange. Labels carry meaning independently of color. Ownership, access
and missing observations remain explicit; no arrows imply automatic training, public
service-token access or production activation.

Review diagrams at full intrinsic size and in a 390px README context, in both themes.
Check text fits its card, connectors avoid labels, and alt text explains the flow without
depending on the figure. Inner documentation may render Mermaid; verify it on GitHub.
A graphical edit is documentation work, never authority to alter contracts or infrastructure.

## Trust boundaries

Solid arrows show requests or synchronization; dashed arrows show returned data.
Frames identify trust boundaries. This overview describes implemented responsibilities,
not production deployment or a security certification. [Diagram conventions](../explanation/architecture.md#diagrams) explain the symbols and review procedure.

<details>
<summary>Editable Mermaid source</summary>

```text
flowchart LR
    U[Owner or invited viewer] --> AUTH[Google / GitHub OAuth]
    AUTH --> IAM[(Private PostgreSQL IAM)]
    U --> PAGE[Protected Next.js server page]
    IAM --> GUARD[Live membership check]
    GUARD --> PAGE
    PAGE --> READ[Application read port]
    READ --> HTTP[Bounded private HTTP adapter]
    HTTP --> API[Project API · private status and product counts]
    API --> VIEW[Validated operational view]
    VIEW --> UI[Dashboard + accessible charts]
    UI --> U
```

</details>

Website counts use the same bounded server-only transport boundary and a separate
versioned contract. Product reads are default-off and are not public collection approval.
The backoffice server holds the operational read token. Browsers receive allowlisted view
data, never that token, an internal service URL or a raw backend error. Every protected
page, action and API checks current membership; hiding an action does not authorize it.

<details>
<summary>Editable Mermaid source · Dependency directions</summary>

```text
flowchart TB
    C[Server composition] --> P[Presentation · pages and controls]
    C --> T[Adapters · private HTTP validation]
    P --> A[Application · feature read ports]
    T --> A
    A --> D[Domain · feature models]
    C --> AUTH[Authentication · membership and sessions]
```

</details>

| Location | Responsibility |
| --- | --- |
| `src/features/operations/domain`, `application` | Pure models, explicit available/unconfigured/unavailable results and a small read port. |
| `src/features/operations/adapters`, `presentation` | Bounded transport, wire mapping, dashboard and intentional client controls. |
| `src/features/analytics` | Pure product-count models, a private read port/adapter and accessible project summary/detail views. |
| `src/features/auth`, `src/server/auth`, `migrations` | Pure access/session ports, OAuth and membership adapters, private composition and explicit IAM migration. |
| `src/shared/ui`, `docs/design-system.md` | Owned primitives and portfolio-aligned tokens, variants, themes and localization. |

Architecture tests cover static, dynamic and type-only imports and server/client boundaries.
Missing metrics never silently become zero. The UI displays configured usage estimates,
not invoice totals; availability does not certify the paid model provider.
