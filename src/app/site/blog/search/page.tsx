import { BlogSearch } from "@/components/site/blog-search";
import { CategoryChips } from "@/components/site/blog";
import { Container, PageHero } from "@/components/site/ui";
import { CATEGORIES, getPosts } from "@/lib/site/content";
import { pageMeta } from "@/lib/site/seo";

// Result pages change with the query, so they stay out of search engines.
export const metadata = pageMeta({
  title: "Search the nutrition blog",
  description: "Search every Point & Eat guide on protein, carbs, fat, running, stretching, recovery and weight loss, and jump straight to the passage that answers your question.",
  path: "/blog/search",
  noindex: true,
});

export default function BlogSearchPage() {
  const posts = getPosts();
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.name, posts.filter((p) => p.category === c.name).length]));
  return (
    <>
      <PageHero eyebrow="Search the blog" title="What do you want to know?" lead={`Search ${posts.length} guides and jump to the exact passage that answers it.`} />
      <section className="pb-16 pt-2">
        <Container>
          <BlogSearch full />
          <div className="mx-auto mt-14 max-w-5xl">
            <p className="mb-4 text-center text-[13px] font-semibold uppercase tracking-[0.12em] text-[#4a5878]">Or browse by topic</p>
            <CategoryChips counts={counts} />
          </div>
        </Container>
      </section>
    </>
  );
}
