/**
 * Deterministic handling for simple whole-meal portion corrections, so they
 * never need an AI request. Returns the factor to apply to the current
 * serving multiplier, or null if the text needs AI interpretation.
 */
const MEAL_WORDS = new Set(["meal", "plate", "portion", "serving", "whole", "thing", "food", "dish", "bowl", "same", "entire"]);

export function parsePortionCorrection(text: string): { factor: number; summary: string } | null {
  const t = text.toLowerCase().trim().replace(/[.!]+$/, "");
  if (t.length > 120) return null;

  // "half the rice", "of the chicken", "my fries" → specific item → needs AI.
  for (const m of t.matchAll(/\b(?:the|of the|my)\s+([a-z]+)/g)) {
    if (!MEAL_WORDS.has(m[1])) return null;
  }
  // Any explicit grams/ounces or item counts need AI interpretation.
  if (/\b\d+(\.\d+)?\s*(g|grams?|oz|ounces?|lbs?|pounds?|cups?|tbsp|tsp)\b/.test(t)) return null;

  const pct = t.match(/\b(\d{1,3})\s*(%|percent)/);
  if (pct && /(ate|had|only|finished|eat)/.test(t)) {
    const p = Number(pct[1]);
    if (p > 0 && p <= 500) return { factor: p / 100, summary: `Set the portion to ${p}% of the meal.` };
  }

  const ate = /\b(ate|had|only|finished|eaten)\b/.test(t);
  const table: Array<[RegExp, number, string]> = [
    [/\b(three[- ]quarters|3\/4)\b/, 0.75, "three-quarters"],
    [/\b(two[- ]thirds|2\/3)\b/, 2 / 3, "two-thirds"],
    [/\b(half|1\/2)\b/, 0.5, "half"],
    [/\b(a quarter|one quarter|1\/4)\b/, 0.25, "a quarter"],
    [/\b(a third|one third|1\/3)\b/, 1 / 3, "a third"],
  ];
  if (ate) {
    for (const [re, f, label] of table) {
      if (re.test(t)) return { factor: f, summary: `Set the portion to ${label} of the meal.` };
    }
  }

  if (/\b(another|second|one more|an extra)\s+(serving|helping|plate|portion|bowl)\b|\b(had|ate)\s+(it\s+)?twice\b|\bdouble(d)?\s+(it|the meal|the portion|portion)\b/.test(t)) {
    return { factor: 2, summary: "Doubled the portion (two servings)." };
  }
  return null;
}
