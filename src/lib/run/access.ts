/**
 * Fuel Run is switched off for everyone, administrators included: no app switcher,
 * no Fuel Run screens, APIs, admin tab, coach context or reminders. Set
 * FUEL_RUN_PUBLIC=1 to turn it back on. Nothing is deleted; existing data stays.
 *
 * Fuel's own "Log workout" (including screenshot upload) is not part of this and
 * always works.
 */
export function runEnabledFor(role?: string | null): boolean {
  void role; // kept so callers don't change if per-role access comes back
  return process.env.FUEL_RUN_PUBLIC === "1";
}
