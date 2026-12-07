import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import {
  compareToBaseline,
  composite,
  contrastRatio,
  cssModuleFindings,
  measureTheme,
  motionViolations,
  parseColor,
  parseTokens,
  resolveToken,
  roundRatio,
  tokenPairs,
  utilityMotionViolations,
} from "../../scripts/check-tokens.ts";

const css = readFileSync("src/design/theme.css", "utf8");
const black = { r: 0, g: 0, b: 0, a: 1 };
const white = { r: 255, g: 255, b: 255, a: 1 };

test("parseColor reads hex and rgb notations with alpha", () => {
  assert.deepEqual(parseColor("#000"), black);
  assert.deepEqual(parseColor("#FFF"), white);
  assert.deepEqual(parseColor("#4cd6ff"), { r: 76, g: 214, b: 255, a: 1 });
  assert.deepEqual(parseColor("rgb(76 214 255 / 12%)"), { r: 76, g: 214, b: 255, a: 0.12 });
  assert.deepEqual(parseColor("rgba(0, 0, 0, 0.5)"), { r: 0, g: 0, b: 0, a: 0.5 });
  assert.equal(parseColor("#12345"), null);
  assert.equal(parseColor("#8000")?.a, 0);
  assert.equal(parseColor("var(--x)"), null);
  assert.equal(parseColor("hsl(0 0% 0%)"), null);
});

test("contrast math matches WCAG reference values", () => {
  assert.equal(contrastRatio(black, white), 21);
  assert.equal(contrastRatio(white, black), 21);
  assert.equal(contrastRatio(white, white), 1);
  // #767676 on white is the classic 4.54:1 boundary pair.
  assert.equal(roundRatio(contrastRatio(parseColor("#767676") ?? black, white)), 4.54);
  assert.deepEqual(composite({ r: 0, g: 0, b: 0, a: 0.5 }, white), {
    r: 127.5,
    g: 127.5,
    b: 127.5,
    a: 1,
  });
});

test("tokens resolve per theme with var() indirection and the light overlay", () => {
  const dark = parseTokens(css, "dark");
  const light = parseTokens(css, "light");
  assert.deepEqual(resolveToken(dark, "surface-void"), black);
  assert.deepEqual(resolveToken(light, "surface-raised"), white);
  assert.equal(dark.get("radius-sm"), "6px");
  const indirect = new Map([
    ["a", "var(--b)"],
    ["b", "#fff"],
    ["loop", "var(--loop)"],
  ]);
  assert.deepEqual(resolveToken(indirect, "a"), white);
  assert.equal(resolveToken(indirect, "loop"), null);
  assert.equal(resolveToken(indirect, "missing"), null);
  assert.throws(() => parseTokens(":root { --a: #fff; }", "dark"));
});

test("every token pair is measurable in both themes and the baseline matches", () => {
  const baseline: unknown = JSON.parse(readFileSync("quality/ratchets/tokens.json", "utf8"));
  for (const theme of ["dark", "light"] as const) {
    const measured = measureTheme(css, theme);
    assert.equal(Object.keys(measured).length, tokenPairs.length);
    const findings = compareToBaseline(measured, baseline, theme);
    assert.deepEqual(findings.failures, []);
  }
});

test("the ratchet fails on a drop, a new below-WCAG pair and a missing baseline", () => {
  const baseline = {
    themes: {
      dark: {
        "a on b": { ratio: 5, minimum: 4.5, belowWcag: false },
        "c on d": { ratio: 3, minimum: 4.5, belowWcag: true },
      },
    },
  };
  const ok = {
    "a on b": { ratio: 5, minimum: 4.5, belowWcag: false },
    "c on d": { ratio: 3, minimum: 4.5, belowWcag: true },
  };
  assert.deepEqual(compareToBaseline(ok, baseline, "dark").failures, []);
  const dropped = { ...ok, "a on b": { ratio: 4.4, minimum: 4.5, belowWcag: true } };
  assert.equal(compareToBaseline(dropped, baseline, "dark").failures.length, 2);
  const worse = { ...ok, "c on d": { ratio: 2.9, minimum: 4.5, belowWcag: true } };
  assert.equal(compareToBaseline(worse, baseline, "dark").failures.length, 1);
  const improved = { ...ok, "c on d": { ratio: 4.6, minimum: 4.5, belowWcag: false } };
  const better = compareToBaseline(improved, baseline, "dark");
  assert.deepEqual(better.failures, []);
  assert.equal(better.hints.length, 2);
  assert.equal(compareToBaseline({ new: ok["a on b"] }, baseline, "dark").failures.length, 3);
});

test("the motion lint accepts transform and opacity and rejects anything else", () => {
  assert.deepEqual(
    motionViolations(
      ".a { transition: opacity 140ms ease, transform var(--d); } .b { transition: none !important; }",
    ),
    [],
  );
  assert.deepEqual(
    motionViolations("@keyframes k { from { opacity: 0 } to { opacity: 1; transform: none } }"),
    [],
  );
  assert.equal(motionViolations(".a { transition: box-shadow 140ms; }").length, 1);
  assert.equal(motionViolations(".a { transition: opacity 1s, color 1s; }").length, 1);
  assert.equal(motionViolations(".a { transition: all 1s; }").length, 1);
  assert.deepEqual(motionViolations(".a { transition: 140ms opacity; }"), []);
  assert.equal(motionViolations(".a { -webkit-transition: box-shadow 1s; }").length, 1);
  assert.equal(motionViolations(".a { TRANSITION: color 1s; }").length, 1);
  assert.equal(motionViolations("@-webkit-keyframes k { to { height: 0 } }").length, 1);
  assert.equal(motionViolations(".a { transition-property: width, opacity; }").length, 1);
  assert.equal(motionViolations("@keyframes k { to { height: 0 } }").length, 1);
});

test("the utility motion lint accepts opacity and transform and rejects the broad shorthands", () => {
  assert.deepEqual(
    utilityMotionViolations(
      '"transition-opacity duration-(--duration-micro) motion-reduce:after:transition-none transition-transform"',
    ),
    [],
  );
  for (const bad of ["transition", "transition-all", "transition-colors", "transition-shadow"])
    assert.equal(utilityMotionViolations(`"flex ${bad} p-2"`, "x.tsx").length, 1, bad);
  assert.equal(utilityMotionViolations('"hover:after:transition-colors"').length, 1);
  assert.equal(utilityMotionViolations('"transition-[box-shadow]"').length, 1);
  assert.equal(utilityMotionViolations('"transition-[width,height]"').length, 1);
  assert.deepEqual(utilityMotionViolations('"after:transition-opacity"'), []);
});

test("the CSS Module ratchet rejects a new module and hints at a removed one", () => {
  const baseline = { files: ["a.module.css", "b.module.css"] };
  assert.deepEqual(cssModuleFindings(["a.module.css", "b.module.css"], baseline), {
    failures: [],
    hints: [],
  });
  assert.equal(cssModuleFindings(["a.module.css", "c.module.css"], baseline).failures.length, 1);
  assert.equal(cssModuleFindings(["a.module.css"], baseline).hints.length, 1);
});

test("the shipped stylesheets pass the motion lint and keep the transition token at 300 ms or less", () => {
  const style = readFileSync("src/app/style.css", "utf8");
  assert.deepEqual(motionViolations(style), []);
  assert.deepEqual(motionViolations(css), []);
  assert.deepEqual(
    utilityMotionViolations(
      /@utility ui-button \{[\s\S]*?\n\}/.exec(style)?.[0] ?? "no ui-button utility",
    ),
    [],
  );
  const duration = /--duration-transition:\s*(\d+)ms/.exec(css)?.[1];
  assert.ok(Number(duration) <= 300);
});
