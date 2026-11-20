"use client";

import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { User, UserRole } from "@/types";
import { getCurrentUser, loginAction, logoutAction, signupAction } from "@/lib/actions/auth";

export interface AuthState {
  user: User | null;
  isLoading: boolean;
  /** Last login/signup error message from the server, if any. */
  error: string | null;
  login: (email: string, password: string) => Promise<User | null>;
  signup: (name: string, email: string, password: string, role: UserRole) => Promise<User | null>;
  logout: () => Promise<void>;
  /** Re-read the logged-in user from the server (e.g. after editing your own name). */
  refresh: () => Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

/** Holds the logged-in user for the whole app, so every component shares one session lookup. */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const refresh = useCallback(async () => {
    try {
      setUser(await getCurrentUser());
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refresh().finally(() => setIsLoading(false));
  }, [refresh]);

  const login = useCallback(
    async (email: string, password: string) => {
      setIsLoading(true);
      setError(null);
      try {
        const result = await loginAction(email, password);
        if (!result.user) {
          setError(result.error);
          return null;
        }
        setUser(result.user);
        const next = new URLSearchParams(window.location.search).get("next");
        // Only follow "next" to a page inside the user's own area.
        router.push(next && next.startsWith(`/${result.user.role}/`) ? next : `/${result.user.role}/dashboard`);
        return result.user;
      } finally {
        setIsLoading(false);
      }
    },
    [router],
  );

  const signup = useCallback(
    async (name: string, email: string, password: string, role: UserRole) => {
      setIsLoading(true);
      setError(null);
      try {
        const result = await signupAction(name, email, password, role);
        if (!result.user) {
          setError(result.error);
          return null;
        }
        setUser(result.user);
        router.push(`/${result.user.role}/dashboard`);
        return result.user;
      } finally {
        setIsLoading(false);
      }
    },
    [router],
  );

  const logout = useCallback(async () => {
    await logoutAction();
    setUser(null);
    router.push("/");
  }, [router]);

  const value = useMemo(
    () => ({ user, isLoading, error, login, signup, logout, refresh }),
    [user, isLoading, error, login, signup, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
