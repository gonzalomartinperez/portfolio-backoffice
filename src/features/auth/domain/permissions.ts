import type { Access } from "./access.ts";

// The permission lattice: which role may do what. A viewer reads the operational views; only the
// owner reads or changes membership. Adding a permission means adding it here and nowhere else.
export const PERMISSIONS = [
  "operations:read",
  "analytics:read",
  "access:read",
  "access:manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const GRANTS: Readonly<Record<Access["role"], readonly Permission[]>> = {
  owner: PERMISSIONS,
  viewer: ["operations:read", "analytics:read"],
};

export function allows(role: Access["role"], permission: Permission): boolean {
  return GRANTS[role].includes(permission);
}
