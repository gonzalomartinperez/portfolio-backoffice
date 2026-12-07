---
status: proposed
date: 2026-12-06
decision-makers: owner (PBO-D2), planner (PBO-D6)
---

# ADR 0012: Design tokens in DTCG, built by Style Dictionary

Proposed with PBO-M4-7. It becomes accepted when the pull request that adds `tokens/` and the
generated `src/design/theme.css` is merged into `develop`. The Instrument blue identity itself is a
decision of M5; this ADR records the pipeline and the identity pack name it will fill.

## Context and problem statement

Colours, radii, durations and the easing curve were hand-written custom properties at the top of
`src/app/style.css`, in three copies (dark, light and the system-preference block). The contrast
ratchet read that sheet, but nothing tied a token to a source of truth, a second repository could
not consume the same values, and the plan for the identity (primitives in OKLCH travelling from
ultramarine to cyan on a deep navy ground, PBO-D2) needs primitives and semantic tiers.

## Decision drivers

- One place where a value is written, in a standard format other tools can read.
- Zero visual change now: the first pack carries the values that ship today.
- A build that is deterministic (no timestamp), reviewable (a token diff is a CSS diff) and checked
  in CI.
- No cross-repository runtime import; a shared kit travels by copy with a lock file (PBO-D6).
- The existing contrast ratchet keeps working unchanged.

## Considered options

1. DTCG JSON sources and Style Dictionary 5 generating one committed `theme.css` (chosen).
2. Keep hand-written CSS and add a lint (rejected: no shareable source, three copies to keep in
   sync).
3. Tokens defined only inside Tailwind's `@theme` (rejected: ties the tokens to one tool and makes
   the dark, light and system blocks awkward to share).

## Decision outcome

Chosen option: 1.

- Sources: `tokens/structure.tokens.json` (duration, easing, radius: mode independent) and
  `tokens/pack-instrument.tokens.json` (colour, one group per mode). Files follow the W3C Design
  Tokens format: `$type` on a group, `$value` on a leaf. Colour values are CSS strings
  (`#0d0f14`, `rgb(76 214 255 / 12%)`) that Style Dictionary passes through unchanged, so the
  generated sheet equals the old one value for value. The structure group names the three
  structure tokens `duration-*`, `ease-out` and `radius-*`, as the CSS already did.
- The pack is called `instrument` because it is the slot the Instrument blue palette fills, but
  **its values are today's dark and light palettes** (parity). PBO-M5-1 replaces them with the
  computed palette and the contrast, colour-vision and literal checks of that task. One new token,
  `overlay-scrim`, carries the dialog backdrop that was a literal.
- `scripts/build-tokens.ts` runs Style Dictionary 5.8.0 programmatically with a small custom
  format (no colour transform, no timestamp) and writes `src/design/theme.css`: a `:root` block
  (dark plus structure), `:root[data-theme="light"]` and the
  `@media (prefers-color-scheme: light)` block for the `system` theme. `node scripts/build-tokens.ts`
  writes it and `--check` fails on a stale file. The sheet is committed so the build, the
  component tests and `check-tokens` need no generation step.
- `scripts/check-tokens.ts` now reads `theme.css`; its WCAG 2.2 baseline in
  `quality/ratchets/tokens.json` is unchanged, which is the proof of parity.
- `src/design/tailwind-theme.css` maps the semantic names onto Tailwind (ADR 0011).
- Location follows the master plan: sources in the root `tokens/`, the generated sheet at
  `src/design/theme.css`, the one file guard G10 exempts from the "no colour literal" rule when it
  lands. This ADR covers the pipeline only; the plan's second half of ADR 0012 (kit distribution
  and the Instrument blue identity) is deferred, as stated above and under "Not done".
- Kit distribution: the tooling is built, the upstream is not. `scripts/check-kit.ts` verifies
  `kit.lock.json` (upstream repository, path and commit; the path, source and SHA-256 of every
  copied file): a local edit, a deleted copy, a duplicate entry, a path outside `tokens/`,
  `src/design/` and `src/shared/ui/` or outside the repository, and (with `--source <dir>`) a kit
  that changed since the lock all fail. `--sync <dir> --commit <sha>` copies the files named by the
  kit's `kit.manifest.json` (`{ "files": [{ "source", "path" }] }`, this repository's proposal for
  the upstream contract) and writes the lock. The planned home is `engineering-standards/design-kit/`
  (PBO-D6), which still does not exist, so **no `kit.lock.json` is committed**: a synthetic lock would
  claim a sync that never happened. Without a lock the check reports "not adopted" and passes; the
  first real sync (PBO-M5-1) commits the lock and switches `npm run kit:check` to `--require`, which
  makes a missing lock a failure.

## Consequences

- Good: the values have one source; a token change is a reviewable diff in JSON and CSS; the sheet
  cannot drift (unit test and `--check`); the identity swap in M5 is a data change.
- Good: no pixel changes and no ratchet change.
- Bad: a second build artifact to keep fresh (a stale `theme.css` fails a unit test with the fix in
  the message).
- Bad: Style Dictionary and its dependencies are dev dependencies only, but they are a large tree
  for a small output; the script is the only importer.
- Bad: tokens are CSS strings, not the DTCG 2025.10 colour objects, until the M5 pack computes
  OKLCH values with an sRGB fallback.
- Not done: primitive and semantic tiers (`--ref-*`, `--sys-*`), density and fluid-type tokens,
  the upstream `design-kit` and the first lock (`check-kit` has no lock to verify yet), and the OKLCH
  palette (M5).

## Confirmation

- `tests/unit/build-tokens.test.ts`: `theme.css` equals the build output, every source token is a
  typed DTCG leaf with a string value and colours parse, dark and light define the same names, and
  the sheet keeps the structure tokens and the three theme blocks.
- `tests/unit/tokens.test.ts` and `npm run quality:static`: the WCAG contrast baseline measured on
  `theme.css` is identical to the one recorded before the pipeline existed.
- `node scripts/build-tokens.ts --check`: runs in `npm run quality:static`.
- `tests/unit/check-kit.test.ts` (`npm run kit:check`): lock parsing, sync, and the negative fixtures
  (local edit, deleted copy, changed kit, escaping path, duplicate, short commit, bad hash).
