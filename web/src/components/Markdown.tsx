// Renders Markdown notes: GitHub-style Markdown (tables, task lists, strikethrough),
// math with KaTeX ($inline$ and $$block$$) and highlighted code blocks.
// Raw HTML in notes is never rendered (react-markdown escapes it), and unsafe link
// protocols such as javascript: are removed by react-markdown's default URL filter.
// This file is heavy, so it is loaded lazily (see NotesEditor).
import { useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";
import "highlight.js/styles/github.css";

/** An image, or a short note in its place if it can't be loaded (deleted, offline, Drive disconnected). */
function NoteImage({ src, alt, title }: { src?: string; alt?: string; title?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span className="md-image-missing">🖼️ {alt || "Image"} (couldn't be loaded)</span>;
  return <img src={src} alt={alt ?? ""} title={title} loading="lazy" onError={() => setFailed(true)} />;
}

const components: Components = {
  img: ({ src, alt, title }) => <NoteImage key={String(src)} src={typeof src === "string" ? src : undefined} alt={alt} title={title} />,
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
