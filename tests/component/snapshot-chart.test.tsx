import { describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { parseOperationalSnapshot } from "../../src/features/operations/adapters/validate.ts";
import { SnapshotChart } from "../../src/features/operations/presentation/charts.tsx";
import { operationalPayload } from "../fixtures/operations.ts";

const snapshot = parseOperationalSnapshot(operationalPayload);

describe("SnapshotChart", () => {
  test("exposes the data as two captioned tables with column and row headers", async () => {
    await render(
      <SnapshotChart executions={snapshot.executions} usage={snapshot.usage} locale="en" />,
    );
    await expect.element(page.getByRole("region", { name: "Snapshot breakdown" })).toBeVisible();
    const executions = page.getByRole("table", { name: "Executions" });
    await expect.element(executions).toBeVisible();
    await expect.element(executions.getByRole("columnheader", { name: "Metric" })).toBeVisible();
    await expect.element(executions.getByRole("columnheader", { name: "Total" })).toBeVisible();
    await expect.element(executions.getByRole("rowheader", { name: "Completed" })).toBeVisible();
    await expect.element(page.getByRole("table", { name: "Tokens" })).toBeVisible();
  });

  test("each row pairs its label with the exact value, so bars are never the only source", async () => {
    await render(
      <SnapshotChart executions={snapshot.executions} usage={snapshot.usage} locale="en" />,
    );
    const pairs = (table: string) =>
      [...page.getByRole("table", { name: table }).element().querySelectorAll("tbody tr")].map(
        (row) => [row.querySelector("th")?.textContent, row.querySelector("td")?.textContent],
      );
    expect(pairs("Executions")).toEqual([
      ["Completed", "20"],
      ["Cancelled", "3"],
      ["Failed", "1"],
    ]);
    expect(pairs("Tokens")).toEqual([
      ["Input tokens", "2,400"],
      ["Output tokens", "1,200"],
    ]);
  });

  test("the decorative bars are hidden from assistive technology and scale to the maximum", async () => {
    await render(
      <SnapshotChart executions={snapshot.executions} usage={snapshot.usage} locale="en" />,
    );
    const tracks = document.querySelectorAll(".snapshot-chart-track");
    expect(tracks.length).toBeGreaterThan(0);
    for (const track of tracks) expect(track.getAttribute("aria-hidden")).toBe("true");
    const bars = [...document.querySelectorAll<HTMLElement>(".snapshot-chart-bar")];
    // Completed (20) is the largest execution value; failed (1) is 1/20.
    expect(bars[0]?.style.transform).toBe("scaleX(1)");
    expect(bars[2]?.style.transform).toBe("scaleX(0.05)");
  });

  test("a tiny non-zero value keeps a visible sliver", async () => {
    await render(
      <SnapshotChart
        executions={{
          ...snapshot.executions,
          total: 1001,
          completed: 1000,
          cancelled: 0,
          failed: 1,
        }}
        usage={snapshot.usage}
        locale="en"
      />,
    );
    const bars = [...document.querySelectorAll<HTMLElement>(".snapshot-chart-bar")];
    expect(bars[2]?.style.transform).toBe("scaleX(0.02)");
  });

  test("a zero value draws a zero-width bar", async () => {
    await render(
      <SnapshotChart
        executions={{ ...snapshot.executions, total: 5, completed: 5, cancelled: 0, failed: 0 }}
        usage={snapshot.usage}
        locale="en"
      />,
    );
    const bars = [...document.querySelectorAll<HTMLElement>(".snapshot-chart-bar")];
    expect(bars[1]?.style.transform).toBe("scaleX(0)");
  });

  test("executions missing from the breakdown appear as an unclassified row", async () => {
    await render(
      <SnapshotChart
        executions={{ ...snapshot.executions, total: 30 }}
        usage={snapshot.usage}
        locale="en"
      />,
    );
    const row = page.getByRole("rowheader", { name: "Not classified" }).element().closest("tr");
    expect(row?.querySelector("td")?.textContent).toBe("6");
  });

  test("no unclassified row is shown when the counts add up", async () => {
    await render(
      <SnapshotChart
        executions={{ ...snapshot.executions, total: 24 }}
        usage={snapshot.usage}
        locale="en"
      />,
    );
    await expect
      .element(page.getByRole("rowheader", { name: "Not classified" }))
      .not.toBeInTheDocument();
  });

  test("states that the chart is a snapshot, not a trend, in Spanish too", async () => {
    await render(
      <SnapshotChart executions={snapshot.executions} usage={snapshot.usage} locale="es" />,
    );
    await expect
      .element(
        page.getByText("Totales de la consulta actual; no representan una tendencia histórica."),
      )
      .toBeVisible();
    await expect.element(page.getByRole("table", { name: "Ejecuciones" })).toBeVisible();
  });
});
