import type { ComponentProps } from "react";
import { type ButtonVariant, buttonStyles } from "./button-styles.ts";
import { cn } from "./cn.ts";

export function ButtonLink({
  variant = "outline",
  className,
  ...props
}: ComponentProps<"a"> & { variant?: ButtonVariant }) {
  return (
    <a data-variant={variant} className={cn(buttonStyles({ variant }), className)} {...props} />
  );
}
