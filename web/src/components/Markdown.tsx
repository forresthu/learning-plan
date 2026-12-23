// Renders Markdown notes: GitHub-style Markdown (tables, task lists, strikethrough),
// math with KaTeX ($inline$ and $$block$$) and highlighted code blocks.
// Raw HTML in notes is never rendered (react-markdown escapes it), and unsafe link
// protocols such as javascript: are removed by react-markdown's default URL filter.
// This file is heavy, so it is loaded lazily (see NotesEditor).
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";
import "highlight.js/styles/github.css";

const components: Components = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
  // Wide tables scroll sideways instead of stretching the page on phones.
  table: ({ node: _node, ...props }) => (
    <div className="md-table">
      <table {...props} />
    </div>
  ),
};

export default function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }], [rehypeHighlight, { detect: true }]]}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
