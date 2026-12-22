import { cn } from "@/components/ui/primitives";
import { ODBL_URL, OFF_URL, offBarcodes, offProductUrl } from "@/lib/nutrition/off";
import type { Ingredient } from "@/lib/nutrition/types";

const link = "underline decoration-dotted underline-offset-2";

/**
 * Small credit required by Open Food Facts' terms (https://world.openfoodfacts.org/terms-of-use):
 * name the source and license, and link to the product pages when specific products are shown.
 */
export function OffCredit({ codes = [], className }: { codes?: string[]; className?: string }) {
  return (
    <p className={cn("text-center text-[10px] leading-4 text-fg-subtle", className)} data-testid="off-credit">
      Product data ©{" "}
      <a href={codes.length === 1 ? offProductUrl(codes[0]) : OFF_URL} target="_blank" rel="noopener noreferrer" className={link}>
        Open Food Facts
      </a>{" "}
      contributors
      {codes.length > 1 && (
        <>
          {" "}
          [
          {codes.map((c, i) => (
            <span key={c}>
              {i > 0 && ", "}
              <a href={offProductUrl(c)} target="_blank" rel="noopener noreferrer" className={link} aria-label={`Open Food Facts product ${c}`}>
                {i + 1}
              </a>
            </span>
          ))}
          ]
        </>
      )}{" "}
      ·{" "}
      <a href={ODBL_URL} target="_blank" rel="noopener noreferrer" className={link}>
        ODbL
      </a>
    </p>
  );
}

/** Shows the credit only when at least one ingredient uses Open Food Facts data. */
export function OffCreditFor({ ingredients, className }: { ingredients: Array<Pick<Ingredient, "source" | "external_id">>; className?: string }) {
  const codes = offBarcodes(ingredients);
  return codes.length ? <OffCredit codes={codes} className={className} /> : null;
}
