import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { Preferences } from "../../src/features/operations/presentation/preferences.tsx";
import type { ThemePreference } from "../../src/shared/ui/theme.ts";

afterEach(() => {
  delete document.documentElement.dataset.theme;
  // biome-ignore lint/suspicious/noDocumentCookie: test cleanup of the theme cookie.
  document.cookie = "backoffice-theme=; Path=/; Max-Age=0";
  // biome-ignore lint/suspicious/noDocumentCookie: test cleanup of the locale cookie.
  document.cookie = "backoffice-locale=; Path=/; Max-Age=0";
});

async function open(locale: "en" | "es" = "en", theme: ThemePreference = "dark") {
  await render(<Preferences locale={locale} theme={theme} />);
  await page.getByText(locale === "es" ? "Preferencias" : "Preferences", { exact: true }).click();
}

describe("Preferences", () => {
  test("is collapsed by default and its summary opens it", async () => {
    await render(<Preferences locale="en" theme="dark" />);
    const details = page.getByRole("group").element() as HTMLDetailsElement;
    expect(details.open).toBe(false);
    await page.getByText("Preferences", { exact: true }).click();
    expect(details.open).toBe(true);
    await expect.element(page.getByLabelText("Language")).toBeVisible();
    await expect.element(page.getByLabelText("Theme")).toBeVisible();
  });

  test("Escape closes the panel and returns focus to the summary", async () => {
    await open();
    const details = page.getByRole("group").element() as HTMLDetailsElement;
    // Focus without clicking, so a native select popup does not swallow the key.
    (page.getByLabelText("Theme").element() as HTMLElement).focus();
    await userEvent.keyboard("{Escape}");
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(details.querySelector("summary"));
  });

  test.each(["dark", "light", "system"] as const)(
    "starts with the server-provided %s theme selected",
    async (theme) => {
      await open("en", theme);
      await expect.element(page.getByLabelText("Theme")).toHaveValue(theme);
    },
  );

  test("offers dark, light and system themes", async () => {
    await open();
    const theme = page.getByLabelText("Theme");
    for (const name of ["Dark", "Light", "System"])
      await expect.element(theme.getByRole("option", { name })).toBeInTheDocument();
  });

  test("choosing a theme applies it to the document and stores it in the cookie", async () => {
    await open();
    await page.getByLabelText("Theme").selectOptions("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.cookie).toContain("backoffice-theme=light");
    await page.getByLabelText("Theme").selectOptions("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.cookie).toContain("backoffice-theme=dark");
  });

  test("choosing system removes the attribute so the OS preference applies", async () => {
    document.documentElement.dataset.theme = "light";
    await open("en", "light");
    await page.getByLabelText("Theme").selectOptions("system");
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.cookie).toContain("backoffice-theme=system");
  });

  test("offers English and Spanish with the current language selected", async () => {
    await open("es");
    const language = page.getByLabelText("Idioma");
    await expect.element(language).toHaveValue("es");
    await expect.element(language.getByRole("option", { name: "English" })).toBeInTheDocument();
    await expect.element(language.getByRole("option", { name: "Español" })).toBeInTheDocument();
  });

  test("the theme options are localized to Spanish", async () => {
    await open("es");
    await expect
      .element(page.getByLabelText("Tema").getByRole("option", { name: "Sistema" }))
      .toBeInTheDocument();
  });
});
