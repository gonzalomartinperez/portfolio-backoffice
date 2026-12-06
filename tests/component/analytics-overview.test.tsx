import { describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { parseProductSnapshot } from "../../src/features/analytics/adapters/validate.ts";
import type { ProductRead } from "../../src/features/analytics/domain/models.ts";
import { ProductOverview } from "../../src/features/analytics/presentation/overview.tsx";
import { productPayload } from "../fixtures/product-analytics.ts";

const available: ProductRead = {
  kind: "available",
  snapshot: parseProductSnapshot(productPayload),
};

describe("ProductOverview", () => {
  test("is a region named by its heading with a link to the report", async () => {
    await render(<ProductOverview result={available} locale="en" />);
    await expect.element(page.getByRole("region", { name: "Website interactions" })).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Explore website data" }))
      .toHaveAttribute("href", "/analytics?locale=en");
  });

  test("sums each headline event over the window and pairs it with its label", async () => {
    await render(<ProductOverview result={available} locale="en" />);
    const region = page.getByRole("region", { name: "Website interactions" }).element();
    const pairs = [...region.querySelectorAll("dt")].map((dt) => [
      dt.textContent,
      dt.nextElementSibling?.textContent,
    ]);
    // page_view: 18 + 24 across two days; the other two are single rows.
    expect(pairs).toEqual([
      ["Page views", "42"],
      ["CV links opened", "7"],
      ["Contact links opened", "4"],
    ]);
  });

  test("an available snapshot with no events shows zero for each headline event", async () => {
    await render(
      <ProductOverview result={{ kind: "available", snapshot: { counts: [] } }} locale="en" />,
    );
    const values = [...document.querySelectorAll("dd")].map((dd) => dd.textContent);
    expect(values).toEqual(["0", "0", "0"]);
  });

  test("a disabled source says it is off and shows no figures", async () => {
    await render(<ProductOverview result={{ kind: "disabled" }} locale="en" />);
    await expect.element(page.getByText(/product-data view is off/)).toBeVisible();
    expect(document.querySelector("dt")).toBeNull();
    await expect.element(page.getByRole("link", { name: "Explore website data" })).toBeVisible();
  });

  test("an unavailable source states that missing observations are not zero", async () => {
    await render(<ProductOverview result={{ kind: "unavailable" }} locale="en" />);
    await expect
      .element(
        page.getByText("The product source is unavailable. Missing observations are not zero."),
      )
      .toBeVisible();
    expect(document.querySelector("dt")).toBeNull();
  });

  test("Spanish copy, labels and link target", async () => {
    await render(<ProductOverview result={available} locale="es" />);
    await expect
      .element(page.getByRole("region", { name: "Interacciones del sitio" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Explorar datos del sitio" }))
      .toHaveAttribute("href", "/analytics?locale=es");
    await expect.element(page.getByText("Vistas de página")).toBeVisible();
  });
});
