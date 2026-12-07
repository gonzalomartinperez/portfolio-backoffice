import { describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { parseProductReport } from "../../src/features/analytics/adapters/validate-report.ts";
import {
  defaultReportSelection,
  type ProductReport,
  type ReportSelection,
} from "../../src/features/analytics/domain/report.ts";
import { CalendarReport } from "../../src/features/analytics/presentation/report.tsx";
import { productReportPayload } from "../fixtures/product-report.ts";

function report(selection: ReportSelection = defaultReportSelection): ProductReport {
  return parseProductReport(productReportPayload(selection), selection);
}

const rowsOf = (table: Element) =>
  [...table.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("th, td")].map((cell) => cell.textContent),
  );
const countriesTable = () => {
  const section = document.querySelector("section[aria-labelledby='report-countries']");
  const found = section?.querySelector("table");
  if (!found) throw new Error("countries table missing");
  return found;
};
const table = (name: string) => page.getByRole("table", { name }).element();

describe("CalendarReport", () => {
  test("headlines the three totals with their definitions, and states that page views are not people", async () => {
    await render(<CalendarReport report={report()} locale="en" />);
    for (const [title, value] of [
      ["Page views", "4"],
      ["Public pointer clicks", "4"],
      ["Section exposures", "5"],
    ] as const) {
      const card = page
        .getByRole("heading", { name: title, exact: true })
        .element()
        .closest("section");
      expect(card?.querySelector(".metric")?.textContent).toBe(value);
    }
    await expect.element(page.getByText(/not people/)).toBeVisible();
  });

  test("states the window with an excluded end date and flags a period in progress", async () => {
    await render(<CalendarReport report={report()} locale="en" />);
    const windowRegion = page.getByRole("region", { name: "Calendar report" });
    await expect.element(windowRegion).toBeVisible();
    const heading = windowRegion.element().querySelector("h2")?.textContent ?? "";
    expect(heading).toContain("Oct 1, 2026");
    expect(heading).toContain("end date excluded");
    await expect.element(page.getByText("Current period · still in progress")).toBeVisible();
  });

  test("a past period is labelled as possibly incomplete", async () => {
    await render(
      <CalendarReport report={report({ ...defaultReportSelection, offset: 1 })} locale="en" />,
    );
    await expect
      .element(page.getByText(/Past calendar period · collection may have gaps/))
      .toBeVisible();
  });

  test("the daily table is captioned, has headers and one row per received day", async () => {
    await render(<CalendarReport report={report()} locale="en" />);
    const daily = table("Received page views by UTC day");
    expect([...daily.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual([
      "UTC day",
      "Page views",
    ]);
    expect(rowsOf(daily)).toEqual([
      ["Oct 17, 2026", "3"],
      ["Oct 18, 2026", "1"],
    ]);
    expect(daily.querySelector("time")?.getAttribute("datetime")).toBe("2026-10-17");
  });

  test("scrollable table regions are named and keyboard focusable", async () => {
    await render(<CalendarReport report={report()} locale="en" />);
    const region = page.getByRole("region", { name: "Received page views by UTC day" });
    await expect.element(region).toHaveAttribute("tabindex", "0");
  });

  test("countries are sorted by views, not by arrival order, with readable names", async () => {
    const base = report();
    const unsorted: ProductReport = {
      ...base,
      countries: [
        { country: "unknown", views: 1 },
        { country: "DE", views: 2 },
        { country: "AR", views: 3 },
      ],
    };
    await render(<CalendarReport report={unsorted} locale="en" />);
    expect(rowsOf(countriesTable())).toEqual([
      ["Argentina", "3"],
      ["Germany", "2"],
      ["Unknown", "1"],
    ]);
    await expect.element(page.getByText(/Country collection is off/)).toBeVisible();
  });

  test("the click grid is an aria-hidden picture backed by a table of published cells", async () => {
    await render(<CalendarReport report={report()} locale="en" />);
    const svg = document.querySelector("svg[viewBox='0 0 80 80']");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.querySelectorAll("rect")).toHaveLength(64);
    const cells = table("Published grid cells · columns and rows numbered 1–8");
    expect([...cells.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual([
      "Column",
      "Row",
      "Public pointer clicks",
    ]);
    // Cell x=2,y=3 is published one-based as column 3, row 4.
    expect(rowsOf(cells)).toEqual([["3", "4", "3"]]);
  });

  test("withheld clicks and region exposures are listed next to the grid", async () => {
    await render(<CalendarReport report={report()} locale="en" />);
    const stats = [
      ...document.querySelectorAll("section[aria-labelledby='report-grid'] dl dt"),
    ].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
    expect(stats).toEqual([
      ["Clicks withheld from the grid", "1"],
      ["Selected-region exposures", "5"],
    ]);
    await expect.element(page.getByText("Featured work").first()).toBeVisible();
  });

  test("pages, regions and actions tables carry their own headers and rows", async () => {
    await render(<CalendarReport report={report()} locale="en" />);
    const all = [...document.querySelectorAll("table")];
    const actionTable = all.find((node) => node.textContent?.includes("CV links opened"));
    expect(rowsOf(actionTable as Element)).toEqual([
      ["CV links opened", "CV", "English", "English", "2"],
    ]);
    const regions = all.find((node) =>
      node.querySelector("caption")?.textContent?.includes("Home ·"),
    );
    expect(rowsOf(regions as Element).find(([name]) => name === "Featured work")).toEqual([
      "Featured work",
      "4",
      "5",
    ]);
  });

  test("an empty selection announces that nothing was received without implying zero traffic", async () => {
    await render(
      <CalendarReport
        report={report({ ...defaultReportSelection, eventLocale: "es" })}
        locale="en"
      />,
    );
    await expect
      .element(page.getByRole("status"))
      .toHaveTextContent(
        "No accepted events in this selection. This does not establish complete collection.",
      );
    await expect
      .element(page.getByText("No grid cell meets the publication threshold in this selection."))
      .toBeVisible();
    await expect
      .element(page.getByText("No accepted semantic actions in this selection."))
      .toBeVisible();
    expect(rowsOf(table("Received page views by UTC day"))).toEqual([]);
    expect(document.querySelector(".recharts-surface")).toBeNull();
  });

  test("the coverage disclosure is closed and lists UTC boundaries as time elements", async () => {
    await render(<CalendarReport report={report()} locale="en" />);
    const details = page.getByText("Coverage and interpretation").element().closest("details");
    expect(details?.open).toBe(false);
    const times = [...(details?.querySelectorAll("time") ?? [])].map((node) => node.dateTime);
    expect(times).toHaveLength(3);
    expect(times).toContain("2026-10-18T12:00:00Z");
  });

  test("renders Spanish copy and localized country names", async () => {
    const base = report();
    await render(
      <CalendarReport
        report={{
          ...base,
          countries: [
            { country: "DE", views: 3 },
            { country: "unknown", views: 1 },
          ],
        }}
        locale="es"
      />,
    );
    await expect
      .element(page.getByRole("heading", { name: "Vistas de página", exact: true }))
      .toBeVisible();
    expect(rowsOf(countriesTable())).toEqual([
      ["Alemania", "3"],
      ["Desconocido", "1"],
    ]);
  });
});
