import Link from "next/link";
import { PhonePanel } from "@/components/site/phone";
import { Container, CtaBand, PageHero } from "@/components/site/ui";
import { RECORDING, SCREEN } from "@/lib/site/app-media";
import { CHAINS, RETRIEVED } from "@/lib/site/restaurants";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: `Fast Food Nutrition: Calories & Macros at ${CHAINS.length} Restaurant Chains`,
  absoluteTitle: true,
  description: `Calories, protein, carbs and fat for popular menu items at ${CHAINS.length} US restaurant chains, from each chain's published nutrition information.`,
  path: "/restaurants",
  image: "/og/restaurants.png",
});

export default function RestaurantsIndex() {
  return (
    <>
      <PageHero eyebrow="Restaurant nutrition" title="Calories and macros at popular chains." lead={`Popular items from ${CHAINS.length} US restaurant chains, from the nutrition information each chain publishes. Log any of them in Point & Eat in a tap.`} />
      <section className="py-12 sm:py-20">
        <Container>
          <div className="mb-10 grid gap-4 sm:grid-cols-2">
            <Link href="/restaurants/high-protein" className="brand-gradient rounded-[24px] p-6 text-white">
              <p className="text-xl font-bold">High-protein fast food, ranked →</p>
              <p className="mt-1 text-[15px] text-white/80">The most protein per calorie across every chain.</p>
            </Link>
            <Link href="/restaurants/low-calorie" className="rounded-[24px] bg-[#eef4fe] p-6 hover:bg-[#d6e6fd]">
              <p className="text-xl font-bold">Low-calorie fast food that fills you up →</p>
              <p className="mt-1 text-[15px] text-[#4a5878]">Meals under 500 calories with at least 15 g protein.</p>
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CHAINS.map((c) => {
              const cals = c.items.map((i) => i.calories);
              return (
                <Link key={c.id} href={`/restaurants/${c.id}`} className="group rounded-[24px] border border-[#e2e8f2] p-6 transition hover:-translate-y-0.5 hover:border-[#0066f5]/40 hover:shadow-[0_20px_40px_-30px_rgb(10_27_77/0.5)]">
                  <h2 className="text-xl font-bold group-hover:text-[#0066f5]">{c.name}</h2>
                  <p className="mt-1 text-[15px] text-[#4a5878]">
                    {c.items.length} items · {Math.min(...cals)}–{Math.max(...cals)} calories
                  </p>
                  <span className="mt-4 inline-block text-[15px] font-semibold text-[#0066f5]">See calories →</span>
                </Link>
              );
            })}
          </div>
          <div className="mt-16 grid items-center gap-10 lg:grid-cols-2">
            <PhonePanel phones={[RECORDING.restaurant, SCREEN.restaurantItems]} />
            <div>
              <h2 className="font-display text-3xl font-bold sm:text-4xl">Log your order in a tap.</h2>
              <p className="mt-4 text-lg leading-relaxed text-[#4a5878]">In Point &amp; Eat, pick the chain, pick the item and choose how many. It&apos;s logged from the chain&apos;s own published numbers. Eating somewhere else? Snap your plate instead.</p>
              <Link href="/features/restaurants" className="mt-5 inline-block text-[15px] font-semibold text-[#0066f5] hover:underline">How restaurant logging works →</Link>
            </div>
          </div>
          <p className="mx-auto mt-12 max-w-3xl text-center text-sm leading-relaxed text-[#4a5878]">
            Numbers come from each chain&apos;s published nutrition information, last checked {RETRIEVED}. Menus and recipes change, portions vary by location, and customizations change the totals. Check the restaurant&apos;s own information when accuracy matters. Do not use these figures to check for allergens.
          </p>
        </Container>
      </section>
      <CtaBand title="Eating somewhere else?" body="Snap your plate and Point & Eat estimates it, anywhere you eat." />
    </>
  );
}
