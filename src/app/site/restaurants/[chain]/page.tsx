import Link from "next/link";
import { notFound } from "next/navigation";
import { PostList } from "@/components/site/blog";
import { Breadcrumbs, Container, CtaBand, JsonLd } from "@/components/site/ui";
import { getPostsBySlug } from "@/lib/site/content";
import { CHAINS, chainItems, getChain, RETRIEVED, type ChainItemRef } from "@/lib/site/restaurants";
import { breadcrumbLd, pageMeta } from "@/lib/site/seo";

export const dynamicParams = false;
export function generateStaticParams() {
  return CHAINS.map((c) => ({ chain: c.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ chain: string }> }) {
  const c = getChain((await params).chain);
  if (!c) return {};
  return pageMeta({
    title: `${c.name} Nutrition: Calories, Protein & Macros for ${c.items.length} Items`,
    absoluteTitle: true,
    description: `Calories, protein, carbs and fat for ${c.items.length} ${c.name} menu items, from ${c.name}'s published nutrition information. See the highest-protein and lightest picks.`,
    path: `/restaurants/${c.id}`,
    image: "/og/restaurants.png",
  });
}

const g = (v: number | null | undefined, unit = "g") => (v === null || v === undefined ? "–" : `${Math.round(v)}${unit}`);

export default async function ChainPage({ params }: { params: Promise<{ chain: string }> }) {
  const c = getChain((await params).chain);
  if (!c) notFound();
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/restaurants", label: "Restaurants" },
    { href: `/restaurants/${c.id}`, label: c.name },
  ];
  const refs = chainItems(c);
  const withProtein = refs.filter((r) => (r.item.protein_g ?? 0) > 0);
  const topProtein = [...withProtein].sort((a, b) => (b.item.protein_g ?? 0) / b.item.calories - (a.item.protein_g ?? 0) / a.item.calories).slice(0, 3);
  const lightest = [...refs].filter((r) => r.item.calories >= 100).sort((a, b) => a.item.calories - b.item.calories).slice(0, 3);
  // The next eight chains alphabetically, wrapping around, so every chain page is linked from eight others.
  const at = CHAINS.findIndex((o) => o.id === c.id);
  const others = Array.from({ length: Math.min(8, CHAINS.length - 1) }, (_, k) => CHAINS[(at + 1 + k) % CHAINS.length]);

  return (
    <>
      <JsonLd data={breadcrumbLd(crumbs)} />
      <section className="bg-[linear-gradient(180deg,#eef4fe,#ffffff)] py-12 sm:py-16">
        <Container>
          <Breadcrumbs items={crumbs} />
          <h1 className="font-display mt-6 text-4xl font-extrabold sm:text-[52px]">{c.name} calories and macros</h1>
          <p className="mt-4 max-w-3xl text-lg leading-relaxed text-[#4a5878]">
            Calories, protein, carbs and fat for {c.items.length} {c.name} items, from {c.name}&apos;s published nutrition information. In Point &amp; Eat, pick any of these and it&apos;s logged in a tap.
          </p>
        </Container>
      </section>

      <section className="py-10">
        <Container className="grid gap-5 md:grid-cols-2">
          <Picks title="Most protein per calorie" items={topProtein} />
          <Picks title="Lightest options" items={lightest} />
        </Container>
      </section>

      <section className="pb-16">
        <Container>
          <h2 className="font-display text-2xl font-bold">Full list</h2>
          <div className="mt-5 overflow-x-auto rounded-[24px] border border-[#e2e8f2]">
            <table className="w-full min-w-[640px] border-collapse text-left text-[15px]">
              <thead className="bg-[#eef4fe] text-[#0a1b4d]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Item</th>
                  <th className="px-4 py-3 font-semibold">Serving</th>
                  <th className="px-4 py-3 text-right font-semibold">Calories</th>
                  <th className="px-4 py-3 text-right font-semibold text-[#d9472a]">Protein</th>
                  <th className="px-4 py-3 text-right font-semibold text-[#b87900]">Carbs</th>
                  <th className="px-4 py-3 text-right font-semibold text-[#0c8a6d]">Fat</th>
                  <th className="hidden px-4 py-3 text-right font-semibold sm:table-cell">Sodium</th>
                </tr>
              </thead>
              <tbody>
                {refs.map(({ item: i, slug, href }) => (
                  <tr key={slug} className="border-t border-[#e2e8f2]">
                    <td className="px-4 py-3 font-medium">
                      <Link href={href} className="text-[#0a1b4d] underline decoration-[#d6e6fd] underline-offset-4 hover:text-[#0066f5]">
                        {i.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-[#4a5878]">{i.serving}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{i.calories}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{g(i.protein_g)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{g(i.carbs_g)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{g(i.fat_g)}</td>
                    <td className="hidden px-4 py-3 text-right tabular-nums sm:table-cell">{g(i.sodium_mg, " mg")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-5 text-sm leading-relaxed text-[#4a5878]">
            Source:{" "}
            <a href={c.source_url} className="text-[#0066f5] underline" target="_blank" rel="noopener noreferrer nofollow">
              {c.name} nutrition information
            </a>
            , last checked {RETRIEVED}. Menus and recipes change, portions vary by location, and customizations change the totals. Do not use these figures to check for allergens. {c.name} is a trademark of its owner; Point &amp; Eat is not affiliated with or endorsed by {c.name}.
          </p>
          <p className="mt-8 text-[15px] text-[#4a5878]">
            Comparing chains? See the <Link href="/restaurants/high-protein" className="font-semibold text-[#0066f5] hover:underline">highest-protein fast food orders</Link> and the <Link href="/restaurants/low-calorie" className="font-semibold text-[#0066f5] hover:underline">best low-calorie fast food meals</Link>, or find your daily target with the free <Link href="/calorie-calculator" className="font-semibold text-[#0066f5] hover:underline">calorie calculator</Link>.
          </p>
          <h2 className="font-display mt-14 text-2xl font-bold">Other restaurants</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {others.map((o) => (
              <Link key={o.id} href={`/restaurants/${o.id}`} className="rounded-full border border-[#e2e8f2] px-4 py-2 text-[15px] font-medium hover:border-[#0066f5]/40 hover:text-[#0066f5]">
                {o.name}
              </Link>
            ))}
            <Link href="/restaurants" className="rounded-full px-4 py-2 text-[15px] font-semibold text-[#0066f5]">
              All restaurants →
            </Link>
          </div>
        </Container>
      </section>
      <section className="pb-6 pt-4">
        <Container className="max-w-3xl">
          <h2 className="font-display text-2xl font-bold">Eating out guides</h2>
          <div className="mt-5">
            <PostList posts={getPostsBySlug(["healthy-fast-food-orders", "how-to-track-calories-eating-out", "calories-in-coffee-drinks", "hidden-calories"])} />
          </div>
        </Container>
      </section>
      <CtaBand title={`Log ${c.name} in a tap.`} body="Pick your order in Point & Eat, or snap any other meal for an estimate." />
    </>
  );
}

function Picks({ title, items }: { title: string; items: ChainItemRef[] }) {
  return (
    <div className="rounded-[24px] border border-[#e2e8f2] p-6">
      <h2 className="text-lg font-bold">{title}</h2>
      <ul className="mt-3 divide-y divide-[#e2e8f2]">
        {items.map(({ item: i, slug, href }) => (
          <li key={slug} className="flex items-baseline justify-between gap-4 py-2.5 text-[15px]">
            <Link href={href} className="font-medium hover:text-[#0066f5]">
              {i.name}
            </Link>
            <span className="shrink-0 text-[#4a5878] tabular-nums">
              {i.calories} cal · {g(i.protein_g)} protein
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
