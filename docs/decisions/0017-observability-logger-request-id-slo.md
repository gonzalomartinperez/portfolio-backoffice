---
status: proposed
date: 2026-12-06
decision-makers: planner (PBO-D13)
---

# ADR 0017: Observability: structured logger, request id and SLO definitions

Proposed with PBO-M3 D7 (pull requests #179 and #185). It becomes accepted when #185, which stacks
on #179, is merged into `develop`. This ADR describes the code as it stands on that stack; where
something is not built it says so.

## Context and problem statement

The audit scored observability lowest of all axes (D7). The application had one free-text
`console.error` call, no correlation id, no service level objective and nothing that kept an
email, token or connection string out of a log line. The backoffice is a small server on a shared
VPS: the log shipper, OpenTelemetry collector and dashboards belong to the private `vps-ops`
repository and are owner-gated (master plan gate G6), so the application can define signals and
objectives but cannot show measured results.

## Decision drivers

- A log line must never carry an email, token, cookie, secret or connection string, whatever a
  caller passes: redaction is the contract, not caller discipline.
- Logging must never throw into the caller, which is often an error handler.
- A failed request must be traceable from the id the caller sees to one log line.
- Targets must be honest: an objective without a collector is "unavailable", never zero.
- No new runtime dependency for what a 130-line module covers.
- The audit trail stays the system of record for access events; logs are operational.

## Considered options

1. A small in-repo structured logger plus a proxy-issued request id plus an SLO reference
   document (chosen).
2. A logging library (pino or similar) (rejected: a dependency whose redaction is path-based and
   opt-in, where the requirement is deny-by-default on key names and value patterns).
3. OpenTelemetry in the application now (rejected for this change: needs a collector the VPS does
   not run and an owner decision on telemetry egress; it can read the same `request_id` later).

## Decision outcome

Chosen option: 1.

- Logger (`src/server/log.ts`): one JSON object per line with `timestamp`, `level`, `msg` and the
  caller's fields; `debug` and `info` go to stdout, `warn` and `error` to stderr; `LOG_LEVEL`
  filters and defaults to `info`. Reserved keys cannot be overridden by a field. `child(fields)`
  binds fields such as `request_id`. It has no framework import, so every layer may use it, and it
  needs Node's `process`, so it is for the Node runtime (the Next 16 proxy runs on Node).
- Redaction is by key name (anything that looks like email, token, cookie, secret, password,
  authorization, key, session, hash, address or IP is replaced) and by pattern in every string,
  including the message (URLs with userinfo, emails, bearer tokens, JWTs, `key=value` credentials,
  long opaque strings). An `Error` is reduced to its name because messages carry SQL and identities.
  Depth, item count, string length and scanned input are bounded so redaction time cannot be
  attacked. The only value that survives the opaque-string rule is a `request_id` of the shape
  `[A-Za-z0-9-]{8,36}`.
- This module is the only log sink under `src/`: a unit test scans `src/` for any other `console`
  use, so a new sink needs a reviewed change.
- Request id: the proxy sets `x-request-id` on the forwarded request and on the response. The
  proxy always generates a fresh UUID and overwrites any inbound `x-request-id`, because no trusted
  upstream header policy is documented: a client could otherwise choose, replay or collide ids in
  the logs. If a trusted load balancer id is wanted later, that needs an explicit policy (which
  hop sets it, how the proxy strips it elsewhere) recorded here first. Server code reads it with `requestLogger()` in
  `src/server/request-id.ts` (outside a request, such as scripts and tests, there is no id and the
  logger omits it). Today the readiness route is the one caller that logs a line carrying it.
- The id is deliberately not joined to the audit trail: `backoffice_access_audit.request_id` holds an
  id the Better Auth hooks generate server-side and ignore any inbound header. Unifying the two is
  future work; the proxy id format (a UUID) already satisfies that column's `CHECK`.
- SLO reference (`docs/reference/slo.md`): three objectives, each with objective, numerator,
  denominator, window and owner: readiness availability (99.5% over 28 days), access audit
  durability (99.9%) and database connection stability (at most one interruption per day). It states
  that no collector, dashboard or alert exists, so the numbers are definitions, not results.
- OpenTelemetry, log shipping, dashboards and alert routing are not part of this decision. They are
  owned by `vps-ops` and wait for owner gate G6.

## Consequences

- Good: every operational line is single-line JSON with no identity, token or secret; a failed
  readiness probe is traceable by the id on its response; the SLO numerators and denominators are
  written down before anyone builds a collector.
- Good: the logger is dependency-free and testable, and redaction fails closed (over-redaction is
  accepted: a field named `key` or `session` is always hidden).
- Bad: only the readiness route, the pool error and the audit failure paths use the logger so far;
  most request paths still log nothing, so error rate and latency per route are not defined.
- Bad: the proxy cannot see the response status, so latency and error-rate SLOs need an access log
  or tracing from the VPS side.
- Bad: two correlation ids exist (proxy and audit) until they are unified.
- Bad: a second logging sink added "just for one call" would bypass redaction; the scan test is the
  only protection.

## Confirmation

- `tests/unit/log-redaction.test.ts`: the line shape, reserved keys, key-based and pattern-based
  redaction (including the bypass cases found in review), bounded redaction time, errors logged by
  name only, level filtering, child loggers and stream choice, and that `src/server/log.ts` is the
  only log sink under `src/`; a pool error is logged without its message or connection URL.
- `tests/unit/security-headers.test.ts`: the proxy generates `x-request-id`, replaces every inbound
  value (safe, forged or oversized), and returns it on the response and the forwarded
  request.
- `docs/reference/slo.md` is the definition under review; `npm run docs:check` verifies its links.
  There is no measured SLO result to confirm, by design, until gate G6 is decided.
