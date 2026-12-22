// Quick-add syntax: "Read ch. 5 #python tomorrow !high 30m"
//   #subject       subject by name (prefix is enough: #py → Python; spaces and punctuation ignored)
//   dates          today, tomorrow/tmr, mon…sunday, next week, next fri, in 3 days, in 2 weeks, dec 30, 30 dec, 2026-12-30
//   !high !1 !!    priority (also !normal !2, !low !3)
//   30m 1h 1h30m   estimate (also 1.5h, 90min, ~45m)
// Every match reports its span so the UI can show it and let the user ignore it.
import { addDays } from "./schedule";

export type QuickField = "subject" | "due" | "priority" | "estimate";

export interface QuickToken {
  field: QuickField;
  start: number;
  end: number;
  text: string;
}

export interface QuickParse {
  /** Title with the recognised parts removed. */
  title: string;
  subjectQuery?: string;
  due_date?: string;
  priority?: 1 | 2 | 3;
  estimate_minutes?: number;
  tokens: QuickToken[];
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const WD = "(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday)?";
const MON = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";

function weekdayIndex(word: string): number {
  return WEEKDAYS.findIndex((d) => d.startsWith(word.toLowerCase().slice(0, 3)));
}

function weekdayOf(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

function validDate(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** Month + day without a year: this year, or next year if that date has passed. */
function monthDay(today: string, month: number, day: number): string | null {
  const y = Number(today.slice(0, 4));
  const d = validDate(y, month, day);
  if (!d) return null;
  return d < today ? validDate(y + 1, month, day) : d;
}

interface Rule {
  field: QuickField;
  re: RegExp;
  value: (m: RegExpExecArray, today: string) => string | number | null;
}

// Each pattern is anchored to word boundaries via (?<=^|\s) and (?=$|\s|[,.;:!?]).
const B = "(?<=^|\\s)";
const E = "(?=$|\\s|[,.;:?])";

const RULES: Rule[] = [
  { field: "subject", re: new RegExp(`${B}#([\\p{L}\\p{N}][\\p{L}\\p{N}_\\-.]*)`, "gu"), value: (m) => m[1].replace(/\.$/, "") },
  {
    field: "priority",
    re: new RegExp(`${B}(!!|!(?:1|2|3|h|hi|high|n|normal|med|medium|l|lo|low))${E}`, "gi"),
    value: (m) => {
      const v = m[1].toLowerCase();
      if (v === "!!" || v === "!1" || v.startsWith("!h")) return 1;
      if (v === "!3" || v.startsWith("!l")) return 3;
      return 2;
    },
  },
  {
    field: "estimate",
    re: new RegExp(`${B}~?(?:(\\d+(?:\\.\\d+)?)\\s?(h|hr|hrs|hours?)(?:\\s?(\\d+)\\s?(?:m|min|mins)?)?|(\\d+)\\s?(m|min|mins|minutes?))${E}`, "gi"),
    value: (m) => {
      const minutes = m[1] ? Math.round(Number(m[1]) * 60 + (m[3] ? Number(m[3]) : 0)) : Number(m[4]);
      return minutes > 0 && minutes <= 100000 ? minutes : null;
    },
  },
  {
    field: "due",
    re: new RegExp(
      `${B}(?:(?:due|on|by)\\s+)?(` +
        [
          "today|tod",
          "tomorrow|tmrw?|tmw",
          "next\\s+week",
          `next\\s+${WD}`,
          WD,
          "in\\s+\\d{1,3}\\s+(?:days?|weeks?)",
          "\\d{4}-\\d{2}-\\d{2}",
          `${MON}\\s+\\d{1,2}(?:st|nd|rd|th)?`,
          `\\d{1,2}(?:st|nd|rd|th)?\\s+${MON}`,
        ].join("|") +
        `)${E}`,
      "gi",
    ),
    value: (m, today) => {
      const s = m[1].toLowerCase().replace(/\s+/g, " ");
      if (s === "today" || s === "tod") return today;
      if (/^(tomorrow|tmrw?|tmw)$/.test(s)) return addDays(today, 1);
      if (s === "next week") return addDays(today, ((8 - weekdayOf(today)) % 7) || 7); // next Monday
      let mm = /^next (\w+)$/.exec(s);
      if (mm) {
        // A weekday in next week (Monday-based).
        const target = weekdayIndex(mm[1]);
        const nextMonday = addDays(today, ((8 - weekdayOf(today)) % 7) || 7);
        return addDays(nextMonday, (target + 6) % 7);
      }
      if (new RegExp(`^${WD}$`).test(s)) {
        const diff = (weekdayIndex(s) - weekdayOf(today) + 7) % 7;
        return addDays(today, diff); // today if it's that day
      }
      mm = /^in (\d+) (day|week)s?$/.exec(s);
      if (mm) return addDays(today, Number(mm[1]) * (mm[2] === "week" ? 7 : 1));
      mm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
      if (mm) return validDate(Number(mm[1]), Number(mm[2]), Number(mm[3]));
      mm = /^([a-z]+)\.? (\d{1,2})/.exec(s) ?? null;
      if (mm) {
        const mi = MONTHS.indexOf(mm[1].slice(0, 3));
        return mi >= 0 ? monthDay(today, mi + 1, Number(mm[2])) : null;
      }
      mm = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)/.exec(s);
      if (mm) {
        const mi = MONTHS.indexOf(mm[2].slice(0, 3));
        return mi >= 0 ? monthDay(today, mi + 1, Number(mm[1])) : null;
      }
      return null;
    },
  },
];

/**
 * Parses quick-add text. `ignore` lists fields the user chose to keep as plain text.
 * If a field appears more than once, the last occurrence wins (and earlier ones stay in the title).
 */
export function parseQuickAdd(input: string, today: string, ignore: ReadonlySet<QuickField> = new Set()): QuickParse {
  const out: QuickParse = { title: input, tokens: [] };
  const taken: [number, number][] = [];
  const overlaps = (s: number, e: number) => taken.some(([a, b]) => s < b && e > a);

  for (const rule of RULES) {
    if (ignore.has(rule.field)) continue;
    let best: { m: RegExpExecArray; v: string | number } | null = null;
    rule.re.lastIndex = 0;
    for (let m = rule.re.exec(input); m; m = rule.re.exec(input)) {
      if (overlaps(m.index, m.index + m[0].length)) continue;
      const v = rule.value(m, today);
      if (v !== null) best = { m, v };
    }
    if (!best) continue;
    const start = best.m.index;
    const end = start + best.m[0].length;
    taken.push([start, end]);
    out.tokens.push({ field: rule.field, start, end, text: best.m[0] });
    if (rule.field === "subject") out.subjectQuery = best.v as string;
    else if (rule.field === "due") out.due_date = best.v as string;
    else if (rule.field === "priority") out.priority = best.v as 1 | 2 | 3;
    else out.estimate_minutes = best.v as number;
  }

  // Remove matched spans (right to left) and tidy the spaces.
  let title = input;
  for (const t of [...out.tokens].sort((a, b) => b.start - a.start)) title = title.slice(0, t.start) + title.slice(t.end);
  out.title = title.replace(/\s{2,}/g, " ").replace(/\s+([,.;:?])/g, "$1").trim();
  out.tokens.sort((a, b) => a.start - b.start);
  return out;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");

/** Finds the subject for "#query": exact name, then name prefix, then word prefix. */
export function matchSubject<T extends { name: string }>(query: string, subjects: readonly T[]): T | undefined {
  const q = norm(query);
  if (!q) return undefined;
  return (
    subjects.find((s) => norm(s.name) === q) ??
    subjects.find((s) => norm(s.name).startsWith(q)) ??
    subjects.find((s) => s.name.split(/\s+/).some((w) => norm(w).startsWith(q)))
  );
}
