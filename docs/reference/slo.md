# Service level objectives

Status: **targets and measurement definitions only. No live collector, dashboard or alerting
exists.** The live observability stack (log shipping, OpenTelemetry, SLO dashboards on the VPS)
is owner-gated (master plan gate G6) and owned by the private `vps-ops` repository. Nothing here
is a measured result; until a collector exists these numbers are unavailable, never zero.

## Signals available today

- `GET /api/ready`: 200 with `"status":"ready"` when a database round trip succeeds, 503 with
  `"status":"unavailable"` otherwise (the body also carries build metadata and `schema_version`). It
  carries no secrets and is safe for an external probe.
- Structured JSON logs from `src/server/log.ts`, one line per event on stdout (debug, info) or
  stderr (warn, error): `timestamp`, `level`, `msg`, plus fields such as `component` and `route`.
  Emails, tokens, cookies and secrets are redacted by key and by pattern. Today the lines that
  carry a `request_id` are the readiness warnings; other call sites log without one.
- `x-request-id` on every response served through the proxy. It lets a caller quote the id of a
  failed `/api/ready` call and find the matching warn line. The proxy always generates the id and
  overwrites any inbound `x-request-id` (`src/proxy.ts`, ADR 0017, threat model T24), so a client
  cannot choose it; it is still a correlation hint, not evidence. It is **not** joined to the audit trail:
  `backoffice_access_audit.request_id` still holds an id the auth hooks generate themselves, and
  unifying the two is future work (the proxy id format already fits that column's CHECK).
- The `backoffice_access_audit` table: one row per sign-in, admission, denial, link, sign-out and
  invitation or revocation event.

## SLO 1: readiness availability

| Field | Definition |
| --- | --- |
| Objective | 99.5% of readiness probes succeed |
| Numerator | probes to `/api/ready` that return HTTP 200 |
| Denominator | all probes to `/api/ready` (a timeout or connection error counts as a failure) |
| Window | rolling 28 days |
| Owner | repository owner (`gonzalomartinperez`); infrastructure side `vps-ops` |
| Measured from | an external prober hitting `/api/ready` once a minute (not built). Cross-check from logs: each failed probe emits one `warn` line `msg="readiness unavailable"` with `route="/api/ready"` and the probe's `request_id`; passing probes are not logged, so logs give the bad-event count only, and the denominator must come from the prober or the proxy access log. |

Error budget: 0.5% of 28 days is about 3 h 22 min of failed probes.

## SLO 2: access audit durability

| Field | Definition |
| --- | --- |
| Objective | 99.9% of access events are recorded in the audit trail |
| Numerator (good events) | rows written to `backoffice_access_audit` in the window |
| Denominator | numerator plus best-effort writes that failed (`level="error"`, `msg="audit write failed"`, `component="audit"`) |
| Window | rolling 28 days |
| Owner | repository owner |
| Measured from | numerator: `SELECT count(*) FROM backoffice_access_audit WHERE created_at > now() - interval '28 days' AND action IN ('sign-in','admission','denial','link','sign-out')`; bad events: count of the `error` log lines above. Transactional writes (invite, revoke) roll back with their change, so they cannot be lost silently and are excluded by the `action` filter. A sign-out is stored once per session (`ON CONFLICT DO NOTHING`), so a deduplicated repeat is neither a row nor a failure. |

## SLO 3: database connection stability

| Field | Definition |
| --- | --- |
| Objective | at most 1 database interruption per 24 hours, averaged over the window |
| Bad event | one distinct minute containing at least one log line with `level="error"`, `msg="database connection interrupted"`, `component="auth-runtime"`. The pool emits one line per failed idle client (up to 5), so raw lines overcount one incident. |
| Denominator | 24-hour periods in the window (a count-based objective, not a ratio of requests) |
| Window | rolling 7 days |
| Owner | repository owner; shared PostgreSQL belongs to `vps-ops` |
| Measured from | logs only. A rise here usually precedes a readiness failure in SLO 1. |

## What is not covered

Latency, error rate per route and per-user journeys need an access log or tracing; the proxy cannot
see the response status, so none of them is defined yet. Add them when the collector exists.
