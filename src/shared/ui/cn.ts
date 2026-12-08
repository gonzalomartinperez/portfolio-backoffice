import { type ClassValue, clsx } from "clsx";

/**
 * Joins class names. It deliberately does not run `tailwind-merge`: the class-group table costs
 * about 9 kB gzipped on every route (it blew the per-route script ratchet), and no call site
 * overrides a utility of the same group. A caller that must override a recipe utility should pick
 * a different recipe variant instead of appending a competing class.
 */
export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}
