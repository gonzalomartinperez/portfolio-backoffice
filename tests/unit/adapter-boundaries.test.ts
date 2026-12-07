import assert from "node:assert/strict";
import { test } from "vitest";
import {
  dailyTotals,
  validSemanticDimensions,
} from "../../src/features/analytics/domain/models.ts";
import { callbackResponse } from "../../src/features/auth/adapters/callback-response.ts";
import { revokeViewerAccess } from "../../src/features/auth/application/manage-access.ts";
import type { Access } from "../../src/features/auth/domain/access.ts";
import { parseFeedback } from "../../src/features/operations/adapters/feedback-validate.ts";
import { validateGrafanaDestination } from "../../src/features/operations/adapters/grafana-link.ts";
import { selectTraces } from "../../src/features/operations/domain/insights.ts";
import type { ExecutionTrace } from "../../src/features/operations/domain/models.ts";
import { feedbackPayload } from "../fixtures/feedback.ts";

test("feedback timestamps accept Z and +00:00 with up to six fractional digits only", () => {
  for (const observed_at of [
    "2026-10-17T12:00:00Z",
    "2026-10-17T12:00:00+00:00",
    "2026-10-17T12:00:00.1Z",
    "2026-10-17T12:00:00.123456+00:00",
  ])
    assert.equal(parseFeedback({ ...feedbackPayload, observed_at }).observedAt, observed_at);
  for (const observed_at of [
    "2026-10-17T12:00:00",
    "2026-10-17T12:00:00+01:00",
    "2026-10-17T12:00:00-00:00",
    "2026-10-17T12:00:00.Z",
    "2026-10-17T12:00:00.1234567Z",
    "2026-10-17T12:00:00.aZ",
    "x2026-10-17T12:00:00Z",
    "2026-10-17T12:00:00Zx",
    "2026-02-31T12:00:00Z",
  ])
    assert.throws(
      () => parseFeedback({ ...feedbackPayload, observed_at }),
      (error) => error instanceof Error && error.message === "Invalid feedback values",
      observed_at,
    );
});

test("feedback accepts only plain objects and reports schema violations", () => {
  const invalid = (value: unknown) =>
    assert.throws(
      () => parseFeedback(value),
      (error) => error instanceof Error && error.message === "Invalid feedback",
    );
  assert.deepEqual(parseFeedback(feedbackPayload), {
    observedAt: "2026-10-17T12:00:00+00:00",
    up: 14,
    down: 3,
  });
  assert.equal(parseFeedback(Object.assign(Object.create(null), feedbackPayload)).up, 14);
  for (const value of [null, undefined, 0, "x", true, [], [feedbackPayload]]) invalid(value);
  class Wrapped {
    constructor() {
      Object.assign(this, feedbackPayload);
    }
  }
  invalid(new Wrapped());
  invalid(Object.create(feedbackPayload));
  invalid({ ...feedbackPayload, up: -1 });
});

test("Grafana destinations are bounded, control-free dashboard links on https or loopback", () => {
  const dashboard = "/d/abc_123/overview-1";
  for (const origin of [
    "https://grafana.example",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ])
    assert.equal(validateGrafanaDestination(`${origin}${dashboard}`), `${origin}${dashboard}`);
  assert.equal(
    validateGrafanaDestination("https://grafana.example/d/abc/slug/"),
    "https://grafana.example/d/abc/slug/",
  );
  for (const value of [
    undefined,
    "",
    "http://grafana.example/d/abc/slug",
    "http://localhost.evil.example/d/abc/slug",
    "ftp://localhost/d/abc/slug",
    "https://u@grafana.example/d/abc/slug",
    "https://:p@grafana.example/d/abc/slug",
    "https://grafana.example/d/abc/slug?x=1",
    "https://grafana.example/d/abc/slug#x",
    "https://grafana.example/d/abc",
    "https://grafana.example/x/abc/slug",
    "https://grafana.example/d/abc/slug/extra",
    "https://grafana.example/prefix/d/abc/slug",
    "https://grafana.example/d/abc/slug ",
    " https://grafana.example/d/abc/slug",
    "https://grafana.example/d/abc/s\u0000lug",
    "not a url",
  ])
    assert.equal(validateGrafanaDestination(value), null, String(value));
  // Characters up to the space (32) are rejected anywhere; "!" (33) is legal in a host name.
  assert.equal(validateGrafanaDestination("https://grafana.example/d/a b/slug"), null);
  assert.equal(
    validateGrafanaDestination("https://gra!fana.example/d/abc/slug"),
    "https://gra!fana.example/d/abc/slug",
  );
  // Dashboard uid: up to 64 characters of [A-Za-z0-9_-]; slug up to 128.
  const uid = (value: string) => `https://grafana.example/d/${value}/slug`;
  assert.equal(validateGrafanaDestination(uid("a".repeat(64))), uid("a".repeat(64)));
  assert.equal(validateGrafanaDestination(uid("a".repeat(65))), null);
  assert.equal(validateGrafanaDestination(uid("a-b_c")), uid("a-b_c"));
  assert.equal(validateGrafanaDestination(uid("")), null);
  assert.equal(
    validateGrafanaDestination("https://grafana.example/d/abc/s-l_u"),
    "https://grafana.example/d/abc/s-l_u",
  );
  const prefix = "https://grafana.example/d/abc/";
  assert.equal(
    validateGrafanaDestination(`${prefix}${"a".repeat(128)}`),
    `${prefix}${"a".repeat(128)}`,
  );
  assert.equal(validateGrafanaDestination(`${prefix}${"a".repeat(129)}`), null);
  // The length bound is inclusive: a host long enough makes the link exactly 2048 characters.
  const tail = "/d/abc/slug";
  const host = (length: number) =>
    `https://${"h".repeat(length - "https://".length - tail.length)}`;
  const exact = `${host(2048)}${tail}`;
  assert.equal(exact.length, 2048);
  assert.equal(validateGrafanaDestination(exact), exact);
  const over = `${host(2049)}${tail}`;
  assert.equal(over.length, 2049);
  assert.equal(validateGrafanaDestination(over), null);
});

test("provider callback errors read the locale cookie exactly and set a no-referrer redirect", () => {
  const call = (cookie?: string, status = 403) =>
    callbackResponse(
      new Request(
        "https://backoffice.test/api/auth/callback/github",
        cookie === undefined ? {} : { headers: { cookie } },
      ),
      new Response(null, { status }),
      "https://backoffice.test",
    );
  assert.equal(
    call().headers.get("location"),
    "https://backoffice.test/sign-in?error=access&locale=en",
  );
  assert.equal(
    call("a=b;  backoffice-locale=es ; c=d").headers.get("location"),
    "https://backoffice.test/sign-in?error=access&locale=es",
  );
  assert.equal(
    call("not-backoffice-locale=es").headers.get("location"),
    "https://backoffice.test/sign-in?error=access&locale=en",
  );
  const response = call("backoffice-locale=es", 400);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  // Anchored path: a prefix or suffix around the callback path is not a callback.
  for (const path of ["/x/api/auth/callback/google", "/api/auth/callback/google/extra"]) {
    const original = new Response(null, { status: 403 });
    assert.equal(
      callbackResponse(
        new Request(`https://backoffice.test${path}`),
        original,
        "https://backoffice.test",
      ),
      original,
    );
  }
});

test("semantic dimensions: each event allows exactly its targets and sections", () => {
  const allowed = {
    page_view: [""],
    navigation_click: [""],
    section_open: ["rampy", "teamcubation", "cooperativa-obrera", "independent"],
    cv_link_open: ["en", "es"],
    contact_link_open: ["email", "linkedin", "github"],
    company_link_open: ["rampy", "teamcubation", "cooperativa-obrera"],
  } as const;
  const everyTarget = [
    "",
    "en",
    "es",
    "email",
    "linkedin",
    "github",
    "rampy",
    "teamcubation",
    "cooperativa-obrera",
    "independent",
  ];
  const sections = [
    "home",
    "about",
    "work",
    "filomena",
    "stack",
    "education",
    "cv",
    "contact",
  ] as const;
  for (const [event, targets] of Object.entries(allowed))
    for (const target of everyTarget)
      for (const section of sections) {
        const sectionOk =
          event === "section_open" || event === "company_link_open"
            ? section === "work"
            : event === "cv_link_open"
              ? section === "cv"
              : true;
        assert.equal(
          validSemanticDimensions(event as keyof typeof allowed, section, target),
          (targets as readonly string[]).includes(target) && sectionOk,
          `${event}/${section}/${target}`,
        );
      }
});

test("daily totals are summed per day and returned in calendar order", () => {
  const row = (
    day: string,
    count: number,
    eventName: "page_view" | "navigation_click" = "page_view",
  ) => ({
    day,
    eventName,
    section: "home" as const,
    locale: "en" as const,
    target: "",
    count,
  });
  assert.deepEqual(
    dailyTotals(
      [
        row("2026-10-18", 1),
        row("2026-10-16", 2),
        row("2026-10-18", 4),
        row("2026-10-17", 8, "navigation_click"),
      ],
      "page_view",
    ),
    [
      { day: "2026-10-16", count: 2 },
      { day: "2026-10-18", count: 5 },
    ],
  );
});

test("trace selection trims, lower-cases and caps the query and filters by outcome", () => {
  const trace = (id: string, outcome: ExecutionTrace["outcome"]): ExecutionTrace => ({
    id,
    startedAt: "2026-10-17T12:00:00Z",
    outcome,
    durationMs: 1,
    stages: [],
  });
  const traces = [
    trace("Run-ABC", "completed"),
    trace("run-xyz", "failed"),
    trace("other", "completed"),
  ];
  assert.deepEqual(
    selectTraces(traces, "all", "  RUN  ").map((t) => t.id),
    ["Run-ABC", "run-xyz"],
  );
  assert.deepEqual(selectTraces(traces, "all", "").length, 3);
  assert.deepEqual(
    selectTraces(traces, "failed", "run").map((t) => t.id),
    ["run-xyz"],
  );
  assert.deepEqual(
    selectTraces(traces, "completed", "").map((t) => t.id),
    ["Run-ABC", "other"],
  );
  assert.deepEqual(selectTraces(traces, "failed", "other"), []);
  // The query is capped at 32 characters, so a longer needle still matches its prefix.
  const long = "r".repeat(32);
  assert.equal(selectTraces([trace(long, "failed")], "all", `${long}zzzz`).length, 1);
  assert.equal(selectTraces([trace(long, "failed")], "all", `${"r".repeat(31)}xzzz`).length, 0);
});

test("revoking accepts a 128 character subject and rejects 129", async () => {
  const owner: Access = {
    role: "owner",
    user: { id: "owner", email: "owner@example.test" },
  } as Access;
  const calls: string[] = [];
  const port = {
    async invite() {
      return "token";
    },
    async revoke(_actor: string, subject: string) {
      calls.push(subject);
    },
  };
  assert.deepEqual(await revokeViewerAccess(owner, "a".repeat(128), "member", port), {
    status: "revoked",
  });
  assert.deepEqual(await revokeViewerAccess(owner, "a".repeat(129), "member", port), {
    status: "rejected",
    reason: "invalid-target",
  });
  assert.deepEqual(calls, ["a".repeat(128)]);
});
