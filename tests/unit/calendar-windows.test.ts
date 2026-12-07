import assert from "node:assert/strict";
import { test } from "vitest";
import { calendarWindow } from "../../src/features/analytics/adapters/calendar.ts";

test("past offsets step back by whole days, ISO weeks and calendar months", () => {
  // Wednesday 2026-10-14.
  const at = "2026-10-14T12:00:00Z";
  assert.deepEqual(calendarWindow(at, "day", 1), {
    start: "2026-10-13",
    end: "2026-10-14",
    partial: false,
  });
  assert.deepEqual(calendarWindow(at, "day", 2), {
    start: "2026-10-12",
    end: "2026-10-13",
    partial: false,
  });
  assert.deepEqual(calendarWindow(at, "week", 1), {
    start: "2026-10-05",
    end: "2026-10-12",
    partial: false,
  });
  assert.deepEqual(calendarWindow(at, "week", 2), {
    start: "2026-09-28",
    end: "2026-10-05",
    partial: false,
  });
  assert.deepEqual(calendarWindow(at, "week", 0), {
    start: "2026-10-12",
    end: "2026-10-19",
    partial: true,
  });
});

test("a window is partial only while the observed day is inside it, end exclusive", () => {
  // Monday: the previous week ends exactly on the observed day, which is not part of it.
  assert.equal(calendarWindow("2026-10-12T00:00:00Z", "week", 1).partial, false);
  assert.equal(calendarWindow("2026-10-12T00:00:00Z", "week", 0).partial, true);
  // First of the month: the previous month ends on the observed day.
  assert.equal(calendarWindow("2026-10-01T23:59:59Z", "month", 1).partial, false);
  assert.equal(calendarWindow("2026-10-01T23:59:59Z", "month", 0).partial, true);
  // Sunday closes the ISO week on the same window.
  assert.deepEqual(calendarWindow("2026-10-18T23:59:59Z", "week", 0), {
    start: "2026-10-12",
    end: "2026-10-19",
    partial: true,
  });
});

test("an unparseable observation time is rejected with its own message", () => {
  for (const value of ["", "invalid", "2026-13-01T00:00:00Z"])
    assert.throws(
      () => calendarWindow(value, "day", 0),
      (error) => error instanceof Error && error.message === "Invalid observation time",
      value,
    );
});
