// Markdown notes field with Write / Preview tabs. The renderer is loaded only when a preview is shown.
import { lazy, Suspense, useEffect, useState } from "react";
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
  ["![name](https://…)", "Image (or paste one)"],
  ["`code`", "Inline code"],
  ["```python\\n…\\n```", "Code block (with language)"],
  ["$E = mc^2$", "Inline math"],
  ["$$\\n\\int_0^1 x\\,dx\\n$$", "Block math"],
  ["| a | b |\\n|---|---|", "Table"],
];

type Mode = "write" | "preview" | "split";
const SPLIT_KEY = "lp_notes_split";
const isDesktop = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;

export default function NotesEditor({
  value,
  onChange,
  id,
  startInPreview = false,
  fill = false,
  status,
  placeholder = "Details, page numbers, links… Markdown, math ($x^2$) and ``` code blocks work.",
}: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
  startInPreview?: boolean;
  /** Desktop: grow to fill the parent's height (the parent must be a flex column). */
  fill?: boolean;
  /** Shown in full screen, where the rest of the form (e.g. an image upload's progress) is covered. */
  status?: string | null;
  placeholder?: string;
}) {
  // Desktop users who chose "Split" get it again next time.
  const [mode, setModeState] = useState<Mode>(() => {
    if (isDesktop() && localStorage.getItem(SPLIT_KEY) === "1") return "split";
    return startInPreview && value.trim() ? "preview" : "write";
  });
  const setMode = (m: Mode) => {
    setModeState(m);
    if (isDesktop()) localStorage.setItem(SPLIT_KEY, m === "split" ? "1" : "0");
  };
  const [help, setHelp] = useState(false);
  const [full, setFull] = useState(false);

  // In full screen, Escape only leaves full screen. Capture it before the dialog's own handler, which would
  // close the task and lose unsaved notes.
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (!e.isComposing) setFull(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [full]);

  const tab = (m: Mode, label: string, extra = "") => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => setMode(m)}
      className={`rounded-md px-3 py-1 text-xs font-medium ${extra} ${mode === m ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
    >
      {label}
    </button>
  );

  // Full screen fills the height at every width; `fill` only on desktop.
  const column = full ? "flex min-h-0 flex-1 flex-col" : fill ? "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col" : "";
  const grow = full ? "min-h-0 flex-1" : fill ? "lg:min-h-0 lg:flex-1" : "";
  const showWrite = mode !== "preview";
  const body =
    mode === "split"
      ? `${full ? "flex flex-col" : ""} lg:grid lg:grid-cols-2 lg:gap-3 ${full || fill ? "lg:grid-rows-[minmax(0,1fr)]" : ""} ${grow}`
      : column;
  const showPreview = mode !== "write";

  return (
    // Full screen restyles this same element, so the text field keeps its cursor, scroll and undo history.
    <div
      className={
        full
          ? "fixed inset-0 z-[60] flex flex-col bg-white px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:px-6"
          : column
      }
    >
      <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
        <div role="tablist" aria-label="Notes view" className="inline-flex rounded-lg bg-slate-100 p-0.5">
          {tab("write", "Write")}
          {tab("preview", "Preview")}
          {tab("split", "Split", "hidden lg:inline-block")}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <button type="button" onClick={() => setHelp((h) => !h)} className="text-xs text-slate-500 hover:text-slate-700" aria-expanded={help}>
            Markdown help
          </button>
          <button
            type="button"
            // Keep the cursor in the notes.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setFull((f) => !f)}
            className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
            title={full ? "Exit full screen (Esc)" : "Expand notes to full screen"}
          >
            {full ? "Exit full screen" : "⛶ Full screen"}
          </button>
        </div>
      </div>

      {full && status && (
        <p role="status" className="mb-1.5 shrink-0 text-xs text-slate-600">
          {status}
        </p>
      )}

      {help && (
        <div className="mb-2 max-h-56 shrink-0 overflow-y-auto rounded-lg bg-slate-50">
          <table className="w-full text-xs text-slate-600">
            <tbody>
              {HELP.map(([syntax, what]) => (
                <tr key={what} className="border-b border-slate-100 last:border-0">
                  <td className="px-2 py-1 font-mono whitespace-pre text-slate-800">{syntax.replace(/\\n/g, "\n")}</td>
                  <td className="px-2 py-1">{what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className={body}>
        {showWrite && (
          <Textarea
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            rows={Math.min(16, Math.max(5, value.split("\n").length + 1))}
            placeholder={placeholder}
            spellCheck
            className={`font-mono leading-relaxed ${full ? "min-h-0 flex-1 resize-none lg:h-full" : fill ? "lg:h-full lg:min-h-0 lg:flex-1 lg:resize-none" : ""}`}
          />
        )}
        {showPreview && (
          <div
            className={`min-h-24 cursor-text overflow-y-auto rounded-lg border border-slate-200 bg-white px-3 py-2 ${grow} ${full || fill ? "lg:h-full" : ""} ${mode === "split" ? "hidden lg:block" : ""}`}
            onDoubleClick={() => mode === "preview" && setMode("write")}
            title={mode === "preview" ? "Double-click to edit" : undefined}
            aria-label="Notes preview"
          >
            <div className={full ? "mx-auto max-w-4xl" : ""}>
              {value.trim() ? <MarkdownView text={value} /> : <p className="text-sm text-slate-400">Nothing to preview.</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
