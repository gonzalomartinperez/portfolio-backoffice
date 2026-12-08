import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import ts from "@typescript/typescript6";
import { actionAuthorizationErrors } from "./check-actions.ts";

// Guards G2 (server door), G3 to G6, G8 (undeclared packages) and G9 for files under src/. The
// layer rules, G1, G7 and import cycles live in check-boundaries.ts. Every rule has a negative
// fixture in tests/unit/guards.test.ts and holds with an empty baseline; the two ratchets (G6
// presentation size, G10 token literals) are in quality/ratchets/guards.json and may only fall.

const SRC = "src/";

export const FEATURE_PRESENTATION_MAX_LINES = 200;

// G6: the only files that may declare "use client". A new interactive island is a reviewed edit.
export const CLIENT_COMPONENTS: readonly string[] = [
  "src/app/error.tsx",
  "src/app/global-error.tsx",
  "src/features/analytics/presentation/lazy-report-chart.tsx",
  "src/features/analytics/presentation/metrics.tsx",
  "src/features/analytics/presentation/report-chart.tsx",
  "src/features/analytics/presentation/report-filters.tsx",
  "src/features/auth/entry.tsx",
  "src/features/auth/adapters/client.ts",
  "src/features/auth/presentation/invite-form.tsx",
  "src/features/auth/presentation/link-account.tsx",
  "src/features/auth/presentation/revoke-control.tsx",
  "src/features/auth/presentation/sign-in.tsx",
  "src/features/auth/presentation/sign-out.tsx",
  "src/features/operations/presentation/preferences.tsx",
  "src/features/operations/presentation/trace-explorer.tsx",
];

// G2: what a page or route may import from src/server besides the DAL. These expose no protected
// data: typed settings, build metadata, the kit switch, the auth route body, the request-id
// logger and the request helpers (locale, theme, readiness) of auth/session, whose runtime handle stays off limits.
const APP_SERVER_ALLOWED = [
  "src/server/env",
  "src/server/build-info",
  "src/server/kit",
  "src/server/request-id",
  "src/server/auth/handler",
];
const APP_SESSION_HELPERS = "src/server/auth/session";
const RUNTIME_HANDLE = "getAuthRuntime";

// G5: packages that may only appear in specific places. `recharts` is still imported by a feature
// presentation file until the shared dataviz layer exists (PBO-M5-4); the entry is the ratchet.
export const PACKAGE_PLACEMENT: ReadonlyArray<{
  packages: readonly string[];
  allowed: readonly RegExp[];
}> = [
  {
    packages: ["pg", "pg-pool"],
    allowed: [/^src\/features\/[^/]+\/adapters\//, /^src\/server\/(auth|db)\//],
  },
  {
    packages: ["better-auth", "@better-auth"],
    allowed: [/^src\/features\/[^/]+\/adapters\//, /^src\/server\/auth\//],
  },
  {
    packages: ["ajv"],
    allowed: [/^src\/features\/[^/]+\/adapters\//, /^src\/shared\/http\/contract-validator\.ts$/],
  },
  {
    packages: ["recharts"],
    allowed: [
      /^src\/shared\/dataviz\//,
      /^src\/features\/analytics\/presentation\/report-chart\.tsx$/,
    ],
  },
];

const builtins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)]);
const declared = (() => {
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as {
    dependencies?: Record<string, string>;
  };
  // The manifest of this repository, not of the working directory: the CLI also runs on a scratch tree.
  // Code under src/ ships in the image: only runtime dependencies count (G8).
  return new Set(Object.keys(manifest.dependencies ?? {}));
})();

export const packageName = (specifier: string): string => {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? specifier);
};

interface Import {
  specifier: string;
  names: string[] | null;
}

// The imported names when they are all explicit; null for a namespace, default or star form,
// which can reach any export of the module.
function namedBindings(node: ts.ImportDeclaration | ts.ExportDeclaration): string[] | null {
  const names = (list: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>) =>
    list.map((e) => (e.propertyName ?? e.name).text);
  if (ts.isExportDeclaration(node))
    return node.exportClause && ts.isNamedExports(node.exportClause)
      ? names(node.exportClause.elements)
      : null;
  const clause = node.importClause;
  if (!clause) return [];
  if (clause.name) return null;
  if (!clause.namedBindings) return [];
  return ts.isNamedImports(clause.namedBindings) ? names(clause.namedBindings.elements) : null;
}

function declarationImport(node: ts.ImportDeclaration | ts.ExportDeclaration): Import | null {
  if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) return null;
  return { specifier: node.moduleSpecifier.text, names: namedBindings(node) };
}

function callImport(node: ts.CallExpression): Import | null {
  const dynamic =
    node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node.expression) && node.expression.text === "require");
  const [argument] = node.arguments;
  return dynamic && argument && ts.isStringLiteral(argument)
    ? { specifier: argument.text, names: [] }
    : null;
}

function otherImport(node: ts.Node): Import | null {
  if (
    ts.isImportEqualsDeclaration(node) &&
    ts.isExternalModuleReference(node.moduleReference) &&
    ts.isStringLiteral(node.moduleReference.expression)
  )
    return { specifier: node.moduleReference.expression.text, names: null };
  if (
    ts.isImportTypeNode(node) &&
    ts.isLiteralTypeNode(node.argument) &&
    ts.isStringLiteral(node.argument.literal)
  )
    return { specifier: node.argument.literal.text, names: null };
  return null;
}

function importOf(node: ts.Node): Import | null {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return declarationImport(node);
  return ts.isCallExpression(node) ? callImport(node) : otherImport(node);
}

function importsOf(tree: ts.SourceFile): Import[] {
  const found: Import[] = [];
  const visit = (node: ts.Node) => {
    const entry = importOf(node);
    if (entry) found.push(entry);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

const SUBPATH_ROOTS: Record<string, string> = {
  "#server/": "src/server/",
  "#shared/": "src/shared/",
  "#features/": "src/features/",
};

const resolveRaw = (file: string, specifier: string): string =>
  path.posix.join(path.posix.dirname(file), specifier);

// A repo-relative, extension-less target for relative and subpath specifiers; null for packages.
function resolveInternal(file: string, specifier: string): string | null {
  let target: string | null = null;
  if (specifier.startsWith(".")) target = resolveRaw(file, specifier);
  if (specifier.startsWith("@/")) target = `src/${specifier.slice(2)}`;
  for (const [prefix, root] of Object.entries(SUBPATH_ROOTS))
    if (specifier.startsWith(prefix)) target = root + specifier.slice(prefix.length);
  return target ? path.posix.normalize(target).replace(/\.(?:[cm]?ts|tsx)$/, "") : null;
}

const within = (target: string, directory: string) =>
  target === directory || target.startsWith(`${directory}/`);

// A page reaches a feature only through its entry or presentation modules; adapters, application
// and domain stay behind the DAL.
function appFeatureError(target: string): string[] {
  const layer = featureOf(target)?.layer ?? "";
  return layer === "presentation" || /^entry(\.|$)/.test(layer) ? [] : ["app feature dependency"];
}

function appServerError(target: string, names: string[] | null): string[] {
  if (within(target, "src/server/dal") || APP_SERVER_ALLOWED.includes(target)) return [];
  if (target === APP_SESSION_HELPERS && names && !names.includes(RUNTIME_HANDLE)) return [];
  return ["app server dependency"];
}

function appErrors(imports: Import[], file: string): string[] {
  return imports.flatMap(({ specifier, names }) => {
    const target = resolveInternal(file, specifier);
    if (!target) return [];
    if (within(target, "src/features")) return appFeatureError(target);
    return within(target, "src/server") ? appServerError(target, names) : [];
  });
}

function featureOf(target: string): { feature: string; layer: string } | null {
  const [root, , feature, layer] = target.split("/");
  return root === "src" && target.startsWith("src/features/") && feature && layer
    ? { feature, layer }
    : null;
}

function presentationErrors(imports: Import[], file: string, feature: string): string[] {
  return imports.flatMap(({ specifier }) => {
    const target = resolveInternal(file, specifier);
    const other = target ? featureOf(target) : null;
    // A feature's `entry` is its public composition surface; nothing else crosses features.
    return other && other.feature !== feature && !/^entry(\.|$)/.test(other.layer)
      ? ["cross-feature presentation dependency"]
      : [];
  });
}

function presentationReachErrors(imports: Import[], file: string): string[] {
  return imports.flatMap(({ specifier }) => {
    const target = resolveInternal(file, specifier);
    return target && featureOf(target)?.layer === "presentation"
      ? ["presentation reached from server or adapter"]
      : [];
  });
}

function placementErrors(name: string, file: string): string[] {
  return PACKAGE_PLACEMENT.filter(
    (rule) => rule.packages.includes(name) && !rule.allowed.some((place) => place.test(file)),
  ).map(() => `package placement: ${name}`);
}

const isDeclared = (specifier: string, name: string): boolean =>
  builtins.has(specifier) || builtins.has(name) || declared.has(name);

function packageErrors(imports: Import[], file: string): string[] {
  return imports.flatMap(({ specifier }) => {
    if (resolveInternal(file, specifier) || specifier.startsWith("#")) return [];
    const name = packageName(specifier);
    const missing = isDeclared(specifier, name) ? [] : [`undeclared package: ${name}`];
    return [...placementErrors(name, file), ...missing];
  });
}

const hasClientDirective = (tree: ts.SourceFile): boolean => {
  for (const statement of tree.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression))
      return false;
    if (statement.expression.text === "use client") return true;
  }
  return false;
};

// Subpath imports (`#server/*`, `#shared/*`, `#features/*`) replace `../../..` climbs: a relative
// import may go up at most one level. Imports of json or css assets are measured the same way.
function climbErrors(imports: Import[], file: string): string[] {
  return imports.flatMap(({ specifier }) =>
    /^\.\.(?:\/\.\.)+(?:\/|$)/.test(path.posix.normalize(specifier)) &&
    /^src\/(?:server|shared|features)\//.test(resolveRaw(file, specifier))
      ? ["relative import climbs two or more levels: use #server, #shared or #features"]
      : [],
  );
}

// An import() or require() whose specifier is not a string literal hides its target from every
// rule above, so it is refused outright.
const isLoader = (node: ts.CallExpression): boolean =>
  node.expression.kind === ts.SyntaxKind.ImportKeyword ||
  (ts.isIdentifier(node.expression) && node.expression.text === "require");

function dynamicImportErrors(tree: ts.SourceFile): string[] {
  const errors: string[] = [];
  const visit = (node: ts.Node) => {
    const [argument] = ts.isCallExpression(node) ? node.arguments : [];
    if (
      ts.isCallExpression(node) &&
      isLoader(node) &&
      !(argument && ts.isStringLiteralLike(argument))
    )
      errors.push("non-literal dynamic import");
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return errors;
}

function layerErrors(imports: Import[], relative: string): string[] {
  const [, area, feature, layer] = relative.split("/");
  const errors: string[] = [];
  if (area === "app") errors.push(...appErrors(imports, relative));
  if (area === "features" && feature && layer === "presentation")
    errors.push(...presentationErrors(imports, relative, feature));
  if (area === "server" || (area === "features" && layer === "adapters"))
    errors.push(...presentationReachErrors(imports, relative));
  return errors;
}

/** Errors for one file under src/; anything else returns none. */
export function guardErrors(file: string, source: string): string[] {
  const relative = path.relative(process.cwd(), path.resolve(file)).split(path.sep).join("/");
  if (!relative.startsWith(SRC)) return [];
  const kind = /\.tsx$/.test(relative) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const tree = ts.createSourceFile(relative, source, ts.ScriptTarget.Latest, true, kind);
  const imports = importsOf(tree);
  const errors = [
    ...packageErrors(imports, relative),
    ...layerErrors(imports, relative),
    ...climbErrors(imports, relative),
    ...dynamicImportErrors(tree),
  ];
  if (hasClientDirective(tree) && !CLIENT_COMPONENTS.includes(relative))
    errors.push("client component not allowlisted");
  errors.push(...actionAuthorizationErrors(relative, source));
  return errors;
}

/** Lines per `src/features/<f>/presentation` file, for the G6 size ratchet. */
export function presentationLines(sources: Record<string, string>): Record<string, number> {
  const lines: Record<string, number> = {};
  for (const [file, source] of Object.entries(sources))
    if (/^src\/features\/[^/]+\/presentation\/.*\.tsx?$/.test(file))
      lines[file] = source.split("\n").length - (source.endsWith("\n") ? 1 : 0);
  return lines;
}

const LITERAL = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:rgba?|hsla?|oklch)\(/g;

/** Colour literals per file for the G10 report-mode ratchet (css, ts and tsx under src/). */
export function tokenLiterals(sources: Record<string, string>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [file, source] of Object.entries(sources)) {
    // src/design/ holds the generated token files (ADR 0012): colour literals belong there.
    if (!/\.(?:css|tsx?)$/.test(file) || file.startsWith("src/design/")) continue;
    const count = (source.match(LITERAL) ?? []).length;
    if (count > 0) counts[file] = count;
  }
  return counts;
}

export interface GuardRatchet {
  presentationOverLimit: Record<string, number>;
  tokenLiterals: Record<string, number>;
}

function compare(file: string, value: number, allowed: number | undefined, label: string) {
  if (allowed === undefined) return { error: `${label}: new offender ${file} (${value})` };
  if (value > allowed) return { error: `${label}: ${file} rose from ${allowed} to ${value}` };
  if (value < allowed) return { hint: `${label}: ${file} fell to ${value}; tighten the baseline` };
  return {};
}

/** A ratchet may only fall: new entries and growth are errors, shrinkage is a hint. */
export function ratchetErrors(
  current: Record<string, number>,
  baseline: Record<string, number>,
  label: string,
): { errors: string[]; hints: string[] } {
  const results = Object.entries(current).map(([file, value]) =>
    compare(file, value, baseline[file], label),
  );
  const clean = Object.keys(baseline)
    .filter((file) => current[file] === undefined)
    .map((file) => `${label}: ${file} is clean; drop it from the baseline`);
  return {
    errors: results.flatMap((result) => (result.error ? [result.error] : [])),
    hints: [...results.flatMap((result) => (result.hint ? [result.hint] : [])), ...clean],
  };
}

export const overLimit = (lines: Record<string, number>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(lines).filter(([, count]) => count > FEATURE_PRESENTATION_MAX_LINES),
  );
