import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { HealthResponse } from "../../../shared/types";
import Avatar from "../components/Avatar";
import DataCard from "../components/DataCard";
import DeleteAccount from "../components/DeleteAccount";
import LegalLinks from "../components/LegalLinks";
import { useAuth, useUser } from "../lib/auth";

function Account() {
  const user = useUser();
  const { signOut } = useAuth();
  return (
    <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="mb-3 font-medium">Account</h2>
      <div className="flex items-center gap-3">
        <Avatar user={user} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{user.name ?? user.email}</p>
          <p className="truncate text-sm text-slate-500">{user.email}</p>
        </div>
        <button
          onClick={() => void signOut()}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
        >
          Sign out
        </button>
      </div>
      <p className="mt-3 text-sm text-slate-500">
        Timezone: <span className="text-slate-700">{user.timezone}</span>
      </p>
    </div>
  );
}

function AboutCard() {
  return (
    <Link
      to="/settings/about"
      className="mb-4 flex items-center gap-3 rounded-xl border border-indigo-100 bg-indigo-50 p-4 transition-colors hover:border-indigo-200 hover:bg-indigo-100"
    >
      <img src="/icon.svg" alt="" className="h-10 w-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <h2 className="font-medium">About Learning Plan</h2>
        <p className="text-sm text-slate-600">An AI study assistant that turns your goals into a day-by-day plan.</p>
      </div>
      <span aria-hidden className="text-xl text-indigo-400">
        ›
      </span>
    </Link>
  );
}

export default function Settings() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then(async (r) => setHealth((await r.json()) as HealthResponse))
      .catch((e: unknown) => setError(String(e)));
  }, []);

  return (
    <section>
      <h1 className="mb-4 text-2xl font-semibold">Settings</h1>
      <Account />
      <AboutCard />
      <DataCard />
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-2 font-medium">System status</h2>
        {error && <p className="text-red-600">API unreachable: {error}</p>}
        {!error && !health && <p className="text-slate-500">Checking…</p>}
        {health && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-slate-500">API</dt>
            <dd className={health.ok ? "text-emerald-600" : "text-red-600"}>{health.ok ? "OK" : "Error"}</dd>
            <dt className="text-slate-500">Database</dt>
            <dd className={health.db === "ok" ? "text-emerald-600" : "text-red-600"}>{health.db}</dd>
            <dt className="text-slate-500">Schema</dt>
            <dd>{health.schemaVersion ?? "no migrations applied"}</dd>
            <dt className="text-slate-500">Server time</dt>
            <dd>{new Date(health.time).toLocaleString()}</dd>
          </dl>
        )}
      </div>
      <DeleteAccount />
      <LegalLinks className="mt-6" />
    </section>
  );
}
