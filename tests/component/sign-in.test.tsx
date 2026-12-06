import { describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import type { BrowserSessionPort } from "../../src/features/auth/application/browser-session.ts";
import { SignIn } from "../../src/features/auth/presentation/sign-in.tsx";

function fakeSession(result: boolean | Promise<boolean> | Error = true) {
  const answer = () => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result));
  return {
    signIn: vi.fn(answer),
    signOut: vi.fn(answer),
    link: vi.fn(answer),
  } satisfies BrowserSessionPort;
}

function deferred() {
  let resolve!: (value: boolean) => void;
  const promise = new Promise<boolean>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("SignIn", () => {
  test("renders the page title as the section's accessible name and both providers", async () => {
    await render(<SignIn session={fakeSession()} />);
    await expect
      .element(page.getByRole("heading", { level: 1, name: "Portfolio backoffice" }))
      .toBeVisible();
    await expect.element(page.getByRole("region", { name: "Portfolio backoffice" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
    await expect.element(page.getByRole("button", { name: "Continue with GitHub" })).toBeEnabled();
  });

  test.each([
    ["Continue with Google", "google"],
    ["Continue with GitHub", "github"],
  ])("%s starts the %s sign-in with the page locale", async (name, provider) => {
    const session = fakeSession();
    await render(<SignIn session={session} locale="en" />);
    await page.getByRole("button", { name }).click();
    expect(session.signIn).toHaveBeenCalledExactlyOnceWith(provider, "en");
  });

  test("a keyboard user can start sign-in with Tab and Enter", async () => {
    const session = fakeSession();
    await render(<SignIn session={session} />);
    for (let step = 0; step < 5 && document.activeElement?.tagName !== "BUTTON"; step += 1) {
      await userEvent.tab();
    }
    await expect.element(page.getByRole("button", { name: "Continue with Google" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(session.signIn).toHaveBeenCalledExactlyOnceWith("google", "en");
  });

  test("renders Spanish copy and passes the Spanish locale to the session", async () => {
    const session = fakeSession();
    await render(<SignIn session={session} locale="es" />);
    await expect
      .element(page.getByRole("heading", { level: 1, name: "Administración del portfolio" }))
      .toBeVisible();
    await page.getByRole("button", { name: "Continuar con GitHub" }).click();
    expect(session.signIn).toHaveBeenCalledExactlyOnceWith("github", "es");
  });

  test("the language navigation marks only the current language", async () => {
    await render(<SignIn session={fakeSession()} locale="es" />);
    const nav = page.getByRole("navigation", { name: "Idioma" });
    await expect.element(nav).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Español" }))
      .toHaveAttribute("aria-current", "page");
    await expect
      .element(page.getByRole("link", { name: "English" }))
      .not.toHaveAttribute("aria-current");
    await expect
      .element(page.getByRole("link", { name: "English" }))
      .toHaveAttribute("href", "/sign-in?locale=en");
  });

  test("disables both providers and announces progress while connecting", async () => {
    const pending = deferred();
    const session = fakeSession();
    session.signIn.mockReturnValue(pending.promise);
    await render(<SignIn session={session} />);
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect
      .element(page.getByRole("status"))
      .toHaveTextContent("Connecting to your sign-in provider…");
    await expect.element(page.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Continue with GitHub" })).toBeDisabled();
    pending.resolve(true);
  });

  test.each([
    ["the session reports failure", false],
    ["the session throws", new Error("network")],
  ])("shows an alert and re-enables the buttons when %s", async (_label, outcome) => {
    await render(<SignIn session={fakeSession(outcome)} />);
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("Sign-in could not start. Please try again.");
    await expect.element(page.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
    await expect.element(page.getByRole("status")).not.toBeInTheDocument();
  });

  test("clears a previous error when the user tries again", async () => {
    const session = fakeSession(false);
    await render(<SignIn session={session} />);
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect.element(page.getByRole("alert")).toBeVisible();
    const pending = deferred();
    session.signIn.mockReturnValue(pending.promise);
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
    pending.resolve(true);
  });

  test("when sign-in is unavailable both providers are disabled and skipped by Tab", async () => {
    const session = fakeSession();
    await render(<SignIn session={session} unavailable />);
    await expect.element(page.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Continue with GitHub" })).toBeDisabled();
    for (let step = 0; step < 4; step += 1) await userEvent.tab();
    const active = document.activeElement;
    expect(active?.tagName).not.toBe("BUTTON");
    expect(session.signIn).not.toHaveBeenCalled();
  });
});
