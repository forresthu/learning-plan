import { Navigate, useSearchParams } from "react-router";
import LegalLinks from "../components/LegalLinks";
import { GoogleSignInButton, SignupsClosed } from "../components/SignIn";
import { safeReturnTo, useAuth } from "../lib/auth";

const ERRORS: Record<string, string> = {
  blocked: "That Google account can't use this app.",
  full: "Your account wasn't created because Learning Plan is full. Please check back later.",
  cancelled: "Sign-in was cancelled.",
  expired: "The sign-in took too long. Please try again.",
  failed: "Sign-in failed. Please try again.",
  not_configured: "Google sign-in isn't configured on the server yet.",
};

export default function Login() {
  const { state } = useAuth();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get("returnTo"));
  const error = params.get("error");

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

        {error !== "full" && <SignupsClosed className="mb-4" />}

        <GoogleSignInButton returnTo={returnTo} className="w-full" />
        <p className="mt-4 text-xs text-slate-400">
          The app asks for access only to files it creates in your Google Drive.
        </p>
        <LegalLinks className="mt-4" />
      </div>
    </div>
  );
}
