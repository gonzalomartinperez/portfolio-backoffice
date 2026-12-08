import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { buildTheme, output, sources } from "../../scripts/build-tokens.ts";
import { parseColor, parseTokens } from "../../scripts/check-tokens.ts";

const json = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

type Leaf = { path: string[]; value: unknown; type: unknown };

// A leaf inherits `$type` from the nearest group that declares one, as the DTCG format says.
function leaves(node: unknown, path: string[] = [], inherited?: unknown): Leaf[] {
  if (typeof node !== "object" || node === null) return [];
  const type = "$type" in node ? node.$type : inherited;
  if ("$value" in node) return [{ path, value: node.$value, type }];
  return Object.entries(node)
    .filter(([key]) => !key.startsWith("$"))
    .flatMap(([key, child]) => leaves(child, [...path, key], type));
}

test("src/design/theme.css is exactly what the DTCG sources build", async () => {
  assert.equal(readFileSync(output, "utf8"), await buildTheme());
});

test("every token is a DTCG leaf with a type, and colours are CSS colours", () => {
  for (const file of sources) {
    const found = leaves(json(file));
    assert.ok(found.length > 0, file);
    for (const { path, value, type } of found) {
      const name = path.join(".");
      assert.equal(typeof type, "string", `${name} needs a $type`);
      assert.equal(typeof value, "string", `${name} must be a string value`);
      if (type === "color") assert.notEqual(parseColor(String(value)), null, `${name}: ${value}`);
    }
  }
});

test("dark and light define the same names, so a theme can never lose a token", () => {
  const dark = [...parseTokens(readFileSync(output, "utf8"), "dark").keys()];
  const light = leaves(json("tokens/pack-instrument.tokens.json"))
    .filter(({ path }) => path[1] === "light")
    .map(({ path }) => path.at(-1));
  for (const name of light) assert.ok(dark.includes(String(name)), `${name} missing from dark`);
});

test("the generated sheet keeps the structure tokens and the three theme blocks", () => {
  const css = readFileSync(output, "utf8");
  for (const needle of [
    "--duration-micro: 140ms;",
    "--ease-out: cubic-bezier(0.16, 1, 0.3, 1);",
    "--radius-lg: 20px;",
    ':root[data-theme="light"] {',
    "@media (prefers-color-scheme: light) {",
    ":root:not([data-theme]) {",
  ])
    assert.ok(css.includes(needle), needle);
});
