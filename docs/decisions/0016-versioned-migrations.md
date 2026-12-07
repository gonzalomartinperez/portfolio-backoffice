---
status: proposed
date: 2026-12-06
decision-makers: planner (target-state section 8)
---

# ADR 0016: Versioned, ledgered, forward-only migrations

Proposed with PBO-M4-5. It becomes accepted when the pull request that adds the runner is merged
into `develop`.

## Context and problem statement

The repository IAM schema was applied by `scripts/auth-migrate.ts` as two hard-coded files
(`001-access.sql`, `002-audit.sql`) concatenated in one transaction on every run. Nothing recorded
which file had been applied, so a changed file was silently re-run, `/api/ready` reported a
hand-edited constant, and "from N-1" behaviour was only covered by one ad hoc integration test.
The migration command is also the deploy contract with `vps-ops`
(`node scripts/auth-migrate.ts`), so its entry point must not move.

## Decision drivers

- Keep the deploy command and the image layout stable (one entry, explicit pre-deploy run, never
  at container start).
- A migration that was applied must never run again with different content.
- Two concurrent runs must not interleave.
- A database created by the old runner must be adopted without data loss.
- No new runtime dependency and no generated JavaScript.

## Considered options

1. A small ledgered runner in `src/server/db/migrate.ts`, called by `scripts/auth-migrate.ts`
   (chosen).
2. A migration library such as node-pg-migrate or Drizzle Kit (rejected: a runtime dependency and
   its own schema model for two SQL files; Better Auth already owns the other half of the schema).
3. Keep the concatenation and add only a checksum file (rejected: still re-runs every file).

## Decision outcome

Chosen option: 1.

- Files are `migrations/NNNN_name.sql`, gap-free from `0001`. The old `001-access.sql` and
  `002-audit.sql` became `0001_access.sql` and `0002_audit.sql`; their content is unchanged apart
  from a comment. `migrations/runtime-grants.sql` is not a migration: it resets the runtime role's
  grants, needs cluster-provisioned roles and is re-applied on purpose with `--project-grants`,
  so it stays outside the ledger.
- The runner lists the files with literal `new URL(..., import.meta.url)` entries so the runtime
  trace copies each one into the image. A unit test fails when that list and the directory differ,
  and the readiness constant `SCHEMA_VERSION` (now `0002_audit`) is tied to the newest file by
  the existing health test.
- `schema_migrations(id, checksum, applied_at)` records each applied file with a SHA-256 of its
  content. Each pending migration runs in its own transaction together with its ledger row, in
  order. An applied migration whose content changed stops the run with an error; it is never
  re-run.
- One session-level advisory lock (`pg_advisory_lock`) is held for the whole run on a dedicated
  connection and released in `finally`.
- Forward-only: ids recorded by a newer release and unknown to the running code are reported and
  left alone, which is what expand/contract (N-1 compatible) releases need.
- Adoption: both files are idempotent, so the first run on a database created before the ledger
  re-applies them harmlessly and records them. Later migrations need not be idempotent.
- Serialization: one advisory lock wraps Better Auth's schema step, the ledgered files and the
  optional grants, on one dedicated, direct connection (a transaction-mode pooler would break a
  session lock). The lock has no timeout, as the old transaction lock had none.
- Checksums hash the file with CRLF and a byte-order mark normalized, so an autocrlf checkout does
  not look like an edit. An applied migration is never edited: a fix is a new migration.
  Recovery after an accidental edit on a development database is to restore the file; on a shared
  database it needs an owner decision before the ledger row is touched.
- Operator output: the command logs only counts (applied, already applied, newer than this
  release); ids and SQL never reach the logs.

## Consequences

- Good: re-running is a no-op, edits to history are caught, concurrent deploys serialize and the
  "from empty", "from N-1" and "pre-ledger" paths are tested.
- Good: the deploy command, image layout (`COPY migrations`) and `node scripts/auth-migrate.ts`
  contract are unchanged; only the file names inside the image changed.
- Bad: adding a migration touches the runner list, `structure-test.yaml` and the fixture in
  `container-runtime.test.ts`; forgetting the list fails a unit test and forgetting the trace fails
  the image build (the trace check compares against the files on disk).
- Bad: `CREATE INDEX CONCURRENTLY` cannot run inside the per-migration transaction, which matters for
  a future index migration.
- Note: `/api/ready` reports `schema_version` `0002_audit` (it was `002-audit`); vps-ops should read
  it as an opaque id.
- Bad: a migration that fails after partially applying outside a transaction (none today) would
  need manual repair; DDL here is transactional.
- Not done: `scripts/migrate.ts` as a separate entry (the Dockerfile copies only
  `auth-migrate.ts` and `prepare-runtime.ts`), and the `0003_invitation_limits.sql` index from the
  target state, which changes behaviour and belongs to its own change.

## Confirmation

- `tests/unit/migrate.test.ts`: the file list equals the directory, ids are gap-free `NNNN_name`,
  a fresh database applies in order inside the lock, N-1 applies only the missing file, an edited
  applied file is refused with the lock released, a failing file rolls back and records nothing,
  and unknown newer ids are reported.
- `tests/integration/auth.test.ts` (real PostgreSQL, CI `database` job): the ledger records each file
  once and a re-run changes nothing, a pre-ledger database is adopted without data loss, an edited
  applied file stops the CLI, and the N-1 re-run still keeps legacy audit rows and narrows the
  runtime grants.
- `tests/unit/container-runtime.test.ts`, `tests/unit/docker-layout.test.ts` and
  `infra/docker/app/structure-test.yaml`: the runtime trace and the image contain the runner and
  both files under the new names.
