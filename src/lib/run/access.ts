/**
 * Fuel Run is hidden for launch: only administrators can use it, unless
 * FUEL_RUN_PUBLIC=1 opens it to everyone. Nothing is deleted for other users;
 * their data stays and reappears if access is turned back on.
 */
export function runEnabledFor(role: string | null | undefined): boolean {
  return role === "super_admin" || process.env.FUEL_RUN_PUBLIC === "1";
}
