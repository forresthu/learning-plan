// Small shared form/UI primitives.
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

export function Field({ label, error, children, hint }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <label className="mb-4 block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 " +
  "focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 focus:outline-none md:text-sm";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}

type Variant = "primary" | "ai" | "secondary" | "danger" | "ghost";
const variants: Record<Variant, string> = {
  primary: "bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-indigo-300",
  ai: "bg-linear-to-r from-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-300 hover:from-indigo-700 hover:to-violet-700 disabled:opacity-50",
  secondary: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:text-slate-400",
  danger: "text-red-600 hover:bg-red-50 disabled:text-red-300",
  ghost: "text-slate-600 hover:bg-slate-100",
};

export function Button({ variant = "secondary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition-colors
                  disabled:cursor-not-allowed ${variants[variant]} ${className}`}
    />
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}

/** Progress bar; `marker` (0..1) draws a tick where progress should be according to the plan. */
export function ProgressBar({ value, color, marker }: { value: number; color: string; marker?: number }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  const markerPct = marker != null && marker > 0 ? Math.round(Math.min(1, marker) * 100) : null;
  return (
    <div
      className="relative h-2 w-full rounded-full bg-slate-100"
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={markerPct != null ? `${pct}% done, ${markerPct}% planned by now` : `${pct}% done`}
    >
      <div className="h-full rounded-full transition-[width]" style={{ width: `${pct}%`, backgroundColor: color }} />
      {markerPct != null && (
        <div
          className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded bg-slate-700"
          style={{ left: `${markerPct}%` }}
          title={`Planned by now: ${markerPct}%`}
          aria-hidden
        />
      )}
    </div>
  );
}

const healthStyles = {
  behind: "bg-red-50 text-red-700",
  ahead: "bg-emerald-50 text-emerald-700",
  on_track: "bg-sky-50 text-sky-700",
  complete: "bg-emerald-50 text-emerald-700",
  no_plan: "bg-slate-100 text-slate-500",
} as const;

export function HealthBadge({ health, label }: { health: keyof typeof healthStyles; label: string }) {
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${healthStyles[health]}`}>{label}</span>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
      <p className="font-medium text-slate-700">{title}</p>
      {children && <div className="mt-2 text-sm text-slate-500">{children}</div>}
    </div>
  );
}
