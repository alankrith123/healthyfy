"use server";

// System log reads for the admin "System Logs" page. Entries are written on the server
// (see src/lib/logs.ts) when people log in, sign up, book or change appointments, etc.

import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { addLog } from "@/lib/logs";

export interface SystemLog {
  timestamp: string;
  message: string;
  user?: { id: string; name: string; email: string; role: string };
}

export async function getLogs(limit = 500): Promise<SystemLog[]> {
  await requireUser("admin");
  const rows = await prisma.systemLog.findMany({
    orderBy: { timestamp: "desc" },
    take: Math.min(Math.max(limit, 1), 2000),
    include: { user: { select: { id: true, name: true, email: true, role: true } } },
  });
  return rows.map((row) => ({
    timestamp: row.timestamp.toISOString(),
    message: row.message,
    user: row.user ?? undefined,
  }));
}

export async function clearLogs(): Promise<void> {
  const admin = await requireUser("admin");
  await prisma.systemLog.deleteMany({});
  await addLog("System logs cleared", admin.id);
}
