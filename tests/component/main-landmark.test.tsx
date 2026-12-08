import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { MainLandmark } from "../../src/shared/accessibility/main-landmark.tsx";
import { SkipLink } from "../../src/shared/accessibility/skip-link.tsx";
import { SectionSkeleton } from "../../src/shared/ui/route-states.tsx";

/** Stands in for a route: loading.tsx's fallback first, then the streamed page. */
function Streaming({ loaded }: { loaded: boolean }) {
  return loaded ? (
    <>
      <h1>Portfolio operations</h1>
      <button type="button">First action</button>
    </>
  ) : (
    <>
      <p role="status">Loading</p>
      <SectionSkeleton locale="en" />
    </>
  );
}

afterEach(() => {
  history.replaceState(null, "", location.pathname + location.search);
});

describe("MainLandmark", () => {
  test("is the one main landmark: id main, tabindex -1 and the document language", async () => {
    await render(
      <MainLandmark locale="en">
        <p>Content</p>
      </MainLandmark>,
    );
    const main = page.getByRole("main");
    await expect.element(main).toHaveAttribute("id", "main");
    await expect.element(main).toHaveAttribute("tabindex", "-1");
    await expect.element(main).toHaveAttribute("lang", "en-US");
    expect(document.querySelectorAll("main")).toHaveLength(1);
  });

  test("is localised in Spanish", async () => {
    await render(<MainLandmark locale="es">Contenido</MainLandmark>);
    await expect.element(page.getByRole("main")).toHaveAttribute("lang", "es-419");
  });

  test("shows a streaming fallback inside it and keeps the same element when content replaces it", async () => {
    const view = await render(
      <MainLandmark locale="en">
        <Streaming loaded={false} />
      </MainLandmark>,
    );
    const before = page.getByRole("main").element();
    await expect.element(page.getByRole("status")).toHaveTextContent("Loading");
    await view.rerender(
      <MainLandmark locale="en">
        <Streaming loaded />
      </MainLandmark>,
    );
    await expect.element(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(page.getByRole("main").element()).toBe(before);
    expect(document.querySelectorAll("main")).toHaveLength(1);
  });

  test("the skip link focuses it while content is still loading, and focus survives the swap", async () => {
    const view = await render(
      <>
        <SkipLink locale="en" />
        <MainLandmark locale="en">
          <Streaming loaded={false} />
        </MainLandmark>
      </>,
    );
    await userEvent.tab();
    await expect.element(page.getByRole("link", { name: "Skip to content" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("main")).toHaveFocus();
    await view.rerender(
      <>
        <SkipLink locale="en" />
        <MainLandmark locale="en">
          <Streaming loaded />
        </MainLandmark>
      </>,
    );
    await expect.element(page.getByRole("main")).toHaveFocus();
    await userEvent.tab();
    await expect.element(page.getByRole("button", { name: "First action" })).toHaveFocus();
  });
});
