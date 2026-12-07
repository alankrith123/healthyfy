import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { sendAppointmentEmails } from "@/lib/notifications";

// GET /api/cron/reminders - emails patients whose confirmed appointment is within the next
// 24 hours. Meant to be called about once an hour by a scheduler (Vercel Cron, GitHub
// Actions, cron-job.org...) with the header "Authorization: Bearer <CRON_SECRET>".
// Each appointment is reminded once; rescheduling it to a new time allows a new reminder.

export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // reminders are off until a secret is set
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const now = new Date();
  const until = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const due = await prisma.appointment.findMany({
    where: { status: "confirmed", reminderSentAt: null, dateTime: { gt: now, lte: until } },
    select: { id: true },
    orderBy: { dateTime: "asc" },
    take: 200,
  });

  let sent = 0;
  for (const { id } of due) {
    // Claim the appointment first, so two overlapping runs can't both remind it.
    const { count } = await prisma.appointment.updateMany({ where: { id, reminderSentAt: null }, data: { reminderSentAt: new Date() } });
    if (count === 0) continue;
    if ((await sendAppointmentEmails("reminder", id)) > 0) {
      sent++;
    } else {
      // Not sent (email not set up, or the mail server failed): release it to retry on the next run.
      await prisma.appointment.update({ where: { id }, data: { reminderSentAt: null } });
    }
  }

  return NextResponse.json({ due: due.length, sent });
}
