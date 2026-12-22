import type { Ingredient } from "./types";

export const OFF_URL = "https://world.openfoodfacts.org";
export const ODBL_URL = "https://opendatacommons.org/licenses/odbl/1-0/";

export const offProductUrl = (code: string) => `${OFF_URL}/product/${code}`;

/**
 * Barcode of the Open Food Facts product an ingredient's data came from, or null.
 * Items edited by hand or by AI change `source` but keep the barcode, and still
 * need credit. USDA ids are also numeric but at most 7 digits, so edited items
 * must have a full-length barcode to count. Restaurant items use "restaurant:…" ids.
 */
export function offBarcode(i: Pick<Ingredient, "source" | "external_id">): string | null {
  const id = i.external_id ?? "";
  if (i.source === "usda") return null;
  return (i.source === "product_db" ? /^\d{6,14}$/ : /^\d{8,14}$/).test(id) ? id : null;
}

/** Distinct Open Food Facts barcodes used by a list of ingredients. */
export function offBarcodes(ings: Array<Pick<Ingredient, "source" | "external_id">>): string[] {
  return [...new Set(ings.map(offBarcode).filter((c): c is string => c !== null))];
}
