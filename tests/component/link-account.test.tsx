import { describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import type { BrowserSessionPort } from "../../src/features/auth/application/browser-session.ts";
import { LinkAccount } from "../../src/features/auth/presentation/link-account.tsx";

function fakeSession(result: boolean | Error = true) {
  const answer = () => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result));
  return {
    signIn: vi.fn(answer),
    signOut: vi.fn(answer),
    link: vi.fn(answer),
  } satisfies BrowserSessionPort;
}

describe("LinkAccount", () => {
  test("is a region named by its heading and explains the ownership rule", async () => {
    await render(<LinkAccount session={fakeSession()} />);
    await expect
      .element(page.getByRole("region", { name: "Link another sign-in account" }))
      .toBeVisible();
    await expect
      .element(page.getByText("Link only accounts you own. Your current session is required."))
      .toBeVisible();
  });

  test.each([
    ["Link Google", "google"],
    ["Link GitHub", "github"],
  ])("%s links the %s account with the page locale", async (name, provider) => {
    const session = fakeSession();
    await render(<LinkAccount session={session} locale="en" />);
    await page.getByRole("button", { name }).click();
    expect(session.link).toHaveBeenCalledExactlyOnceWith(provider, "en");
  });

  test("renders Spanish copy and passes the Spanish locale", async () => {
    const session = fakeSession();
    await render(<LinkAccount session={session} locale="es" />);
    await page.getByRole("button", { name: "Vincular GitHub" }).click();
    expect(session.link).toHaveBeenCalledExactlyOnceWith("github", "es");
  });

  test("both buttons are reachable by Tab in order and activate with Enter", async () => {
    const session = fakeSession();
    await render(<LinkAccount session={session} />);
    await userEvent.tab();
    await expect.element(page.getByRole("button", { name: "Link Google" })).toHaveFocus();
    await userEvent.tab();
    await expect.element(page.getByRole("button", { name: "Link GitHub" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(session.link).toHaveBeenCalledExactlyOnceWith("github", "en");
  });

  test("disables both buttons while a link is in progress", async () => {
    let resolve!: (value: boolean) => void;
    const session = fakeSession();
    session.link.mockReturnValue(
      new Promise<boolean>((done) => {
        resolve = done;
      }),
    );
    await render(<LinkAccount session={session} />);
    await page.getByRole("button", { name: "Link Google" }).click();
    await expect.element(page.getByRole("button", { name: "Link Google" })).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Link GitHub" })).toBeDisabled();
    resolve(true);
  });

  test.each([
    ["the session reports failure", false],
    ["the session throws", new Error("network")],
  ])("shows an alert and re-enables both buttons when %s", async (_label, outcome) => {
    await render(<LinkAccount session={fakeSession(outcome)} />);
    await page.getByRole("button", { name: "Link Google" }).click();
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("The account could not be linked. Please try again.");
    await expect.element(page.getByRole("button", { name: "Link Google" })).toBeEnabled();
    await expect.element(page.getByRole("button", { name: "Link GitHub" })).toBeEnabled();
  });
});
