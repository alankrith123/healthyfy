"use server";

import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSession, deleteSession, getSessionUser } from "@/lib/auth/session";
import { addLog } from "@/lib/logs";
import type { User } from "@/types";

type AuthResult = { user: User; error?: undefined } | { user?: undefined; error: string };

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

const signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(6).max(200),
  // Admin accounts are never created through public signup.
  role: z.enum(["patient", "doctor"]),
});

const publicUser = { id: true, email: true, name: true, role: true } as const;

export async function loginAction(email: string, password: string): Promise<AuthResult> {
  const parsed = loginSchema.safeParse({ email, password });
  if (!parsed.success) return { error: "Invalid email or password." };

  const found = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  // Same message whether the email or the password is wrong, so emails can't be probed.
  if (!found || !(await bcrypt.compare(parsed.data.password, found.passwordHash))) {
    return { error: "Invalid email or password." };
  }

  await createSession(found.id, found.role);
  await addLog(`${found.name} logged in`, found.id);
  return { user: { id: found.id, email: found.email, name: found.name, role: found.role } };
}

export async function signupAction(name: string, email: string, password: string, role: string): Promise<AuthResult> {
  const parsed = signupSchema.safeParse({ name, email, password, role });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid signup details." };

  const existing = await prisma.user.findUnique({ where: { email: parsed.data.email }, select: { id: true } });
  if (existing) return { error: "An account with this email already exists." };

  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  const user = await prisma.user.create({
    data: {
      name: parsed.data.name,
      email: parsed.data.email,
      passwordHash,
      role: parsed.data.role,
      ...(parsed.data.role === "patient"
        ? { patientProfile: { create: {} } }
        : { doctorProfile: { create: { specialization: "General Physician" } } }),
    },
    select: publicUser,
  });

  await createSession(user.id, user.role);
  await addLog(`New ${user.role} account created: ${user.name}`, user.id);
  return { user };
}

export async function logoutAction(): Promise<void> {
  await deleteSession();
}

export async function getCurrentUser(): Promise<User | null> {
  return getSessionUser();
}
