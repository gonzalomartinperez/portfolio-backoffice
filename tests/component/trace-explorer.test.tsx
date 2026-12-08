import { describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { parseOperationalSnapshot } from "../../src/features/operations/adapters/validate.ts";
import type { ExecutionTrace } from "../../src/features/operations/domain/models.ts";
import { TraceExplorer } from "../../src/features/operations/presentation/trace-explorer.tsx";
import { operationalPayload } from "../fixtures/operations.ts";

function trace(id: string, outcome: string, durationMs: number) {
  return {
    ...operationalPayload.traces[0],
    id,
    outcome,
    duration_ms: durationMs,
    stages: [
      { name: "language", duration_ms: 10 },
      { name: "generation", duration_ms: durationMs - 10 },
    ],
  };
}

// Parsed through the production validator so the component sees the real domain shape.
function traces(): readonly ExecutionTrace[] {
  return parseOperationalSnapshot({
    ...operationalPayload,
    traces: [
      trace("a1".repeat(16), "completed", 1200),
      trace("b2".repeat(16), "failed", 300),
      trace("c3".repeat(16), "cancelled", 150),
    ],
  }).traces;
}

// Vitest Browser Mode on WebKit treats any descendant of a collapsed <details> as hidden, even
// inside its always-rendered <summary> (only the <summary> itself passes). Assert the summary row
// that holds the id, which is the element the user actually sees.
async function expectTraceVisible(id: string) {
  await expect.element(page.getByText(id)).toBeInTheDocument();
  const summary = page.getByText(id).element().closest("summary");
  expect(summary).not.toBeNull();
  if (summary) await expect.element(summary).toBeVisible();
}

describe("TraceExplorer", () => {
  test("lists every sampled trace and announces the count as a status", async () => {
    await render(<TraceExplorer traces={traces()} locale="en" />);
    await expect.element(page.getByRole("status")).toHaveTextContent("Matching executions: 3");
    await expect.element(page.getByRole("listitem").first()).toBeVisible();
    expect(page.getByRole("list").first().element().querySelectorAll(":scope > li")).toHaveLength(
      3,
    );
  });

  test("filtering by outcome narrows the list and updates the status", async () => {
    await render(<TraceExplorer traces={traces()} locale="en" />);
    await page.getByRole("combobox", { name: "Filter by outcome" }).selectOptions("failed");
    await expect.element(page.getByRole("status")).toHaveTextContent("Matching executions: 1");
    await expectTraceVisible("b2b2b2b2b2b2");
    await expect.element(page.getByText("a1a1a1a1a1a1")).not.toBeInTheDocument();
  });

  test("searching by trace id is case-insensitive, trims spaces and matches any part of the id", async () => {
    await render(<TraceExplorer traces={traces()} locale="en" />);
    await page.getByRole("searchbox", { name: "Trace ID" }).fill("  C3C3 ");
    await expect.element(page.getByRole("status")).toHaveTextContent("Matching executions: 1");
    await expectTraceVisible("c3c3c3c3c3c3");
  });

  test("the search box caps input at 32 characters", async () => {
    await render(<TraceExplorer traces={traces()} locale="en" />);
    const box = page.getByRole("searchbox", { name: "Trace ID" });
    await expect.element(box).toHaveAttribute("maxlength", "32");
    await box.fill("a".repeat(60));
    expect((box.element() as HTMLInputElement).value).toHaveLength(32);
  });

  test("a filter with no match explains it instead of showing an empty list", async () => {
    await render(<TraceExplorer traces={traces()} locale="en" />);
    await page.getByRole("searchbox", { name: "Trace ID" }).fill("zzzz");
    await expect
      .element(page.getByText("No sampled executions match these filters."))
      .toBeVisible();
    await expect.element(page.getByRole("status")).toHaveTextContent("Matching executions: 0");
    await expect.element(page.getByRole("list")).not.toBeInTheDocument();
  });

  test("an empty snapshot says that sampling, not traffic, is empty", async () => {
    await render(<TraceExplorer traces={[]} locale="en" />);
    await expect.element(page.getByText(/No sampled traces in this snapshot/)).toBeVisible();
    await expect.element(page.getByRole("combobox", { name: "Filter by outcome" })).toBeVisible();
  });

  test("a trace opens with Enter, closes with Space and shows its stages with durations", async () => {
    await render(<TraceExplorer traces={traces().slice(0, 1)} locale="en" />);
    const summary = page.getByText("a1a1a1a1a1a1").element().closest("summary");
    expect(summary).not.toBeNull();
    const details = summary?.parentElement as HTMLDetailsElement;
    expect(details.open).toBe(false);
    summary?.focus();
    expect(document.activeElement).toBe(summary);
    await userEvent.keyboard("{Enter}");
    expect(details.open).toBe(true);
    await userEvent.keyboard(" ");
    expect(details.open).toBe(false);
    await userEvent.keyboard("{Enter}");
    expect(details.open).toBe(true);
    const stages = details.querySelectorAll("ol > li");
    expect(stages).toHaveLength(2);
    expect(stages[0]?.textContent).toContain("Language");
    expect(stages[1]?.textContent).toContain("Generation");
    expect(stages[1]?.textContent).toContain("1,190 ms");
  });

  test("labels and the summary are localized to Spanish", async () => {
    await render(<TraceExplorer traces={traces()} locale="es" />);
    await expect
      .element(page.getByRole("combobox", { name: "Filtrar por resultado" }))
      .toBeVisible();
    await expect.element(page.getByRole("status")).toHaveTextContent("Ejecuciones coincidentes: 3");
    await expect.element(page.getByRole("option", { name: "Fallidas" })).toBeInTheDocument();
    expect(document.querySelector('[data-outcome="failed"]')?.textContent).toBe("Fallidas");
  });
});
