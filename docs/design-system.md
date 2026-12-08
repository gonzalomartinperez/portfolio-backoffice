# Design system and provenance

Read-only portfolio reference: `45d8a42faa78bfb94952639ed462832c3b4ad109`.
Reviewed design documentation, semantic tokens, owned primitives, typography and theme
behavior. No runtime import crosses repositories. The backoffice deliberately emphasizes
technical status and account controls; the portfolio owns conversational identity/motion.

## Tokens and composition

Tokens are written once, as W3C DTCG JSON in `tokens/` (`structure` and the `pack-instrument`
identity pack), and built by Style Dictionary into `src/design/theme.css` with `node scripts/build-tokens.ts`
([ADR 0012](decisions/0012-design-tokens-dtcg-style-dictionary.md)). They cover semantic dark/light
surfaces, text, borders, cyan accent, danger, success/warning signals and washes, overlay shadow and
scrim, radii and the 140ms/280ms motion durations; the pack still carries the pre-redesign values.
`src/app/style.css` keeps the base styles and imports Tailwind 4, and `src/design/tailwind-theme.css` exposes
the tokens as utilities (`bg-surface-raised`, `text-fg`, `rounded-card`). Inter is body text, Inter Tight is
display type and JetBrains Mono is limited to short labels. Next/font self-hosts approved
fonts; attribution remains in [third-party notices](../THIRD_PARTY_NOTICES.md).

`data-theme` is the only theme authority. The pre-paint script replays a non-sensitive
preference and safely handles blocked storage. Legacy system preference resolves once to
an explicit light/dark value. Account and operational dictionaries contain complete
US English and neutral Latin American Spanish sentences with typed keys/interpolation.
No credentials or transcripts are stored in browser preferences.

Owned primitives in `shared/ui` use native semantics: `Button` and `ButtonLink` (one recipe, the `ui-button` utilities in `style.css` per the ADR 0011 amendment, with
default/outline/ghost variants, 44px targets, visible focus and truthful disabled/loading states),
`Field` (a native label and input), `Dialog` (a native modal dialog) and the `layout` class recipes,
composed with `cn` (clsx). Tailwind 4 is imported without Preflight and no Radix,
shadcn or generated component preset is used
([ADR 0011](decisions/0011-tailwind-4-owned-cva-primitives.md)). The sign-in, privacy and access pages
use them; the analytics and operations CSS Modules (bento layout, dashboard cards, toolbar, notices,
budget ring, filters and native trace disclosures) remain until their routes move, tracked by the
shrink-only list in `quality/ratchets/css-modules.json`.

Cards use semantic surfaces, consistent borders/radii and bounded content widths. Long
identifiers wrap; metrics use readable number formatting. Missing data gets an explicit
notice, never fabricated zeroes. Synthetic evidence is visibly labeled. Trace disclosure
renders only validated stages, not arbitrary span attributes, prompts or answers.

Use native labeled selects, forms and details before adding libraries or ARIA. Account
revocation has a native confirmation dialog, Escape dismissal and focus restoration.
Copy-invitation feedback reports actual clipboard success/failure; invite links are secrets.
Theme colors switch coherently. Reduced motion removes transition/animation effects;
reading surfaces and controls remain stable. No avatar animation or graph engine is needed
for this private operational application.

Inspect both themes/locales at narrow and desktop widths, keyboard focus and 200% text.
[Current browser evidence](verification/archive/backoffice.md) distinguishes real PostgreSQL,
labeled fixtures, automated accessibility and unverified live providers/physical devices.
The [historical public-chat guide](https://github.com/gonzalomartinperez/portfolio-assistant-backoffice/blob/aed8ea710c8b847ddc9066aaef5ce48d3793b494/docs/design-system.md)
explains the former avatar/iframe; it is not current backoffice guidance.

## Interactive snapshot charts

Recharts 3.10.1 (MIT) renders responsive SVG bars inside a small client boundary;
React-is 19.3.0 matches React. React/React DOM 19 are supported by the published peer
requirements. The rest of the dashboard remains server-rendered. A native labeled select
switches execution outcomes/token counts, with keyboard-accessible tooltips and an always
visible semantic data table. The chart uses existing surface/accent tokens and disables
bar animation for all users. Missing snapshots render no chart. Only validated aggregates
cross the client boundary; sampled trace IDs and credentials are not chart props.

This snapshot is not a time series. Trend controls require an actual committed history
contract. Do not add another chart library or dashboard platform for the same task.
Reference: [Recharts accessibility](https://github.com/recharts/recharts/blob/main/storybook/stories/API/Accessibility.mdx).

## Operations workbench

The overview places four compact metric cards beside the snapshot chart. The next row
provides latency, searchable sampled executions and a monthly budget panel. Success,
cancellation and failure use semantic colors plus readable text; color never carries the
only meaning. Cards show their measurement windows. API readiness does not certify OpenAI.
The static CSS budget ring has a native meter equivalent and separates reservations from
settlement. Zero budget has no invented percentage; overspend remains visible in text.

Trace outcome/ID filtering is an intentional small client boundary; no extra requests,
transcript parsing or browser persistence. Relative phase bars compare durations with
the longest phase, not start times; phases may overlap. Native preferences disclosure
closes on Escape and restores focus. In-page overview/detail links avoid a speculative
sidebar with nonfunctional destinations. Layouts collapse at 1100/900/560px and preserve
controls at 200% text. No looping/chart animation is introduced.

[Research and adaptation](explanation/design-research.md) records official references
and the three owner-supplied visual examples. [Workbench acceptance](verification/archive/operations-workbench.md)
records actual testing, screenshots and measured bundle impact.

Trace input/select text uses the body-sized 1rem control type independently of compact
field labels. Browser cases verify a default 16px computed search font in every locale
and theme; larger user text settings still scale it. This is emulation evidence, not
physical mobile-keyboard verification.

At enlarged text sizes, WebKit's native select painting is contained within the trace
field, with a 6px clip margin for the focus outline/offset. This is scoped to those
fields; reading surfaces keep natural overflow/scrolling and the choice menu stays native.
The dedicated WebKit zoom regression must remain enabled.

## Calendar interaction report

The product report reuses the operations surfaces, typography, focus and button
variants. Two native fieldsets distinguish whole-report period/language controls
from grid-only page/region/viewport controls; one explicit submit avoids request
churn. Primary button variants retain their accent under the operations shell's
button rules, including hover and keyboard focus.

Three count cards precede daily/country panels and a thresholded 8×8 region grid.
A semantic table accompanies every chart; grid coordinates are numbered 1–8 for
readers while the wire contract remains 0–7. Withheld cells use a neutral surface
and no count. The grid is illustrative and aria-hidden; its table supplies data.
Coverage details use native disclosure, and chart animation remains off. Mobile
layout wraps labels and gives tables named, keyboard-scrollable regions instead of
splitting words into narrow columns. Enlarged-text QA captures
individual viewport sections because a full month can exceed browser bitmap limits.

The named table viewport has a narrowly scoped Biome exception for `tabIndex=0`.
It is required for keyboard scrolling in browsers that do not focus overflow
containers automatically; it does not add an invented interactive role. See
[MDN overflow accessibility](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/overflow#accessibility).
The browser regression focuses the region and uses ArrowRight at200% text.
