import type { ComponentProps } from "react";
import { cn } from "./cn.ts";

const control =
  "min-h-[44px] w-full rounded-control border border-line-control bg-surface-base px-[0.85rem] py-[0.65rem] text-fg focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-accent";

/**
 * A labelled native input. The label is a real `<label for>`, so the accessible name and the
 * click target come from the platform; there is no ARIA to keep in sync.
 */
export function Field({
  id,
  label,
  className,
  groupClassName,
  ...props
}: Omit<ComponentProps<"input">, "id"> & {
  id: string;
  label: string;
  /** Classes for the label-and-input wrapper (the default gap is 0.75rem). */
  groupClassName?: string;
}) {
  return (
    <div className={cn("grid gap-3", groupClassName)}>
      <label htmlFor={id}>{label}</label>
      <input id={id} className={cn(control, className)} {...props} />
    </div>
  );
}
