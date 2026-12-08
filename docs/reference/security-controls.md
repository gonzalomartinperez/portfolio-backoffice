# Security controls map (OWASP ASVS 5.0.0, level 2)

This maps the backoffice on `develop` (mapped 2026-12-05; the file and test references are re-checked by `npm run docs:check`, the claims are not re-audited since) to the chapters of the OWASP Application
Security Verification Standard that apply to it. The standard version is **5.0.0** (tag
`v5.0.0_release`, the current stable release; the 4.0.3 numbering differs and is not used).
The target is level 2, as named in the master plan. Requirement texts are paraphrased from
`OWASP_Application_Security_Verification_Standard_5.0.0_en.csv`.

This is a self-assessment by the maintainer, not a certification. Only controls present in
code are marked `met`. Statuses: `met`, `partially`, `n/a` (not applicable, with the reason)
and `gap` (not implemented). `npm run docs:check` fails when a `tests/...` path below does not exist (`scripts/docs-test-references.ts`); that proves the file exists, not that it covers the row, so the Evidence column says what each test pins.
The threat behind each row is in [threat-model.md](threat-model.md).

ASVS 5.0 renamed and renumbered the chapters. This map uses these: V1 Encoding, V2
Validation and Business Logic, V3 Web Frontend Security, V6 Authentication, V7 Session
Management, V8 Authorization, V10 OAuth and OIDC (client role), V12 Secure Communication,
V13 Configuration, V14 Data Protection, V15 Secure Coding and Architecture, V16 Security
Logging and Error Handling.

## V6 Authentication and V10 OAuth client

| Req | Control | Status | Evidence | Test |
| --- | --- | --- | --- | --- |
| V6.1.3, V6.3.4 | Every authentication pathway is documented and there is no undocumented one (Google, GitHub only; no password, no open signup) | met | `src/server/auth/runtime.ts` (`emailAndPassword.enabled: false`); [authentication](../explanation/authentication.md) | `tests/unit/better-auth-advisories.test.ts` |
| V6.3.1 | Brute-force and flooding limits on auth endpoints | partially: library rate limit of 30 per 60 s in the database; no lockout, no alerting | `src/server/auth/runtime.ts` (`rateLimit`) | `tests/unit/better-auth-advisories.test.ts` (configuration only) |
| V6.3.2 | No default accounts; the owner is a configured, provider-verified email | met | `src/server/auth/config.ts`; `src/features/auth/adapters/store.ts` | `tests/integration/auth.test.ts` |
| V6.3.3 | Multi-factor authentication | gap: delegated to the identity provider; the application neither requires nor checks strength | none | none |
| V6.8.1 | An identity cannot be spoofed through another provider: verified email required, implicit linking disabled | met | `src/server/auth/runtime.ts` (`accountLinking`); `src/server/auth/session.ts` (`emailVerified`) | `tests/unit/better-auth-advisories.test.ts`; `tests/unit/authz-matrix.test.ts` |
| V6.2.x, V6.4.x, V6.5.x, V6.6.x | Password, reset, OTP and out-of-band requirements | n/a: no passwords or OTPs exist; the invitation link is a bearer token covered under V6 rows below | `src/server/auth/runtime.ts` | none |
| V6.5.1, V6.5.5 | The invitation bearer token is single use (met) and has a defined lifetime of 48 hours, longer than the 10 minutes ASVS allows for out-of-band tokens (accepted deviation: the link is delivered by the owner by hand) | partially | `src/features/auth/adapters/pg/invitation-store.ts` (`consumeInvitation`) | `tests/integration/auth.test.ts` |
| V6.5.3 | The invitation token comes from a CSPRNG (32 bytes) and only its SHA-256 digest is stored | met | `src/features/auth/adapters/pg/invitation-store.ts` (`randomBytes`, `digest`) | `tests/integration/auth.test.ts` |
| V10.2.1 | The OAuth client resists login CSRF: state stored server side and verified | met (library flow, exercised against a loopback provider) | `src/server/auth/runtime.ts` | `tests/integration/auth.test.ts`; `tests/unit/better-auth-advisories.test.ts` |
| V10.2.2, V10.5.3 | Mix-up defence with two providers | partially: separate per-provider callback routes and state; issuer validation is delegated to the library and not tested; the callback test only covers the error redirect | `src/features/auth/adapters/callback-response.ts` | `tests/unit/auth-callback.test.ts` |
| V10.4.6 | PKCE | n/a: an authorization-server requirement; the client relies on state (V10.2.1) | none | none |

## V7 Session management

| Req | Control | Status | Evidence | Test |
| --- | --- | --- | --- | --- |
| V7.1.1, V7.3.1 | Sessions expire after 8 hours; the expiry is refreshed after 1 hour of use | partially: configured; the authentication page states 8 hours but not the sliding refresh or an inactivity versus absolute split | [authentication](../explanation/authentication.md); `src/server/auth/runtime.ts` (`session`) | `tests/unit/better-auth-advisories.test.ts` |
| V7.3.2 | Absolute maximum session lifetime | gap: the sliding expiry has no absolute cap | `src/server/auth/runtime.ts` | none |
| V7.2.1 | Session verification is always done by the backend, with the cookie cache disabled, so a cookie alone never grants access | met | `src/server/dal/session.ts` (`getSession`) | `tests/unit/authz-matrix.test.ts` |
| V7.2.2, V7.2.3 | Sessions are random, database-backed reference tokens, not static keys | partially: provided by Better Auth, not independently tested here | `src/server/auth/runtime.ts` | `tests/integration/auth.test.ts` (session issuance) |
| V7.2.4 | A new session is created at sign-in | partially: created by the library in `session.create`, not asserted as a rotation | `src/server/auth/runtime.ts` (`session.create.before`) | `tests/integration/auth.test.ts` |
| V7.4.1 | Sign-out deletes the session row; no test asserts that the session is unusable afterwards (the test only checks the sign-out response) | partially | `src/features/auth/adapters/browser-session.ts`; `src/server/auth/runtime.ts` (`session.delete.after`) | `tests/integration/auth.test.ts` |
| V7.4.2, V7.4.5 | Revoking a member terminates that member's sessions; the owner can do it | met | `src/features/auth/adapters/pg/session-store.ts` (`deleteSessionsOf`), `src/features/auth/adapters/store.ts` (`applyRevocation`) | `tests/integration/auth.test.ts` |
| V7.5.2 | Users can list and end their other sessions | gap: no session management UI; viewers cannot list sessions | none | none |
| V7.4.4 | Logout reachable from authenticated pages | met | `src/features/auth/presentation/sign-out.tsx`; `src/features/operations/presentation/dashboard.tsx` | none (no browser spec exercises sign-out) |
| V3.3.4 | Session cookie is HttpOnly | met | `src/server/auth/runtime.ts` | `tests/integration/auth.test.ts` (HttpOnly asserted) |
| V3.3.2 | Session cookie is `SameSite=Lax` and host scoped, with cross-subdomain cookies disabled | met | `src/server/auth/runtime.ts` (`advanced`) | `tests/integration/auth.test.ts` |
| V3.3.1, V3.3.3 | `Secure` attribute and cookie name prefix | partially: `Secure` is set for https origins and the library adds `__Secure-` to the session cookie when secure (observed in the pinned library, no test pins the name); the `backoffice-invitation`, `backoffice-locale` and `backoffice-theme` cookies have no prefix and no `__Host-` prefix is used | `src/server/auth/runtime.ts` (`useSecureCookies`) | `tests/unit/better-auth-advisories.test.ts` |

## V8 Authorization

| Req | Control | Status | Evidence | Test |
| --- | --- | --- | --- | --- |
| V8.1.1 | Rules are documented: owner manages access, viewer reads | met | [authentication](../explanation/authentication.md); [backoffice conventions](backoffice-conventions.md) | `tests/unit/authz-matrix.test.ts` |
| V8.2.1, V8.3.1 | Function-level access is enforced server side; a static check pins the guard as the first await of every page, action and route handler and the matrix lists exactly the surface in `src/`; guards are also run against each principal | met | `src/server/auth/session.ts`; `tests/security/authz-matrix.ts` | `tests/unit/authz-matrix.test.ts`; `tests/browser/access-control.spec.ts` |
| V8.2.1 | Only the owner can invite and revoke; ownership is rechecked in the same transaction | met | `src/features/auth/application/manage-access.ts`; `src/features/auth/adapters/store.ts` | `tests/unit/manage-access.test.ts`; `tests/unit/properties.test.ts`; `tests/integration/auth.test.ts` |
| V8.2.2 | Data-specific (object-level) access | n/a: there are no per-user data objects; all admitted members read the same read model | none | none |
| V8.2.3 | Field-level access: only allowlisted fields cross to the client | met | `src/features/operations/adapters/validate.ts` | `tests/unit/dto-leak.test.ts` |
| V8.4.1 | Multi-tenant isolation | n/a: single tenant | none | none |

## V1 Encoding, V2 Validation and V3 Web frontend

| Req | Control | Status | Evidence | Test |
| --- | --- | --- | --- | --- |
| V1.2.4 | Database queries are parameterized | met | `src/features/auth/adapters/store.ts` (`$1` placeholders everywhere) | `tests/integration/auth.test.ts` |
| V1.2.1, V3.2.2 | Output is rendered through React text nodes; no raw HTML sink | met | `src/` has no `dangerouslySetInnerHTML` (checked by search on 2026-12-05; no test enforces it) | `tests/browser/csp.spec.ts` |
| V1.3.6 | Outbound request destinations come from configuration only; the Grafana link is validated | met | `src/features/operations/adapters/grafana-link.ts`; `src/features/operations/adapters/http.ts` | `tests/unit/operational-insights.test.ts`; `tests/unit/operations.test.ts` |
| V2.2.1, V2.2.2 | Input is validated server side with allow lists: email, 64-hex token, bounded revocation target, query selection | met | `src/features/auth/application/manage-access.ts`; `src/server/auth/config.ts` | `tests/unit/manage-access.test.ts`; `tests/unit/auth-config.test.ts`; `tests/unit/properties.test.ts` |
| V2.3.3 | Business operations are transactional | met | `src/features/auth/adapters/store.ts` | `tests/integration/auth.test.ts` |
| V2.4.1 | Anti-automation | partially: auth rate limit only; Server Actions and `/api/operations` have none | `src/server/auth/runtime.ts` | `tests/unit/better-auth-advisories.test.ts` |
| V3.4.1 | HSTS at least one year with `includeSubDomains` when the origin is https | met for matched routes (sent only for an https origin, by design; `_next/static`, `_next/image` and `favicon.ico` are outside the proxy matcher and carry no application headers) | `src/proxy.ts` | `tests/unit/security-headers.test.ts` |
| V3.4.3 | Content-Security-Policy without script `unsafe-inline`, per-request nonce | met | `src/proxy.ts`; [ADR 0015](../decisions/0015-csp-nonce-hsts-theme-cookie-invitation-token.md) | `tests/unit/security-headers.test.ts`; `tests/browser/csp.spec.ts` |
| V3.4.3 | `style-src-attr 'unsafe-inline'` remains | gap: accepted in ADR 0015 until dynamic styles move to classes | `src/proxy.ts` | `tests/unit/security-headers.test.ts` |
| V3.4.4 | `X-Content-Type-Options: nosniff` | met for matched routes (static assets excluded, as above) | `src/proxy.ts` | `tests/unit/security-headers.test.ts` |
| V3.4.5 | Referrer policy, `no-referrer` on the invitation landing | met | `src/proxy.ts`; `src/app/access/invitation/route.ts` | `tests/unit/security-headers.test.ts`; `tests/browser/csp.spec.ts` |
| V3.4.6 | `frame-ancestors 'none'` | met for matched routes (static assets excluded, as above) | `src/proxy.ts` | `tests/unit/security-headers.test.ts` |
| V3.4.2, V3.5.1 | The application sets no CORS headers (code search, no test), and cross-origin mutations are refused by origin checks (auth library and Next Server Actions) | met | `src/server/auth/runtime.ts`; `next.config.ts` | `tests/integration/auth.test.ts`; `tests/unit/authz-matrix.test.ts` |
| V3.5.3 | Sensitive actions use non-safe methods | partially: sign-out and mutations use POST; the invitation landing is a GET that only sets a cookie by product requirement | `src/app/access/invitation/route.ts` | `tests/browser/csp.spec.ts` |

## V12 Secure communication and V13 Configuration

| Req | Control | Status | Evidence | Test |
| --- | --- | --- | --- | --- |
| V12.2.1 | TLS for external traffic | partially: a public origin must be https (configuration refuses otherwise) and HSTS follows it; TLS termination and cipher policy belong to the reverse proxy owned by vps-ops and are unverified here | `src/server/auth/config.ts`; [deployment contract](deployment-contract.md) | `tests/unit/auth-config.test.ts` |
| V12.3.1 | TLS to PostgreSQL and to the private assistant API | gap: the database connection string and the API origin are operator supplied; the API origin may be plain `http:` on a private network (the token is sent over it) and neither leg is enforced or tested here | `src/server/auth/runtime.ts` | none |
| V13.2.1, V13.2.3 | The private API call is authenticated with a bearer token, never a default credential, and sent only server side | met | `src/features/operations/adapters/http.ts` | `tests/unit/operations.test.ts`; `tests/unit/dto-leak.test.ts` |
| V13.2.2 | Database access uses a least-privilege runtime role without DDL | met | `migrations/runtime-grants.sql` | `tests/integration/auth.test.ts` |
| V13.2.4, V15.3.2 | Outbound destinations are fixed and redirects are refused | met | `src/features/operations/adapters/http.ts` | `tests/unit/operations.test.ts` |
| V13.3.1 | Secrets live only in the server environment; a managed vault is not used | partially: environment variables supplied by the deployment; repository scans block committed secrets | `.env.example`; `scripts/check-secret-history.ts` | `tests/unit/secret-scanner.test.ts` |
| V13.4.2, V13.4.5 | No debug or fixture surface in production: the kit page is closed and health bodies hold no secrets | met | `src/server/kit.ts`; `src/app/api/health/route.ts` | `tests/unit/kit-guard.test.ts`; `tests/unit/security-headers.test.ts` |
| V15.1.1 | Risk-based remediation time frames for vulnerable components | partially: [SECURITY.md](../../SECURITY.md) sets fix targets by severity and treats known-exploited or reachable dependency findings as critical; there are no general update time frames for non-vulnerable libraries beyond the weekly Dependabot group | `SECURITY.md` | none |
| V15.1.2 | Software bill of materials | partially: a CycloneDX SBOM is generated in CI and attested at release; no test pins it | `.github/workflows/ci.yml`; `.github/workflows/release.yml` | none |
| V15.2.1 | Components inside the remediation time frames | partially: `npm audit` gate, daily vulnerability job and Better Auth advisory floor | `.github/workflows/ci.yml`; `.github/workflows/vuln-daily.yml` | `tests/unit/better-auth-advisories.test.ts` |
| V15.3.1 | Only the required fields are returned | met | `src/features/operations/adapters/validate.ts` | `tests/unit/dto-leak.test.ts`; `tests/unit/operations.test.ts` |

## V14 Data protection

| Req | Control | Status | Evidence | Test |
| --- | --- | --- | --- | --- |
| V14.1.1, V14.1.2 | Sensitive data is classified with protection rules | partially: the privacy and authentication pages describe it; no single classification table | [privacy review](../explanation/privacy-review.md); [authentication](../explanation/authentication.md) | none |
| V14.2.1 | No sensitive data in URLs | partially: the invitation token is in the query of one landing request, then moved to an HttpOnly cookie (ADR 0015); OAuth callbacks carry provider codes | `src/app/access/invitation/route.ts` | `tests/browser/csp.spec.ts`; `tests/integration/auth.test.ts` |
| V14.2.3 | No data sent to trackers | met by absence: no analytics SDK or session replay is in `package.json`; no test enforces it | [product analytics](../explanation/product-analytics.md) | none |
| V14.3.2 | Anti-caching headers on sensitive responses | met (sensitive responses are dynamic and matched) | `src/proxy.ts`; `src/app/api/operations/route.ts` | `tests/unit/security-headers.test.ts`; `tests/unit/authz-matrix.test.ts` |
| V14.3.3 | Browser storage holds no sensitive data besides the session token | partially: the HttpOnly `backoffice-invitation` cookie is a 64-hex bearer token that lives up to 48 hours; theme and locale are not sensitive | `src/shared/ui/theme.ts` | `tests/unit/theme.test.ts` |
| V14.1.2 | Provider tokens at rest are encrypted (the documented requirement set itself is the partial row above) | met: `encryptOAuthTokens` is enabled | `src/server/auth/runtime.ts` | `tests/unit/better-auth-advisories.test.ts` |

## V16 Security logging and error handling

| Req | Control | Status | Evidence | Test |
| --- | --- | --- | --- | --- |
| V16.3.1 | Authentication events are recorded: sign-in, admission, denial, link, sign-out | partially: denial, sign-in, link and sign-out are best effort; `account_not_linked` refusals are not recorded | `src/features/audit/adapters/pg-audit-trail.ts`; `migrations/0002_audit.sql` | `tests/integration/auth.test.ts`; `tests/unit/audit.test.ts` |
| V16.3.2 | Failed authorization is logged | partially: admission denials are; page-level redirects for a missing session are not | `src/features/auth/adapters/store.ts` | `tests/integration/auth.test.ts` |
| V16.2.1 | Entries carry when, who and what | met: UTC `timestamptz`, actor hash or id, action, subject, request id | `migrations/0002_audit.sql` | `tests/integration/auth.test.ts` |
| V16.2.5 | Sensitive data is excluded from logs | met: audit rows hold no email, token, IP or agent; application logs are static literals | `src/features/audit/adapters/pg-audit-trail.ts` | `tests/unit/log-redaction.test.ts`; `tests/unit/audit.test.ts` |
| V16.4.1 | Log injection | n/a: log arguments are single static literals; audit values are parameters | `src/server/auth/runtime.ts` | `tests/unit/log-redaction.test.ts` |
| V16.4.2 | Logs cannot be modified | met against the runtime role and row updates by any role; the table owner or a superuser can still drop or disable the trigger, and `TRUNCATE` stays an owner maintenance action | `migrations/0002_audit.sql` | `tests/integration/auth.test.ts` |
| V16.4.3 | Logs go to a separate system | gap: the audit trail shares the application database; no external sink or alerting | none | none |
| V16.1.1 | Inventory of logging | partially: the audit trail is documented; there is no inventory of runtime and proxy logs | [authentication](../explanation/authentication.md) | none |
| V16.5.1 | Generic error responses with no internals | met for health, readiness, operations and the data validators; the fixed 503 body of the auth handler is not asserted by a test | `src/app/api/auth/[...all]/route.ts`; `src/app/api/ready/route.ts` | `tests/unit/security-headers.test.ts`; `tests/unit/dto-leak.test.ts`; `tests/unit/operations.test.ts` |
| V16.5.2, V16.5.3 | Fails closed and degrades safely: unreachable auth or API shows "unavailable"; failed admission audit rolls back | met | `src/server/auth/session.ts`; `src/features/operations/adapters/http.ts` | `tests/integration/auth.test.ts`; `tests/unit/operations.test.ts`; `tests/browser/access-control.spec.ts` |

## Open gaps (not claimed)

V6.3.3 (MFA, delegated), V7.3.2 (absolute session lifetime), V7.5.2 (session list),
V10.4.6 (PKCE unverified), V12.3.1 (database TLS), V16.4.3 (separate log sink), V3.4.3
(style attributes), and the partial rows above. The audit-trail coverage gaps are scheduled
for M4 in the authentication page.
