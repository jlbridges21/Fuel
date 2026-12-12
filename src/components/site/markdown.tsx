import Link from "next/link";
import { isValidElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { headingId } from "@/lib/site/content";

/** Long-form content (blog posts, legal pages) in the site's prose style. */
export function Markdown({ children, highlightPlaceholders }: { children: string; highlightPlaceholders?: boolean }) {
  // Unfilled [PLACEHOLDERS] become inline code, which the prose style shows as a yellow highlight.
  const text = highlightPlaceholders ? children.replace(/\[([A-Z0-9$][^\]\n[]{0,80})\](?!\()/g, "`[$1]`") : children;
  return (
    <div className="prose-site">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h2: ({ children }) => <h2 id={headingId(textOf(children))} className="scroll-mt-24">{children}</h2>,
          a: ({ href = "", children }) =>
            href.startsWith("/") ? (
              <Link href={href}>{children}</Link>
            ) : (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ),
          table: ({ children }) => (
            <div className="prose-table">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function textOf(c: ReactNode): string {
  if (typeof c === "string" || typeof c === "number") return String(c);
  if (Array.isArray(c)) return c.map(textOf).join("");
  if (isValidElement(c)) return textOf((c.props as { children?: ReactNode }).children);
  return "";
}
