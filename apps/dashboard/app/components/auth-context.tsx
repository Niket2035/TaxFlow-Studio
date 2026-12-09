"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { PublicUser } from "../lib/auth";

type AuthState = { user: PublicUser | null; loading: boolean; refresh: () => Promise<void>; signedOut: () => void };
const AuthContext = createContext<AuthState>({ user: null, loading: true, refresh: async () => {}, signedOut: () => {} });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/me", { cache: "no-store" });
      const result = await response.json();
      setUser(result.user ?? null);
    } catch { setUser(null); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return <AuthContext.Provider value={{ user, loading, refresh, signedOut: () => setUser(null) }}>{children}</AuthContext.Provider>;
}

export function useAuth() { return useContext(AuthContext); }
