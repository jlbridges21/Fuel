import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Long-form content (blog posts, legal pages) in the site's prose style. */
export function Markdown({ children, highlightPlaceholders }: { children: string; highlightPlaceholders?: boolean }) {
  // Unfilled [PLACEHOLDERS] become inline code, which the prose style shows as a yellow highlight.
  const text = highlightPlaceholders ? children.replace(/\[([A-Z0-9$][^\]\n[]{0,80})\](?!\()/g, "`[$1]`") : children;
  return (
    <div className="prose-site">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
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
