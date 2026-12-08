import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { RevokeControl } from "../../src/features/auth/presentation/revoke-control.tsx";

const { revokeAccess } = vi.hoisted(() => ({ revokeAccess: vi.fn() }));
vi.mock("../../src/server/auth/actions.ts", () => ({ revokeAccess, inviteUser: vi.fn() }));

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function dialogElement() {
  const element = document.querySelector("dialog");
  if (!element) throw new Error("dialog missing");
  return element;
}

beforeEach(() => {
  revokeAccess.mockReset();
  revokeAccess.mockResolvedValue(undefined);
});

afterEach(() => {
  document.getElementById("invitations-title")?.remove();
});

describe("RevokeControl", () => {
  test("names the trigger after the subject and keeps the dialog closed", async () => {
    await render(<RevokeControl id="m1" kind="member" subject="ana@example.com" locale="en" />);
    await expect
      .element(page.getByRole("button", { name: "Revoke ana@example.com" }))
      .toBeVisible();
    expect(dialogElement().open).toBe(false);
  });

  test("opens a modal dialog labelled by its title and describing the member consequence", async () => {
    await render(<RevokeControl id="m1" kind="member" subject="ana@example.com" locale="en" />);
    await page.getByRole("button", { name: "Revoke ana@example.com" }).click();
    const dialog = page.getByRole("dialog", { name: "Revoke access?" });
    await expect.element(dialog).toBeVisible();
    expect(dialog.element().textContent).toContain(
      "This viewer will lose access immediately and their sessions will end.",
    );
    expect(dialogElement().matches(":modal")).toBe(true);
  });

  test("describes an invitation differently from a member", async () => {
    await render(
      <RevokeControl id="i1" kind="invitation" subject="guest@example.com" locale="en" />,
    );
    await page.getByRole("button", { name: "Revoke guest@example.com" }).click();
    const dialog = page.getByRole("dialog");
    await expect.element(dialog).toBeVisible();
    expect(dialog.element().textContent).toContain(
      "This invitation will no longer admit its recipient.",
    );
  });

  test("localises the dialog", async () => {
    await render(<RevokeControl id="m1" kind="member" subject="ana@example.com" locale="es" />);
    await page.getByRole("button", { name: /^Revocar/ }).click();
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Cancelar" })).toBeVisible();
  });

  test("cancel closes the dialog without revoking and returns focus to the trigger", async () => {
    await render(<RevokeControl id="m1" kind="member" subject="ana@example.com" locale="en" />);
    const trigger = page.getByRole("button", { name: "Revoke ana@example.com" });
    await trigger.click();
    await page.getByRole("button", { name: "Cancel" }).click();
    expect(dialogElement().open).toBe(false);
    expect(revokeAccess).not.toHaveBeenCalled();
    await expect.element(trigger).toHaveFocus();
  });

  test("Escape closes the dialog and returns focus to the trigger", async () => {
    await render(<RevokeControl id="m1" kind="member" subject="ana@example.com" locale="en" />);
    const trigger = page.getByRole("button", { name: "Revoke ana@example.com" });
    await trigger.click();
    await userEvent.keyboard("{Escape}");
    expect(dialogElement().open).toBe(false);
    await expect.element(trigger).toHaveFocus();
    expect(revokeAccess).not.toHaveBeenCalled();
  });

  test("confirming sends the id and kind, closes the dialog and restores focus", async () => {
    await render(<RevokeControl id="m1" kind="member" subject="ana@example.com" locale="en" />);
    const trigger = page.getByRole("button", { name: "Revoke ana@example.com" });
    await trigger.click();
    await page.getByRole("button", { name: "Confirm revocation" }).click();
    await vi.waitFor(() => expect(dialogElement().open).toBe(false));
    const data = revokeAccess.mock.calls[0]?.[0];
    expect(data).toBeInstanceOf(FormData);
    expect(data.get("id")).toBe("m1");
    expect(data.get("kind")).toBe("member");
    await expect.element(trigger).toHaveFocus();
  });

  test("disables confirmation while revoking so it cannot be sent twice", async () => {
    const pending = deferred();
    revokeAccess.mockReturnValue(pending.promise);
    await render(
      <RevokeControl id="i1" kind="invitation" subject="guest@example.com" locale="en" />,
    );
    await page.getByRole("button", { name: "Revoke guest@example.com" }).click();
    await page.getByRole("button", { name: "Confirm revocation" }).click();
    const busy = page.getByRole("button", { name: "Revoking…" });
    await expect.element(busy).toBeDisabled();
    const element = busy.element();
    if (element instanceof HTMLElement) element.click();
    expect(revokeAccess).toHaveBeenCalledTimes(1);
    pending.resolve();
    await vi.waitFor(() => expect(dialogElement().open).toBe(false));
  });

  test("a failed revocation keeps the dialog open with an alert, and reopening clears it", async () => {
    revokeAccess.mockRejectedValue(new Error("boom"));
    await render(<RevokeControl id="m1" kind="member" subject="ana@example.com" locale="en" />);
    await page.getByRole("button", { name: "Revoke ana@example.com" }).click();
    await page.getByRole("button", { name: "Confirm revocation" }).click();
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("Access could not be revoked. Please try again.");
    expect(dialogElement().open).toBe(true);
    await expect.element(page.getByRole("button", { name: "Confirm revocation" })).toBeEnabled();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Revoke ana@example.com" }).click();
    await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
  });

  test("moves focus to the section heading when the revoked row disappears", async () => {
    const heading = document.createElement("h2");
    heading.id = "invitations-title";
    heading.tabIndex = -1;
    document.body.append(heading);
    const view = await render(
      <RevokeControl id="i1" kind="invitation" subject="guest@example.com" locale="en" />,
    );
    revokeAccess.mockImplementation(async () => {
      await view.unmount();
    });
    await page.getByRole("button", { name: "Revoke guest@example.com" }).click();
    await page.getByRole("button", { name: "Confirm revocation" }).click();
    await vi.waitFor(() => expect(document.activeElement).toBe(heading));
  });
});
