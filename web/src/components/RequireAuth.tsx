import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../lib/auth";

export default function RequireAuth() {
  const { state, refresh } = useAuth();
  const location = useLocation();

  if (state.status === "loading") {
    return <div className="flex h-full items-center justify-center text-slate-500">Loading…</div>;
  }
  if (state.status === "error") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-slate-700">Couldn't reach the server.</p>
        <p className="text-sm text-slate-500">{state.message}</p>
        <button onClick={() => void refresh()} className="rounded-lg bg-indigo-600 px-4 py-2 text-white">
          Try again
        </button>
      </div>
    );
  }
  if (state.status === "signedOut") {
    const returnTo = location.pathname + location.search;
    return <Navigate to={`/login?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }
  return <Outlet />;
}
