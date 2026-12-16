import Link from "next/link";
import { PostList } from "@/components/site/blog";
import { RankingTable } from "@/components/site/ranking-table";
import { Breadcrumbs, Container, CtaBand, Faq, JsonLd } from "@/components/site/ui";
import { getPostsBySlug } from "@/lib/site/content";
import { CHAINS, highProteinItems, RETRIEVED } from "@/lib/site/restaurants";
import { breadcrumbLd, faqLd, pageMeta } from "@/lib/site/seo";

const ROWS = highProteinItems(60);

export const metadata = pageMeta({
  title: `High-Protein Fast Food: ${ROWS.length} Best Orders Ranked by Protein per Calorie`,
  description: `The highest-protein fast food and restaurant meals at ${CHAINS.length} US chains, ranked by protein per calorie, from each chain's published nutrition information.`,
  path: "/restaurants/high-protein",
  image: "/og/restaurants.png",
  absoluteTitle: true,
});

export default function HighProteinPage() {
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/restaurants", label: "Restaurants" },
    { href: "/restaurants/high-protein", label: "High-protein fast food" },
  ];
  const top = ROWS[0];
  const faq = [
    { q: "What fast food has the most protein per calorie?", a: top ? `In our list, the ${top.chain.name} ${top.item.name} ranks first, with ${Math.round(top.item.protein_g ?? 0)} g of protein in ${top.item.calories} calories. Grilled chicken items tend to rank highest because they carry a lot of protein with little added fat.` : "Grilled chicken items tend to rank highest." },
    { q: "How is this list ranked?", a: "By grams of protein per 100 calories, using each chain's published nutrition information. We only include meals with at least 25 g of protein and leave out drinks, sauces and sides." },
    { q: "How much protein do I need a day?", a: "It depends on your weight and goal. The RDA is 0.8 g per kilogram of body weight, and active people often aim higher. Our free protein calculator gives you a daily range." },
  ];
  return (
    <>
      <JsonLd data={[breadcrumbLd(crumbs), faqLd(faq)]} />
      <section className="bg-[linear-gradient(180deg,#eef4fe,#ffffff)] py-12 sm:py-16">
        <Container>
          <Breadcrumbs items={crumbs} />
          <h1 className="font-display mt-6 text-4xl font-extrabold sm:text-[52px]">High-protein fast food, ranked.</h1>
          <p className="mt-4 max-w-3xl text-lg leading-relaxed text-[#4a5878]">
            The {ROWS.length} fast food and restaurant meals with the most protein per calorie across {CHAINS.length} US chains. Every meal has at least 25 g of protein. Tap any item for its full nutrition and lighter swaps at the same restaurant.
          </p>
        </Container>
      </section>
      <section className="pb-16">
        <Container>
          <RankingTable rows={ROWS} />
          <p className="mt-5 text-sm leading-relaxed text-[#4a5878]">
            From each chain&apos;s published nutrition information, last checked {RETRIEVED}. Menus change and customizations change the totals. Want lighter picks? See <Link href="/restaurants/low-calorie" className="text-[#0066f5] underline">low-calorie fast food</Link>. Need a daily target? Try the <Link href="/tools/protein-calculator" className="text-[#0066f5] underline">protein calculator</Link> or the <Link href="/calorie-calculator" className="text-[#0066f5] underline">calorie calculator</Link>.
          </p>
        </Container>
      </section>
      <Faq items={faq} />
      <section className="pb-6 pt-4">
        <Container className="max-w-3xl">
          <h2 className="font-display text-2xl font-bold">Protein guides</h2>
          <div className="mt-5">
            <PostList posts={getPostsBySlug(["how-to-hit-your-protein-goal", "how-much-protein-do-you-need", "healthy-fast-food-orders", "cheap-high-protein-foods"])} />
          </div>
        </Container>
      </section>
      <CtaBand title="Log your order in a tap." body="Point & Eat has these menus built in, and estimates anything else from a photo." />
    </>
  );
}
