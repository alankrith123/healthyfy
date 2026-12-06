"use server";

// Paying an invoice online with Razorpay, in two steps:
//   1. startInvoicePayment  - the server creates a Razorpay order for the invoice amount
//   2. confirmInvoicePayment - after the patient pays in Razorpay's checkout, the server
//      checks Razorpay's signature and only then marks the invoice paid
// The amount always comes from the invoice in the database, never from the browser.

import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { addLog } from "@/lib/logs";
import { notifyAppointment } from "@/lib/notifications";
import { formatInvoiceNumber } from "@/lib/invoices";
import { createRazorpayOrder, getRazorpayConfig, isValidPaymentSignature } from "@/lib/razorpay";

export type StartPaymentResult =
  | { error: string }
  | {
      error?: undefined;
      keyId: string;
      orderId: string;
      amountPaise: number;
      currency: "INR";
      invoiceNumber: string;
      description: string;
      prefill: { name: string; email: string };
    };

export type ConfirmPaymentResult = { ok: true; error?: undefined } | { ok?: undefined; error: string };

/** Whether the Pay button should be offered at all (the Razorpay keys are set on the server). */
export async function isOnlinePaymentEnabled(): Promise<boolean> {
  await requireUser();
  return getRazorpayConfig() !== null;
}

/** The logged-in patient's own invoice for an appointment, or null (same answer for "not yours" and "doesn't exist"). */
async function loadOwnInvoice(appointmentId: string, patientId: string) {
  const appointment = await prisma.appointment.findUnique({
    where: { id: String(appointmentId) },
    select: {
      patientId: true,
      patient: { select: { name: true, email: true } },
      doctor: { select: { name: true } },
      invoice: true,
    },
  });
  if (!appointment || appointment.patientId !== patientId || !appointment.invoice) return null;
  return { ...appointment, invoice: appointment.invoice };
}

export async function startInvoicePayment(appointmentId: string): Promise<StartPaymentResult> {
  const patient = await requireUser("patient");
  const found = await loadOwnInvoice(appointmentId, patient.id);
  if (!found) return { error: "Invoice not found." };
  const { invoice } = found;
  if (invoice.status === "paid") return { error: "This invoice is already paid." };
  if (invoice.consultationFee <= 0) return { error: "There is nothing to pay on this invoice." };

  const config = getRazorpayConfig();
  if (!config) return { error: "Online payment isn't set up yet. Please pay at the clinic." };

  const invoiceNumber = formatInvoiceNumber(invoice.seq, invoice.issuedAt);
  const amountPaise = invoice.consultationFee * 100;

  // An invoice's amount never changes, so an order created on an earlier attempt is reused.
  let orderId = invoice.razorpayOrderId;
  if (!orderId) {
    try {
      const order = await createRazorpayOrder(config, {
        amountPaise,
        receipt: invoiceNumber,
        notes: { invoiceId: invoice.id, appointmentId: invoice.appointmentId },
      });
      orderId = order.id;
      await prisma.invoice.update({ where: { id: invoice.id }, data: { razorpayOrderId: orderId } });
    } catch (error) {
      console.error("startInvoicePayment:", error instanceof Error ? error.message : error);
      return { error: "Could not start the payment. Please try again in a moment." };
    }
  }

  return {
    keyId: config.keyId,
    orderId,
    amountPaise,
    currency: "INR",
    invoiceNumber,
    description: `Consultation with ${found.doctor.name}`,
    prefill: { name: found.patient.name, email: found.patient.email },
  };
}

export async function confirmInvoicePayment(
  appointmentId: string,
  payment: { orderId: string; paymentId: string; signature: string },
): Promise<ConfirmPaymentResult> {
  const patient = await requireUser("patient");
  const found = await loadOwnInvoice(appointmentId, patient.id);
  if (!found) return { error: "Invoice not found." };
  const { invoice } = found;
  if (invoice.status === "paid") return { ok: true }; // already confirmed, e.g. a double click

  const config = getRazorpayConfig();
  if (!config) return { error: "Online payment isn't set up yet." };

  const orderId = String(payment?.orderId ?? "");
  const paymentId = String(payment?.paymentId ?? "");
  // The payment must be for the order this server created for this invoice...
  if (!invoice.razorpayOrderId || invoice.razorpayOrderId !== orderId || !paymentId) {
    return { error: "This payment doesn't match the invoice." };
  }
  // ...and carry a signature only Razorpay could have produced.
  if (!isValidPaymentSignature(config, orderId, paymentId, String(payment?.signature ?? ""))) {
    await addLog(`Payment verification failed for ${formatInvoiceNumber(invoice.seq, invoice.issuedAt)}`, patient.id);
    return { error: "The payment could not be verified. If money was taken, contact support with your payment ID." };
  }

  // "status: unpaid" in the filter means two confirmations arriving together can't both apply.
  const { count } = await prisma.invoice.updateMany({
    where: { id: invoice.id, status: "unpaid" },
    data: { status: "paid", razorpayPaymentId: paymentId, paidAt: new Date() },
  });
  if (count > 0) {
    notifyAppointment("paid", invoice.appointmentId);
    await addLog(`Invoice ${formatInvoiceNumber(invoice.seq, invoice.issuedAt)} paid online (Rs ${invoice.consultationFee})`, patient.id);
  }
  return { ok: true };
}
