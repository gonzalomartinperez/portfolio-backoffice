import { describe, expect, test } from "vitest";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { DailyViewsChart } from "../../src/features/analytics/presentation/report-chart.tsx";

const days = [
  { day: "2026-10-15", views: 2 },
  { day: "2026-10-16", views: 8 },
  { day: "2026-10-17", views: 5 },
];

const axisTexts = (axis: string) =>
  [...document.querySelectorAll(`.recharts-${axis}-tick-labels text, .recharts-${axis} text`)].map(
    (node) => node.textContent ?? "",
  );
const surface = () => document.querySelector<SVGSVGElement>("svg.recharts-surface");

describe("DailyViewsChart", () => {
  test("draws one bar per received day inside a sized plot", async () => {
    await render(<DailyViewsChart days={days} locale="en" />);
    await expect.poll(() => document.querySelectorAll(".recharts-bar-rectangle").length).toBe(3);
    const plot = surface()?.getBoundingClientRect();
    expect(plot?.width).toBeGreaterThan(0);
    expect(plot?.height).toBeGreaterThan(0);
  });

  test("taller bars represent larger counts", async () => {
    await render(<DailyViewsChart days={days} locale="en" />);
    await expect
      .poll(() => document.querySelectorAll(".recharts-bar-rectangle path").length)
      .toBe(3);
    const heights = () =>
      [...document.querySelectorAll(".recharts-bar-rectangle path")].map(
        (bar) => bar.getBoundingClientRect().height,
      );
    // Poll the ordering itself: the container settles its size asynchronously.
    await expect
      .poll(() => {
        const [first = 0, second = 0, third = 0] = heights();
        return second > third && third > first && first > 0;
      })
      .toBe(true);
  });

  test("the x axis shows month-day ticks", async () => {
    await render(<DailyViewsChart days={days} locale="en" />);
    await expect.poll(() => axisTexts("xAxis")).toEqual(["10-15", "10-16", "10-17"]);
  });

  test("the y axis uses whole numbers even for a tiny range", async () => {
    await render(<DailyViewsChart days={[{ day: "2026-10-15", views: 1 }]} locale="en" />);
    await expect.poll(() => axisTexts("yAxis").length).toBeGreaterThan(0);
    for (const tick of axisTexts("yAxis")) expect(tick).toMatch(/^\d+$/);
  });

  test("the chart is keyboard focusable through recharts' accessibility layer", async () => {
    await render(<DailyViewsChart days={days} locale="en" />);
    await expect.poll(() => surface()?.getAttribute("tabindex")).toBe("0");
    expect(surface()?.getAttribute("role")).toBe("application");
  });

  test("renders an empty plot without bars for no data", async () => {
    await render(<DailyViewsChart days={[]} locale="en" />);
    await expect.poll(() => surface() !== null).toBe(true);
    expect(document.querySelectorAll(".recharts-bar-rectangle")).toHaveLength(0);
  });
});
