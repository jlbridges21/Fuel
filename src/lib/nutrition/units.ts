/**
 * Unit conversions. Canonical storage units:
 *  - body weight: kg, height/measurements: cm, water: ml, food mass: g.
 * Volume is never converted to mass without a food-specific density.
 */

export const LB_PER_KG = 2.2046226218;
export const CM_PER_IN = 2.54;
export const ML_PER_FL_OZ = 29.5735295625;
export const G_PER_OZ = 28.349523125;

export type UnitSystem = "imperial" | "metric";

export const kgToLb = (kg: number) => kg * LB_PER_KG;
export const lbToKg = (lb: number) => lb / LB_PER_KG;
export const cmToIn = (cm: number) => cm / CM_PER_IN;
export const inToCm = (inches: number) => inches * CM_PER_IN;
export const mlToFlOz = (ml: number) => ml / ML_PER_FL_OZ;
export const flOzToMl = (oz: number) => oz * ML_PER_FL_OZ;

export function cmToFeetInches(cm: number): { feet: number; inches: number } {
  const totalIn = cmToIn(cm);
  let feet = Math.floor(totalIn / 12);
  let inches = Math.round(totalIn - feet * 12);
  if (inches === 12) {
    feet += 1;
    inches = 0;
  }
  return { feet, inches };
}

export function feetInchesToCm(feet: number, inches: number): number {
  return inToCm(feet * 12 + inches);
}

/** Mass units convertible to grams without density information. */
const MASS_TO_G: Record<string, number> = {
  g: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  mg: 0.001,
  oz: G_PER_OZ,
  ounce: G_PER_OZ,
  ounces: G_PER_OZ,
  lb: 453.59237,
  lbs: 453.59237,
  pound: 453.59237,
  pounds: 453.59237,
};

/** Volume units convertible to milliliters. */
const VOLUME_TO_ML: Record<string, number> = {
  ml: 1,
  milliliter: 1,
  milliliters: 1,
  l: 1000,
  liter: 1000,
  "fl oz": ML_PER_FL_OZ,
  floz: ML_PER_FL_OZ,
  "fluid ounce": ML_PER_FL_OZ,
  "fluid ounces": ML_PER_FL_OZ,
  cup: 236.5882365,
  cups: 236.5882365,
  tbsp: 14.78676478125,
  tablespoon: 14.78676478125,
  tablespoons: 14.78676478125,
  tsp: 4.92892159375,
  teaspoon: 4.92892159375,
  teaspoons: 4.92892159375,
};

export function normalizeUnit(unit: string): string {
  return unit.trim().toLowerCase().replace(/\.$/, "");
}

export function massToGrams(quantity: number, unit: string): number | null {
  const f = MASS_TO_G[normalizeUnit(unit)];
  return f === undefined ? null : quantity * f;
}

export function volumeToMl(quantity: number, unit: string): number | null {
  const f = VOLUME_TO_ML[normalizeUnit(unit)];
  return f === undefined ? null : quantity * f;
}

export function isMassUnit(unit: string) {
  return MASS_TO_G[normalizeUnit(unit)] !== undefined;
}

export function isVolumeUnit(unit: string) {
  return VOLUME_TO_ML[normalizeUnit(unit)] !== undefined;
}

/**
 * Convert a quantity between two units of the same dimension.
 * Returns null when conversion would require a food density.
 */
export function convertQuantity(quantity: number, from: string, to: string): number | null {
  if (normalizeUnit(from) === normalizeUnit(to)) return quantity;
  const g = massToGrams(quantity, from);
  if (g !== null) {
    const f = MASS_TO_G[normalizeUnit(to)];
    return f === undefined ? null : g / f;
  }
  const ml = volumeToMl(quantity, from);
  if (ml !== null) {
    const f = VOLUME_TO_ML[normalizeUnit(to)];
    return f === undefined ? null : ml / f;
  }
  return null;
}

export const COMMON_UNITS = ["g", "oz", "lb", "cup", "tbsp", "tsp", "fl oz", "ml", "piece", "slice", "serving"];

// ---- Display helpers --------------------------------------------------------

export function formatWeight(kg: number | null | undefined, units: UnitSystem, digits = 1): string {
  if (kg === null || kg === undefined) return "—";
  return units === "imperial" ? `${kgToLb(kg).toFixed(digits)} lb` : `${kg.toFixed(digits)} kg`;
}

export function displayWeightValue(kg: number, units: UnitSystem): number {
  return units === "imperial" ? kgToLb(kg) : kg;
}

export function weightUnitLabel(units: UnitSystem) {
  return units === "imperial" ? "lb" : "kg";
}

export function formatWater(ml: number, units: UnitSystem): string {
  return units === "imperial" ? `${Math.round(mlToFlOz(ml))} fl oz` : `${Math.round(ml)} ml`;
}

export function waterUnitLabel(units: UnitSystem) {
  return units === "imperial" ? "fl oz" : "ml";
}

export function formatLength(cm: number, units: UnitSystem): string {
  return units === "imperial" ? `${cmToIn(cm).toFixed(1)} in` : `${cm.toFixed(1)} cm`;
}

export function formatHeight(cm: number | null | undefined, units: UnitSystem): string {
  if (!cm) return "—";
  if (units === "metric") return `${Math.round(cm)} cm`;
  const { feet, inches } = cmToFeetInches(cm);
  return `${feet}′ ${inches}″`;
}
