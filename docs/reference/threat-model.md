# Threat model

Scope: the authenticated operations backoffice as implemented on `develop` (2026-12-05).
It states only controls that exist in code and that a named test or file proves. A threat
whose control is missing or only partly covered is marked **GAP** with the remaining work.
The requirement-level map is [security-controls.md](security-controls.md); the behaviour
is explained in [authentication](../explanation/authentication.md) and
[ADR 0015](../decisions/0015-csp-nonce-hsts-theme-cookie-invitation-token.md).

The model is a single-maintainer showcase review, not a penetration test. Live OAuth,
production TLS, reverse-proxy logging and the separately maintained assistant API are
outside this repository and need independent verification
([deployment contract](deployment-contract.md)).

## Assets

| Asset | Where it lives | Why it matters |
| --- | --- | --- |
| Operational read model (usage, errors, traces summaries) | Fetched server-side from the private assistant API; never stored here | Private operations data; no prompts, answers or credentials may appear in it |
| Operations read token (`OPERATIONS_READ_TOKEN`) | Server environment only | Grants read access to the private API |
| `BETTER_AUTH_SECRET` | Server environment | Encrypts stored OAuth tokens and derives the audit actor key |
| OAuth client secrets and provider tokens | Server environment; provider tokens encrypted in PostgreSQL | Account takeover if leaked |
| Sessions | PostgreSQL `session` table, HttpOnly cookie | Bearer proof of an admitted account |
| Membership and roles | `backoffice_member` (owner or viewer, `revoked_at`) | The only source of authorization |
| Invitation tokens | Bearer link (64 hex); only the SHA-256 digest is stored | Allows one admission of one invited email |
| Audit trail | `backoffice_access_audit`, append-only | Accountability for access changes and denials |

## Actors

| Actor | Capability assumed |
| --- | --- |
| Anonymous internet user | Reaches public routes and the OAuth entry points; can send arbitrary requests |
| Authenticated stranger | Holds a valid Google or GitHub account that was never invited |
| Invited viewer | Reads operations; cannot invite or revoke |
| Owner | The configured, provider-verified owner email; manages access |
| Network attacker | Can observe or alter traffic if TLS is not enforced by the outer layer |
| Malicious or compromised upstream | The assistant API (or a proxy in front of it) returns hostile payloads |
| Supply-chain attacker | Publishes a poisoned dependency or action |

## Trust boundaries

1. Browser to the application (`src/proxy.ts`, route handlers, Server Actions). Everything
   from the browser is untrusted, including cookies and `X-Forwarded-*` headers.
2. Application to the identity providers (Google, GitHub) through Better Auth. The provider
   asserts identity; the application still decides membership.
3. Application to PostgreSQL through a role without DDL. Schema changes use a separate
   migrator identity, never application startup.
4. Server to the private assistant API (`createOperationsHttp`). The response is untrusted
   and validated against the committed contract snapshot before it reaches a component.
5. Server components to client islands. Only allowlisted fields cross it
   (`tests/unit/dto-leak.test.ts`).
6. The TLS-terminating reverse proxy (owned by vps-ops, outside this repository) to the
   application. The proxy configuration is not verifiable here; `scripts/test-proxy.ts`
   is a loopback-only test double for local and browser runs, not a production component.

## STRIDE

The proof column names the test or file that pins the control. Where the test covers only
part of it, the status says so.

### Sign-in and OAuth

| ID | Category | Threat | Mitigation | Proof | Status |
| --- | --- | --- | --- | --- | --- |
| T1 | Spoofing | Sign in as the owner with a look-alike identity | Owner is the configured email and must be provider-verified; first arbitrary user is not owner | `src/features/auth/adapters/store.ts` (`admitInTransaction`); `tests/integration/auth.test.ts` | Mitigated |
| T2 | Spoofing | Unverified provider email is admitted | Admission and session reads require `emailVerified` | `tests/unit/authz-matrix.test.ts` (principal `unverified`); `tests/integration/auth.test.ts` | Mitigated |
| T3 | Spoofing | Account takeover by implicit linking of a second provider | `disableImplicitLinking: true`; linking is explicit and owner-initiated | `tests/unit/better-auth-advisories.test.ts` | Mitigated |
| T4 | Tampering | OAuth callback state forged or replayed (login CSRF) | State stored in the database; a mismatched state is rejected | `tests/integration/auth.test.ts` (invalid state), `tests/unit/better-auth-advisories.test.ts` | Mitigated |
| T5 | Spoofing | Password login or open registration used to bypass invitation | `emailAndPassword.enabled: false`; user creation requires owner email or a matching invitation | `tests/unit/better-auth-advisories.test.ts`; `tests/integration/auth.test.ts` | Mitigated |
| T6 | Repudiation | A user cannot be tied to a sign-in or refusal | Audit rows with `request_id` and keyed `actor_hash` | `tests/unit/audit.test.ts`; `tests/integration/auth.test.ts` | Mitigated |
| T7 | Information disclosure | Callback error text or provider detail reaches the user | Denied provider callbacks (400 or 403) redirect to `/sign-in?error=access`; handler failures return a fixed 503 body | `tests/unit/auth-callback.test.ts` (redirect only); `src/app/api/auth/[...all]/route.ts` | Mitigated; the 503 body is not asserted by a test |
| T8 | Denial of service | Credential or flow flooding of auth endpoints | Better Auth rate limit, 30 requests per 60 s, stored in the database | `tests/unit/better-auth-advisories.test.ts` (configuration only) | Partial: per-IP library limit only, no lockout or alerting, behaviour behind the proxy not tested |
| T9 | Spoofing | Account that already authenticated at the provider skips a second factor | Strength of authentication is the provider's; the application neither requires nor checks MFA | None | **GAP** (accepted: delegated to Google and GitHub) |

### Invitation tokens

| ID | Category | Threat | Mitigation | Proof | Status |
| --- | --- | --- | --- | --- | --- |
| T10 | Information disclosure | Token read from the database or logs | 32 random bytes; only the SHA-256 digest is stored; logs hold static literals only | `src/features/auth/adapters/store.ts`; `tests/unit/log-redaction.test.ts` | Mitigated |
| T11 | Information disclosure | Token leaks through history or `Referer` after the landing request | Redirect drops the query, token moves to an HttpOnly cookie, `no-referrer` and `no-store` on the landing response, set by the proxy as well | `tests/unit/security-headers.test.ts`; `tests/browser/csp.spec.ts`; `tests/integration/auth.test.ts` | Mitigated |
| T12 | Information disclosure | Token visible in the query string of the one landing request (access logs, copy of the link) | Accepted in ADR 0015; log redaction of the query is required of the proxy | ADR 0015 only; proxy logging is not testable here | **GAP** (residual, owner-verified at deployment) |
| T13 | Elevation of privilege | Token reuse or use by another email | Single atomic consume bound to the exact invited, verified email; 48 hour expiry; revoked and expired fail closed | `tests/integration/auth.test.ts` | Mitigated |
| T14 | Tampering | Malformed token reaches SQL or the cookie | Only `^[a-f0-9]{64}$` accepted at landing and when read back; queries are parameterized | `tests/unit/auth-config.test.ts` (read-back only); `src/app/access/invitation/route.ts` | Mitigated; the landing check has no direct test |

### Membership and roles

| ID | Category | Threat | Mitigation | Proof | Status |
| --- | --- | --- | --- | --- | --- |
| T15 | Elevation of privilege | Viewer, revoked member or stranger reaches a protected page, action or API | Every page, action and handler calls its guard first; live membership is read on each request, cookie cache disabled | `tests/unit/authz-matrix.test.ts` with `tests/security/authz-matrix.ts` | Mitigated |
| T16 | Elevation of privilege | Viewer invites or revokes | Use cases reject non-owners; the store re-locks the owner row in the same transaction | `tests/unit/manage-access.test.ts`; `tests/unit/properties.test.ts`; `tests/integration/auth.test.ts` | Mitigated |
| T17 | Elevation of privilege | Owner locks themselves out or the owner role is revoked | Revocation only matches `role='viewer'`; the owner revoke attempt throws | `tests/integration/auth.test.ts` | Mitigated |
| T18 | Tampering | Cross-site forged request to a mutation | Better Auth origin and CSRF checks explicitly enabled; Server Actions keep Next's same-origin check | `tests/integration/auth.test.ts` (403 for a foreign origin); `tests/unit/authz-matrix.test.ts` | Mitigated |
| T19 | Elevation of privilege | Session survives revocation | Revocation deletes the member's sessions in the same transaction; access is rechecked per request | `tests/integration/auth.test.ts` | Mitigated |
| T20 | Elevation of privilege | Stolen session stays valid indefinitely | Sessions expire after 8 hours of inactivity-extended use (`updateAge` 1 hour slides the expiry); there is no absolute maximum lifetime and no session list or global revoke for users | `tests/unit/better-auth-advisories.test.ts` (configuration) | **GAP** (no absolute lifetime) |
| T21 | Elevation of privilege | Component kit or fixture tooling exposed in production | Kit page returns not found unless fixture flag or dev; fixture session tool needs a loopback origin and a `test`/`fixture` database name | `tests/unit/kit-guard.test.ts`; `tests/unit/fixture-safety.test.ts` | Mitigated |

### Audit trail

| ID | Category | Threat | Mitigation | Proof | Status |
| --- | --- | --- | --- | --- | --- |
| T22 | Tampering | Rewrite or delete audit history | Runtime role has `SELECT, INSERT` only; trigger rejects `UPDATE` and `DELETE` for every role (the owner or a superuser could still drop the trigger) | `tests/integration/auth.test.ts` (runtime role and owner trigger); `migrations/0002_audit.sql` | Mitigated (`TRUNCATE` stays an owner-only maintenance action) |
| T23 | Repudiation | Owner action succeeds without a record | `invite`, `revoke-*` and `admission` are written in the same transaction; failure rolls back | `tests/integration/auth.test.ts` (failed admission audit rolls back) | Mitigated |
| T24 | Repudiation | Forged correlation id | `request_id` is server generated (audit trail and log lines); inbound `x-request-id` is overwritten by the proxy | `tests/unit/audit.test.ts`; `tests/unit/security-headers.test.ts` | Mitigated |
| T25 | Information disclosure | PII in audit rows | HMAC actor hash with a derived sub-key; no email, token, IP or user agent stored | `tests/unit/audit.test.ts`; `tests/integration/auth.test.ts` | Mitigated |
| T26 | Repudiation | Some events unrecorded | `account_not_linked` refusals, scope re-links and `/revoke-session(s)` are not audited; denial, sign-in, link and sign-out are best effort | Documented in the authentication page | **GAP** (scheduled for M4) |
| T27 | Tampering | Audit and application share one database, so a database compromise rewrites both | No separate log sink | None | **GAP** (accepted for a showcase) |

### Browser content, CSP and HSTS

| ID | Category | Threat | Mitigation | Proof | Status |
| --- | --- | --- | --- | --- | --- |
| T28 | Tampering | Injected markup executes script | Per-request nonce CSP with `strict-dynamic`; no `unsafe-inline` for scripts; React escaping; the inline theme script was removed | `tests/unit/security-headers.test.ts`; `tests/browser/csp.spec.ts` | Mitigated |
| T29 | Tampering | CSS-based redress through style attributes | `style-src-attr 'unsafe-inline'` remains for React `style` props | ADR 0015, "Consequences" | **GAP** (accepted, bounded by `img-src`/`connect-src` `'self'`) |
| T30 | Spoofing | Clickjacking | `frame-ancestors 'none'` and `X-Frame-Options: DENY` on every matched response | `tests/unit/security-headers.test.ts` | Mitigated |
| T31 | Information disclosure | Downgrade to HTTP | HSTS (two years, `includeSubDomains`, no preload) and `upgrade-insecure-requests` from the configured https origin; an attacker-supplied `X-Forwarded-Proto` is not trusted | `tests/unit/security-headers.test.ts` | Mitigated for matched routes at the application layer (static assets are outside the matcher); TLS itself is the proxy's and unverified here |
| T32 | Information disclosure | Authenticated pages cached by browsers or shared caches | `Cache-Control: private, no-store` on matched routes | `tests/unit/security-headers.test.ts` | Mitigated |
| T33 | Information disclosure | Theme cookie tampered with | Value is parsed against `dark`, `light`, `system`; anything else renders the default | `tests/unit/theme.test.ts`; `tests/unit/document-theme.test.ts` | Mitigated |

### Private assistant API consumption and the contract snapshot

| ID | Category | Threat | Mitigation | Proof | Status |
| --- | --- | --- | --- | --- | --- |
| T34 | Information disclosure | Read token reaches the browser | Token read only in server modules; the browser calls this application's `/api/operations`, which is membership guarded | `tests/unit/dto-leak.test.ts`; `tests/unit/authz-matrix.test.ts` | Mitigated |
| T35 | Tampering | Token sent to an attacker through a redirect or credentialed URL | Origin must have no credentials, path, query or hash; `redirect: "error"`; fixed path | `tests/unit/operations.test.ts` | Mitigated |
| T36 | Tampering | Hostile or oversized upstream payload (extra fields such as prompts or tokens, chunked bodies) | Strict validators reject unknown keys; body size bounded at 256 KB; JSON content type required; 5 second timeout (not asserted by a test) | `tests/unit/operations.test.ts`; `tests/unit/properties.test.ts`; `tests/unit/dto-leak.test.ts` | Mitigated |
| T37 | Tampering | The consumed contract drifts or is edited without review | Snapshot pinned by byte hash and API commit in a manifest; the check fails closed on changed, unlisted or missing files | `tests/unit/contract-manifest.test.ts`; `tests/unit/contract-consumer.test.ts` | Mitigated |
| T38 | Information disclosure | Upstream failure text shown to users | Failures map to fixed reasons; bodies are never echoed; absent metrics are "unavailable", never zero | `tests/unit/operations.test.ts` | Mitigated |
| T39 | Spoofing | Operator link redirected to an attacker | Grafana destination must be https (or loopback), no credentials or query, and match the dashboard path pattern | `tests/unit/operational-insights.test.ts` | Mitigated |
| T40 | Spoofing | The upstream authenticates the backoffice only by a shared bearer token with no rotation procedure in this repository | Token is held by vps-ops | None here | **GAP** (rotation and scope are owned by the API and vps-ops) |

### Proxy and test proxy

| ID | Category | Threat | Mitigation | Proof | Status |
| --- | --- | --- | --- | --- | --- |
| T41 | Spoofing | Client forges `x-nonce`, locale or forwarding headers | The proxy overwrites the nonce and CSP request headers and deletes any client locale header before rendering | `tests/unit/security-headers.test.ts` (fresh nonce per request); `tests/unit/document-locale.test.ts` | Mitigated |
| T42 | Spoofing | Security headers missing on some route | Matcher covers every page and route except static assets | `tests/unit/security-headers.test.ts` (matcher covers every enumerated route) | Mitigated |
| T43 | Elevation of privilege | The test proxy used as a production edge | `scripts/test-proxy.ts` binds `127.0.0.1`, forwards headers unchanged and adds no TLS or filtering | Comment and code in `scripts/test-proxy.ts`; production routing belongs to vps-ops | Mitigated by scope; no test asserts it is unused in production |

### Supply chain and secrets

| ID | Category | Threat | Mitigation | Proof | Status |
| --- | --- | --- | --- | --- | --- |
| T44 | Information disclosure | Secret committed to history or an ignored tracked file | Redacted current-file and history scans in CI | `tests/unit/secret-scanner.test.ts` | Mitigated |
| T45 | Tampering | Vulnerable Better Auth release | Exact pin with a floor test tied to advisories | `tests/unit/better-auth-advisories.test.ts` | Mitigated |
| T46 | Tampering | Vulnerable or poisoned dependency or action | `npm audit` in CI, daily vulnerability job, SHA-pinned actions, weekly Dependabot group, SBOM artifact | `.github/workflows/ci.yml`, `.github/workflows/vuln-daily.yml` | Partial: no CodeQL or zizmor; response time frames are in [SECURITY.md](../../SECURITY.md) |

## Residual risk summary

The open items are T9, T12, T20, T26, T27, T29 and T40 (gaps) and T8 and T46 (partial).
None is claimed as fixed. Each gap is repeated as a `gap` or `partially` row in
[security-controls.md](security-controls.md).
