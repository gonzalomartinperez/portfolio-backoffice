import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "vitest";
import { boundaryErrors } from "../../scripts/check-boundaries.ts";
import {
  CLIENT_COMPONENTS,
  type GuardRatchet,
  guardErrors,
  overLimit,
  packageName,
  presentationLines,
  ratchetErrors,
  tokenLiterals,
} from "../../scripts/guards.ts";

// Layer rules are tested apart from the subpath-import rule, which has its own test.
const CLIMB = "relative import climbs two or more levels: use #server, #shared or #features";
const layerOnly = (file: string, source: string) =>
  guardErrors(file, source).filter((error) => error !== CLIMB);
const read = (file: string) => readFileSync(file, "utf8");
const tree = (): Record<string, string> => {
  const sources: Record<string, string> = {};
  for (const file of readdirSync("src", { recursive: true, encoding: "utf8" }))
    if (/\.(?:css|tsx?)$/.test(file)) sources[`src/${file}`] = read(`src/${file}`);
  return sources;
};
const ratchet = JSON.parse(read("quality/ratchets/guards.json")) as GuardRatchet;

test("every file under src/ passes the guards with an empty baseline", () => {
  for (const [file, source] of Object.entries(tree()))
    if (/\.tsx?$/.test(file)) {
      assert.deepEqual(guardErrors(file, source), [], file);
      assert.deepEqual(boundaryErrors(file, source), [], file);
    }
});

test("G2: pages and routes reach protected data only through server/dal", () => {
  const page = "src/app/(operations)/page.tsx";
  for (const specifier of [
    "../../server/operations",
    "../../server/operations.ts",
    "../../server/analytics",
    "../../server/feedback",
    "../../server/container",
    "../../server/auth/runtime",
    "#server/operations.ts",
  ])
    assert.ok(
      layerOnly(page, `import { x } from "${specifier}";`).includes("app server dependency"),
      specifier,
    );
  // The runtime handle of the session module is as private as the store behind it.
  assert.ok(
    layerOnly(page, 'import { getAuthRuntime } from "../../server/auth/session";').includes(
      "app server dependency",
    ),
  );
  for (const specifier of [
    "../../server/dal/overview",
    "../../server/env.ts",
    "../../server/build-info",
    "../../server/kit.ts",
    "../../server/auth/handler.ts",
    "../../server/request-id.ts",
    "#server/dal/overview.ts",
  ])
    assert.deepEqual(layerOnly(page, `import { x } from "${specifier}";`), [], specifier);
  assert.deepEqual(
    layerOnly(page, 'import { getAuthLocale, readiness } from "../../server/auth/session";'),
    [],
  );
});

test("G2 and G3 normalize dot segments, and the runtime handle has no side door", () => {
  const page = "src/app/(operations)/page.tsx";
  for (const source of [
    'import { x } from "#server/dal/../operations";',
    'import { x } from "@/server/dal/../operations";',
    'import * as s from "#server/auth/session";',
    'import s from "#server/auth/session";',
    'export { getAuthRuntime } from "#server/auth/session";',
    'export * from "#server/auth/session";',
    'import x = require("#server/operations");',
    'type T = typeof import("#server/operations");',
  ])
    assert.ok(layerOnly(page, source).includes("app server dependency"), source);
  assert.ok(
    layerOnly(
      "src/features/operations/presentation/dashboard.tsx",
      'import { x } from "#features/operations/../auth/presentation/sign-out";',
    ).includes("cross-feature presentation dependency"),
  );
});

test("G2: a page imports only entry and presentation modules of a feature", () => {
  const page = "src/app/(operations)/page.tsx";
  for (const specifier of [
    "#features/auth/adapters/store.ts",
    "#features/operations/application/read.ts",
    "#features/operations/domain/models.ts",
    "#features/operations/adapters/../application/read",
    "../../features/operations/adapters/http",
    "@/features/analytics/application/selection",
  ])
    assert.ok(
      layerOnly(page, `import { x } from "${specifier}";`).includes("app feature dependency"),
      specifier,
    );
  assert.ok(
    layerOnly(page, 'const m = await import("#features/auth/adapters/store.ts");').includes(
      "app feature dependency",
    ),
  );
  for (const specifier of [
    "#features/auth/entry.tsx",
    "#features/operations/presentation/dashboard.tsx",
    "../../features/analytics/presentation/report",
  ])
    assert.deepEqual(layerOnly(page, `import { x } from "${specifier}";`), [], specifier);
});

test("G2: a dynamic import or require with a non-literal specifier is flagged", () => {
  const page = "src/app/(operations)/page.tsx";
  for (const source of [
    "const m = await import(name);",
    'const m = await import("#features/" + name);',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: fixture source text
    "const m = await import(`#features/${name}`);",
    "const m = require(name);",
    "const m = await import();",
  ])
    assert.ok(layerOnly(page, source).includes("non-literal dynamic import"), source);
  for (const source of [
    'const m = await import("#shared/ui/intl.ts");',
    "const m = await import(`#shared/ui/intl.ts`);",
  ])
    assert.deepEqual(layerOnly(page, source), [], source);
});

test("climb evasions and dev dependencies are caught", () => {
  const climb = "relative import climbs two or more levels: use #server, #shared or #features";
  const file = "src/features/operations/presentation/dashboard.tsx";
  for (const specifier of ["./../../../shared/x", "../domain/../../../shared/x"])
    assert.ok(guardErrors(file, `import x from "${specifier}";`).includes(climb), specifier);
  for (const name of ["vitest", "typescript"])
    assert.ok(
      guardErrors("src/shared/a.ts", `import x from "${name}";`).includes(
        `undeclared package: ${name}`,
      ),
      name,
    );
  assert.ok(
    guardErrors("src/shared/a.ts", 'type T = import("lodash").X;').includes(
      "undeclared package: lodash",
    ),
  );
});

test("G3: a presentation file does not import another feature except its entry", () => {
  const file = "src/features/operations/presentation/dashboard.tsx";
  for (const specifier of [
    "../../auth/presentation/sign-out",
    "../../analytics/domain/models",
    "#features/auth/presentation/sign-out.tsx",
  ])
    assert.ok(
      layerOnly(file, `import { x } from "${specifier}";`).includes(
        "cross-feature presentation dependency",
      ),
      specifier,
    );
  for (const specifier of [
    "../../auth/entry",
    "./charts",
    "../domain/models",
    "#features/auth/entry.tsx",
  ])
    assert.deepEqual(layerOnly(file, `import { x } from "${specifier}";`), [], specifier);
});

test("G4: server code and adapters never import presentation", () => {
  assert.ok(
    guardErrors(
      "src/server/analytics.ts",
      'import { x } from "../features/analytics/presentation/selection";',
    ).includes("presentation reached from server or adapter"),
  );
  assert.ok(
    guardErrors(
      "src/features/auth/adapters/store.ts",
      'import { x } from "../../operations/presentation/copy";',
    ).includes("presentation reached from server or adapter"),
  );
  assert.deepEqual(
    guardErrors(
      "src/server/analytics.ts",
      'import { x } from "../features/analytics/application/selection";',
    ),
    [],
  );
});

test("G5: packages stay where their layer allows", () => {
  const cases: Array<[string, string, boolean]> = [
    ["pg", "src/features/operations/presentation/dashboard.tsx", false],
    ["pg", "src/app/page.tsx", false],
    ["pg", "src/features/auth/adapters/store.ts", true],
    ["pg", "src/server/db/migrate.ts", true],
    ["better-auth/react", "src/features/operations/presentation/dashboard.tsx", false],
    ["better-auth", "src/server/auth/runtime.ts", true],
    ["ajv", "src/features/operations/domain/models.ts", false],
    ["ajv", "src/shared/http/contract-validator.ts", true],
    ["ajv", "src/features/operations/adapters/validate.ts", true],
    ["recharts", "src/features/operations/presentation/charts.tsx", false],
    ["recharts", "src/features/analytics/presentation/report-chart.tsx", true],
    ["recharts", "src/shared/dataviz/chart-frame.tsx", true],
  ];
  for (const [name, file, ok] of cases) {
    const errors = guardErrors(file, `import x from "${name}";`);
    assert.equal(
      errors.some((error) => error.startsWith("package placement")),
      !ok,
      `${name} in ${file}`,
    );
  }
});

test("G6: only allowlisted files declare use client, and the allowlist stays honest", () => {
  const client = '"use client";\nexport const x = 1;\n';
  assert.ok(
    guardErrors("src/features/operations/presentation/new.tsx", client).includes(
      "client component not allowlisted",
    ),
  );
  assert.ok(
    guardErrors("src/app/new/page.tsx", `// c\n${client}`).includes(
      "client component not allowlisted",
    ),
  );
  assert.deepEqual(guardErrors("src/app/error.tsx", client), []);
  for (const file of CLIENT_COMPONENTS) {
    assert.ok(existsSync(file), `${file} no longer exists; remove it from CLIENT_COMPONENTS`);
    assert.match(read(file), /^(?:\/\/[^\n]*\n)*\s*["']use client["']/, file);
  }
  assert.equal(new Set(CLIENT_COMPONENTS).size, CLIENT_COMPONENTS.length);
});

test("G6: presentation files stay at most 200 lines, ratcheted", () => {
  const lines = presentationLines(tree());
  const { errors, hints } = ratchetErrors(
    overLimit(lines),
    ratchet.presentationOverLimit,
    "presentation lines",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(hints, [], "a presentation file shrank: tighten quality/ratchets/guards.json");
  assert.deepEqual(overLimit({ "a.tsx": 200, "b.tsx": 201 }), { "b.tsx": 201 });
});

test("G8: undeclared packages fail, builtins and subpath imports do not", () => {
  const file = "src/shared/http/value.ts";
  assert.ok(guardErrors(file, 'import x from "lodash";').includes("undeclared package: lodash"));
  assert.ok(
    guardErrors(file, 'import x from "@scope/pkg/deep";').includes(
      "undeclared package: @scope/pkg",
    ),
  );
  assert.ok(
    guardErrors(file, 'const x = require("left-pad");').includes("undeclared package: left-pad"),
  );
  assert.ok(
    guardErrors(file, 'const x = await import("left-pad");').includes(
      "undeclared package: left-pad",
    ),
  );
  for (const ok of [
    "node:crypto",
    "node:fs/promises",
    "next/headers",
    "react",
    "server-only",
    "./local",
    "#shared/ui/theme.ts",
  ])
    assert.deepEqual(guardErrors(file, `import x from "${ok}";`), [], ok);
  assert.equal(packageName("@scope/pkg/deep"), "@scope/pkg");
  assert.equal(packageName("next/headers"), "next");
});

test("subpath imports replace relative climbs of two or more levels", () => {
  const message = "relative import climbs two or more levels: use #server, #shared or #features";
  const file = "src/features/operations/presentation/dashboard.tsx";
  for (const specifier of [
    "../../../shared/ui/button.tsx",
    "../../auth/entry",
    "../../../server/kit.ts",
  ])
    assert.ok(guardErrors(file, `import x from "${specifier}";`).includes(message), specifier);
  for (const specifier of [
    "../domain/models",
    "./charts",
    "#shared/ui/button.tsx",
    "#features/auth/entry.tsx",
  ])
    assert.ok(!guardErrors(file, `import x from "${specifier}";`).includes(message), specifier);
  // Files that import outside src (contracts, package.json) are not subpath candidates.
  assert.ok(
    !guardErrors(
      "src/features/feedback/adapters/validate.ts",
      'import schema from "../../../../contracts/assistant-api/feedback.schema.json" with { type: "json" };',
    ).includes(message),
  );
});

test("G9 runs on every source file: an action without authorize fails the boundary check", () => {
  assert.ok(
    boundaryErrors(
      "src/server/auth/extra-actions.ts",
      '"use server";\nexport async function act() { return 1; }\n',
    ).includes("action without authorize: act"),
  );
});

test("G10 (report mode): colour literals are counted per file and ratcheted", () => {
  assert.deepEqual(
    tokenLiterals({
      "src/a.css": "a{color:#fff;background:#12345678;border:1px solid rgb(0 0 0);x:oklch(1 0 0)}",
      "src/b.css": "a{color:var(--x);border-color:transparent}",
      "src/c.tsx": 'const x = "#abc"; const y = `hsl(0 0% 0%)`;',
      "src/d.md": "#fff",
    }),
    { "src/a.css": 4, "src/c.tsx": 2 },
  );
  const { errors, hints } = ratchetErrors(
    tokenLiterals(tree()),
    ratchet.tokenLiterals,
    "token literals",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(hints, [], "literals fell: tighten quality/ratchets/guards.json");
  assert.deepEqual(ratchetErrors({ "x.css": 3, "y.css": 1 }, { "x.css": 2 }, "t").errors, [
    "t: x.css rose from 2 to 3",
    "t: new offender y.css (1)",
  ]);
  assert.deepEqual(ratchetErrors({ "x.css": 1 }, { "x.css": 2, "z.css": 1 }, "t").hints, [
    "t: x.css fell to 1; tighten the baseline",
    "t: z.css is clean; drop it from the baseline",
  ]);
});
