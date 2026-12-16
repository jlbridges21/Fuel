import Link from "next/link";
import { notFound } from "next/navigation";
import { PostList } from "@/components/site/blog";
import { signupHref } from "@/components/site/result-cta";
import { Breadcrumbs, Container, CtaBand, Faq, JsonLd } from "@/components/site/ui";
import { PRICING, SITE_URL } from "@/lib/site/config";
import { getPostsBySlug } from "@/lib/site/content";
import { allItems, chainItems, getItem, proteinPer100, RETRIEVED, type RestaurantItem } from "@/lib/site/restaurants";
import { breadcrumbLd, faqLd, pageMeta } from "@/lib/site/seo";

export const dynamicParams = false;
export function generateStaticParams() {
  return allItems().map((r) => ({ chain: r.chain.id, item: r.slug }));
}

type Params = { params: Promise<{ chain: string; item: string }> };

const n = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v));

export async function generateMetadata({ params }: Params) {
  const { chain, item } = await params;
  const r = getItem(chain, item);
  if (!r) return {};
  const i = r.item;
  const macros = [i.protein_g !== null && `${n(i.protein_g)} g protein`, i.carbs_g !== null && `${n(i.carbs_g)} g carbs`, i.fat_g !== null && `${n(i.fat_g)} g fat`].filter(Boolean).join(", ");
  return pageMeta({
    title: `${r.chain.name} ${i.name} Calories & Macros (${i.calories} cal)`,
    description: `A ${r.chain.name} ${i.name} (${i.serving}) has ${i.calories} calories${macros ? `, ${macros}` : ""}, per ${r.chain.name}'s published nutrition. See lighter and higher-protein swaps.`,
    path: r.href,
    image: "/og/restaurants.png",
    absoluteTitle: true,
  });
}

/** FDA Daily Values for a 2,000-calorie diet. */
const DV = { fat_g: 78, sat_fat_g: 20, cholesterol_mg: 300, sodium_mg: 2300, carbs_g: 275, fiber_g: 28, protein_g: 50 } as const;

function proteinVerdict(i: RestaurantItem) {
  const p = proteinPer100(i);
  if (!i.protein_g) return null;
  if (p >= 8) return "high in protein for its calories";
  if (p >= 5) return "a moderate source of protein for its calories";
  return "fairly low in protein for its calories";
}

export default async function ItemPage({ params }: Params) {
  const { chain: chainId, item: slug } = await params;
  const r = getItem(chainId, slug);
  if (!r) notFound();
  const { chain: c, item: i } = r;
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/restaurants", label: "Restaurants" },
    { href: `/restaurants/${c.id}`, label: c.name },
    { href: r.href, label: i.name },
  ];

  const kcal = { p: (i.protein_g ?? 0) * 4, c: (i.carbs_g ?? 0) * 4, f: (i.fat_g ?? 0) * 9 };
  const kcalSum = kcal.p + kcal.c + kcal.f;
  const split = kcalSum > 0 ? { p: Math.round((kcal.p / kcalSum) * 100), c: Math.round((kcal.c / kcalSum) * 100), f: Math.round((kcal.f / kcalSum) * 100) } : null;
  const ofDay = Math.round((i.calories / 2000) * 100);
  const verdict = proteinVerdict(i);

  const siblings = chainItems(c).filter((o) => o.slug !== r.slug);
  const lighter = siblings.filter((o) => o.item.calories < i.calories && o.item.calories >= Math.min(150, i.calories * 0.4)).sort((a, b) => proteinPer100(b.item) - proteinPer100(a.item)).slice(0, 4);
  const moreProtein = siblings.filter((o) => proteinPer100(o.item) > proteinPer100(i) && (o.item.protein_g ?? 0) >= 10).sort((a, b) => proteinPer100(b.item) - proteinPer100(a.item)).slice(0, 4);
  const similar = siblings
    .filter((o) => !lighter.includes(o) && !moreProtein.includes(o))
    .sort((a, b) => Math.abs(a.item.calories - i.calories) - Math.abs(b.item.calories - i.calories))
    .slice(0, 6);

  const rows: Array<[string, number | null | undefined, string, keyof typeof DV | null]> = [
    ["Calories", i.calories, "", null],
    ["Protein", i.protein_g, " g", "protein_g"],
    ["Total carbohydrates", i.carbs_g, " g", "carbs_g"],
    ["Fiber", i.fiber_g, " g", "fiber_g"],
    ["Sugars", i.sugar_g, " g", null],
    ["Total fat", i.fat_g, " g", "fat_g"],
    ["Saturated fat", i.sat_fat_g, " g", "sat_fat_g"],
    ["Sodium", i.sodium_mg, " mg", "sodium_mg"],
    ["Cholesterol", i.cholesterol_mg, " mg", "cholesterol_mg"],
  ];

  const faq = [
    { q: `How many calories are in a ${c.name} ${i.name}?`, a: `A ${c.name} ${i.name} (${i.serving}) has ${i.calories} calories, according to ${c.name}'s published nutrition information. That's about ${ofDay}% of a 2,000-calorie day. Customizations, sauces and portions at your location can change the total.` },
    ...(i.protein_g !== null && verdict
      ? [{ q: `How much protein is in a ${c.name} ${i.name}?`, a: `It has about ${n(i.protein_g)} g of protein, or ${proteinPer100(i).toFixed(1)} g per 100 calories, which makes it ${verdict}.${moreProtein[0] ? ` At ${c.name}, the ${moreProtein[0].item.name} has more protein per calorie.` : ""}` }]
      : []),
    ...(lighter[0] ? [{ q: `What's a lighter option than the ${i.name} at ${c.name}?`, a: `The ${lighter[0].item.name} has ${lighter[0].item.calories} calories${lighter[0].item.protein_g ? ` and ${n(lighter[0].item.protein_g)} g of protein` : ""}, compared with ${i.calories} calories for the ${i.name}.` }] : []),
    { q: `How do I log a ${c.name} ${i.name}?`, a: `In Point & Eat, pick ${c.name}, then the ${i.name}, and it's logged from ${c.name}'s published numbers in a tap. If you changed the order, adjust the item or snap a photo of your meal for an estimate.` },
  ];

  const menuItemLd = {
    "@context": "https://schema.org",
    "@type": "MenuItem",
    name: `${c.name} ${i.name}`,
    url: `${SITE_URL}${r.href}`,
    nutrition: {
      "@type": "NutritionInformation",
      servingSize: i.serving,
      calories: `${i.calories} calories`,
      ...(i.protein_g !== null ? { proteinContent: `${i.protein_g} g` } : {}),
      ...(i.carbs_g !== null ? { carbohydrateContent: `${i.carbs_g} g` } : {}),
      ...(i.fat_g !== null ? { fatContent: `${i.fat_g} g` } : {}),
      ...(i.sat_fat_g != null ? { saturatedFatContent: `${i.sat_fat_g} g` } : {}),
      ...(i.fiber_g != null ? { fiberContent: `${i.fiber_g} g` } : {}),
      ...(i.sugar_g != null ? { sugarContent: `${i.sugar_g} g` } : {}),
      ...(i.sodium_mg != null ? { sodiumContent: `${i.sodium_mg} mg` } : {}),
      ...(i.cholesterol_mg != null ? { cholesterolContent: `${i.cholesterol_mg} mg` } : {}),
    },
  };

  return (
    <>
      <JsonLd data={[breadcrumbLd(crumbs), menuItemLd, faqLd(faq)]} />
      <section className="bg-[linear-gradient(180deg,#eef4fe,#ffffff)] py-12 sm:py-16">
        <Container className="max-w-4xl">
          <Breadcrumbs items={crumbs} />
          <h1 className="font-display mt-6 text-4xl font-extrabold leading-[1.08] sm:text-[48px]">
            {c.name} {i.name} calories and nutrition
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-[#4a5878]">
            A {c.name} {i.name} ({i.serving}) has <strong className="text-[#0a1b4d]">{i.calories} calories</strong>
            {i.protein_g !== null && <>, {n(i.protein_g)} g protein</>}
            {i.carbs_g !== null && <>, {n(i.carbs_g)} g carbs</>}
            {i.fat_g !== null && <> and {n(i.fat_g)} g fat</>}, according to {c.name}&apos;s published nutrition information. That&apos;s about {ofDay}% of a 2,000-calorie day{verdict ? <>, and it&apos;s {verdict}</> : null}.
          </p>
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Calories", `${i.calories}`, "text-[#0a1b4d]"],
              ["Protein", i.protein_g !== null ? `${n(i.protein_g)} g` : "–", "text-[#d9472a]"],
              ["Carbs", i.carbs_g !== null ? `${n(i.carbs_g)} g` : "–", "text-[#b87900]"],
              ["Fat", i.fat_g !== null ? `${n(i.fat_g)} g` : "–", "text-[#0c8a6d]"],
            ].map(([k, v, color]) => (
              <div key={k} className="rounded-[20px] border border-[#e2e8f2] bg-white p-4">
                <p className="text-[13px] font-semibold uppercase tracking-[0.1em] text-[#4a5878]">{k}</p>
                <p className={`font-display mt-1 text-3xl font-extrabold ${color}`}>{v}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <section className="py-10">
        <Container className="grid max-w-4xl gap-8 md:grid-cols-[1.2fr_1fr]">
          <div>
            <h2 className="font-display text-2xl font-bold">Nutrition facts</h2>
            <p className="mt-1 text-[15px] text-[#4a5878]">Per {i.serving}. % Daily Value based on a 2,000-calorie diet.</p>
            <div className="mt-4 overflow-hidden rounded-[20px] border border-[#e2e8f2]">
              <table className="w-full border-collapse text-left text-[15px]">
                <tbody>
                  {rows
                    .filter(([, v]) => v !== null && v !== undefined)
                    .map(([label, v, unit, dv]) => (
                      <tr key={label} className="border-t border-[#e2e8f2] first:border-t-0">
                        <td className="px-4 py-2.5 font-medium">{label}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {Math.round(v as number)}
                          {unit}
                        </td>
                        <td className="w-20 px-4 py-2.5 text-right tabular-nums text-[#4a5878]">{dv ? `${Math.round(((v as number) / DV[dv]) * 100)}%` : ""}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold">Where the calories come from</h2>
            {split ? (
              <>
                <div className="mt-4 flex h-4 overflow-hidden rounded-full" aria-hidden>
                  <span className="bg-[#d9472a]" style={{ width: `${split.p}%` }} />
                  <span className="bg-[#f0b429]" style={{ width: `${split.c}%` }} />
                  <span className="bg-[#0c8a6d]" style={{ width: `${split.f}%` }} />
                </div>
                <ul className="mt-4 space-y-1.5 text-[15px] text-[#4a5878]">
                  <li>Protein: about {split.p}% of calories</li>
                  <li>Carbs: about {split.c}% of calories</li>
                  <li>Fat: about {split.f}% of calories</li>
                </ul>
                <p className="mt-4 text-[14px] leading-relaxed text-[#4a5878]">
                  Using 4 calories per gram of protein and carbs and 9 per gram of fat. New to this? See <Link href="/blog/what-are-macros" className="font-semibold text-[#0066f5] hover:underline">what macros are</Link>.
                </p>
              </>
            ) : (
              <p className="mt-4 text-[15px] text-[#4a5878]">{c.name} doesn&apos;t publish a full macro breakdown for this item.</p>
            )}
            <div className="mt-6 rounded-[20px] bg-[#eef4fe] p-5">
              <p className="font-semibold">Does it fit your day?</p>
              <p className="mt-1 text-[14px] leading-relaxed text-[#4a5878]">
                Find your own daily target with the free <Link href="/calorie-calculator" className="font-semibold text-[#0066f5] hover:underline">calorie calculator</Link>, then log it in a tap.
              </p>
            </div>
          </div>
        </Container>
      </section>

      <section className="pb-6">
        <Container className="grid max-w-4xl gap-5 md:grid-cols-2">
          {lighter.length > 0 && <ItemList title={`Lighter options at ${c.name}`} items={lighter} />}
          {moreProtein.length > 0 && <ItemList title={`More protein per calorie at ${c.name}`} items={moreProtein} />}
        </Container>
      </section>

      <section className="py-10">
        <Container className="max-w-4xl">
          <div className="brand-gradient rounded-[28px] p-6 text-white sm:p-8">
            <p className="font-display text-2xl font-bold">Log your {c.name} order in a tap.</p>
            <p className="mt-2 max-w-2xl text-white/85">Point &amp; Eat has {c.name}&apos;s menu built in. Eating somewhere else? Snap your plate for an estimate. {PRICING.freeScans} free scans, no card needed.</p>
            <a href={signupHref(`restaurant-item-${c.id}`)} className="mt-5 inline-flex h-11 items-center rounded-full bg-white px-6 text-[15px] font-semibold text-[#0b2c96] hover:bg-[#eef4fe]">
              Start free →
            </a>
          </div>
        </Container>
      </section>

      {similar.length > 0 && (
        <section className="pb-10">
          <Container className="max-w-4xl">
            <h2 className="font-display text-2xl font-bold">More {c.name} nutrition</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              {similar.map((o) => (
                <Link key={o.slug} href={o.href} className="rounded-full border border-[#e2e8f2] px-4 py-2 text-[15px] font-medium hover:border-[#0066f5]/40 hover:text-[#0066f5]">
                  {o.item.name} · {o.item.calories} cal
                </Link>
              ))}
              <Link href={`/restaurants/${c.id}`} className="rounded-full px-4 py-2 text-[15px] font-semibold text-[#0066f5]">
                Full {c.name} menu →
              </Link>
            </div>
            <p className="mt-4 text-[15px] text-[#4a5878]">
              Comparing chains? See the <Link href="/restaurants/high-protein" className="font-semibold text-[#0066f5] hover:underline">highest-protein fast food orders</Link> and <Link href="/restaurants/low-calorie" className="font-semibold text-[#0066f5] hover:underline">low-calorie fast food meals</Link>.
            </p>
          </Container>
        </section>
      )}

      <Faq items={faq} />

      <section className="pb-6 pt-4">
        <Container className="max-w-3xl">
          <h2 className="font-display text-2xl font-bold">Eating out guides</h2>
          <div className="mt-5">
            <PostList posts={getPostsBySlug(["how-to-track-calories-eating-out", "healthy-fast-food-orders", "hidden-calories"])} />
          </div>
          <p className="mt-8 text-sm leading-relaxed text-[#4a5878]">
            Source:{" "}
            <a href={c.source_url} className="text-[#0066f5] underline" target="_blank" rel="noopener noreferrer nofollow">
              {c.name} nutrition information
            </a>
            , last checked {RETRIEVED}. Menus and recipes change, portions vary by location, and customizations change the totals. Do not use these figures to check for allergens. {c.name} is a trademark of its owner; Point &amp; Eat is not affiliated with or endorsed by {c.name}.
          </p>
        </Container>
      </section>
      <CtaBand title="Every meal, logged in seconds." body="Pick a restaurant item, scan a label, or point your camera at your plate." />
    </>
  );
}

function ItemList({ title, items }: { title: string; items: ReturnType<typeof chainItems> }) {
  return (
    <div className="rounded-[24px] border border-[#e2e8f2] p-6">
      <h2 className="text-lg font-bold">{title}</h2>
      <ul className="mt-3 divide-y divide-[#e2e8f2]">
        {items.map((o) => (
          <li key={o.slug}>
            <Link href={o.href} className="flex items-baseline justify-between gap-4 py-2.5 text-[15px] hover:text-[#0066f5]">
              <span className="font-medium">{o.item.name}</span>
              <span className="shrink-0 tabular-nums text-[#4a5878]">
                {o.item.calories} cal{o.item.protein_g !== null ? ` · ${Math.round(o.item.protein_g)} g protein` : ""}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
