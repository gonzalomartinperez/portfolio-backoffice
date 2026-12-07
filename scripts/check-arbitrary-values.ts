import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { errorMessage, field, list, text } from "./json.ts";

// Guard G10, second half (ADR 0011): Tailwind arbitrary values in src/ must not hide a colour or a
// length that belongs in a token. A colour literal inside brackets (`bg-[#fff]`, `bg-[red]`,
// `shadow-[0_0_0_red]`) always fails and cannot be allowlisted. A number-bearing arbitrary value
// (`py-[0.85rem]`, `w-[min(100%_-_2rem,68rem)]`, `z-[9999]`) fails unless the ratchet
// quality/ratchets/arbitrary-values.json lists that file and exact value with a reason and the
// number of occurrences; more occurrences than the count fail, fewer fail too (lower the count), and
// an entry that matches nothing fails, so the list can only shrink (M5 moves them onto the scale).
// Keywords (`rounded-[inherit]`) and token references (`var(--x)`) pass. Variants are not values:
// `data-[variant=x]:` and `min-[1600px]:` are ignored. An arbitrary property (`[mask-type:alpha]`)
// always fails. Tailwind scans every file under src/, so ts, tsx and css (`@apply`) are read. The
// colour-literal count per file (hex and colour functions in CSS, ts and tsx) is a separate
// report-mode ratchet in the boundary guards (PR #209); this file only reads class strings.

export type Finding = { file: string; value: string; kind: "colour" | "value" | "property" };
export type Allowed = { file: string; value: string; count: number; reason: string };

const NAMED_COLOURS = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue
darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange
darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise
darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen
fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred
indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen
lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta
maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple
red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue
slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet
wheat white whitesmoke yellow yellowgreen canvas canvastext linktext visitedtext activetext
buttonface buttontext buttonborder field fieldtext highlight highlighttext graytext mark marktext
selecteditem selecteditemtext accentcolor accentcolortext`.split(/\s+/),
);
const COLOUR_LITERAL =
  /#[0-9a-f]{3,8}(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\(/i;
/** A colour written as a hex, a colour function or a CSS colour name (not inside `url()`). */
const isColour = (value: string) =>
  COLOUR_LITERAL.test(value) ||
  (!value.includes("url(") &&
    value
      .toLowerCase()
      .split(/[^a-z-]+/)
      .some((word) => NAMED_COLOURS.has(word)));
const TOKEN_REFERENCE = /^var\(--[\w-]+\)$/;
// `!` is the important modifier (leading in v3, trailing in v4); `/50` or `/[0.5]` is the opacity.
const UTILITY = /^!?-?[a-z][a-z0-9-]*-\[(.+?)\](?:\/(?:[\w.]+|\[[^\]]+\]))?!?$/;
const ARBITRARY_PROPERTY = /^!?\[[a-z-]+:.+\]!?$/;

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
  // Tailwind forbids spaces in a class, so quotes and whitespace delimit candidates; punctuation
  // of the surrounding code is trimmed from the ends only (a value may contain commas and parens).
  for (const piece of source.split(/[\s"'`]+/)) {
    const token = piece.replace(/^[({,;]+|[),;}]+$/g, "");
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
    if (isColour(value)) findings.push({ file, value: raw, kind: "colour" });
    else if (/\d/.test(value)) findings.push({ file, value: raw, kind: "value" });
  }
  return findings;
}

/** Errors for the findings of the tree against the allowlist, plus entries that no longer fit. */
export function arbitraryValueErrors(findings: readonly Finding[], allowed: readonly Allowed[]) {
  const errors: string[] = [];
  const counts = new Map<string, number>();
  for (const finding of findings) {
    if (finding.kind === "colour")
      errors.push(
        `${finding.file}: colour literal in arbitrary value [${finding.value}]; use a token`,
      );
    else if (finding.kind === "property")
      errors.push(`${finding.file}: arbitrary property ${finding.value}; add a primitive or token`);
    else {
      const key = `${finding.file}\0${finding.value}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const limits = new Map(allowed.map((entry) => [`${entry.file}\0${entry.value}`, entry.count]));
  for (const [key, found] of counts) {
    const [file, value] = key.split("\0");
    const limit = limits.get(key);
    if (limit === undefined)
      errors.push(
        `${file}: arbitrary value [${value}] is not allowlisted; use the scale or a token`,
      );
    else if (found > limit)
      errors.push(`${file}: [${value}] appears ${found} times, the allowlist counts ${limit}`);
  }
  for (const entry of allowed) {
    const found = counts.get(`${entry.file}\0${entry.value}`) ?? 0;
    if (found < entry.count)
      errors.push(
        `${entry.file}: [${entry.value}] appears ${found} times, the allowlist counts ${entry.count}; lower or remove the entry`,
      );
  }
  return errors;
}

export function readAllowlist(file: string): Allowed[] {
  const data: unknown = JSON.parse(readFileSync(file, "utf8"));
  return list(field(data, "allowed")).map((entry) => {
    const reason = text(field(entry, "reason"));
    if (reason.trim().length < 10) throw new Error("Every allowlist entry needs a reason");
    const count = field(entry, "count");
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1)
      throw new Error("Every allowlist entry needs a count of at least 1");
    return { file: text(field(entry, "file")), value: text(field(entry, "value")), count, reason };
  });
}

export function treeFindings(root = "src"): Finding[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(?:[cm]?[jt]sx?|css)$/.test(file))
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
    if (errors.length === 0) console.log("Arbitrary values: every value is allowlisted.");
    return errors.length > 0 ? 1 : 0;
  } catch (error) {
    console.error(errorMessage(error));
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  process.exitCode = main();
