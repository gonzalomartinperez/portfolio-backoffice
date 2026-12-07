import { cva, type VariantProps } from "class-variance-authority";

// The one recipe behind Button and ButtonLink. Variant colours are written as
// `data-[variant=...]:` utilities, which carry one more attribute of specificity than a plain
// utility: the legacy `.operations-shell button` element rules in style.css out-rank a bare class,
// and the previous CSS Module relied on `.button.default` to win over them. The hover ring fades
// in on a pseudo-element so only opacity animates (compositor-only motion, PBO-M3).
export const buttonStyles = cva(
  [
    "rounded-control border-line-control relative isolate inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 border px-4 py-2 font-medium no-underline",
    "focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-4",
    "disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-progress aria-disabled:opacity-55",
    "after:shadow-hover-ring after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:rounded-[inherit] after:opacity-0 after:transition-opacity after:duration-(--duration-micro) after:ease-[ease]",
    "hover:not-disabled:after:opacity-100 motion-reduce:after:transition-none",
  ],
  {
    variants: {
      variant: {
        default:
          "data-[variant=default]:border-accent data-[variant=default]:bg-accent data-[variant=default]:text-accent-ink data-[variant=default]:hover:not-disabled:bg-accent data-[variant=default]:hover:not-disabled:text-accent-ink",
        outline: "data-[variant=outline]:bg-surface-base data-[variant=outline]:text-fg",
        ghost:
          "data-[variant=ghost]:text-fg data-[variant=ghost]:border-transparent data-[variant=ghost]:bg-transparent",
      },
      size: {
        default: "",
        icon: "w-[44px] min-w-[44px] shrink-0 p-2",
      },
    },
    defaultVariants: { variant: "outline", size: "default" },
  },
);

export type ButtonVariant = NonNullable<VariantProps<typeof buttonStyles>["variant"]>;
export type ButtonSize = NonNullable<VariantProps<typeof buttonStyles>["size"]>;
