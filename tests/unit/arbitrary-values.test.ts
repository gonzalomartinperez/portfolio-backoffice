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
    assert.deepEqual(kinds(`"p-[${value}]"`), [`value:${value}`], value);
  assert.deepEqual(kinds('"-mt-[3px]"'), ["value:3px"]);
  assert.deepEqual(kinds('"!w-[44px]"'), ["value:44px"]);
  assert.deepEqual(kinds('"focus-visible:outline-offset-[3px]"'), ["value:3px"]);
  assert.deepEqual(kinds('"[mask-type:alpha]"'), ["property:[mask-type:alpha]"]);
});

test("G10 accepts token references, keywords, variants and ordinary indexing", () => {
  for (const source of [
    '"bg-[var(--surface-raised)]"',
    '"text-[value:var(--text-body)]"',
    '"rounded-[inherit] ease-[ease] pb-[env(safe-area-inset-bottom)]"',
    '"data-[variant=default]:bg-accent aria-[sort=ascending]:underline"',
    '"min-[1600px]:max-w-none"',
    "const first = list[0]; copy[locale][key]; const x: Record<string, number>[] = []",
    "const pattern = /[A-Za-z0-9-]/",
    '"bg-surface-raised text-fg rounded-card"',
  ])
    assert.deepEqual(find(source), [], source);
});

test("G10 bypass attempts: trailing important, opacity, named colours, variants, css @apply", () => {
  assert.deepEqual(kinds('"bg-[#fff]!"'), ["colour:#fff"]);
  assert.deepEqual(kinds('"p-[13px]!"'), ["value:13px"]);
  assert.deepEqual(kinds('"bg-[#fff]/50!"'), ["colour:#fff"]);
  assert.deepEqual(kinds('"bg-[#fff]/[0.5]"'), ["colour:#fff"]);
  for (const value of [
    "red",
    "rebeccapurple",
    "Canvas",
    "color:red",
    "linear-gradient(to_right,red,blue)",
    "0_0_0_red",
  ])
    assert.deepEqual(kinds(`"bg-[${value}]"`), [`colour:${value}`], value);
  assert.deepEqual(kinds('"[&>*]:p-[13px] hover:[&>*]:bg-[#FFF]"'), ["value:13px", "colour:#FFF"]);
  assert.deepEqual(kinds('"bg-[url(/images/red.png)]"'), []);
  assert.deepEqual(kinds("cn(`p-[13px]`, cond && 'm-[7px]')"), ["value:13px", "value:7px"]);
  assert.deepEqual(kinds(".card { @apply bg-[#fff] p-[13px]; }"), ["colour:#fff", "value:13px"]);
  for (const value of ["9999", "1.2", "16/9", "300ms"])
    assert.deepEqual(kinds(`"z-[${value}]"`), [`value:${value}`], value);
});

test("G10 colour literals are never allowlisted, counts bind, and stale entries fail", () => {
  const entry = (value: string, count: number): Allowed => ({
    file: "src/x.ts",
    value,
    count,
    reason: "parity with the replaced module",
  });
  const allowed = [entry("13px", 1), entry("#fff", 1), entry("9px", 1)];
  const errors = arbitraryValueErrors(find('"p-[13px] bg-[#fff] m-[7px]"'), allowed);
  assert.equal(errors.length, 4, errors.join("\n"));
  assert.ok(errors.some((error) => error.includes("colour literal")));
  assert.ok(errors.some((error) => error.includes("[7px] is not allowlisted")));
  assert.ok(errors.some((error) => error.includes("[9px] appears 0 times")));
  assert.ok(errors.some((error) => error.includes("[#fff] appears 0 times")));
  assert.deepEqual(arbitraryValueErrors(find('"p-[13px]"'), [entry("13px", 1)]), []);
  const many = find('"py-[13px] w-[13px] h-[13px]"');
  assert.ok(arbitraryValueErrors(many, [entry("13px", 1)])[0]?.includes("appears 3 times"));
  assert.deepEqual(arbitraryValueErrors(many, [entry("13px", 3)]), []);
  assert.ok(arbitraryValueErrors(many, [entry("13px", 4)])[0]?.includes("lower or remove"));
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
    const write = (entry: object) =>
      writeFileSync(file, JSON.stringify({ allowed: [{ file: "a", value: "1px", ...entry }] }));
    write({ count: 1, reason: "ok" });
    assert.throws(() => readAllowlist(file), /needs a reason/);
    write({ reason: "parity with the replaced module" });
    assert.throws(() => readAllowlist(file), /needs a count/);
    write({ count: 0, reason: "parity with the replaced module" });
    assert.throws(() => readAllowlist(file), /needs a count/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
