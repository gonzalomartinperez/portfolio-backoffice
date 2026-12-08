import { describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import {
  defaultReportSelection,
  firstRegion,
  regionsFor,
} from "../../src/features/analytics/domain/report.ts";
import { ReportFilters } from "../../src/features/analytics/presentation/report-filters.tsx";

const formData = () => {
  const form = page.getByRole("form", { name: "Report filters" }).element() as HTMLFormElement;
  return Object.fromEntries(new FormData(form));
};

describe("ReportFilters", () => {
  test("is a named GET form submitting to the analytics page with the locale", async () => {
    await render(<ReportFilters selection={defaultReportSelection} locale="en" />);
    const form = page.getByRole("form", { name: "Report filters" }).element() as HTMLFormElement;
    expect(form.method).toBe("get");
    expect(new URL(form.action).pathname).toBe("/analytics");
    expect(formData().locale).toBe("en");
  });

  test("groups controls in two labelled fieldsets", async () => {
    await render(<ReportFilters selection={defaultReportSelection} locale="en" />);
    await expect
      .element(page.getByRole("group", { name: "Period and language · all pages" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("group", { name: "Interaction grid · selected page and layout" }))
      .toBeVisible();
    for (const name of [
      "Calendar period",
      "Period selection",
      "Event language",
      "Grid page",
      "Public region",
      "Grid viewport",
    ])
      await expect.element(page.getByRole("combobox", { name })).toBeVisible();
  });

  test("preselects the current selection in every control", async () => {
    await render(
      <ReportFilters
        selection={{
          period: "week",
          offset: 2,
          section: "work",
          region: "work-projects",
          viewport: "tablet",
          eventLocale: "es",
        }}
        locale="en"
      />,
    );
    expect(formData()).toEqual({
      locale: "en",
      period: "week",
      offset: "2",
      eventLocale: "es",
      section: "work",
      region: "work-projects",
      viewport: "tablet",
    });
  });

  test("changing the page resets the region to that page's first region", async () => {
    await render(<ReportFilters selection={defaultReportSelection} locale="en" />);
    await page.getByRole("combobox", { name: "Grid page" }).selectOptions("work");
    await expect
      .element(page.getByRole("combobox", { name: "Public region" }))
      .toHaveValue("work-rampy");
    expect(formData().section).toBe("work");
  });

  test("the region list follows the page: shell regions plus that page's own", async () => {
    await render(<ReportFilters selection={defaultReportSelection} locale="en" />);
    const region = page.getByRole("combobox", { name: "Public region" });
    expect(region.element().querySelectorAll("option")).toHaveLength(regionsFor("home").length);
    await expect.element(region.getByRole("option", { name: "Featured work" })).toBeInTheDocument();
    await page.getByRole("combobox", { name: "Grid page" }).selectOptions("stack");
    expect(region.element().querySelectorAll("option")).toHaveLength(regionsFor("stack").length);
    await expect.element(region.getByRole("option", { name: "Site header" })).toBeInTheDocument();
    await expect
      .element(region.getByRole("option", { name: "Technology catalogue" }))
      .toBeInTheDocument();
    await expect.element(region.getByRole("option", { name: "Site footer" })).toBeInTheDocument();
    await expect
      .element(region.getByRole("option", { name: "Featured work" }))
      .not.toBeInTheDocument();
  });

  test("a chosen region is kept until the page changes, then resets", async () => {
    await render(<ReportFilters selection={defaultReportSelection} locale="en" />);
    await page.getByRole("combobox", { name: "Public region" }).selectOptions("site-footer");
    expect(formData().region).toBe("site-footer");
    await page.getByRole("combobox", { name: "Grid page" }).selectOptions("stack");
    expect(formData().region).toBe(firstRegion("stack"));
  });

  test("the submit button sends the chosen filters without leaving the test page", async () => {
    await render(<ReportFilters selection={defaultReportSelection} locale="en" />);
    const form = page.getByRole("form", { name: "Report filters" }).element() as HTMLFormElement;
    let sent: Record<string, FormDataEntryValue> | null = null;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      sent = Object.fromEntries(new FormData(form));
    });
    await page.getByRole("combobox", { name: "Calendar period" }).selectOptions("week");
    await page.getByRole("button", { name: "Apply filters" }).click();
    expect(sent).toMatchObject({ period: "week", section: "home", locale: "en" });
    await expect
      .element(page.getByText(/Period and language apply to the full report/))
      .toBeVisible();
  });

  test("is localized to Spanish", async () => {
    await render(<ReportFilters selection={defaultReportSelection} locale="es" />);
    await expect.element(page.getByRole("form", { name: "Filtros del reporte" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Aplicar filtros" })).toBeVisible();
    await expect
      .element(page.getByRole("combobox", { name: "Período del calendario" }))
      .toBeVisible();
  });
});
