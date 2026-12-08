import assert from "node:assert/strict";
import { Pool } from "pg";
import { test, vi } from "vitest";
import { configuredLevel, formatLine, log, redact, redactString } from "../../src/server/log.ts";
import { authEnv } from "../security/auth-harness.ts";
import { read, sourceFiles } from "../security/source-tree.ts";

const sentinels = [
  "owner@example.test",
  "sentinel-token-0123456789abcdef0123456789abcdef",
  // Built at runtime so the secret scanner does not mistake these synthetic fixtures for secrets.
  ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0In0", "c2lnbmF0dXJl"].join("."),
  "postgres://owner:hunter2pass@db.internal:5432/backoffice",
  "Bearer abc.def-ghi_jkl",
  `${["better-auth", "session_token"].join(".")}=abcdef0123456789abcdef0123456789; Path=/`,
  "0123456789abcdef0123456789abcdef",
];

function lineWith(fields: Record<string, unknown>, msg = "event") {
  return formatLine("info", msg, fields, new Date("2026-12-05T00:00:00.000Z"));
}

test("a line is single-line JSON with timestamp, level, msg and request_id", () => {
  const line = lineWith({ request_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7", status: 200 });
  assert.equal(line.includes("\n"), false);
  assert.deepEqual(JSON.parse(line), {
    timestamp: "2026-12-05T00:00:00.000Z",
    level: "info",
    msg: "event",
    request_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    status: 200,
  });
});

test("caller fields cannot override timestamp, level or msg", () => {
  const parsed = JSON.parse(lineWith({ level: "debug", msg: "x", timestamp: "y" }));
  assert.equal(parsed.level, "info");
  assert.equal(parsed.msg, "event");
  assert.equal(parsed.timestamp, "2026-12-05T00:00:00.000Z");
});

test("values under sensitive keys are redacted whatever they hold", () => {
  const parsed = JSON.parse(
    lineWith({
      email: "x",
      userEmail: 1,
      token: { nested: "a" },
      Cookie: "a=b",
      "set-cookie": "a=b",
      client_secret: "s",
      password: "p",
      authorization: "a",
      sessionId: "s",
      databaseUrl: "u",
      apiKey: "k",
      invitation_token: "t",
      status: 200,
    }),
  );
  for (const key of Object.keys(parsed).filter(
    (k) => !["timestamp", "level", "msg", "status"].includes(k),
  ))
    assert.equal(parsed[key], "[redacted]", key);
  assert.equal(parsed.status, 200);
});

test("secret-looking values are removed by pattern in any field, nesting or message", () => {
  for (const sentinel of sentinels) {
    const line = lineWith(
      { note: `failed for ${sentinel} twice`, deep: { list: [{ detail: sentinel }] } },
      `lookup ${sentinel}`,
    );
    for (const part of [
      "owner@example.test",
      "hunter2pass",
      "sentinel-token",
      "c2lnbmF0dXJl",
      "abc.def-ghi_jkl",
      "abcdef0123456789abcdef01",
    ])
      assert.equal(line.includes(part), false, `${part} leaked from ${sentinel}`);
  }
});

test("bypass attempts found in review stay redacted", () => {
  const attempts = [
    "Authorization: Basic dXNlcjpwYXNzd29yZA==",
    '{"token":"abc12345","password": "hunter2"}',
    "pass=hunter2 passwd=hunter2 secret_key=abcd1234",
    'x_token="abcdefghijklmnopqrstuvwxyz"',
    "session ABCDEFGHIJKLMNOPQRSTUVWXYZ012345",
    ["sk", "live", "51Habcdefghijklmnopqrstu"].join("_"),
    "owner%40example.test and josé@exämple.test",
    "postgres://u:pa/ss@db.internal/x and postgres://u:p@ss@db/x",
  ];
  for (const attempt of attempts) {
    const out = redactString(attempt);
    for (const leaked of [
      "dXNlcjpwYXNzd29yZA",
      "abc12345",
      "hunter2",
      "abcd1234",
      "abcdefghijkl",
      "ABCDEFGHIJKLMNOP",
      "sk_live",
      "example.test",
      "exämple",
      "pa/ss",
      "p@ss",
    ])
      assert.equal(out.includes(leaked), false, `${leaked} leaked from ${attempt}`);
  }
});

test("identity fields, binary data and oversized structures are contained", () => {
  const parsed = JSON.parse(
    lineWith({
      phone: "+5491122334455",
      ip: "203.0.113.9",
      headers: { "X-Auth": "abc", jwtValue: "x" },
      body: Buffer.from("hunter2"),
      many: Array.from({ length: 500 }, (_, index) => index),
    }),
  );
  assert.equal(parsed.phone, "[redacted]");
  assert.equal(parsed.ip, "[redacted]");
  assert.deepEqual(parsed.headers, { "X-Auth": "[redacted]", jwtValue: "[redacted]" });
  assert.equal(parsed.body, "[binary 7 bytes]");
  assert.equal(parsed.many.length, 51);
});

test("a shared reference is logged twice, a throwing getter never throws", () => {
  const shared = { value: 1 };
  assert.deepEqual(redact({ a: shared, b: shared }), { a: { value: 1 }, b: { value: 1 } });
  const hostile = {};
  Object.defineProperty(hostile, "x", {
    enumerable: true,
    get() {
      throw new Error("boom");
    },
  });
  const line = lineWith({ hostile });
  assert.equal(JSON.parse(line).log_error, true);
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  assert.doesNotThrow(() => log.error("failing", { hostile }));
});

test("redaction time is bounded for pathological input", () => {
  const started = performance.now();
  for (const input of [
    "a".repeat(100_000),
    `${"a.".repeat(50_000)}`,
    `a@${"a-".repeat(30_000)}`,
    `${"a".repeat(50_000)}://`,
  ])
    redactString(input);
  assert.ok(performance.now() - started < 1000);
});

test("the request id keeps its value, a forged one does not", () => {
  const id = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
  assert.equal(JSON.parse(lineWith({ request_id: id })).request_id, id);
  assert.equal(JSON.parse(lineWith({ request_id: "owner@example.test" })).request_id, "[redacted]");
});

test("an Error is logged by name only, never its message, stack or cause", () => {
  const error = new TypeError("password authentication failed for owner@example.test");
  const line = lineWith({ err: error });
  assert.deepEqual(JSON.parse(line).err, { name: "TypeError" });
  assert.equal(line.includes("owner@example.test"), false);
});

test("odd values do not throw: cycles, bigint, functions, deep nesting, invalid dates", () => {
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  assert.doesNotThrow(() =>
    lineWith({
      cyclic,
      big: BigInt(10),
      fn: () => 1,
      date: new Date("nope"),
      deep: { a: { b: { c: { d: { e: { f: 1 } } } } } },
    }),
  );
  assert.equal(redact(BigInt(10)), "10");
  assert.equal(redact(undefined), undefined);
});

test("ordinary operational fields survive redaction", () => {
  const safe = {
    route: "/api/ready",
    status_code: 503,
    duration_ms: 12,
    request_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  };
  assert.deepEqual(redact(safe), safe);
  assert.equal(redactString("database connection interrupted"), "database connection interrupted");
});

test("long strings are truncated", () => {
  assert.ok(redactString("a ".repeat(1000)).length < 600);
});

test("level filtering follows LOG_LEVEL and defaults to info", () => {
  assert.equal(configuredLevel(undefined), "info");
  assert.equal(configuredLevel("nonsense"), "info");
  assert.equal(configuredLevel("DEBUG"), "debug");
  const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  vi.stubEnv("LOG_LEVEL", "warn");
  log.info("quiet");
  log.warn("loud");
  log.error("loudest");
  assert.equal(out.mock.calls.length, 0);
  assert.equal(err.mock.calls.length, 2);
});

test("child loggers bind fields and write info to stdout, errors to stderr", () => {
  const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  const bound = log.child({ request_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7" });
  bound.info("hello", { email: "owner@example.test" });
  bound.error("boom");
  const info = JSON.parse(String(out.mock.calls[0]?.[0]));
  assert.equal(info.request_id, "7c9e6679-7425-40de-944b-e07fc1f90ae7");
  assert.equal(info.email, "[redacted]");
  assert.equal(JSON.parse(String(err.mock.calls[0]?.[0])).level, "error");
});

test("src/server/log.ts is the only log sink under src/", () => {
  const loggerImport = /from\s+["'][^"']*(?:pino|winston|bunyan|debug)["']/;
  assert.deepEqual(
    sourceFiles().filter((file) => loggerImport.test(read(file))),
    [],
  );
  const sinkPattern = /\b(?:console\b|process\s*(?:\.|\[\s*["'])\s*std(?:out|err)\b)/;
  const sinks = sourceFiles().filter((file) => sinkPattern.test(read(file)));
  assert.deepEqual(sinks, ["src/server/log.ts"]);
});

test("a database error emitted on the pool is logged without its message or the connection URL", async () => {
  vi.stubEnv("NODE_ENV", "test");
  const { createAuthRuntime } = await import("../../src/server/auth/runtime.ts");
  const { readAuthConfiguration } = await import("../../src/server/auth/config.ts");
  const pool = new Pool({ connectionString: authEnv.BACKOFFICE_DATABASE_URL });
  const written = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  createAuthRuntime(readAuthConfiguration(authEnv), pool);
  pool.emit(
    "error",
    new Error(
      "password authentication failed for user owner@example.test at 203.0.113.9 SELECT * FROM session WHERE token='sentinel'",
    ),
  );
  assert.equal(written.mock.calls.length, 1);
  const line = String(written.mock.calls[0]?.[0]);
  assert.deepEqual(
    { level: JSON.parse(line).level, msg: JSON.parse(line).msg },
    { level: "error", msg: "database connection interrupted" },
  );
  for (const leaked of ["owner@example.test", "203.0.113.9", "sentinel", "SELECT"])
    assert.equal(line.includes(leaked), false);
  await pool.end();
});

test("IPv4 and IPv6 addresses are redacted from free text", () => {
  const out = redactString("denied 203.0.113.5 and 2001:db8::1 for u");
  assert.equal(out, "denied [redacted] and [redacted] for u");
  for (const ip of ["::1", "fe80::1ff:fe23:4567:890a", "2001:0db8:85a3:0000:0000:8a2e:0370:7334"])
    assert.equal(redactString(`peer ${ip} left`), "peer [redacted] left", ip);
  assert.equal(redactString("from 10.0.0.1:8080"), "from [redacted]:8080");
  // Plain text, ratios and clock values are untouched.
  for (const keep of ["took 12:30:45 today", "ratio 3:1 ok", "version 1.2 and v1.2.3"])
    assert.equal(redactString(keep), keep, keep);
});
