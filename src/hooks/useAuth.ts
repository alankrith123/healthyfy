"use client";

import { useContext } from "react";
import { AuthContext, type AuthState } from "@/components/auth/AuthProvider";

/** The logged-in user and login/signup/logout functions. Needs <AuthProvider> (in the root layout). */
export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside <AuthProvider>.");
  return context;
}
