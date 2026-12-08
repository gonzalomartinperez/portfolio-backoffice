import { beforeEach, describe, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { LinkAccount, SignIn, SignOut } from "../../src/features/auth/entry.tsx";

const { browserSession } = vi.hoisted(() => ({
  browserSession: { signIn: vi.fn(), signOut: vi.fn(), link: vi.fn() },
}));
vi.mock("../../src/features/auth/adapters/client.ts", () => ({ browserSession }));

beforeEach(() => {
  for (const method of Object.values(browserSession)) method.mockReset().mockResolvedValue(true);
});

describe("auth client entry", () => {
  test("SignIn is wired to the browser session and forwards its props", async () => {
    await render(<SignIn locale="es" />);
    await page.getByRole("button", { name: "Continuar con Google" }).click();
    expect(browserSession.signIn).toHaveBeenCalledExactlyOnceWith("google", "es");
  });

  test("SignIn honours the unavailable flag", async () => {
    await render(<SignIn unavailable />);
    await expect.element(page.getByRole("button", { name: "Continue with GitHub" })).toBeDisabled();
  });

  test("SignOut is wired to the browser session and forwards its label", async () => {
    await render(<SignOut label="Leave" locale="es" />);
    await page.getByRole("button", { name: "Leave" }).click();
    expect(browserSession.signOut).toHaveBeenCalledExactlyOnceWith("es");
  });

  test("LinkAccount is wired to the browser session", async () => {
    await render(<LinkAccount />);
    await page.getByRole("button", { name: "Link GitHub" }).click();
    expect(browserSession.link).toHaveBeenCalledExactlyOnceWith("github", "en");
  });
});
