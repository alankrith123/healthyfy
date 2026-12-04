import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { buildInvoicePdf } from "@/lib/invoice-pdf";
import { ensureInvoice, formatInvoiceNumber } from "@/lib/invoices";

// GET /api/invoices/<appointmentId> -> the invoice PDF for a completed appointment.
// Only the appointment's patient, its doctor, or an admin can download it.

const text = (message: string, status: number) => new NextResponse(message, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function GET(_request: Request, { params }: { params: Promise<{ appointmentId: string }> }) {
  const user = await getSessionUser();
  if (!user) return text("Please log in to download invoices.", 401);

  const { appointmentId } = await params;
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      patient: { select: { name: true, email: true } },
      doctor: { select: { name: true, doctorProfile: { select: { specialization: true } } } },
      prescription: { include: { items: { orderBy: { position: "asc" } } } },
      invoice: true,
    },
  });

  // Same reply whether the appointment doesn't exist or belongs to someone else,
  // so appointment ids can't be probed.
  const isParticipant = appointment && (appointment.patientId === user.id || appointment.doctorId === user.id);
  if (!appointment || (user.role !== "admin" && !isParticipant)) return text("Invoice not found.", 404);

  if (appointment.status !== "completed" && !appointment.invoice) {
    return text("The invoice is available once the appointment is completed.", 409);
  }

  // Appointments completed before invoices existed get theirs on first download.
  const invoice = appointment.invoice ?? (await ensureInvoice(appointment.id));
  const number = formatInvoiceNumber(invoice.seq, invoice.issuedAt);

  const pdf = await buildInvoicePdf({
    number,
    issuedAt: invoice.issuedAt,
    status: invoice.status,
    paidAt: invoice.paidAt ?? undefined,
    paymentId: invoice.razorpayPaymentId ?? undefined,
    patient: appointment.patient,
    doctor: { name: appointment.doctor.name, specialization: appointment.doctor.doctorProfile?.specialization },
    appointment: { dateTime: appointment.dateTime, reason: appointment.reason ?? undefined },
    consultationFee: invoice.consultationFee,
    prescription: appointment.prescription
      ? {
          diagnosis: appointment.prescription.diagnosis ?? undefined,
          advice: appointment.prescription.advice ?? undefined,
          items: appointment.prescription.items.map((item) => ({
            medicine: item.medicine,
            dosage: item.dosage,
            frequency: item.frequency,
            durationDays: item.durationDays,
            instructions: item.instructions ?? undefined,
          })),
        }
      : undefined,
  });

  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${number}.pdf"`,
      "cache-control": "private, no-store", // personal medical and billing data: never cache
    },
  });
}
