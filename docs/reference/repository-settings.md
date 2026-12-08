# Repository settings (owner runbook)

Repository settings are owner-only actions (master plan RESUME section 5): agents prepare the
change and the evidence, and the owner runs the command. This page lists every setting the M1
foundation needs, its current state (observed 2026-12-08 with `gh api`; rows say when they were last observed) and the exact command.
Run each command from a shell authenticated as `gonzalomartinperez`.

| Setting | State | Owner action |
| --- | --- | --- |
| Dependabot security-update PRs (OD-22) | disabled (observed 2026-12-08) | none |
| Dependabot alerts (OD-22) | enabled (`vulnerability-alerts` returns 204) | none |
| Private vulnerability reporting (PBO-D16) | enabled (`private-vulnerability-reporting` returns `enabled: true`, observed 2026-12-08); `SECURITY.md` still needs the shared policy | done (step 1 command); `SECURITY.md` swap pending |
| Required status check | `ci-gate` through the `standard-develop` and `standard-main` rulesets; no classic protection (observed 2026-12-06 with `gh api`) | done (step 2) |
| Standard rulesets | `standard-develop`, `standard-main` and `standard-release-tags` active (observed 2026-12-06 with `gh api`) | done (step 2) |
| CodeQL default setup | configured (`code-scanning/default-setup` state `configured`, observed 2026-12-08) | done (step 3) |
| Immutable releases | off (`immutable-releases` returns `enabled: false`, observed 2026-12-08) | enable before the first release (step 4) |
| `production` environment | does not exist (`environments` is empty, observed 2026-12-08) | create with a required reviewer (step 5) |
| Release automation | tag workflow from `package.json` and CHANGELOG (OD-78); no App needed | none |
| Default branch | `develop` (observed 2026-12-08); scheduled workflows and Dependabot read it | done (step 7) |
| dependency-review licence allow-list | ecosystem default plus `LGPL-3.0-or-later` (OD-80) | done (step 8) |

## 1. Private vulnerability reporting (PBO-D16)

```bash
gh api -X PUT repos/gonzalomartinperez/portfolio-backoffice/private-vulnerability-reporting
```

Then a task PR replaces `SECURITY.md` with the shared policy (it routes reports to private
vulnerability reporting), adds it to `standards.lock` and removes the personal mailbox.

## 2. Required check and rulesets

Done. The three standard rulesets are active and require only `ci-gate` (strict); no classic
branch protection remains and the transitional `Required checks` alias job is deleted from
`ci.yml`. Caveat: `main` (v1) has no `ci-gate` workflow, so a hotfix PR based on `main` cannot
report the required context; the M7 promotion from `develop` can. Hotfixes follow the owner's
explicit authorization rule.

To re-apply the rulesets:

```bash
ES=$(mktemp -d)
git clone --depth 1 --branch v1.0.0 https://github.com/gonzalomartinperez/engineering-standards.git "$ES"
"$ES/scripts/apply-rulesets.sh" --repo gonzalomartinperez/portfolio-backoffice --flow release
```

## 3. CodeQL default setup

```bash
gh api -X PATCH repos/gonzalomartinperez/portfolio-backoffice/code-scanning/default-setup \
  -f state=configured -f query_suite=default
gh api repos/gonzalomartinperez/portfolio-backoffice/code-scanning/default-setup
```

## 4. Immutable releases

Settings > General > Releases > "Enable release immutability" before the first release tag
(2.0.0 at M7). The `standard-release-tags` ruleset protects `v*` tags from update and deletion.

## 5. `production` environment

Settings > Environments > New environment `production`: required reviewer `gonzalomartinperez`,
deployment branches limited to `main`. `release.yml` `publish` targets it; without it GitHub would
auto-create an unprotected environment on the first run.

## 6. Release automation

No owner step is needed for release automation (OD-78). `release-tag.yml` uses `github.token`
to tag the version from `package.json` and create a GitHub Release from its CHANGELOG section
when the release commit reaches `main`; no GitHub App or PAT is needed. Immutable releases
(step 4) still apply.

## 7. Default branch

Scheduled workflows (`vuln-daily`, `scorecard`, `drift` on Mondays, the `deps-weekly-guard`
schedule) and the Dependabot configuration run from the default branch. With `main` as default they
start at M7. `develop` is the default branch (observed 2026-12-08), so they run now; it also sets
the branch GitHub shows and uses for new PRs. Consistent with OD-10 and OD-11.

## 8. Licence allow-list for dependency review

Decided (OD-80, 2026-11-14): the `security` job passes the ecosystem allow-list plus
`LGPL-3.0-or-later`, so `next`'s unmodified, dynamically loaded `@img/sharp-*` libvips binaries
(optional native image processing) pass dependency review. Copyleft that would affect this
repository's own code stays denied. No owner step remains.
