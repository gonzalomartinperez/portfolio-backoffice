import type { ComponentProps } from "react";
import { cn } from "./cn.ts";

/**
 * A native modal `<dialog>`: the browser supplies the focus trap, Escape dismissal and inert
 * background, so callers open it with `showModal()` and restore focus on `close`.
 */
export function Dialog({ className, ...props }: ComponentProps<"dialog">) {
  return (
    <dialog
      data-slot="dialog"
      className={cn(
        "rounded-panel border-line-strong bg-surface-raised text-fg backdrop:bg-scrim max-w-[min(32rem,calc(100vw-2rem))] border p-6",
        className,
      )}
      {...props}
    />
  );
}
