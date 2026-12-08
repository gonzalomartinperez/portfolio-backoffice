// The one recipe behind Button and ButtonLink (ADR 0011, amendment 2026-12-07). Variant colours are written as
// `data-[variant=...]:` utilities, which carry one more attribute of specificity than a plain
// utility: the legacy `.operations-shell button` element rules in style.css out-rank a bare class,
// and the previous CSS Module relied on `.button.default` to win over them. The hover ring fades
// in on a pseudo-element so only opacity animates (compositor-only motion, PBO-M3).
export type ButtonVariant = "default" | "outline" | "ghost";
export type ButtonSize = "default" | "icon";

// The recipe itself lives in src/app/style.css as the `ui-button` and `ui-button-icon` utilities, so
// the long class lists are compiled into the stylesheet once instead of being shipped (and
// duplicated per chunk) as JavaScript strings.
export function buttonStyles(size: ButtonSize = "default"): string {
  return size === "icon" ? "ui-button ui-button-icon" : "ui-button";
}
