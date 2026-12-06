import { describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { ButtonLink } from "../../src/shared/ui/button-link.tsx";
import { routeStateCopy, SectionSkeleton } from "../../src/shared/ui/route-states.tsx";

describe("SectionSkeleton", () => {
  test("is a busy region named after the loading copy", async () => {
    await render(<SectionSkeleton locale="en" />);
    const region = page.getByRole("region", { name: "Loading this section" });
    await expect.element(region).toHaveAttribute("aria-busy", "true");
  });

  test("renders three decorative lines by default and honours a custom count", async () => {
    const view = await render(<SectionSkeleton locale="en" />);
    const lines = () => document.querySelectorAll(".route-skeleton-line");
    expect(lines()).toHaveLength(3);
    for (const line of lines()) expect(line.getAttribute("aria-hidden")).toBe("true");
    await view.unmount();
    await render(<SectionSkeleton locale="en" lines={5} />);
    expect(lines()).toHaveLength(5);
  });

  test("is announced in Spanish", async () => {
    await render(<SectionSkeleton locale="es" />);
    await expect.element(page.getByRole("region", { name: "Cargando esta sección" })).toBeVisible();
  });

  test("every English route-state string has a Spanish counterpart", () => {
    expect(Object.keys(routeStateCopy.es).sort()).toEqual(Object.keys(routeStateCopy.en).sort());
    for (const key of Object.keys(routeStateCopy.en) as (keyof typeof routeStateCopy.en)[])
      expect(routeStateCopy.es[key]).not.toBe("");
  });
});

describe("ButtonLink", () => {
  test("is a native link with its destination and name", async () => {
    await render(<ButtonLink href="/analytics?locale=en">Interactions</ButtonLink>);
    const link = page.getByRole("link", { name: "Interactions" });
    await expect.element(link).toHaveAttribute("href", "/analytics?locale=en");
    await expect.element(link).toBeVisible();
  });

  test("keeps a 44px target and defaults to the outline look", async () => {
    await render(
      <>
        <ButtonLink href="/a">Outline</ButtonLink>
        <ButtonLink href="/b" variant="default">
          Solid
        </ButtonLink>
        <ButtonLink href="/c" variant="ghost">
          Ghost
        </ButtonLink>
      </>,
    );
    const style = (name: string) => getComputedStyle(page.getByRole("link", { name }).element());
    const outline = style("Outline");
    expect(
      page.getByRole("link", { name: "Outline" }).element().getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
    expect(outline.backgroundColor).not.toBe(style("Solid").backgroundColor);
    expect(outline.backgroundColor).not.toBe(style("Ghost").backgroundColor);
    expect(style("Ghost").backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(outline.borderTopColor).not.toBe("rgba(0, 0, 0, 0)");
  });

  test("merges className and forwards external-link attributes", async () => {
    await render(
      <ButtonLink
        href="https://example.test"
        target="_blank"
        rel="noopener noreferrer"
        className="extra"
      >
        Grafana
      </ButtonLink>,
    );
    const link = page.getByRole("link", { name: "Grafana" });
    await expect.element(link).toHaveAttribute("target", "_blank");
    await expect.element(link).toHaveAttribute("rel", "noopener noreferrer");
    const classes = link.element().classList;
    expect(classes.contains("extra")).toBe(true);
    // The component's own classes survive the merge and come first.
    expect(classes.length).toBeGreaterThanOrEqual(3);
    expect(classes.item(classes.length - 1)).toBe("extra");
  });

  test("is reached by Tab and shows a focus indicator", async () => {
    await render(<ButtonLink href="/x">Focus link</ButtonLink>);
    await userEvent.tab();
    const link = page.getByRole("link", { name: "Focus link" });
    await expect.element(link).toHaveFocus();
    const style = getComputedStyle(link.element());
    // The component's own ring (2px, 4px offset), not the global :focus-visible fallback (3px).
    expect(style.outlineStyle).toBe("solid");
    expect(style.outlineWidth).toBe("2px");
    expect(style.outlineOffset).toBe("4px");
  });
});
