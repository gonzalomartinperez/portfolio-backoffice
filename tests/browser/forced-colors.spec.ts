import { expect, test } from "@playwright/test";

// Windows High Contrast and other forced-colors modes replace author colors with the system
// palette and drop box-shadow, so state must survive on borders and outlines alone (WCAG 1.4.11,
// 2.4.7). Chromium emulates the mode; the check is structural, not a screen reader pass.
test.use({ colorScheme: "light" });

const routes = [
  ["sign-in", "/sign-in?locale=en"],
  ["privacy", "/privacy?locale=en"],
] as const;

for (const [name, path] of routes)
  test(`${name} keeps focus rings, control borders and a readable palette under forced colors`, {
    tag: "@anonymous",
  }, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Forced-colors emulation is verified on Chromium only");
    await page.emulateMedia({ forcedColors: "active" });
    await page.goto(path);
    expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);

    const palette = await page.evaluate(() => {
      const style = getComputedStyle(document.body);
      return { color: style.color, background: style.backgroundColor };
    });
    expect(palette.color).not.toBe(palette.background);

    const control = page.locator("main a[href], main button").first();
    await expect(control).toBeVisible();
    let reached = false;
    for (let step = 0; step < 40 && !reached; step += 1) {
      await page.keyboard.press("Tab");
      reached = await control.evaluate((element) => element === document.activeElement);
    }
    expect(reached, "first control in main is reachable by Tab").toBe(true);

    const state = await control.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        focusVisible: element.matches(":focus-visible"),
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth),
        outlineColor: style.outlineColor,
      };
    });
    expect(state.focusVisible).toBe(true);
    // The author outline (solid) is kept; the browser default would be "auto".
    expect(state.outlineStyle).toBe("solid");
    expect(state.outlineWidth).toBeGreaterThanOrEqual(2);
    expect(state.outlineColor).not.toBe("rgba(0, 0, 0, 0)");

    // Buttons are outlined by a real border, never by a shadow that forced colors removes.
    const buttons = await page.locator("main button").all();
    if (name === "sign-in") expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      const border = await button.evaluate((element) => {
        const style = getComputedStyle(element);
        return { style: style.borderTopStyle, width: Number.parseFloat(style.borderTopWidth) };
      });
      expect(border.style).not.toBe("none");
      expect(border.width).toBeGreaterThanOrEqual(1);
    }
  });
