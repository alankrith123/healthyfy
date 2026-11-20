import "server-only";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import type { User, UserRole } from "@/types";
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, signSession, verifySession } from "./token";

export async function createSession(userId: string, role: UserRole): Promise<void> {
  const token = await signSession({ userId, role });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true, // not readable from JavaScript, so an XSS bug can't steal it
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function deleteSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

/** The logged-in user, looked up fresh from the database (so deleted or changed users lose access), or null. */
export async function getSessionUser(): Promise<User | null> {
  const cookieStore = await cookies();
  const session = await verifySession(cookieStore.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!user || user.role !== session.role) return null;
  return user;
}

export class AuthError extends Error {}

/** Throws unless someone is logged in (and, if roles are given, has one of them). */
export async function requireUser(...roles: UserRole[]): Promise<User> {
  const user = await getSessionUser();
  if (!user) throw new AuthError("You must be logged in.");
  if (roles.length > 0 && !roles.includes(user.role)) throw new AuthError("You don't have permission to do that.");
  return user;
}
