import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { errorMessage, field, list, text } from "./json.ts";

// Guard G10, second half (ADR 0011): Tailwind arbitrary values in src/ must not hide a colour or a
// length that belongs in a token. A colour literal inside brackets (`bg-[#fff]`) always fails. A
// number-bearing arbitrary value (`py-[0.85rem]`, `w-[min(100%_-_2rem,68rem)]`) fails unless the
// ratchet quality/ratchets/arbitrary-values.json lists that file and value with a reason; an entry
// that no longer matches also fails, so the list can only shrink (M5 moves them onto the scale).
// Keywords (`rounded-[inherit]`) and token references (`var(--x)`) pass. Variants are not values:
// `data-[variant=x]:` and `min-[1600px]:` are ignored. The colour-literal count per file (hex and
// colour functions anywhere in CSS, ts and tsx) is a separate report-mode ratchet in the boundary
// guards; this file only reads class strings.

export type Finding = { file: string; value: string; kind: "colour" | "length" | "property" };
export type Allowed = { file: string; value: string; reason: string };

const COLOUR =
  /#[0-9a-f]{3,8}(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\(/i;
const TOKEN_REFERENCE = /^var\(--[\w-]+\)$/;
const UTILITY = /^!?-?[a-z][a-z0-9-]*-\[(.+)\](?:\/[\w.[\]]+)?$/;
const ARBITRARY_PROPERTY = /^!?\[[a-z-]+:.+\]$/;

/** Splits a class token at the colons that are outside brackets and parentheses. */
function lastSegment(token: string): string {
  let depth = 0;
  let start = 0;
  for (let index = 0; index < token.length; index++) {
    const char = token[index];
    if (char === "[" || char === "(") depth++;
    else if (char === "]" || char === ")") depth--;
    else if (char === ":" && depth === 0) start = index + 1;
  }
  return token.slice(start);
}

/** Drops a Tailwind type hint (`length:var(--x)`) and turns underscores back into spaces. */
const plainValue = (raw: string) => raw.replace(/^[a-z-]+:(?=var\()/, "").replaceAll("_", " ");

/** Findings for the class-like tokens of one source text (comments and strings alike). */
export function arbitraryValues(file: string, source: string): Finding[] {
  const findings: Finding[] = [];
  for (const token of source.match(/[^\s"'`<>{},;[\]]*(?:\[[^\]]*\][^\s"'`<>{};]*)*/g) ?? []) {
    if (!token.includes("[")) continue;
    const utility = lastSegment(token);
    if (ARBITRARY_PROPERTY.test(utility)) {
      findings.push({ file, value: utility, kind: "property" });
      continue;
    }
    const raw = UTILITY.exec(utility)?.[1];
    if (raw === undefined) continue;
    const value = plainValue(raw);
    if (TOKEN_REFERENCE.test(value)) continue;
    if (COLOUR.test(value)) findings.push({ file, value: raw, kind: "colour" });
    else if (/\d/.test(value)) findings.push({ file, value: raw, kind: "length" });
  }
  return findings;
}

/** Errors for the findings of the tree against the allowlist, plus allowlist entries gone stale. */
export function arbitraryValueErrors(findings: readonly Finding[], allowed: readonly Allowed[]) {
  const errors: string[] = [];
  const used = new Set<string>();
  for (const finding of findings) {
    const key = `${finding.file}\0${finding.value}`;
    const listed = allowed.some((entry) => `${entry.file}\0${entry.value}` === key);
    if (finding.kind === "length" && listed) used.add(key);
    else if (finding.kind === "colour")
      errors.push(
        `${finding.file}: colour literal in arbitrary value [${finding.value}]; use a token`,
      );
    else if (finding.kind === "property")
      errors.push(`${finding.file}: arbitrary property ${finding.value}; add a primitive or token`);
    else
      errors.push(
        `${finding.file}: arbitrary length [${finding.value}] is not allowlisted; use the scale or a token`,
      );
  }
  for (const entry of allowed)
    if (!used.has(`${entry.file}\0${entry.value}`))
      errors.push(
        `${entry.file}: stale allowlist entry [${entry.value}]; remove it from the ratchet`,
      );
  return errors;
}

export function readAllowlist(file: string): Allowed[] {
  const data: unknown = JSON.parse(readFileSync(file, "utf8"));
  return list(field(data, "allowed")).map((entry) => {
    const reason = text(field(entry, "reason"));
    if (reason.trim().length < 10) throw new Error("Every allowlist entry needs a reason");
    return { file: text(field(entry, "file")), value: text(field(entry, "value")), reason };
  });
}

export function treeFindings(root = "src"): Finding[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(?:[cm]?ts|tsx)$/.test(file))
    .sort()
    .flatMap((file) => {
      const name = path.join(root, file).split(path.sep).join("/");
      return arbitraryValues(name, readFileSync(name, "utf8"));
    });
}

export function main(allowlist = "quality/ratchets/arbitrary-values.json"): number {
  try {
    const errors = arbitraryValueErrors(treeFindings(), readAllowlist(allowlist));
    for (const error of errors) console.error(error);
    if (errors.length === 0) console.log("Arbitrary values: every length is allowlisted.");
    return errors.length > 0 ? 1 : 0;
  } catch (error) {
    console.error(errorMessage(error));
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  process.exitCode = main();
