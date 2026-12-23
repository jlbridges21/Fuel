import Link from "next/link";
import { isValidElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { NATIVE } from "@/lib/native/flag";
import { SITE_URL } from "@/lib/site/config";
import { headingId } from "@/lib/site/content";

/** Long-form content (blog posts, legal pages) in the site's prose style. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-site">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h2: ({ children }) => <h2 id={headingId(textOf(children))} className="scroll-mt-24">{children}</h2>,
          a: ({ href = "", children }) =>
            href.startsWith("/") && !(NATIVE && href !== "/privacy") ? (
              <Link href={href}>{children}</Link>
            ) : (
              <a href={href.startsWith("/") ? `${SITE_URL}${href}` : href} target="_blank" rel="noopener noreferrer">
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
        {children}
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
