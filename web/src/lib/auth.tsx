import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Me } from "../../../shared/types";
import { api, ApiRequestError } from "./api";

type AuthState =
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "signedIn"; user: Me }
  | { status: "error"; message: string };

interface AuthContextValue {
  state: AuthState;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function loginUrl(returnTo = window.location.pathname + window.location.search) {
  return `/auth/login?returnTo=${encodeURIComponent(returnTo)}`;
}

/** Where to go after signing in: a page of this app, but not one that is only for signed-out visitors. */
export function safeReturnTo(v: string | null, fallback = "/today") {
  return v && v.startsWith("/") && !v.startsWith("//") && !/^\/(login|about)\b/.test(v) ? v : fallback;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });

  const refresh = useCallback(async () => {
    try {
      let user = await api<Me>("/api/me");
      // Keep the stored timezone in step with the device, so "today" and "overdue" are right.
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && tz !== user.timezone) {
        user = await api<Me>("/api/me", { method: "PATCH", json: { timezone: tz } }).catch(() => user);
      }
      setState({ status: "signedIn", user });
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 401) setState({ status: "signedOut" });
      else setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  const signOut = useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    // Forget data saved for offline use on this device.
    navigator.serviceWorker?.controller?.postMessage("clear-data");
    setState({ status: "signedOut" });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return <AuthContext.Provider value={{ state, signOut, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** The signed-in user. Only call inside routes wrapped by RequireAuth. */
export function useUser(): Me {
  const { state } = useAuth();
  if (state.status !== "signedIn") throw new Error("useUser called while signed out");
  return state.user;
}
