---
status: proposed
date: 2026-12-06
decision-makers: planner (PBO-D3)
---

# ADR 0009: Composition root, typed environment and guards G1 and G2

Proposed with PBO-M4-1. It becomes accepted when the two implementing pull requests (#191 typed
environment module, #193 composition root and guards) are merged into `develop`.

## Context and problem statement

`process.env` was read in about nine files under `src/`, adapters were constructed inside route
loaders, and `src/app/access/page.tsx` read the store directly. Configuration was therefore
unvalidated, hard to test (every test stubbed the process environment) and nothing stopped a new
read from appearing. [ADR 0007](0007-canonical-server-composition.md) fixed the folder layout but
not who builds adapters or who may read the environment.

## Decision drivers

- One image must serve every environment, so values are read at request time, never inlined at
  build time.
- Missing or invalid configuration must surface as the existing "unavailable" responses, not as
  crashes or as invented zero metrics.
- Errors must name a variable, never print its content (tokens are secrets).
- The rule must be enforced by a check with negative fixtures, not by review.

## Considered options

1. A typed `src/server/env.ts` plus a composition root `src/server/container.ts`, with two
   architecture guards (chosen).
2. A dependency-injection framework (rejected: more machinery than two stateless HTTP adapters
   need; ADR 0007 rejected a context or store in the same spirit).
3. Validate the whole environment at process start and crash on failure (rejected: a missing OAuth variable must keep returning the sign-in "unavailable" response and
   the 503 readiness body, and every other missing value has a defined "disabled" meaning, so
   no start-up validation is adopted).

## Decision outcome

Chosen option: 1, because it needs no framework and the guards make the rule enforceable.

- `src/server/env.ts` is the only module under `src/` that reads `process.env`. It parses values
  into a typed `Env` (`readEnv(source)` is pure and takes any source, so tests pass an object
  instead of stubbing the process). Authentication configuration stays lazy and throwing, so an
  invalid variable still surfaces as "unavailable".
- `src/server/container.ts` is the composition root for the operations and analytics use cases.
  It builds the adapters from `Env` per call (the adapters are stateless HTTP clients) and the
  server loaders are thin wrappers over it. Pages and routes never construct an adapter.
  Authentication composition stays in `src/server/auth/session.ts`, which owns the memoized
  connection pool; the `/api/auth` handler body lives in `src/server/auth/handler.ts` so the
  route imports no adapter.
- **Guard G1**: `process.env` appears only in `src/server/env.ts`. The scanner understands the
  spellings that would hide a read (`process["env"]`, `globalThis.process.env`, destructuring,
  `node:process` imports and `require`, and bare `process` passed as a value).
  **Documented exception:** `src/proxy.ts` is allowed while the observability work
  (#179 logger, #185 request id) still edits that file. The exception is named in
  `PROCESS_ENV_ALLOWED`, a unit test fails if the entry stops matching a real read, and the entry
  is removed when the proxy reads through `env.ts`.
- **Guard G2**: files under `src/app/**` may not import infrastructure packages (`pg`,
  `pg-pool`, `better-auth`, `@better-auth`, `better-call`, `kysely`), a feature's adapters,
  application or domain layers, or `contracts/`, and computed imports are rejected. They reach
  the system through `server/*`, a feature's `presentation` or `entry`, and `shared/*`.
- `scripts/` keep their own environment reads; the guards cover `src/` only.

## Consequences

- Good: configuration has one typed entry point; tests construct an `Env` directly.
- Good: a new direct read or a route importing an adapter fails `npm run check`.
- Bad: `src/app/access/page.tsx` still reaches the store through `getAuthRuntime()` (allowed by
  G2 because the import is `server/auth/session`); moving it behind a use case is PBO-M4-3.
- Bad: the proxy exception is a known gap with an owner and a removal condition.
- Bad: the container is rebuilt per call; if an adapter ever holds a connection or cache it must
  be memoized the way the authentication runtime is.

## Confirmation

- `tests/unit/boundaries.test.ts`: negative fixtures fail for each G1 spelling and each G2
  violation, positive fixtures (`process.cwd()`, `typeof process`) pass, the exception must match
  a real read, and the whole-`src` scan finds no other violation.
- `tests/unit/env.test.ts`: the environment is read on every call, and authentication errors
  never carry values.
- `tests/unit/container.test.ts`: which flag enables which adapter, and that the origin and bearer
  token reach the upstream call.
- `git grep -c "process.env" -- src` lists `src/server/env.ts` (and `src/proxy.ts` until the
  exception is removed).
