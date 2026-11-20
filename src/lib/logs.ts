import "server-only";
import { prisma } from "@/lib/db";

/**
 * Record an event for the admin "System Logs" page. Server-only on purpose: it is
 * called from inside server actions, so a browser can't write fake log entries.
 */
export async function addLog(message: string, userId?: string): Promise<void> {
  try {
    await prisma.systemLog.create({ data: { message, userId } });
  } catch (error) {
    // Logging must never break the action that triggered it.
    console.error("Failed to write system log:", error);
  }
}
