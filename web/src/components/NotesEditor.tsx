// Markdown notes field with Write / Preview tabs. The renderer is loaded only when a preview is shown.
import { lazy, Suspense, useState } from "react";
import { Textarea } from "./ui";

const Markdown = lazy(() => import("./Markdown"));

export function MarkdownView({ text }: { text: string }) {
  return (
    <Suspense fallback={<p className="text-sm whitespace-pre-wrap text-slate-700">{text}</p>}>
      <Markdown text={text} />
    </Suspense>
  );
}

const HELP = [
  ["**bold**  *italic*", "Emphasis"],
  ["# Heading", "Heading"],
  ["- item  /  1. item  /  - [ ] todo", "Lists"],
  ["[text](https://…)", "Link"],
  ["`code`", "Inline code"],
  ["```python\\n…\\n```", "Code block (with language)"],
  ["$E = mc^2$", "Inline math"],
  ["$$\\n\\int_0^1 x\\,dx\\n$$", "Block math"],
  ["| a | b |\\n|---|---|", "Table"],
];

export default function NotesEditor({
  value,
  onChange,
  id,
  startInPreview = false,
  placeholder = "Details, page numbers, links… Markdown, math ($x^2$) and ``` code blocks work.",
}: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
  startInPreview?: boolean;
  placeholder?: string;
}) {
  const [mode, setMode] = useState<"write" | "preview">(startInPreview && value.trim() ? "preview" : "write");
  const [help, setHelp] = useState(false);

  const tab = (m: "write" | "preview", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => setMode(m)}
      className={`rounded-md px-3 py-1 text-xs font-medium ${mode === m ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
    >
      {label}
    </button>
  );

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div role="tablist" aria-label="Notes view" className="inline-flex rounded-lg bg-slate-100 p-0.5">
          {tab("write", "Write")}
          {tab("preview", "Preview")}
        </div>
        <button type="button" onClick={() => setHelp((h) => !h)} className="text-xs text-slate-500 hover:text-slate-700" aria-expanded={help}>
          Markdown help
        </button>
      </div>

      {help && (
        <table className="mb-2 w-full rounded-lg bg-slate-50 text-xs text-slate-600">
          <tbody>
            {HELP.map(([syntax, what]) => (
              <tr key={what} className="border-b border-slate-100 last:border-0">
                <td className="px-2 py-1 font-mono whitespace-pre text-slate-800">{syntax.replace(/\\n/g, "\n")}</td>
                <td className="px-2 py-1">{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {mode === "write" ? (
        <Textarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={Math.min(16, Math.max(5, value.split("\n").length + 1))}
          placeholder={placeholder}
          spellCheck
          className="font-mono leading-relaxed"
        />
      ) : (
        <div
          className="min-h-24 cursor-text rounded-lg border border-slate-200 bg-white px-3 py-2"
          onDoubleClick={() => setMode("write")}
          title="Double-click to edit"
        >
          {value.trim() ? <MarkdownView text={value} /> : <p className="text-sm text-slate-400">Nothing to preview.</p>}
        </div>
      )}
    </div>
  );
}
