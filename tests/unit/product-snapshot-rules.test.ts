import assert from "node:assert/strict";
import { test } from "vitest";
import { parseProductSnapshot } from "../../src/features/analytics/adapters/validate.ts";
import { productPayload } from "../fixtures/product-analytics.ts";

const rejects = (candidate: unknown, message: string) =>
  assert.throws(
    () => parseProductSnapshot(candidate),
    (error) => error instanceof Error && error.message === message,
    message,
  );
const row = {
  day: "2026-10-16",
  event_name: "page_view",
  section: "home",
  locale: "en",
  target: "",
  count: 1,
};
const withRow = (over: Record<string, unknown>) => ({
  ...productPayload,
  counts: [{ ...row, ...over }],
});

test("rows accept boundary counts and reject impossible calendar days", () => {
  rejects(withRow({ day: "2026-04-31" }), "Invalid analytics count");
  rejects(withRow({ day: "2026-02-30" }), "Invalid analytics count");
  assert.equal(parseProductSnapshot(withRow({ count: 1 })).counts[0]?.count, 1);
  assert.equal(parseProductSnapshot(withRow({ count: 10000 })).counts[0]?.count, 10000);
});

test("combinations are semantic and the locale is carried through", () => {
  rejects(withRow({ target: "email" }), "Invalid analytics combination");
  const parsed = parseProductSnapshot(withRow({ locale: "es" }));
  assert.deepEqual(parsed.counts, [
    {
      day: "2026-10-16",
      eventName: "page_view",
      section: "home",
      locale: "es",
      target: "",
      count: 1,
    },
  ]);
});

test("duplicate cells are keyed by every dimension", () => {
  rejects({ ...productPayload, counts: [row, { ...row }] }, "Duplicate analytics cell");
  const distinct = [
    row,
    { ...row, day: "2026-10-17" },
    { ...row, section: "work" },
    { ...row, locale: "es" },
    { ...row, event_name: "navigation_click" },
    { ...row, event_name: "contact_link_open", target: "email" },
    { ...row, event_name: "contact_link_open", target: "github" },
  ];
  assert.equal(parseProductSnapshot({ ...productPayload, counts: distinct }).counts.length, 7);
  // Two targets of the same event are separate cells.
  assert.equal(
    parseProductSnapshot({
      ...productPayload,
      counts: [
        { ...row, event_name: "contact_link_open", target: "email" },
        { ...row, event_name: "contact_link_open", target: "linkedin" },
      ],
    }).counts.length,
    2,
  );
});

test("the running total is summed and capped at 70000", () => {
  const seven = Array.from({ length: 7 }, (_, index) => ({
    ...row,
    day: `2026-09-0${index + 1}`,
    count: 10000,
  }));
  assert.equal(parseProductSnapshot({ ...productPayload, counts: seven }).counts.length, 7);
  rejects(
    { ...productPayload, counts: [...seven, { ...row, day: "2026-10-01", count: 1 }] },
    "Invalid analytics total",
  );
});
