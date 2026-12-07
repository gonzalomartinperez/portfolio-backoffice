import type { ComponentProps } from "react";
import { type ButtonSize, type ButtonVariant, buttonStyles } from "./button-styles.ts";
import { cn } from "./cn.ts";
// Owned adaptation of the portfolio's shadcn button: native button semantics only.
export function Button({
  variant = "outline",
  size = "default",
  className,
  type = "button",
  ...props
}: ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button
      type={type}
      data-slot="button"
      data-variant={variant}
      className={cn(buttonStyles({ variant, size }), className)}
      {...props}
    />
  );
}
