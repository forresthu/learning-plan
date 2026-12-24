import { useQuery } from "@tanstack/react-query";
import { Navigate, useSearchParams } from "react-router";
import type { SignupStatus } from "../../../shared/types";
import LegalLinks from "../components/LegalLinks";
import { api } from "../lib/api";
import { loginUrl, useAuth } from "../lib/auth";

const ERRORS: Record<string, string> = {
  blocked: "That Google account can't use this app.",
  full: "Your account wasn't created because Learning Plan is full. Please check back later.",
  cancelled: "Sign-in was cancelled.",
  expired: "The sign-in took too long. Please try again.",
  failed: "Sign-in failed. Please try again.",
  not_configured: "Google sign-in isn't configured on the server yet.",
};

function safeReturnTo(v: string | null) {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/login") ? v : "/today";
}

export default function Login() {
  const { state } = useAuth();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get("returnTo"));
  const error = params.get("error");
  // If this can't be loaded, say nothing: the server checks again during sign-in.
  const signup = useQuery({ queryKey: ["signup-status"], queryFn: () => api<SignupStatus>("/api/signup-status"), staleTime: 0 });
  const full = signup.data?.open === false;

  if (state.status === "signedIn") return <Navigate to={returnTo} replace />;

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <img src="/icon.svg" alt="" className="mx-auto mb-4 h-14 w-14" />
        <h1 className="mb-1 text-2xl font-semibold">Learning Plan</h1>
        <p className="mb-6 text-slate-500">Plan, schedule and track what you're learning.</p>

        {params.get("deleted") === "1" && !error && (
          <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
            Your account and its data have been deleted.
          </p>
        )}
        {error && (
          <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {ERRORS[error] ?? ERRORS.failed}
          </p>
        )}

        {full && error !== "full" && (
          <div role="status" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-medium">New sign-ups are closed</p>
            <p>
              Learning Plan has reached its limit of {signup.data!.max_users} accounts. If you already have one, you can still
              sign in.
            </p>
          </div>
        )}

        <a
          href={loginUrl(returnTo)}
          className="flex w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-4 py-3
                     font-medium text-slate-700 shadow-sm hover:bg-slate-50 active:bg-slate-100"
        >
          <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
            <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
            <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.6 0 20.2 0 24s1 7.4 2.7 10.8l7.9-6.2z" />
            <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
          </svg>
          Sign in with Google
        </a>
        <p className="mt-4 text-xs text-slate-400">
          The app asks for access only to files it creates in your Google Drive.
        </p>
        <LegalLinks className="mt-4" />
      </div>
    </div>
  );
}
