import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/app/style.css";
import { Preferences } from "../../src/features/operations/presentation/preferences.tsx";

// `location.assign` is not configurable in a real browser, and letting it run would navigate the
// test page away. The Navigation API sees the attempt first, so the test cancels it and keeps the
// destination.
type NavigateEvent = Event & { destination: { url: string }; preventDefault(): void };
type NavigationTarget = {
  addEventListener(type: "navigate", listener: (event: NavigateEvent) => void): void;
  removeEventListener(type: "navigate", listener: (event: NavigateEvent) => void): void;
};
const navigation = (window as unknown as { navigation?: NavigationTarget }).navigation;
if (!navigation) throw new Error("The Navigation API is required to intercept location.assign.");

const destinations: string[] = [];
function cancelNavigation(event: NavigateEvent) {
  event.preventDefault();
  destinations.push(event.destination.url);
}

beforeEach(() => {
  navigation.addEventListener("navigate", cancelNavigation);
});

afterEach(() => {
  navigation.removeEventListener("navigate", cancelNavigation);
  destinations.length = 0;
  // biome-ignore lint/suspicious/noDocumentCookie: test cleanup of the locale cookie.
  document.cookie = "backoffice-locale=; Path=/; Max-Age=0";
});

describe("Preferences language", () => {
  test("choosing Spanish stores the locale cookie and navigates with ?locale=es", async () => {
    await render(<Preferences locale="en" theme="dark" />);
    await page.getByText("Preferences", { exact: true }).click();
    await page.getByLabelText("Language").selectOptions("es");
    expect(document.cookie).toContain("backoffice-locale=es");
    expect(destinations).toHaveLength(1);
    const target = new URL(destinations[0] ?? "");
    expect(target.searchParams.get("locale")).toBe("es");
    expect(target.pathname).toBe(window.location.pathname);
  });

  test("choosing English from Spanish stores en and navigates with ?locale=en", async () => {
    await render(<Preferences locale="es" theme="dark" />);
    await page.getByText("Preferencias", { exact: true }).click();
    await page.getByLabelText("Idioma").selectOptions("en");
    expect(document.cookie).toContain("backoffice-locale=en");
    expect(destinations).toHaveLength(1);
    expect(new URL(destinations[0] ?? "").searchParams.get("locale")).toBe("en");
  });
});
