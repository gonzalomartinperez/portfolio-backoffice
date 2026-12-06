import path from "node:path";
import ts from "@typescript/typescript6";
import { PERMISSIONS } from "../src/features/auth/domain/permissions.ts";

// G9: every Server Action authorizes before it does anything else. A "use server" module may
// export only async functions, and each one must `await authorize(...)` (from the DAL) as one of
// its own top-level statements, not inside a branch, short-circuit or callback, and before any
// other await. The permission is a string literal naming a `:manage` entry of the lattice and
// `authorize` cannot be shadowed by a parameter or a local. A public action would be listed
// in PUBLIC_ACTIONS with a reason; the list is empty because every action mutates membership.
export const PUBLIC_ACTIONS: Readonly<Record<string, string>> = {};

const AUTHORIZE_MODULE = /(?:^|\/)dal\/authorize(?:\.ts)?$/;

function hasUseServer(tree: ts.SourceFile): boolean {
  for (const statement of tree.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression))
      return false;
    if (statement.expression.text === "use server") return true;
  }
  return false;
}

function authorizeIsTheDalFunction(tree: ts.SourceFile): boolean {
  return tree.statements.some(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      AUTHORIZE_MODULE.test(statement.moduleSpecifier.text) &&
      !statement.importClause?.isTypeOnly &&
      statement.importClause?.namedBindings !== undefined &&
      ts.isNamedImports(statement.importClause.namedBindings) &&
      statement.importClause.namedBindings.elements.some(
        (element) =>
          !element.isTypeOnly &&
          element.name.text === "authorize" &&
          (element.propertyName ?? element.name).text === "authorize",
      ),
  );
}

// A Server Action mutates, so it must authorize a `:manage` permission that exists in the lattice.
const MANAGE = PERMISSIONS.filter((permission) => permission.endsWith(":manage")) as string[];

const isAuthorizeAwait = (node: ts.Node): boolean => {
  if (
    !ts.isAwaitExpression(node) ||
    !ts.isCallExpression(node.expression) ||
    !ts.isIdentifier(node.expression.expression) ||
    node.expression.expression.text !== "authorize"
  )
    return false;
  const [permission] = node.expression.arguments;
  return !!permission && ts.isStringLiteral(permission) && MANAGE.includes(permission.text);
};

// An unconditional `await authorize(...)`: not under a branch, loop, short-circuit or callback.
function awaitsAuthorize(statement: ts.Statement): boolean {
  let found = false;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (isAuthorizeAwait(node)) found = true;
    if (
      ts.isIfStatement(node) ||
      ts.isConditionalExpression(node) ||
      ts.isIterationStatement(node, false) ||
      ts.isSwitchStatement(node) ||
      ts.isTryStatement(node) ||
      (ts.isBinaryExpression(node) &&
        [
          ts.SyntaxKind.AmpersandAmpersandToken,
          ts.SyntaxKind.BarBarToken,
          ts.SyntaxKind.QuestionQuestionToken,
        ].includes(node.operatorToken.kind))
    )
      return;
    ts.forEachChild(node, visit);
  };
  if (ts.isVariableStatement(statement) || ts.isExpressionStatement(statement)) visit(statement);
  return found;
}

function containsAwait(statement: ts.Statement): boolean {
  let found = false;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isAwaitExpression(node)) found = true;
    ts.forEachChild(node, visit);
  };
  visit(statement);
  return found;
}

// Nothing may be awaited before the check: only synchronous input validation can precede it.
function authorizesFirst(statements: readonly ts.Statement[]): boolean {
  for (const statement of statements) {
    if (awaitsAuthorize(statement)) return true;
    if (
      containsAwait(statement) ||
      ts.isReturnStatement(statement) ||
      ts.isThrowStatement(statement)
    )
      return false;
  }
  return false;
}

const declaresAuthorize = (node: ts.Node): boolean =>
  (ts.isVariableDeclaration(node) && node.name.getText() === "authorize") ||
  (ts.isFunctionDeclaration(node) && node.name?.text === "authorize") ||
  (ts.isFunctionLike(node) &&
    node.parameters.some((parameter) => parameter.name.getText() === "authorize"));

// `authorize` must be the DAL import: no parameter or local may shadow it.
function shadowsAuthorize(root: ts.FunctionLikeDeclaration): boolean {
  let found = false;
  const visit = (child: ts.Node) => {
    if (declaresAuthorize(child)) found = true;
    ts.forEachChild(child, visit);
  };
  visit(root);
  return found;
}

function inlineDirective(tree: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node) => {
    if (
      ts.isBlock(node) &&
      ts.isFunctionLike(node.parent) &&
      node.statements.some(
        (statement) =>
          ts.isExpressionStatement(statement) &&
          ts.isStringLiteral(statement.expression) &&
          statement.expression.text === "use server",
      )
    )
      found = true;
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

type ExportedAction = { name: string; fn: ts.FunctionLikeDeclaration | undefined };

const isExported = (statement: ts.Statement): boolean =>
  ts.canHaveModifiers(statement) &&
  !!ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

const isOpaqueExport = (statement: ts.Statement): boolean =>
  ts.isExportAssignment(statement) || (ts.isExportDeclaration(statement) && !statement.isTypeOnly);

function declaredFunction(declaration: ts.VariableDeclaration) {
  const init = declaration.initializer;
  return init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) ? init : undefined;
}

function actionsOf(statement: ts.Statement): ExportedAction[] {
  if (isOpaqueExport(statement)) return [{ name: "re-export or default", fn: undefined }];
  if (!isExported(statement)) return [];
  if (ts.isFunctionDeclaration(statement))
    return [{ name: statement.name?.text ?? "default", fn: statement }];
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.map((declaration) => ({
    name: declaration.name.getText(),
    fn: declaredFunction(declaration),
  }));
}

// The runtime exports of a "use server" module; opaque forms (default, re-export) have no body.
const exportedActions = (tree: ts.SourceFile): ExportedAction[] =>
  tree.statements.flatMap(actionsOf);

export function actionAuthorizationErrors(file: string, source: string): string[] {
  const tree = ts.createSourceFile(path.resolve(file), source, ts.ScriptTarget.Latest, true);
  if (!hasUseServer(tree))
    return inlineDirective(tree)
      ? ["inline use server: move the action to a top-level module"]
      : [];
  const dal = authorizeIsTheDalFunction(tree);
  const unguarded = ({ name, fn }: ExportedAction) => {
    if (PUBLIC_ACTIONS[`${file.split(path.sep).join("/")}#${name}`]) return false;
    const statements = fn?.body && ts.isBlock(fn.body) ? fn.body.statements : [];
    return !dal || !fn || shadowsAuthorize(fn) || !authorizesFirst(statements);
  };
  return exportedActions(tree)
    .filter(unguarded)
    .map(({ name }) => `action without authorize: ${name}`);
}
