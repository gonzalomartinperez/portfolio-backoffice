---
status: proposed
date: 2026-12-06
decision-makers: owner (PBO-D1), planner (PBO-D5)
---

# ADR 0011: Tailwind 4 and owned CVA primitives

Proposed with PBO-M4-7. It becomes accepted when the pull request that installs Tailwind and moves
the account pages onto the primitives is merged into `develop`. It supersedes the sentence in
`docs/design-system.md` that said the backoffice adds "Tailwind, CVA, Radix or a competing preset".

## Context and problem statement

Styling was five CSS Modules plus a global sheet. Colour, radius and spacing were written as
literals in many files, two shared primitives existed, and nothing could lint "no value outside a
token". The planned redesign (M5) needs a shell, density and theme modes and 30 or more components,
which the one-convention-per-file approach of CSS Modules covers poorly. The sibling backoffice
already runs Tailwind 4 with CVA, so one stack lets both consume one kit. The owner chose Tailwind
4 with class-variance-authority and owned primitives, migrated route by route (PBO-D1).

## Decision drivers

- Visual baselines must not change: this is a change of mechanism, not of look (the redesign is M5).
- A colour, radius or shadow utility must only be able to name a token: no default palette.
- No headless UI dependency (PBO-D5): native `dialog`, `details`, `meter`, `table` first.
- Strict CSP (ADR 0015): no runtime style injection; Tailwind compiles at build time.
- Motion stays compositor-only (opacity and transform) and respects reduced motion.
- Lintable where cheap: class order and the motion shorthands are checked by tools; arbitrary
  values are not yet (see Consequences).

## Considered options

1. Tailwind 4 with CVA, `tailwind-merge`, `clsx` and owned primitives (chosen).
2. Keep CSS Modules and only add tokens (rejected: no way to lint literals, no shared kit with the
   sibling, a new module per component).
3. shadcn/ui or Radix primitives (rejected by PBO-D5: a dependency and a preset for what native
   elements give for free; an ADR may adopt one headless library per primitive if an owned one
   exceeds 150 lines of focus logic and fails its accessibility tests).

## Decision outcome

Chosen option: 1.

- `tailwindcss` and `@tailwindcss/postcss` 4.3.5 compile at build time through `.postcssrc.json`
  (spike S1, 2026-12-06: both `next dev` (Turbopack) and `next build --webpack` compile the sheet
  from it, and Vitest's Vite pipeline does too; there is no `postcss.config.mjs`).
- Tailwind is imported **without Preflight**: `src/app/style.css` imports Tailwind's own
  `tailwindcss/theme.css` (in the `theme` layer) and `tailwindcss/utilities.css` (scanning `src/`
  only), then the repository's `src/design/theme.css` (the generated tokens, ADR 0012) and
  `src/design/tailwind-theme.css`. The existing global reset stays the base, so native elements do
  not shift. The utilities are deliberately **unlayered**, so they keep the specificity the CSS
  Modules had against the remaining global rules (an unlayered rule would otherwise beat every
  layered utility). Preflight and a proper `base` layer arrive with the M5 shell.
- `src/design/tailwind-theme.css` is an `@theme inline` block over the semantic tokens of ADR 0012.
  It resets the colour, radius, shadow and font namespaces (`--color-*: initial` and the like), so
  Tailwind's default palette does not exist and `bg-red-500` generates nothing; the spacing and type
  scales are left as they are. It also makes `hover:` plain `:hover`, because Tailwind gates it behind
  `(hover: hover)` and the legacy `.operations-shell button:hover` rule would then out-rank the
  variant colours on touch screens. Colours are named by role
  (`bg-surface-raised`, `text-fg`, `border-line-control`, `text-danger`), radii by role
  (`rounded-control`, `rounded-card`, `rounded-panel`). `inline` makes every utility read the token
  variable itself, so dark, light and the system theme switch with no rebuild.
- Owned primitives live in `src/shared/ui`: `cn` (clsx; no tailwind-merge, see Consequences), `Button` and
  `ButtonLink` (one recipe: the `ui-button` utilities in `style.css`, selected by `button-styles.ts`), `Field` (a native `<label for>` and input),
  `Dialog` (a native modal `<dialog>`), and `layout.ts` (class recipes for page, card, notice, row,
  stack, actions, list, link). No Radix, no shadcn, no generated component code.
- Variant colours are written as `data-[variant=...]:` utilities. They carry one more attribute of
  specificity than a bare utility, which the legacy `.operations-shell button` element rules in
  `style.css` otherwise out-rank; the CSS Module relied on `.button.default` for the same reason.
  This goes away when the shell migrates in M5.
- Rem values that are not on Tailwind's scale (0.65rem, 0.85rem, clamp widths) and the 44 px target
  size are written as arbitrary values in the primitives, copied from the module they replace, so
  pixels do not move. The M5 pass moves them onto the scale. Guard G10 (`scripts/check-arbitrary-values.ts`,
  in `npm run quality:static`) fails any arbitrary length not listed in
  `quality/ratchets/arbitrary-values.json` (file, exact value, occurrence count, reason), more or
  fewer occurrences than the count, and any entry that matches nothing, so the list only shrinks. A
  colour in brackets (hex, function or CSS name) and an arbitrary property are never allowlisted.
- Migrated now: the sign-in page, the privacy page, the access page and its invitation form,
  revoke dialog and account-linking section (`auth.module.css` is deleted) and the Button
  (`button.module.css` is deleted). The three remaining modules (analytics metrics and report,
  operations workbench) go with their routes; the file list in `quality/ratchets/css-modules.json`
  may only shrink.
- Tooling: Biome's `useTailwindSortedClasses` is an error and its CSS parser reads Tailwind
  directives (`css.parser.tailwindDirectives`); `scripts/check-tokens.ts` fails on any
  `transition`, `transition-all`, `transition-colors` or `transition-shadow` utility (only
  `transition-opacity`, `transition-transform` and `transition-none` pass) and on a new CSS Module.

## Consequences

- Good: a utility can only name a token; motion, class order and new CSS Modules are linted; the
  primitives are small, owned and share one recipe with the sibling backoffice later.
- Good: no visual change at the migrated routes (checked against the pinned Playwright image).
- Bad: four new dependencies (`tailwindcss`, `@tailwindcss/postcss`, `clsx`; `class-variance-authority` was dropped, see the amendment below) plus Style Dictionary for ADR 0012; all are permissively licensed and
  pinned.
- Bad: arbitrary rem values and `data-[variant]` selectors are parity scaffolding that must be
  removed in M5, and class strings are long until the primitives absorb them. `bg-[#fff]`
  still compiles, but G10 fails it; only lengths in the allowlist are tolerated until M5.
- Bad: a `data-[variant=...]:` colour has specificity 0,2,0, so a caller's
  `className="bg-surface-raised"` does not replace the variant colour. Callers change a colour by
  choosing a variant, not by overriding it.
- Amended 2026-12-07: `tailwind-merge` was dropped from the chosen set. Its class-group table is
  about 9 kB gzipped in the shared client chunk of every route (measured: 30,625 B raw, 9,464 B
  gzip, together with CVA and clsx), more than the 3-4 kB estimated, and it pushed every route
  over the script-byte ratchet. No call site overrides a utility of the same group, so `cn` is
  `clsx` alone. Reintroduce a merge step only together with a call site that needs it and a
  measured byte budget.
- Amended 2026-12-07 (second pass): `class-variance-authority` was dropped as well, and the button
  recipe moved out of JavaScript. The long class lists are now two `@utility` blocks in
  `src/app/style.css` (`ui-button`, `ui-button-icon`, compiled with `@apply`, same utilities and the
  same `data-[variant=...]` specificity), and `button-styles.ts` only returns the class names. This
  removed the recipe strings that webpack duplicated into every route's entry chunk and about 0.4 to
  1.0 kB gzip per route (measured script bytes: / 158,018 to 156,841; /access 154,903 to 153,731).
  The root error boundary renders plain elements with the same classes so it no longer pulls the
  Button modules into the chunk every route loads. CVA stays an option for a future component with
  several independent variant axes; until then a typed lookup is enough.
- Bad: the utilities scan `src/` as plain text, so words in code and comments generate a few
  unreferenced global classes (`.table`, `.hidden`, `.fixed`). None collides with a class in use;
  because the utilities are unlayered, a future legacy class of the same name would collide.
- Bad: while unlayered utilities and unlayered legacy CSS coexist, a legacy element rule can
  still beat a utility. The rule of thumb until M5 is: a new style goes in a primitive, never in
  `style.css`.
- Not done: Preflight, the density and shell tokens, a fluid type scale and the `Select`,
  `Table` and `Tabs` primitives (M5).

## Confirmation

- `tests/component/button.test.tsx` (Chromium and WebKit): variants, the 44 px target, focus
  indicator, keyboard activation and class merging on the button, including the default
  variant inside an `.operations-shell` ancestor, where the legacy element rules must not win.
- `tests/unit/tokens.test.ts`: the utility motion lint accepts opacity and transform and rejects
  the broad shorthands, the CSS Module ratchet rejects a new module, and the shipped sheets,
  including the `ui-button` utilities in `style.css`, pass the motion lint.
- `npm run lint`: `useTailwindSortedClasses` and the Tailwind-aware CSS parser.
- `npm run build` (webpack): the PostCSS plugin compiles the sheet, and `tests/component` loads the
  same sheet through Vite and PostCSS; `tests/browser/visual.spec.ts`
  (`@visual`, pinned Playwright image) shows no pixel change for sign-in, privacy and access in
  English and Spanish, dark and light.
