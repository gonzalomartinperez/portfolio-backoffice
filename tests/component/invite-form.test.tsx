import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { InviteForm } from "../../src/features/auth/presentation/invite-form.tsx";

const { inviteUser } = vi.hoisted(() => ({ inviteUser: vi.fn() }));
vi.mock("../../src/server/auth/actions.ts", () => ({ inviteUser, revokeAccess: vi.fn() }));

const ok = { link: null, error: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  inviteUser.mockReset();
  inviteUser.mockResolvedValue(ok);
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("InviteForm", () => {
  test("exposes one required email field named by its label", async () => {
    await render(<InviteForm />);
    const email = page.getByLabelText("Guest email");
    await expect.element(email).toBeVisible();
    await expect.element(email).toBeRequired();
    await expect.element(email).toHaveAttribute("type", "email");
    await expect.element(email).toHaveAttribute("autocomplete", "email");
    await expect.element(email).toHaveAttribute("maxlength", "254");
    await expect.element(page.getByRole("button", { name: "Invite viewer" })).toBeEnabled();
  });

  test("does not call the action while the email is empty or malformed", async () => {
    await render(<InviteForm />);
    await page.getByRole("button", { name: "Invite viewer" }).click();
    const empty = page.getByLabelText("Guest email").element();
    expect(empty instanceof HTMLInputElement && empty.validity.valueMissing).toBe(true);
    expect(inviteUser).not.toHaveBeenCalled();
    await page.getByLabelText("Guest email").fill("not-an-email");
    await page.getByRole("button", { name: "Invite viewer" }).click();
    expect(inviteUser).not.toHaveBeenCalled();
    const field = page.getByLabelText("Guest email").element();
    expect(field instanceof HTMLInputElement && field.validity.valid).toBe(false);
  });

  test("submits the email and the locale to the action", async () => {
    await render(<InviteForm locale="es" />);
    await page.getByLabelText("Correo de la persona invitada").fill("guest@example.com");
    await page.getByRole("button", { name: "Invitar a un lector" }).click();
    await vi.waitFor(() => expect(inviteUser).toHaveBeenCalledTimes(1));
    const data = inviteUser.mock.calls[0]?.[1];
    expect(data).toBeInstanceOf(FormData);
    expect(data.get("email")).toBe("guest@example.com");
    expect(data.get("locale")).toBe("es");
  });

  test("submits with Enter from the email field", async () => {
    await render(<InviteForm />);
    await page.getByLabelText("Guest email").fill("guest@example.com");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(inviteUser).toHaveBeenCalledTimes(1));
  });

  test("disables the submit button and relabels it while the invitation is created", async () => {
    const pending = deferred<typeof ok>();
    inviteUser.mockReturnValue(pending.promise);
    await render(<InviteForm />);
    await page.getByLabelText("Guest email").fill("guest@example.com");
    await page.getByRole("button", { name: "Invite viewer" }).click();
    const busy = page.getByRole("button", { name: "Creating invitation…" });
    await expect.element(busy).toBeDisabled();
    pending.resolve(ok);
    await expect.element(page.getByRole("button", { name: "Invite viewer" })).toBeEnabled();
  });

  test.each([
    ["invalid-email", "Enter a valid email address."],
    ["server", "The invitation could not be created. Try again."],
  ])("announces the %s failure as an alert", async (error, message) => {
    inviteUser.mockResolvedValue({ link: null, error });
    await render(<InviteForm />);
    await page.getByLabelText("Guest email").fill("guest@example.com");
    await page.getByRole("button", { name: "Invite viewer" }).click();
    await expect.element(page.getByRole("alert")).toHaveTextContent(message);
    await expect.element(page.getByLabelText("Invitation link")).not.toBeInTheDocument();
  });

  test("localises the failure message", async () => {
    inviteUser.mockResolvedValue({ link: null, error: "invalid-email" });
    await render(<InviteForm locale="es" />);
    await page.getByLabelText("Correo de la persona invitada").fill("guest@example.com");
    await page.getByRole("button", { name: "Invitar a un lector" }).click();
    await expect.element(page.getByRole("alert")).toHaveTextContent("Ingresa un correo válido.");
  });

  test("shows the one-use link in a read-only field that selects itself on focus", async () => {
    inviteUser.mockResolvedValue({ link: "https://example.test/invite/abc", error: null });
    await render(<InviteForm />);
    await page.getByLabelText("Guest email").fill("guest@example.com");
    await page.getByRole("button", { name: "Invite viewer" }).click();
    const link = page.getByLabelText("Invitation link");
    await expect.element(link).toHaveValue("https://example.test/invite/abc");
    await expect.element(link).toHaveAttribute("readonly");
    await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("status"))
      .toHaveTextContent("Select the link to copy it manually if needed.");
    // Keyboard focus: a WebKit mouse-up collapses the selection after a click (parked, see PR).
    link.element().focus();
    const field = link.element();
    expect(field instanceof HTMLInputElement && field.selectionEnd).toBe(
      "https://example.test/invite/abc".length,
    );
    expect(field instanceof HTMLInputElement && field.selectionStart).toBe(0);
  });

  test("copies the link and confirms it in a status message", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    inviteUser.mockResolvedValue({ link: "https://example.test/invite/abc", error: null });
    await render(<InviteForm />);
    await page.getByLabelText("Guest email").fill("guest@example.com");
    await page.getByRole("button", { name: "Invite viewer" }).click();
    await page.getByRole("button", { name: "Copy link" }).click();
    expect(writeText).toHaveBeenCalledWith("https://example.test/invite/abc");
    await expect.element(page.getByRole("status")).toHaveTextContent("Copied.");
  });

  test("keeps the manual-copy hint when the clipboard is refused", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    inviteUser.mockResolvedValue({ link: "https://example.test/invite/abc", error: null });
    await render(<InviteForm />);
    await page.getByLabelText("Guest email").fill("guest@example.com");
    await page.getByRole("button", { name: "Invite viewer" }).click();
    await page.getByRole("button", { name: "Copy link" }).click();
    expect(writeText).toHaveBeenCalledTimes(1);
    await writeText.mock.results[0]?.value.catch(() => undefined);
    await new Promise((done) => setTimeout(done, 50));
    const status = page.getByRole("status");
    await expect
      .element(status)
      .toHaveTextContent("Select the link to copy it manually if needed.");
    expect(status.element().textContent).not.toContain("Copied.");
  });
});
