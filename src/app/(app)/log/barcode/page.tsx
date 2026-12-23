"use client";
import { Keyboard, PenLine, ScanText, Search } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { BarcodeScanner } from "@/components/log/barcode-scanner";
import { FoodQuantityLogger, type ReferenceFood } from "@/components/log/food-quantity";
import { HistoricalBanner } from "@/components/log/log-context";
import { PageHeader } from "@/components/ui/primitives";

function BarcodeScreen() {
  const code = useSearchParams().get("code") ?? undefined;
  const [product, setProduct] = useState<ReferenceFood | null>(null);
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={product ? "Add food" : "Scan barcode"} back />
      <HistoricalBanner />
      <div className="space-y-4 px-4">
        {product ? (
          <FoodQuantityLogger food={product} method="barcode" />
        ) : (
          <BarcodeScanner
            initialCode={code && /^\d{6,14}$/.test(code) ? code : undefined}
            onFound={setProduct}
            notFoundExtra={
              <>
                <p className="text-sm text-fg-muted">Try one of these instead:</p>
                <div className="grid grid-cols-2 gap-2">
                  <Link href="/log/label" className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-3 text-sm font-medium">
                    <ScanText className="h-4 w-4" /> Scan label
                  </Link>
                  <Link href="/log/describe" className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-3 text-sm font-medium">
                    <PenLine className="h-4 w-4" /> Describe
                  </Link>
                  <Link href="/log/search" className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-3 text-sm font-medium">
                    <Search className="h-4 w-4" /> Search
                  </Link>
                  <Link href="/log/manual" className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-3 text-sm font-medium">
                    <Keyboard className="h-4 w-4" /> Manual
                  </Link>
                </div>
              </>
            }
          />
        )}
      </div>
    </div>
  );
}

export default function BarcodePage() {
  return (
    <Suspense>
      <BarcodeScreen />
    </Suspense>
  );
}
