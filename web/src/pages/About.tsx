import type { ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import LegalLinks from "../components/LegalLinks";
import PromoVideo from "../components/PromoVideo";
import { GoogleSignInButton, SignupsClosed } from "../components/SignIn";
import { Button } from "../components/ui";
import RequireAuth from "../components/RequireAuth";
import { loginUrl, safeReturnTo, useAuth, wasSignedIn } from "../lib/auth";

const AI_POINTS = [
  ["Breaks big goals into small steps", "Turns a subject, exam, textbook or YouTube playlist into ordered tasks you can finish in one sitting."],
  ["Plans for your level", "Adapts to what you already know, and aims to mix in practice, reviews and exam preparation."],
  ["Works with your materials", "Reads a playlist's video list and links videos to the tasks that cover them."],
  ["Is honest about time", "Estimates each task, fits the work to your study days, and warns you when it won't fit."],
  ["Leaves you in control", "Edit, reorder or reschedule anything. Nothing is saved until you approve it."],
] as const;

const LEARNING_POINTS = [
  ["Know what to do next", "Today and Calendar show what's due, so you can sit down and start."],
  ["Catch delays early", "See whether each subject is ahead, on track or behind its plan."],
  ["Find things quickly", "Search across your subjects, tasks, notes and links."],
  ["Keep materials with the work", "Attach links and Google Drive files to the tasks that use them."],
] as const;

function Points({ title, points }: { title: string; points: readonly (readonly [string, string])[] }) {
  return (
    <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <h2 className="mb-3 font-medium">{title}</h2>
      <ul className="space-y-3">
        {points.map(([name, text]) => (
          <li key={name} className="flex gap-3 text-sm">
            <svg
              viewBox="0 0 24 24"
              className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="m5 12 5 5L20 7" />
            </svg>
            <div>
              <p className="font-medium text-slate-800">{name}</p>
              <p className="text-slate-600">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The page's content; `action` is what we'd like the reader to do next. */
function AboutContent({ action }: { action: ReactNode }) {
  return (
    <>
      <div className="mt-1 mb-6">
        <h1 className="text-2xl font-semibold">About Learning Plan</h1>
        <PromoVideo className="mt-3 mb-5" />
        <p className="text-lg font-medium text-indigo-700">Spend your time learning, not planning.</p>
        <p className="mt-1 text-slate-600">
          Learning Plan is an AI study assistant. Tell it what you want to learn, your level, your deadline and how much time
          you have, and it drafts a day-by-day plan for you to review.
        </p>
        {action}
      </div>

      <Points title="What the AI does for you" points={AI_POINTS} />
      <Points title="How it helps you learn efficiently" points={LEARNING_POINTS} />

      <p className="text-center text-xs text-slate-500">
        Plans are drafted by Google Gemini and can contain mistakes, so check them before you rely on them.
      </p>
      <LegalLinks className="mt-4" />
    </>
  );
}

/** Settings → About. */
export default function About() {
  const navigate = useNavigate();
  return (
    <section className="mx-auto max-w-2xl">
      <Link to="/settings" className="text-sm text-slate-500 hover:text-slate-700">
        ← Settings
      </Link>
      <AboutContent
        action={
          <Button variant="ai" className="mt-4" onClick={() => navigate("/plan/new")}>
            ✨ Plan with AI
          </Button>
        }
      />
    </section>
  );
}

/** The same page for signed-out visitors: where they land, with a way to sign in. */
export function Landing() {
  const { state } = useAuth();
  const [params] = useSearchParams();

  if (state.status === "signedIn") return <Navigate to={safeReturnTo(params.get("returnTo"), "/settings/about")} replace />;

  const returnTo = safeReturnTo(params.get("returnTo"));
  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center gap-2 px-4 py-2.5">
          <img src="/icon.svg" alt="" className="h-7 w-7" />
          <span className="font-semibold">Learning Plan</span>
          <a
            href={loginUrl(returnTo)}
            className="ml-auto rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700"
          >
            Sign in
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-6">
        <AboutContent
          action={
            <div className="mt-4">
              <SignupsClosed className="mb-3" />
              <GoogleSignInButton returnTo={returnTo} className="w-full sm:inline-flex sm:w-auto sm:px-6" />
              <p className="mt-2 text-xs text-slate-500">The app asks for access only to files it creates in your Google Drive.</p>
            </div>
          }
        />
      </main>
    </div>
  );
}

/** The home address: the landing page for visitors, Today for people who are signed in. */
export function Home() {
  const { state } = useAuth();
  if (state.status === "signedIn") return <Navigate to="/today" replace />;
  // Someone who was signed in here sees "Loading…" or the connection error instead of the landing page.
  if (state.status !== "signedOut" && wasSignedIn()) return <RequireAuth />;
  return <Landing />;
}
