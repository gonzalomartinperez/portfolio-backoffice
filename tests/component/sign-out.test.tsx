import { describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import type { BrowserSessionPort } from "../../src/features/auth/application/browser-session.ts";
import { SignOut } from "../../src/features/auth/presentation/sign-out.tsx";

function fakeSession(result: boolean | Error = true) {
  const answer = () => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result));
  return {
    signIn: vi.fn(answer),
    signOut: vi.fn(answer),
    link: vi.fn(answer),
  } satisfies BrowserSessionPort;
}

describe("SignOut", () => {
  test("renders a button with the default label and signs out with the locale", async () => {
    const session = fakeSession();
    await render(<SignOut session={session} />);
    await page.getByRole("button", { name: "Sign out" }).click();
    expect(session.signOut).toHaveBeenCalledExactlyOnceWith("en");
  });

  test("uses the Spanish label and locale", async () => {
    const session = fakeSession();
    await render(<SignOut session={session} locale="es" />);
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    expect(session.signOut).toHaveBeenCalledExactlyOnceWith("es");
  });

  test("a custom label replaces the default accessible name", async () => {
    await render(<SignOut session={fakeSession()} label="Leave" />);
    await expect.element(page.getByRole("button", { name: "Leave" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  });

  test("is operable from the keyboard", async () => {
    const session = fakeSession();
    await render(<SignOut session={session} />);
    await userEvent.tab();
    await expect.element(page.getByRole("button", { name: "Sign out" })).toHaveFocus();
    await userEvent.keyboard(" ");
    expect(session.signOut).toHaveBeenCalledTimes(1);
  });

  test("stays disabled after a successful sign-out while the redirect happens", async () => {
    const session = fakeSession(true);
    await render(<SignOut session={session} />);
    await page.getByRole("button", { name: "Sign out" }).click();
    await vi.waitFor(() => expect(session.signOut).toHaveBeenCalledTimes(1));
    await expect.element(page.getByRole("button", { name: "Sign out" })).toBeDisabled();
    await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
  });

  test.each([
    ["the session reports failure", false],
    ["the session throws", new Error("network")],
  ])("shows an alert and re-enables the button when %s", async (_label, outcome) => {
    await render(<SignOut session={fakeSession(outcome)} />);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("Could not sign out. Try again.");
    await expect.element(page.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });
});
