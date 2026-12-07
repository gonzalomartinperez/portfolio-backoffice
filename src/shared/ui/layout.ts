import { cn } from "./cn.ts";

// Class recipes for the page structure the account pages share. They are plain functions, not
// components, so the element (main, section, article, li) stays the caller's choice. Rem values
// that are not on Tailwind's scale are the exact values of the CSS Module they replace; the M5
// shell moves them onto the scale.

/** Centred page column; narrows to the card width on very wide screens. */
export const page = (...extra: Parameters<typeof cn>) =>
  cn(
    "mx-auto my-[clamp(1rem,5vh,4rem)] w-[min(100%_-_2rem,68rem)] pb-[env(safe-area-inset-bottom)] min-[1600px]:w-[min(100%_-_2rem,38rem)]",
    ...extra,
  );

export const card = (...extra: Parameters<typeof cn>) =>
  cn(
    "rounded-panel border-line-strong bg-surface-raised max-w-152 border p-[clamp(1.25rem,4vw,2rem)] wrap-anywhere",
    ...extra,
  );

export const notice = (...extra: Parameters<typeof cn>) =>
  cn(
    "rounded-control border-line-strong bg-surface-base border px-4 py-[0.85rem] wrap-anywhere",
    ...extra,
  );

export const row = (...extra: Parameters<typeof cn>) =>
  cn(
    "rounded-card border-line-strong flex flex-wrap items-center justify-between gap-4 border p-4 wrap-anywhere",
    ...extra,
  );

export const stack = (...extra: Parameters<typeof cn>) => cn("grid gap-4", ...extra);
export const actions = (...extra: Parameters<typeof cn>) =>
  cn("flex flex-wrap items-center gap-3", ...extra);
export const list = (...extra: Parameters<typeof cn>) => cn("grid list-none gap-3 p-0", ...extra);
export const errorText = (...extra: Parameters<typeof cn>) => cn("text-danger", ...extra);
export const link = (...extra: Parameters<typeof cn>) =>
  cn(
    "text-accent focus-visible:outline-accent underline-offset-[0.2em] focus-visible:outline-2 focus-visible:outline-offset-[3px]",
    ...extra,
  );
