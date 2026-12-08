---
status: proposed
date: 2026-12-06
decision-makers: planner (target-state ADR 0014, P0-5)
---

# ADR 0014: Append-only access audit as its own feature, and the store split

Proposed with PBO-M4-5b. It becomes accepted when the pull request that adds the `audit` feature
and the `auth/adapters/pg` modules is merged into `develop`.

## Context and problem statement

The access audit trail was made append-only for the runtime role by the audit migration (P0-5):
the runtime database role has `INSERT` and `SELECT` only, a trigger refuses `UPDATE`, `DELETE` and
`TRUNCATE` even for the table owner, and rows hold no email, token, IP address or user agent. The
code that writes it still lived inside the auth feature (`auth/adapters/audit.ts`), and the access
store (`auth/adapters/store.ts`) mixed membership, invitation, session and transaction handling in
one 250-line factory with a complexity-18 function. Audit is not an auth concern: sign-in, link and
sign-out events come from Better Auth hooks, and a future viewer of the trail or a second writer
should not have to import the auth adapters.

## Decision drivers

- A change and its audit row must commit or roll back together, so the writer must join the
  caller's transaction.
- The runtime role must stay append-only; nothing in the application may need `UPDATE` or `DELETE`.
- Behaviour, SQL and wire shape stay identical: this is a structural change.
- The architecture guards (`docs/explanation/architecture.md`, ADR 0007 for the folder layout) keep
  `domain` and `application` free of `pg` and platform globals, and keep adapters from importing
  presentation.
- No generic repository class, service locator or dependency-injection container.

## Considered options

1. Keep the audit code in `auth/adapters` and only split `store.ts` (rejected: leaves the audit
   coupled to one feature).
2. A new `features/audit` feature with a port and a PostgreSQL adapter, and `auth/adapters/pg`
   table-scoped modules that take the caller's connection (chosen).
3. One repository class per table that owns its own connection and transaction (rejected: the
   multi-table writes need one connection, and each repository would need to share it anyway).

## Decision outcome

Chosen option: 2.

- `features/audit/domain/audit-event.ts` holds the event vocabulary (`AuditAction`, `AuditIdentity`,
  `AuditEvent`), types only.
- `features/audit/application/audit-trail.ts` is the `AuditTrail<Tx>` port. `Tx` is the writer's
  transaction handle: the pure layers never name it, but a same-transaction write does need the
  caller's connection, so the PostgreSQL adapters instantiate the port with a pg connection
  (`AuditTrail<PoolClient>` in the access store). `record(tx, event)` joins the caller's transaction and its failure
  rolls the audited change back; `tryRecord(event)` is best effort for events that must never change
  an access decision (denials, sign-in, link, sign-out) and swallows a failed write after logging it
  without detail. The port also carries `requestId`, `emailOf` and `hasFurtherAccount`. The last two
  are identity lookups that read the Better Auth `user` and `account` tables; they stay on the trail
  because the sign-in, link and sign-out hooks that use them already hold it, and moving them to an
  auth-owned port is left for a later change.
- `features/audit/adapters` holds the PostgreSQL trail (`pg-audit-trail.ts`), the keyed actor hash
  (`actor-hash.ts`, HMAC-SHA-256 with a sub-key derived from the Better Auth secret and a fixed
  label) and the server-generated request id (`request-id.ts`, an inbound `x-request-id` is never
  trusted). The `INSERT` statement is unchanged and stays the only write the application makes.
- `auth/adapters/pg/membership-store.ts`, `invitation-store.ts` and `session-store.ts` are
  table-scoped functions over the caller's connection. `transaction.ts` is the only code that
  begins, commits and rolls back (`inTransaction`; a unit of work returns `Rollback` to roll back
  and still return a value, which keeps the "refuse, change nothing" admission paths).
  `pg/admission.ts` holds the admission decision (verified identity, then owner or single-use
  invitation) over those modules and returns refused, existing or admitted; it is not table-scoped
  and could move to `auth/application` behind a port later. `auth/adapters/store.ts` composes them and keeps `createAccessStore(pool, ownerEmail, audit)` and
  both ports unchanged. Owner recheck (`FOR UPDATE` on the owner's membership), single-use
  invitation consumption and session deletion on revocation happen in the same transactions as
  before.
- Retention: no automated purge is added. The runtime role cannot delete rows, so a purge would be a
  privileged job outside the application, and the retention period is an open owner decision (Q-L9
  proposes 90 days for approval). Until it is decided, rows are kept; they hold only a keyed hash,
  an opaque subject id and a request id.
- The migration trace allow-list in `scripts/prepare-runtime.ts` lists the new runtime files
  explicitly, as it did for the old two.

## Consequences

- Good: the audit has one home and a port, the access store has no function above the complexity
  ratchet, and the transaction boilerplate exists once instead of four times.
- Good: no behaviour change; the integration tests for admission, invitation, revocation and the
  append-only grants run unchanged against the same SQL.
- Bad: more small files in the migration runtime trace; forgetting one fails the image build and the
  `layout` unit test.
- Bad: `auth/adapters/store.ts` imports the audit port from another feature (a type-only import).
  No guard restricts adapter-to-feature imports today (G3 covers presentation only), so the rule
  "adapters may use another feature's `application` types only" is by review until a guard is
  added. Composition stays in `server/auth/runtime.ts`.
- Not done: a viewer for the trail, an export, and the retention job (owner decision).

## Confirmation

- `tests/unit/access-store-pg.test.ts`: the composed store issues the same statements in the same
  transaction order, commits or rolls back as before, refuses a non-owner actor, rolls back and
  rethrows when the audit write fails, and releases the connection on every path.
- `tests/unit/audit.test.ts`: the actor hash is keyed, stable and hides the identity; the
  request id is always server generated and stable per request.
- `tests/unit/access-store-list.test.ts`: `list` maps rows to the domain records.
- `tests/integration/auth.test.ts` (real PostgreSQL, CI `database` job): admission, single-use
  invitations, revocation with session deletion and the audit rows still hold, and the runtime role
  can append and read the trail but never rewrite it, even the table owner is refused.
- `tests/unit/guards.test.ts` (every file under `src/` passes the guards and the boundary check, so
  `features/audit` is covered without a dedicated fixture) and `tests/unit/layout.test.ts` (the
  runtime trace admits the reviewed files and rejects unlisted ones).
