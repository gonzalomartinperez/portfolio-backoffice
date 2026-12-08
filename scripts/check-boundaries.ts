import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "@typescript/typescript6";
import { guardErrors } from "./guards.ts";

const within = (file: string, directory: string) =>
  file === directory || file.startsWith(directory + path.sep);
function destinationFor(file: string, specifier: string): string | null {
  if (specifier.startsWith(".")) return path.resolve(path.dirname(file), specifier);
  if (specifier.startsWith("@/")) return path.resolve("src", specifier.slice(2));
  for (const prefix of ["server", "shared", "features"])
    if (specifier.startsWith(`#${prefix}/`))
      return path.resolve("src", prefix, specifier.slice(prefix.length + 2));
  return null;
}
const serverPath = (file: string) => within(file, path.resolve("src/server"));
const actionPath = (file: string) =>
  file.replace(/\.(?:[cm]?ts|tsx)$/, "") === path.resolve("src/server/auth/actions");

export const architectureSourceFile = (file: string) => /\.(?:[cm]?ts|tsx)$/.test(file);

type SourcePlacement =
  | "domain"
  | "application"
  | "presentation"
  | "adapters"
  | "entry"
  | "app"
  | "server"
  | "shared"
  | "proxy";

function sourcePlacement(file: string): SourcePlacement | null {
  const relative = path.relative(path.resolve("src"), file);
  const [root, name, layer, ...nested] = relative.split(path.sep);
  if (relative === "proxy.ts") return "proxy";
  if ((root === "app" || root === "server") && name) return root;
  if (
    root === "shared" &&
    name &&
    ["ui", "http", "accessibility", "metric"].includes(name) &&
    layer
  )
    return "shared";
  if (root !== "features" || !name || !/^[a-z][a-z0-9-]*$/.test(name)) return null;
  if (layer && /^entry\.(?:[cm]?ts|tsx)$/.test(layer) && nested.length === 0) return "entry";
  if (nested.length === 0) return null;
  if (
    layer === "domain" ||
    layer === "application" ||
    layer === "presentation" ||
    layer === "adapters"
  )
    return layer;
  return null;
}

// G1: `process.env` is read only in src/server/env.ts. src/proxy.ts is a time-boxed exception while
// the observability PRs (#179, #185) edit it; remove the entry when it moves to env.ts. A unit test
// fails if the entry stops matching a real read, so it cannot linger.
export const PROCESS_ENV_ALLOWED = ["src/server/env.ts", "src/proxy.ts"];

const isProcess = (node: ts.Node): boolean =>
  (ts.isIdentifier(node) && node.text === "process") ||
  (ts.isPropertyAccessExpression(node) &&
    node.name.text === "process" &&
    ts.isIdentifier(node.expression) &&
    ["globalThis", "global"].includes(node.expression.text));

const PROCESS_MODULES = ["node:process", "process"];

// `process` handed around as a value (`const p = process`, `f(process)`, `{ ...process }`) would
// hide a later `.env`; property access on it (`process.cwd()`) stays allowed.
function bareProcessValue(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent))
    return parent.expression !== node;
  if (ts.isTypeQueryNode(parent) || ts.isTypeOfExpression(parent)) return false;
  const declaration =
    (ts.isBindingElement(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isImportSpecifier(parent)) &&
    parent.name === node;
  return !declaration;
}

const requiresProcessModule = (node: ts.CallExpression): boolean =>
  ts.isIdentifier(node.expression) &&
  node.expression.text === "require" &&
  !!node.arguments[0] &&
  ts.isStringLiteralLike(node.arguments[0]) &&
  PROCESS_MODULES.includes(node.arguments[0].text);

const destructuresProcessEnv = (node: ts.VariableDeclaration): boolean =>
  !!node.initializer &&
  isProcess(node.initializer) &&
  ts.isObjectBindingPattern(node.name) &&
  node.name.elements.some((element) => (element.propertyName ?? element.name).getText() === "env");

const importsProcessEnv = (clause: ts.ImportClause | undefined): boolean =>
  !!clause &&
  (!!clause.name ||
    (!!clause.namedBindings &&
      (ts.isNamespaceImport(clause.namedBindings) ||
        clause.namedBindings.elements.some(
          (element) => (element.propertyName ?? element.name).text === "env",
        ))));

const isEnvAccess = (node: ts.PropertyAccessExpression | ts.ElementAccessExpression): boolean =>
  isProcess(node.expression) &&
  (ts.isPropertyAccessExpression(node)
    ? node.name.text === "env"
    : ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === "env");

const readsProcessModule = (node: ts.ImportDeclaration): boolean =>
  ts.isStringLiteral(node.moduleSpecifier) &&
  PROCESS_MODULES.includes(node.moduleSpecifier.text) &&
  importsProcessEnv(node.importClause);

function readsProcessEnv(node: ts.Node): boolean {
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
    return isEnvAccess(node);
  if (ts.isVariableDeclaration(node)) return destructuresProcessEnv(node);
  if (ts.isIdentifier(node)) return node.text === "process" && bareProcessValue(node);
  if (ts.isCallExpression(node)) return requiresProcessModule(node);
  return ts.isImportDeclaration(node) && readsProcessModule(node);
}

export function processEnvReads(file: string, source: string): number {
  const tree = ts.createSourceFile(path.resolve(file), source, ts.ScriptTarget.Latest, true);
  let reads = 0;
  const visit = (node: ts.Node) => {
    if (readsProcessEnv(node)) reads++;
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return reads;
}

function environmentErrors(file: string, source: string): string[] {
  const relative = path.relative(process.cwd(), file).split(path.sep).join("/");
  if (PROCESS_ENV_ALLOWED.includes(relative) || processEnvReads(file, source) === 0) return [];
  return ["process.env outside src/server/env.ts"];
}

const INFRA_PACKAGES = ["pg", "pg-pool", "better-auth", "@better-auth", "better-call", "kysely"];

// G2: routes and pages reach the system only through server/*, a feature's presentation or entry,
// and shared/*; adapters, application, domain and infrastructure packages stay behind the server.
function appDependencyErrors(
  placement: SourcePlacement | null,
  specifier: string,
  destination: string | null,
): string[] {
  if (placement !== "app") return [];
  if (INFRA_PACKAGES.some((name) => specifier === name || specifier.startsWith(`${name}/`)))
    return ["app infrastructure dependency"];
  const features = path.resolve("src/features");
  if (!destination || !within(destination, features)) return [];
  const [, layer] = path.relative(features, destination).split(path.sep);
  return layer === "presentation" || /^entry(?:\.[^.]+)*$/.test(layer ?? "")
    ? []
    : ["app feature dependency"];
}

// `shared/metric` is the one shared module the pure layers may use (Metric<T>, no I/O).
function pureLayerErrors(
  domain: boolean,
  application: boolean,
  feature: string,
  destination: string | null,
): string[] {
  if (
    (!domain && !application) ||
    (destination && within(destination, path.resolve("src/shared/metric")))
  )
    return [];
  const allowed = domain ? ["domain"] : ["application", "domain"];
  const inside =
    !!destination && allowed.some((layer) => within(destination, path.join(feature, layer)));
  if (inside) return [];
  return [domain ? "domain dependency" : "application dependency"];
}

export function boundaryErrors(file: string, source: string) {
  const filename = path.resolve(file);
  const placement = sourcePlacement(filename);
  const relative = path.relative(path.resolve("src/features"), filename);
  const name = relative.split(path.sep)[0];
  const feature = path.resolve("src/features", name && name !== ".." ? name : "operations");
  const domain = placement === "domain";
  const application = placement === "application";
  const presentation = placement === "presentation";
  const adapter = placement === "adapters";
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const client = hasDirective(tree, "use client");
  const errors: string[] = placement === null ? ["unclassified source"] : [];
  function dependency(specifier: unknown) {
    if (typeof specifier !== "string") {
      if (domain || application || presentation || placement === "app")
        errors.push("computed dependency");
      return;
    }
    const destination = destinationFor(filename, specifier);
    if (
      client &&
      (specifier === "server-only" ||
        specifier.startsWith("node:") ||
        specifier === "next/headers" ||
        (destination &&
          ((serverPath(destination) && !actionPath(destination)) ||
            destination.replace(/\.ts$/, "") === path.resolve("src/features/auth/adapters/store"))))
    )
      errors.push("client server dependency");
    errors.push(...pureLayerErrors(domain, application, feature, destination));
    if (
      presentation &&
      ((destination && within(destination, path.join(feature, "adapters"))) ||
        specifier === "server-only" ||
        specifier.startsWith("node:"))
    )
      errors.push("presentation infrastructure dependency");
    if (
      adapter &&
      destination &&
      (within(destination, path.join(feature, "presentation")) ||
        destination.replace(/\.(?:[cm]?ts|tsx)$/, "") === path.join(feature, "entry"))
    )
      errors.push("adapter outer dependency");
    errors.push(...appDependencyErrors(placement, specifier, destination));
    if (!adapter && destination && within(destination, path.resolve("contracts")))
      errors.push("wire schema dependency");
  }
  function inspect(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier)
        dependency(ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : null);
    }
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      const argument = node.arguments[0];
      dependency(argument && ts.isStringLiteral(argument) ? argument.text : null);
    }
    if (ts.isImportTypeNode(node)) {
      const argument = node.argument;
      dependency(
        ts.isLiteralTypeNode(argument) && ts.isStringLiteral(argument.literal)
          ? argument.literal.text
          : null,
      );
    }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const expression = node.moduleReference.expression;
      dependency(expression && ts.isStringLiteral(expression) ? expression.text : null);
    }
    if (
      application &&
      ts.isIdentifier(node) &&
      !(ts.isPropertySignature(node.parent) && node.parent.name === node) &&
      !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) &&
      [
        "window",
        "document",
        "navigator",
        "fetch",
        "localStorage",
        "sessionStorage",
        "process",
        "globalThis",
        "FormData",
        "Headers",
        "Request",
        "Response",
      ].includes(node.text)
    )
      errors.push("application platform global");
    if (
      domain &&
      ts.isIdentifier(node) &&
      !(ts.isPropertySignature(node.parent) && node.parent.name === node) &&
      !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) &&
      [
        "window",
        "document",
        "navigator",
        "fetch",
        "AbortController",
        "AbortSignal",
        "localStorage",
        "sessionStorage",
        "process",
        "ReadableStream",
        "TextDecoder",
        "setTimeout",
        "globalThis",
        "FormData",
        "Headers",
        "Request",
        "Response",
      ].includes(node.text)
    )
      errors.push("domain platform global");
    ts.forEachChild(node, inspect);
  }
  inspect(tree);
  errors.push(...environmentErrors(filename, source));
  errors.push(...guardErrors(filename, source));
  for (const name of source.match(/NEXT_PUBLIC_[A-Z_]+/g) ?? [])
    errors.push(`public environment variable: ${name}`);
  return errors;
}

function hasDirective(tree: ts.SourceFile, directive: string): boolean {
  for (const statement of tree.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression))
      return false;
    if (statement.expression.text === directive) return true;
  }
  return false;
}

function serverActionModule(tree: ts.SourceFile): boolean {
  if (!hasDirective(tree, "use server")) return false;
  let count = 0;
  for (const statement of tree.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (!statement.isTypeOnly) return false;
      continue;
    }
    if (ts.isExportAssignment(statement)) return false;
    if (
      !ts.canHaveModifiers(statement) ||
      !ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    )
      continue;
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) continue;
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
    ) {
      count++;
      continue;
    }
    if (
      ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.every(
        (declaration) =>
          declaration.initializer &&
          (ts.isArrowFunction(declaration.initializer) ||
            ts.isFunctionExpression(declaration.initializer)) &&
          declaration.initializer.modifiers?.some(
            (modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword,
          ),
      )
    ) {
      count++;
      continue;
    }
    return false;
  }
  return count > 0;
}

export function moduleGraphErrors(sources: Record<string, string>): string[] {
  const modules = new Map(
    Object.entries(sources).map(([file, source]) => [path.resolve(file), source]),
  );
  const graph = new Map<string, string[]>();
  const clients = new Set<string>();
  const actions = new Set<string>();
  const serverModules = new Set<string>();
  const computedModules = new Set<string>();
  const errors: string[] = [];
  for (const [file, source] of modules) {
    if (sourcePlacement(file) === null)
      errors.push(`unclassified source: ${path.relative(process.cwd(), file)}`);
    const edges: string[] = [];
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    if (hasDirective(tree, "use client")) clients.add(file);
    if (serverActionModule(tree)) actions.add(file);
    if (serverPath(file)) serverModules.add(file);
    function inspect(node: ts.Node) {
      let specifier: string | undefined;
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      )
        specifier = node.moduleSpecifier.text;
      if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      )
        specifier = node.argument.literal.text;
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require"))
      ) {
        const argument = node.arguments[0];
        if (argument && ts.isStringLiteral(argument)) specifier = argument.text;
        else computedModules.add(file);
      }
      if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference)
      ) {
        const expression = node.moduleReference.expression;
        if (expression && ts.isStringLiteral(expression)) specifier = expression.text;
      }
      if (
        specifier === "server-only" ||
        specifier?.startsWith("node:") ||
        specifier === "pg" ||
        specifier === "better-auth"
      )
        serverModules.add(file);
      const base = specifier ? destinationFor(file, specifier) : null;
      if (base) {
        const target = [
          base,
          `${base}.ts`,
          `${base}.tsx`,
          `${base}.mts`,
          `${base}.cts`,
          base.replace(/\.js$/, ".ts"),
          base.replace(/\.jsx$/, ".tsx"),
          base.replace(/\.mjs$/, ".mts"),
          base.replace(/\.cjs$/, ".cts"),
          path.join(base, "index.ts"),
          path.join(base, "index.tsx"),
          path.join(base, "index.mts"),
          path.join(base, "index.cts"),
        ].find((candidate) => modules.has(candidate));
        if (target) edges.push(target);
      }
      ts.forEachChild(node, inspect);
    }
    inspect(tree);
    graph.set(file, edges);
  }
  const visited = new Set<string>();
  const stack = new Set<string>();
  function visit(file: string) {
    if (stack.has(file)) {
      errors.push(`import cycle: ${path.relative(process.cwd(), file)}`);
      return;
    }
    if (visited.has(file)) return;
    stack.add(file);
    for (const target of graph.get(file) ?? []) visit(target);
    stack.delete(file);
    visited.add(file);
  }
  for (const file of modules.keys()) visit(file);
  for (const file of clients) {
    const seen = new Set<string>();
    function inspectClient(target: string) {
      if (seen.has(target)) return;
      seen.add(target);
      // Next turns explicitly marked Server Actions into RPC references.
      if (actions.has(target)) return;
      if (computedModules.has(target))
        errors.push(`client computed dependency: ${path.relative(process.cwd(), target)}`);
      if (serverModules.has(target))
        errors.push(
          `client reaches server module: ${path.relative(process.cwd(), file)} -> ${path.relative(process.cwd(), target)}`,
        );
      for (const child of graph.get(target) ?? []) inspectClient(child);
    }
    inspectClient(file);
  }
  return errors;
}

/** Boundary violations of the real tree under `root`, one `file: message` line each. */
export function treeErrors(root = "src"): string[] {
  const sources: Record<string, string> = {};
  const errors: string[] = [];
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter(architectureSourceFile)
    .sort()) {
    const name = path.join(root, file).split(path.sep).join("/");
    sources[name] = readFileSync(name, "utf8");
    for (const error of boundaryErrors(name, sources[name])) errors.push(`${name}: ${error}`);
  }
  return [...errors, ...moduleGraphErrors(sources)];
}

// CLI entry: the scorecard D1 probe runs this and counts a nonzero exit as a failure.
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const errors = treeErrors();
  for (const error of errors) console.error(error);
  if (errors.length === 0) console.log("Architecture boundaries: no violations.");
  process.exitCode = errors.length > 0 ? 1 : 0;
}
