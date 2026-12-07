import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vitest";
import {
  type Allowed,
  arbitraryValueErrors,
  arbitraryValues,
  readAllowlist,
  treeFindings,
} from "../../scripts/check-arbitrary-values.ts";

const find = (source: string) => arbitraryValues("src/x.ts", source);
const kinds = (source: string) => find(source).map((item) => `${item.kind}:${item.value}`);

test("G10 negative fixtures: colour literals in brackets fail in every notation", () => {
  for (const value of [
    "#fff",
    "#0d0f14cc",
    "rgb(0_0_0)",
    "rgba(0,0,0,.5)",
    "hsl(10_20%_30%)",
    "oklch(60%_0.2_250)",
    "color-mix(in_srgb,red,blue)",
  ])
    for (const prefix of ["bg", "text", "border", "shadow", "fill"])
      assert.deepEqual(
        kinds(`"${prefix}-[${value}]"`),
        [`colour:${value}`],
        `${prefix}-[${value}]`,
      );
  assert.deepEqual(kinds('"hover:bg-[#fff]"'), ["colour:#fff"]);
  assert.deepEqual(kinds('"md:dark:text-[oklch(60%_0.2_250)]/50"'), ["colour:oklch(60%_0.2_250)"]);
});

test("G10 negative fixtures: arbitrary lengths and numbers fail without an allowlist entry", () => {
  for (const value of [
    "13px",
    "0.85rem",
    "1.5em",
    "44px",
    "calc(100vw-2rem)",
    "clamp(1rem,5vh,4rem)",
    "min(100%_-_2rem,68rem)",
    "1fr_2fr",
    "0.2",
  ])
    assert.deepEqual(kinds(`"p-[${value}]"`), [`length:${value}`], value);
  assert.deepEqual(kinds('"-mt-[3px]"'), ["length:3px"]);
  assert.deepEqual(kinds('"!w-[44px]"'), ["length:44px"]);
  assert.deepEqual(kinds('"focus-visible:outline-offset-[3px]"'), ["length:3px"]);
  assert.deepEqual(kinds('"[mask-type:alpha]"'), ["property:[mask-type:alpha]"]);
});

test("G10 accepts token references, keywords, variants and ordinary indexing", () => {
  for (const source of [
    '"bg-[var(--surface-raised)]"',
    '"text-[length:var(--text-body)]"',
    '"rounded-[inherit] ease-[ease] pb-[env(safe-area-inset-bottom)]"',
    '"data-[variant=default]:bg-accent aria-[sort=ascending]:underline"',
    '"min-[1600px]:max-w-none"',
    "const first = list[0]; copy[locale][key]; const x: Record<string, number>[] = []",
    "const pattern = /[A-Za-z0-9-]/",
    '"bg-surface-raised text-fg rounded-card"',
  ])
    assert.deepEqual(find(source), [], source);
});

test("G10 colour literals are never allowlisted, lengths are, and stale entries fail", () => {
  const allowed: Allowed[] = [
    { file: "src/x.ts", value: "13px", reason: "parity with the replaced module" },
    { file: "src/x.ts", value: "#fff", reason: "colour entries must not suppress anything" },
    { file: "src/x.ts", value: "9px", reason: "no longer used anywhere" },
  ];
  const errors = arbitraryValueErrors(find('"p-[13px] bg-[#fff] m-[7px]"'), allowed);
  assert.equal(errors.length, 4, errors.join("\n"));
  assert.ok(errors.some((error) => error.includes("colour literal")));
  assert.ok(errors.some((error) => error.includes("[7px] is not allowlisted")));
  assert.ok(errors.some((error) => error.includes("stale allowlist entry [9px]")));
  assert.ok(errors.some((error) => error.includes("stale allowlist entry [#fff]")));
  assert.deepEqual(arbitraryValueErrors(find('"p-[13px]"'), allowed.slice(0, 1)), []);
});

test("the allowlist is valid, reasoned, unique and exactly matches the source tree", () => {
  const allowed = readAllowlist("quality/ratchets/arbitrary-values.json");
  assert.equal(
    new Set(allowed.map((entry) => `${entry.file}\0${entry.value}`)).size,
    allowed.length,
  );
  for (const entry of allowed)
    assert.ok(readFileSync(entry.file, "utf8").includes(`[${entry.value}]`));
  assert.deepEqual(arbitraryValueErrors(treeFindings(), allowed), []);
});

test("an allowlist entry without a real reason is rejected", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "allowlist-"));
  try {
    const file = path.join(dir, "allow.json");
    writeFileSync(file, JSON.stringify({ allowed: [{ file: "a", value: "1px", reason: "ok" }] }));
    assert.throws(() => readAllowlist(file), /needs a reason/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
