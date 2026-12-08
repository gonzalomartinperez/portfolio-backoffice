import assert from "node:assert/strict";
import { test } from "vitest";
import { actionAuthorizationErrors } from "../../scripts/check-actions.ts";
import { enumerateSurface, read } from "../security/source-tree.ts";

const IMPORT = 'import { authorize } from "../dal/authorize.ts";\n';
const action = (body: string, imports = IMPORT) =>
  `"use server";\n${imports}export async function act(data: FormData) {\n${body}\n}\n`;

test("every Server Action in src/ awaits authorize as a top-level statement (G9)", () => {
  const files = new Set<string>();
  for (const [surface, file] of enumerateSurface())
    if (surface.startsWith("action ")) files.add(file);
  assert.ok(files.size > 0, "no Server Action module found");
  for (const file of files) assert.deepEqual(actionAuthorizationErrors(file, read(file)), [], file);
});

test("G9 accepts the pipeline shape", () => {
  for (const body of [
    'const actor = await authorize("access:manage");',
    'await authorize("access:manage");\nreturn data;',
  ])
    assert.deepEqual(actionAuthorizationErrors("src/server/auth/x.ts", action(body)), [], body);
});

test("G9 negative fixtures: an action that skips or fakes the check fails", () => {
  const cases: Array<[string, string]> = [
    ["no check", action("return data;")],
    ["not awaited", action('authorize("access:manage");')],
    ["conditional", action('if (data) await authorize("access:manage");')],
    ["ternary", action('const x = data ? await authorize("access:manage") : null;')],
    ["loop", action('for (const k of []) await authorize("access:manage");')],
    ["inside a callback", action('[1].forEach(async () => { await authorize("x"); });')],
    ["a role check instead", action('if (data.get("role") !== "owner") return;')],
    [
      "a local authorize that is not the DAL function",
      action('await authorize("access:manage");', "const authorize = async (_: string) => {};\n"),
    ],
    [
      "authorize from another module",
      action('await authorize("access:manage");', 'import { authorize } from "./other.ts";\n'),
    ],
    [
      "renamed import",
      action(
        'await authorize("access:manage");',
        'import { requireSession as authorize } from "../dal/authorize.ts";\n',
      ),
    ],
    ["short-circuit and", action('const x = data && (await authorize("access:manage"));')],
    ["short-circuit or", action('const x = data || (await authorize("access:manage"));')],
    ["nullish", action('const x = data ?? (await authorize("access:manage"));')],
    ["try block", action('try { await authorize("access:manage"); } catch {}')],
    ["after another await", action('await other(data);\nawait authorize("access:manage");')],
    ["a read permission on a mutation", action('await authorize("operations:read");')],
    ["an unknown permission", action('await authorize("nope:manage");')],
    ["a computed permission", action("await authorize(String(data));")],
    [
      "a shadowing parameter",
      `"use server";\n${IMPORT}export async function act(authorize: () => Promise<void>) {\nawait authorize();\n}`,
    ],
    [
      "a shadowing local",
      action('const authorize = async (_: string) => {};\nawait authorize("access:manage");'),
    ],
    ["a return before the check", action('return 1;\nawait authorize("access:manage");')],
    ["default export", `"use server";\n${IMPORT}export default async () => 1;`],
    ["const arrow without check", `"use server";\n${IMPORT}export const act = async () => 1;`],
  ];
  for (const [name, source] of cases)
    assert.notEqual(actionAuthorizationErrors("src/server/auth/x.ts", source).length, 0, name);
});

test("G9 allows synchronous validation before the check but flags inline directives", () => {
  assert.deepEqual(
    actionAuthorizationErrors(
      "src/server/auth/x.ts",
      action('const email = String(data.get("email"));\nawait authorize("access:manage");'),
    ),
    [],
  );
  assert.notEqual(
    actionAuthorizationErrors(
      "src/app/form.tsx",
      'export function Form() { async function save() { "use server"; return 1; } return save; }',
    ).length,
    0,
  );
});

test("G9 ignores modules that are not Server Action modules", () => {
  assert.deepEqual(
    actionAuthorizationErrors("src/server/a.ts", "export async function f() { return 1; }"),
    [],
  );
});
