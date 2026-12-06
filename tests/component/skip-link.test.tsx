import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { SkipLink } from "../../src/shared/accessibility/skip-link.tsx";

function Page({ locale }: { locale: "en" | "es" }) {
  return (
    <>
      <SkipLink locale={locale} />
      <nav aria-label="Primary">
        <a href="/elsewhere">Elsewhere</a>
      </nav>
      <main id="main">
        <button type="button">First action</button>
      </main>
    </>
  );
}

afterEach(() => {
  history.replaceState(null, "", location.pathname + location.search);
});

describe("SkipLink", () => {
  test("is the first Tab stop and points at the main landmark", async () => {
    await render(<Page locale="en" />);
    await userEvent.tab();
    const link = page.getByRole("link", { name: "Skip to content" });
    await expect.element(link).toHaveFocus();
    await expect.element(link).toHaveAttribute("href", "#main");
  });

  test("becomes visible when focused", async () => {
    await render(<Page locale="en" />);
    const link = page.getByRole("link", { name: "Skip to content" });
    const hidden = link.element().getBoundingClientRect();
    await userEvent.tab();
    const shown = link.element().getBoundingClientRect();
    expect(hidden.bottom).toBeLessThanOrEqual(0);
    expect(shown.top).toBeGreaterThanOrEqual(0);
    expect(shown.bottom).toBeGreaterThan(0);
  });

  test("activating it skips the navigation: the next Tab lands inside main", async () => {
    await render(<Page locale="en" />);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await userEvent.tab();
    await expect.element(page.getByRole("button", { name: "First action" })).toHaveFocus();
  });

  test("is localised and tagged with the matching language", async () => {
    await render(<Page locale="es" />);
    const link = page.getByRole("link", { name: "Ir al contenido" });
    await expect.element(link).toBeInTheDocument();
    await expect.element(link).toHaveAttribute("lang", "es-419");
  });

  test("the English link carries the English language tag", async () => {
    await render(<Page locale="en" />);
    await expect
      .element(page.getByRole("link", { name: "Skip to content" }))
      .toHaveAttribute("lang", "en-US");
  });
});
