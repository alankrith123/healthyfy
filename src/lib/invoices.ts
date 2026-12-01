import "server-only";
import type { Invoice } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { InvoiceSummary } from "@/types";

/** Invoice numbers look like INV-2026-00042: the year it was issued plus a running number. */
export function formatInvoiceNumber(seq: number, issuedAt: Date): string {
  return `INV-${issuedAt.getUTCFullYear()}-${String(seq).padStart(5, "0")}`;
}

export function toInvoiceSummary(row: Invoice): InvoiceSummary {
  return {
    id: row.id,
    number: formatInvoiceNumber(row.seq, row.issuedAt),
    consultationFee: row.consultationFee,
    status: row.status,
    issuedAt: row.issuedAt.toISOString(),
    paidAt: row.paidAt?.toISOString(),
  };
}

/**
 * Returns the appointment's invoice, issuing it first if there isn't one yet. The fee is
 * copied from the doctor's profile at that moment. Safe to call twice at once: the
 * appointment can only ever have one invoice (unique index), and the second caller gets it.
 */
export async function ensureInvoice(appointmentId: string): Promise<Invoice> {
  const existing = await prisma.invoice.findUnique({ where: { appointmentId } });
  if (existing) return existing;

  const appointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: appointmentId },
    select: { doctor: { select: { doctorProfile: { select: { consultationFee: true } } } } },
  });
  const consultationFee = appointment.doctor.doctorProfile?.consultationFee ?? 500;

  return prisma.invoice.upsert({
    where: { appointmentId },
    create: { appointmentId, consultationFee },
    update: {}, // someone else issued it in the meantime: keep theirs
  });
}
