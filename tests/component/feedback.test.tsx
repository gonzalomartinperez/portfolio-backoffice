import { describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { parseFeedback } from "../../src/features/operations/adapters/feedback-validate.ts";
import type { FeedbackRead } from "../../src/features/operations/domain/feedback.ts";
import { FeedbackOverview } from "../../src/features/operations/presentation/feedback.tsx";
import { feedbackPayload } from "../fixtures/feedback.ts";

function available(overrides: Partial<typeof feedbackPayload> = {}): FeedbackRead {
  return { kind: "available", snapshot: parseFeedback({ ...feedbackPayload, ...overrides }) };
}

describe("FeedbackOverview", () => {
  test("shows the vote counts and the helpful share as a labelled region", async () => {
    await render(<FeedbackOverview result={available()} locale="en" />);
    const region = page.getByRole("region", { name: "Answer feedback" });
    await expect.element(region).toBeVisible();
    await expect.element(region.getByText("Helpful", { exact: true })).toBeVisible();
    const pairs = [...region.element().querySelectorAll("dt")].map((dt) => [
      dt.textContent,
      dt.nextElementSibling?.textContent,
    ]);
    expect(pairs).toEqual([
      ["Helpful", "14"],
      ["Not helpful", "3"],
    ]);
    expect(region.element().textContent).toContain("Share among current ratings: 82.4%");
    expect(region.element().textContent).toContain("No automatic training");
  });

  test("the observation time is machine readable and rendered in UTC", async () => {
    await render(<FeedbackOverview result={available()} locale="en" />);
    const time = page.getByRole("time");
    await expect.element(time).toHaveAttribute("datetime", "2026-10-17T12:00:00+00:00");
    expect(time.element().textContent).toContain("Oct 17, 2026");
    expect(time.element().textContent).toContain("12:00");
  });

  test("zero ratings show an empty message, never a 0% share", async () => {
    await render(<FeedbackOverview result={available({ up: 0, down: 0 })} locale="en" />);
    await expect.element(page.getByText("No current ratings in this window.")).toBeVisible();
    await expect.element(page.getByText(/Share among current ratings/)).not.toBeInTheDocument();
  });

  test("a disabled summary says it is off", async () => {
    await render(<FeedbackOverview result={{ kind: "disabled" }} locale="en" />);
    await expect.element(page.getByText("The private feedback summary is off.")).toBeVisible();
    await expect.element(page.getByRole("term")).not.toBeInTheDocument();
  });

  test("an unavailable read states that missing data is not zero", async () => {
    await render(<FeedbackOverview result={{ kind: "unavailable" }} locale="en" />);
    await expect
      .element(page.getByText("Feedback is unavailable; missing data is not zero."))
      .toBeVisible();
    await expect.element(page.getByRole("term")).not.toBeInTheDocument();
  });

  test("renders Spanish copy and number formats", async () => {
    await render(<FeedbackOverview result={available({ up: 1400, down: 600 })} locale="es" />);
    const region = page.getByRole("region", { name: "Opiniones sobre las respuestas" });
    expect(region.element().textContent).toContain("Proporción entre los votos actuales");
    expect(region.element().textContent).toContain("70");
  });
});
