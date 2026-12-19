import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Renders AI replies. react-markdown escapes raw HTML, so model output can't inject markup. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer nofollow" />,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
