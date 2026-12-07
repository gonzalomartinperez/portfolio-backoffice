import { describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { parseProductSnapshot } from "../../src/features/analytics/adapters/validate.ts";
import { eventNames } from "../../src/features/analytics/domain/models.ts";
import { ProductMetrics } from "../../src/features/analytics/presentation/metrics.tsx";
import { productPayload } from "../fixtures/product-analytics.ts";

const snapshot = parseProductSnapshot(productPayload);
const rows = (table: Element) =>
  [...table.querySelectorAll("tbody tr")].map((row) => [
    row.querySelector("th")?.textContent,
    row.querySelector("td")?.textContent,
  ]);

describe("ProductMetrics", () => {
  test("starts on page views with a captioned daily table", async () => {
    await render(<ProductMetrics snapshot={snapshot} locale="en" />);
    await expect
      .element(page.getByRole("combobox", { name: "Interaction" }))
      .toHaveValue("page_view");
    const table = page.getByRole("table", {
      name: "Daily counts for the selected interaction · Page views",
    });
    await expect.element(table.getByRole("columnheader", { name: "UTC day" })).toBeVisible();
    await expect
      .element(table.getByRole("columnheader", { name: "Accepted events" }))
      .toBeVisible();
    expect(rows(table.element())).toEqual([
      ["2026-10-16", "18"],
      ["2026-10-17", "24"],
    ]);
  });

  test("lists every interaction type as an option", async () => {
    await render(<ProductMetrics snapshot={snapshot} locale="en" />);
    const select = page.getByRole("combobox", { name: "Interaction" });
    expect(select.element().querySelectorAll("option")).toHaveLength(eventNames.length);
    await expect
      .element(select.getByRole("option", { name: "Company links opened" }))
      .toBeInTheDocument();
  });

  test("choosing another interaction swaps the table and the caption", async () => {
    await render(<ProductMetrics snapshot={snapshot} locale="en" />);
    await page.getByRole("combobox", { name: "Interaction" }).selectOptions("cv_link_open");
    const table = page.getByRole("table", {
      name: "Daily counts for the selected interaction · CV links opened",
    });
    expect(rows(table.element())).toEqual([["2026-10-17", "7"]]);
  });

  test("an interaction without events shows an empty status instead of a table", async () => {
    await render(<ProductMetrics snapshot={snapshot} locale="en" />);
    await page.getByRole("combobox", { name: "Interaction" }).selectOptions("navigation_click");
    await expect
      .element(page.getByRole("status"))
      .toHaveTextContent("No accepted events in this window.");
    await expect.element(page.getByRole("table")).not.toBeInTheDocument();
  });

  test("daily totals are summed across sections and languages", async () => {
    const extra = {
      day: "2026-10-16",
      eventName: "page_view",
      section: "about",
      locale: "es",
      target: "",
      count: 2,
    } as const;
    await render(<ProductMetrics snapshot={{ counts: [...snapshot.counts, extra] }} locale="en" />);
    const table = page.getByRole("table").element();
    expect(rows(table)[0]).toEqual(["2026-10-16", "20"]);
  });

  test("the visual bars are hidden from assistive technology and scale to the busiest day", async () => {
    await render(<ProductMetrics snapshot={snapshot} locale="en" />);
    const bars = page
      .getByText("2026-10-16", { exact: true })
      .first()
      .element()
      .closest('[aria-hidden="true"]');
    expect(bars).not.toBeNull();
    expect(bars?.querySelector("table")).toBeNull();
    const widths = [...(bars?.querySelectorAll<HTMLElement>("span") ?? [])]
      .map((span) => span.style.width)
      .filter(Boolean);
    // 18 and 24 against a maximum of 24.
    expect(widths).toEqual(["75%", "100%"]);
    await expect.element(page.getByRole("table")).toBeVisible();
  });

  test("the breakdown disclosure lists section, language and target", async () => {
    await render(<ProductMetrics snapshot={snapshot} locale="en" />);
    await page.getByRole("combobox", { name: "Interaction" }).selectOptions("contact_link_open");
    const details = page
      .getByText("Breakdown by section and language")
      .element()
      .closest("details");
    expect(details?.open).toBe(false);
    await page.getByText("Breakdown by section and language").click();
    expect(details?.open).toBe(true);
    const text = details?.querySelector("li")?.textContent ?? "";
    expect(text).toContain("2026-10-17");
    expect(text).toContain("Contact");
    expect(text).toContain("English");
    expect(text).toBe(
      "2026-10-17 · Section: Contact · Language: English · Reviewed target: Email · 4",
    );
  });

  test("is localized to Spanish", async () => {
    await render(<ProductMetrics snapshot={snapshot} locale="es" />);
    await expect.element(page.getByRole("combobox", { name: "Interacción" })).toBeVisible();
    await expect
      .element(
        page.getByRole("table", {
          name: "Conteos diarios de la interacción seleccionada · Vistas de página",
        }),
      )
      .toBeVisible();
  });
});
