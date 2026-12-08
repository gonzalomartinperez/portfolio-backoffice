import { describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { parseOperationalSnapshot } from "../../src/features/operations/adapters/validate.ts";
import type { OperationalRead } from "../../src/features/operations/domain/models.ts";
import { Dashboard } from "../../src/features/operations/presentation/dashboard.tsx";
import { operationalPayload } from "../fixtures/operations.ts";

const checkedAt = "2026-10-04T12:01:00.000Z";

function available(overrides: Record<string, unknown> = {}): OperationalRead {
  return {
    kind: "available",
    checkedAt,
    snapshot: parseOperationalSnapshot({ ...operationalPayload, ...overrides }),
  };
}

const defaults = {
  role: "owner",
  theme: "dark",
  locale: "en",
  fixture: false,
  grafanaUrl: null,
  projectOverview: <p>project overview slot</p>,
  assistantFeedback: <p>assistant feedback slot</p>,
} satisfies Omit<Parameters<typeof Dashboard>[0], "result">;

function view(
  result: OperationalRead,
  props: Partial<Omit<Parameters<typeof Dashboard>[0], "result">> = {},
) {
  const merged: Parameters<typeof Dashboard>[0] = { ...defaults, ...props, result };
  return render(<Dashboard {...merged} />);
}

const card = (name: string) => page.getByRole("heading", { name, exact: true });

describe("Dashboard with available data", () => {
  test("leaves the main landmark to the layout, has one h1 and a labelled account navigation", async () => {
    await view(available());
    expect(document.querySelector(".operations-shell")?.getAttribute("lang")).toBe("en-US");
    await expect
      .element(page.getByRole("heading", { level: 1 }))
      .toHaveTextContent("Portfolio operations");
    await expect.element(page.getByRole("navigation", { name: "Account" })).toBeVisible();
    // The root layout's MainLandmark is the single main#main; the page must not add a second one.
    expect(document.querySelectorAll("main")).toHaveLength(0);
  });

  test("shows measured values inside the card named by each heading", async () => {
    await view(available());
    const pairs = (name: string) => {
      const section = card(name).element().closest("section");
      return [...(section?.querySelectorAll("dt") ?? [])].map((dt) => [
        dt.textContent,
        dt.nextElementSibling?.textContent,
      ]);
    };
    const cardText = (name: string) => card(name).element().closest("section")?.textContent ?? "";
    expect(cardText("Service")).toContain("Ready");
    expect(cardText("Knowledge")).toContain("Fresh");
    expect(cardText("Executions")).toContain("24");
    expect(pairs("Executions")).toEqual([
      ["Completed", "20"],
      ["Completion share", "83.3%"],
    ]);
    expect(cardText("Estimated usage")).toContain("$0.02");
    expect(pairs("Estimated usage")).toEqual([
      ["Reserved", "$0.01"],
      ["Monthly limit", "$10.00"],
    ]);
    const latency = page.getByText("Median · p50").element().nextElementSibling;
    expect(latency?.textContent).toBe("320 ms");
    expect(page.getByText("Tail · p95").element().nextElementSibling?.textContent).toBe("840 ms");
  });

  test("the budget meter is exposed with a name and a textual value", async () => {
    await view(available());
    const meter = page.getByRole("meter", { name: "Budget accounted for" });
    await expect.element(meter).toHaveAttribute("aria-valuetext", "0.3%");
  });

  test("a zero budget explains why no percentage is shown", async () => {
    await view(available({ usage: { ...operationalPayload.usage, budget_usd: 0 } }));
    await expect
      .element(page.getByText("The configured budget is zero; no percentage is available."))
      .toBeVisible();
    await expect.element(page.getByRole("meter")).not.toBeInTheDocument();
  });

  test("a missing latency percentile reads as no data, never as zero", async () => {
    await view(
      available({
        executions: { ...operationalPayload.executions, first_token_p50_ms: null },
      }),
    );
    const median = page.getByText("Median · p50").element().nextElementSibling;
    expect(median?.textContent).toBe("No data");
    const tail = page.getByText("Tail · p95").element().nextElementSibling;
    expect(tail?.textContent).toBe("840 ms");
  });

  test("timestamps are real time elements rendered in UTC", async () => {
    await view(available());
    const times = [...document.querySelectorAll("time")];
    expect(times.length).toBeGreaterThanOrEqual(3);
    const checked = times.find((time) => time.dateTime === checkedAt);
    expect(checked?.textContent).toBe("2026-10-04 12:01:00 UTC");
  });

  test("renders the slots, the trace explorer and the snapshot chart", async () => {
    await view(available());
    await expect.element(page.getByText("project overview slot")).toBeVisible();
    await expect.element(page.getByText("assistant feedback slot")).toBeVisible();
    await expect.element(page.getByRole("heading", { name: "Technical traces" })).toBeVisible();
    await expect.element(page.getByRole("combobox", { name: "Filter by outcome" })).toBeVisible();
    await expect.element(page.getByRole("table", { name: "Tokens" })).toBeVisible();
  });

  test("section links move focus to landmarks that can take it", async () => {
    await view(available());
    for (const [label, id] of [
      ["Assistant health", "overview"],
      ["Technical traces", "execution-details"],
    ] as const) {
      const link = page.getByRole("link", { name: label, exact: true });
      await expect.element(link).toHaveAttribute("href", `#${id}`);
      await link.click();
      expect(document.getElementById(id)?.getAttribute("tabindex")).toBe("-1");
      expect(location.hash).toBe(`#${id}`);
    }
  });

  test("the snapshot details disclosure holds the API revision", async () => {
    await view(available());
    const details = page.getByText("Snapshot details").element().closest("details");
    expect(details?.open).toBe(false);
    expect(details?.textContent).toContain("a".repeat(40));
    expect(details?.textContent).toContain("fixture-prices");
  });

  test("the refresh control is a GET form that keeps the locale", async () => {
    await view(available(), { locale: "es" });
    const button = page.getByRole("button", { name: "Actualizar datos" });
    const form = button.element().closest("form");
    expect(form?.method).toBe("get");
    expect(form?.querySelector<HTMLInputElement>('input[name="locale"]')?.value).toBe("es");
  });
});

describe("Dashboard navigation and notices", () => {
  test("only the owner sees the access link", async () => {
    const owner = await view(available(), { role: "owner" });
    const nav = page.getByRole("navigation", { name: "Account" });
    await expect
      .element(nav.getByRole("link", { name: "Manage access" }))
      .toHaveAttribute("href", "/access?locale=en");
    await owner.unmount();
    await view(available(), { role: "viewer" });
    await expect.element(page.getByRole("link", { name: "Manage access" })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("link", { name: "Interactions" }))
      .toHaveAttribute("href", "/analytics?locale=en");
  });

  test("the Grafana link opens safely in a new tab only when configured", async () => {
    const without = await view(available());
    await expect
      .element(page.getByRole("link", { name: /Explore in Grafana/ }))
      .not.toBeInTheDocument();
    await without.unmount();
    await view(available(), { grafanaUrl: "https://grafana.example.test/explore" });
    const link = page.getByRole("link", { name: /Explore in Grafana/ });
    await expect.element(link).toHaveAttribute("href", "https://grafana.example.test/explore");
    await expect.element(link).toHaveAttribute("target", "_blank");
    await expect.element(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  test("fixture data is labelled as synthetic", async () => {
    await view(available(), { fixture: true });
    await expect
      .element(page.getByText("Synthetic fixture data · not production telemetry"))
      .toBeVisible();
  });

  test("real data carries no fixture label", async () => {
    await view(available(), { fixture: false });
    await expect.element(page.getByText(/Synthetic fixture data/)).not.toBeInTheDocument();
  });
});

describe("Dashboard without a snapshot", () => {
  test("an unconfigured integration says so and marks every figure as missing", async () => {
    await view({ kind: "unconfigured", checkedAt });
    await expect
      .element(page.getByRole("heading", { name: "Operational integration is not configured" }))
      .toBeVisible();
    await expect.element(page.getByText(/never replaced with demo metrics/)).toBeVisible();
    const values = [...document.querySelectorAll(".metric")].map((node) => node.textContent);
    expect(values).toEqual(["No data", "No data", "—", "—"]);
    await expect.element(page.getByRole("table")).not.toBeInTheDocument();
    await expect.element(page.getByRole("meter")).not.toBeInTheDocument();
  });

  test("an unavailable source explains itself and never shows zero figures", async () => {
    await view({ kind: "unavailable", reason: "transport", checkedAt });
    await expect
      .element(page.getByRole("heading", { name: "Operational data is unavailable" }))
      .toBeVisible();
    await expect.element(page.getByText(/could not be read safely/)).toBeVisible();
    const values = [...document.querySelectorAll(".metric")].map((node) => node.textContent);
    expect(values).toEqual(["No data", "No data", "—", "—"]);
    await expect.element(page.getByText(/No sampled traces in this snapshot/)).toBeVisible();
  });

  test("Spanish copy is used end to end", async () => {
    await view({ kind: "unavailable", reason: "contract", checkedAt }, { locale: "es" });
    expect(document.querySelector(".operations-shell")?.getAttribute("lang")).toBe("es-419");
    await expect
      .element(page.getByRole("heading", { name: "Operaciones del portfolio" }))
      .toBeVisible();
    await expect.element(page.getByRole("navigation", { name: "Cuenta" })).toBeVisible();
  });
});
