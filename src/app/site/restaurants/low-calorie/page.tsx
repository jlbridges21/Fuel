import Link from "next/link";
import { PostList } from "@/components/site/blog";
import { RankingTable } from "@/components/site/ranking-table";
import { Breadcrumbs, Container, CtaBand, Faq, JsonLd } from "@/components/site/ui";
import { getPostsBySlug } from "@/lib/site/content";
import { CHAINS, lowCalorieItems, RETRIEVED } from "@/lib/site/restaurants";
import { breadcrumbLd, faqLd, pageMeta } from "@/lib/site/seo";

const ROWS = lowCalorieItems(60);

export const metadata = pageMeta({
  title: `Low-Calorie Fast Food: ${ROWS.length} Filling Meals Under 500 Calories`,
  description: `Low-calorie fast food that still fills you up: ${ROWS.length} meals under 500 calories with 15 g+ protein at ${CHAINS.length} US chains, from published nutrition.`,
  path: "/restaurants/low-calorie",
  image: "/og/restaurants.png",
  absoluteTitle: true,
});

export default function LowCaloriePage() {
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/restaurants", label: "Restaurants" },
    { href: "/restaurants/low-calorie", label: "Low-calorie fast food" },
  ];
  const top = ROWS[0];
  const faq = [
    { q: "What is the healthiest low-calorie fast food?", a: top ? `For staying full on fewer calories, protein helps. In our list the ${top.chain.name} ${top.item.name} ranks first, with ${Math.round(top.item.protein_g ?? 0)} g of protein in ${top.item.calories} calories. Grilled options, bowls and salads with lean protein tend to rank well; watch dressings and sauces.` : "Grilled options with lean protein tend to rank well." },
    { q: "How is this list ranked?", a: "We include meals of 500 calories or less with at least 15 g of protein, ranked by grams of protein per 100 calories, using each chain's published nutrition information. Drinks, sauces and sides are left out." },
    { q: "How many calories should a fast food meal be?", a: "It depends on your daily target. Many people losing weight aim for meals of roughly 400 to 600 calories, but your number depends on your size, activity and goal. The free calorie calculator gives you a daily target to split across meals." },
  ];
  return (
    <>
      <JsonLd data={[breadcrumbLd(crumbs), faqLd(faq)]} />
      <section className="bg-[linear-gradient(180deg,#eef4fe,#ffffff)] py-12 sm:py-16">
        <Container>
          <Breadcrumbs items={crumbs} />
          <h1 className="font-display mt-6 text-4xl font-extrabold sm:text-[52px]">Low-calorie fast food that fills you up.</h1>
          <p className="mt-4 max-w-3xl text-lg leading-relaxed text-[#4a5878]">
            {ROWS.length} fast food and restaurant meals of 500 calories or less across {CHAINS.length} US chains, ranked by protein per calorie so they keep you full. Every meal has at least 15 g of protein. Tap any item for its full nutrition and lighter swaps at the same restaurant.
          </p>
        </Container>
      </section>
      <section className="pb-16">
        <Container>
          <RankingTable rows={ROWS} />
          <p className="mt-5 text-sm leading-relaxed text-[#4a5878]">
            From each chain&apos;s published nutrition information, last checked {RETRIEVED}. Menus change and customizations change the totals. Want the most protein? See <Link href="/restaurants/high-protein" className="text-[#0066f5] underline">high-protein fast food</Link>. Need a daily target? Try the <Link href="/tools/protein-calculator" className="text-[#0066f5] underline">protein calculator</Link> or the <Link href="/calorie-calculator" className="text-[#0066f5] underline">calorie calculator</Link>.
          </p>
        </Container>
      </section>
      <Faq items={faq} />
      <section className="pb-6 pt-4">
        <Container className="max-w-3xl">
          <h2 className="font-display text-2xl font-bold">Eating out and weight loss guides</h2>
          <div className="mt-5">
            <PostList posts={getPostsBySlug(["healthy-fast-food-orders", "how-to-track-calories-eating-out", "hidden-calories", "how-to-lose-weight-without-being-hungry"])} />
          </div>
        </Container>
      </section>
      <CtaBand title="Log your order in a tap." body="Point & Eat has these menus built in, and estimates anything else from a photo." />
    </>
  );
}
