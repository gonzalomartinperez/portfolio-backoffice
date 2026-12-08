import { expect, type Page, test } from "@playwright/test";
import { available } from "./support/fixture.ts";

/** Tab reaches the skip link first and Enter moves focus to main (a plain hash navigation). */
async function activateSkipLink(page: Page) {
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);
  // `main` has tabindex="-1", so activating the link focuses the landmark itself.
  await expect(page.locator("main#main")).toBeFocused();
}

const focusInsideMain = (page: Page) =>
  page.evaluate(() => document.querySelector("main#main")?.contains(document.activeElement));

// The skip link is a server-rendered `<a href="#main">`: the browser resolves the hash when the
// link is activated, so `main#main` must be in the document whenever the link is. The root layout
// renders both, so the target exists in the first flushed shell, before the streamed page and
// before hydration. Before, each page owned its `main`, which did not exist while the operations
// pages streamed behind loading.tsx, and Firefox left focus on the link (nightly run 47949911700).
test("skip link is the first tab stop and focuses main and the next tab stop is inside it", {
  tag: "@viewer",
}, async ({ page }) => {
  test.skip(!available, "Available-mode lifecycle only");
  await page.goto("/");
  // No retry, no wait for hydration or network idle: the target is in the first shell and is never
  // replaced, so the activation cannot land on nothing. Wait only for the page content so the next
  // Tab stop below has something to reach.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await activateSkipLink(page);
  await page.keyboard.press("Tab");
  expect(await focusInsideMain(page)).toBe(true);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("skip link moves focus to main and the next tab stop is inside it", {
    tag: "@anonymous",
  }, async ({ page }) => {
    await page.goto("/privacy");
    await activateSkipLink(page);
    await page.keyboard.press("Tab");
    expect(await focusInsideMain(page)).toBe(true);
  });

  // Without a script React never reveals a page that streamed in after the first flush, so
  // depending on timing the document is the loading fallback or the settled page. Either way the
  // layout's main is the target, which is what this checks. The streaming state itself is
  // asserted deterministically in tests/component/main-landmark.test.tsx.
  test("skip link works on the streamed operations page in either state", {
    tag: "@viewer",
  }, async ({ page }) => {
    test.skip(!available, "Available-mode lifecycle only");
    await page.goto("/");
    await expect(page.locator("main#main")).toHaveCount(1);
    await activateSkipLink(page);
    await expect(page.locator("main")).toHaveCount(1);
  });
});

/** Tabs to the first control in main and checks it shows a visible focus indicator. */
async function expectFirstControlFocusable(page: Page, path: string, selector: string) {
  await page.goto(path);
  const first = page.locator(selector).first();
  await expect(first).toBeVisible();
  let reached = false;
  for (let step = 0; step < 40 && !reached; step += 1) {
    await page.keyboard.press("Tab");
    reached = await first.evaluate((element) => element === document.activeElement);
  }
  expect(reached, "first control in main is reachable by Tab").toBe(true);
  const indicator = await first.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      focusVisible: element.matches(":focus-visible"),
      outline: style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2,
      shadow: style.boxShadow !== "none",
    };
  });
  expect(indicator.focusVisible).toBe(true);
  // The app's :focus-visible outline is 3 px; accept 2 px or more, or a box-shadow ring.
  expect(indicator.outline || indicator.shadow).toBe(true);
}

const controls = "main a[href], main button, main summary, main input, main select";

test("overview controls are reachable by Tab with a visible focus indicator", {
  tag: "@viewer",
}, async ({ page }) => {
  test.skip(!available, "Available-mode lifecycle only");
  await expectFirstControlFocusable(page, "/", controls);
});

test("analytics controls are reachable by Tab with a visible focus indicator", {
  tag: "@viewer",
}, async ({ page }) => {
  test.skip(!available, "Available-mode lifecycle only");
  await expectFirstControlFocusable(page, "/analytics", controls);
});

test("access controls are reachable by Tab with a visible focus indicator", {
  tag: "@owner",
}, async ({ page }) => {
  test.skip(!available, "Available-mode lifecycle only");
  await expectFirstControlFocusable(page, "/access", controls);
});

test("reduced motion removes long animations and transitions from the shell", {
  tag: "@viewer",
}, async ({ page }) => {
  test.skip(!available, "Available-mode lifecycle only");
  await page.goto("/");
  await expect(page.locator("main#main")).toBeVisible();
  // Elements (including ::before and ::after) running an animation or transition over 0.01 s.
  const longMotion = () =>
    page.evaluate(() => {
      const seconds = (value: string) =>
        Math.max(
          0,
          ...value.split(",").map((part) => {
            const token = part.trim();
            return token.endsWith("ms")
              ? Number.parseFloat(token) / 1000
              : Number.parseFloat(token);
          }),
        );
      const found: string[] = [];
      for (const element of document.querySelectorAll("body, body *")) {
        for (const pseudo of [null, "::before", "::after"]) {
          const style = getComputedStyle(element, pseudo);
          const animated =
            style.animationName !== "none" && seconds(style.animationDuration) > 0.01;
          if (animated || seconds(style.transitionDuration) > 0.01)
            found.push(element.tagName.toLowerCase() + (pseudo ?? ""));
        }
      }
      return found.slice(0, 10);
    });
  // The probe must be able to see motion at all (button box-shadow transition is 140 ms).
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect((await longMotion()).length, "motion exists without the preference").toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await longMotion()).toEqual([]);
});
