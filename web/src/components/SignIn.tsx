import { useQuery } from "@tanstack/react-query";
import type { SignupStatus } from "../../../shared/types";
import { api } from "../lib/api";
import { loginUrl } from "../lib/auth";

export function GoogleSignInButton({ returnTo, className = "" }: { returnTo: string; className?: string }) {
  return (
    <a
      href={loginUrl(returnTo)}
      className={`flex items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-4 py-3
                  font-medium text-slate-700 shadow-sm hover:bg-slate-50 active:bg-slate-100 ${className}`}
    >
      <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
        <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
        <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.6 0 20.2 0 24s1 7.4 2.7 10.8l7.9-6.2z" />
        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
      </svg>
      Sign in with Google
    </a>
  );
}

/** Says so when no new accounts can be created. */
export function SignupsClosed({ className = "" }: { className?: string }) {
  // If this can't be loaded, say nothing: the server checks again during sign-in.
  const signup = useQuery({ queryKey: ["signup-status"], queryFn: () => api<SignupStatus>("/api/signup-status"), staleTime: 0 });
  if (signup.data?.open !== false) return null;
  return (
    <div role="status" className={`rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ${className}`}>
      <p className="font-medium">New sign-ups are closed</p>
      <p>
        Learning Plan has reached its limit of {signup.data.max_users} accounts. If you already have one, you can still sign
        in.
      </p>
    </div>
  );
}
