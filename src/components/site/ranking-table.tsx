import Link from "next/link";
import { proteinPer100, type ChainItemRef } from "@/lib/site/restaurants";

/** A ranked table of restaurant items, each linking to its own nutrition page. */
export function RankingTable({ rows }: { rows: ChainItemRef[] }) {
  return (
    <div className="overflow-x-auto rounded-[24px] border border-[#e2e8f2]">
      <table className="w-full min-w-[680px] border-collapse text-left text-[15px]">
        <thead className="bg-[#eef4fe] text-[#0a1b4d]">
          <tr>
            <th className="px-4 py-3 font-semibold">#</th>
            <th className="px-4 py-3 font-semibold">Item</th>
            <th className="px-4 py-3 font-semibold">Restaurant</th>
            <th className="px-4 py-3 text-right font-semibold">Calories</th>
            <th className="px-4 py-3 text-right font-semibold text-[#d9472a]">Protein</th>
            <th className="px-4 py-3 text-right font-semibold">Protein / 100 cal</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, idx) => (
            <tr key={r.href} className="border-t border-[#e2e8f2]">
              <td className="px-4 py-3 tabular-nums text-[#4a5878]">{idx + 1}</td>
              <td className="px-4 py-3 font-medium">
                <Link href={r.href} className="underline decoration-[#d6e6fd] underline-offset-4 hover:text-[#0066f5]">
                  {r.item.name}
                </Link>
              </td>
              <td className="px-4 py-3">
                <Link href={`/restaurants/${r.chain.id}`} className="hover:text-[#0066f5]">
                  {r.chain.name}
                </Link>
              </td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums">{r.item.calories}</td>
              <td className="px-4 py-3 text-right tabular-nums">{Math.round(r.item.protein_g ?? 0)} g</td>
              <td className="px-4 py-3 text-right tabular-nums">{proteinPer100(r.item).toFixed(1)} g</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
