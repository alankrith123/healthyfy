import "server-only";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { formatInvoiceNumber } from "@/lib/invoices";

// Emails sent when something happens to an appointment. Each function looks up what it
// needs by appointment id and sends after the response has gone back to the browser
// (next/server `after`), so a slow mail server never slows the app down.

export type AppointmentEvent =
  | "requested" // a patient asked for an appointment
  | "confirmed"
  | "rescheduled"
  | "cancelled"
  | "completed" // the invoice is ready
  | "prescription"
  | "paid"
  | "reminder";

const appUrl = () => (process.env.APP_URL || "http://localhost:9002").replace(/\/+$/, "");
const whenIST = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" });
const rupees = (n: number) => `Rs ${n.toLocaleString("en-IN")}`;
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

async function loadAppointment(appointmentId: string) {
  return prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      patient: { select: { name: true, email: true } },
      doctor: { select: { name: true, email: true, doctorProfile: { select: { specialization: true } } } },
      invoice: true,
      prescription: { select: { diagnosis: true, _count: { select: { items: true } } } },
    },
  });
}
type LoadedAppointment = NonNullable<Awaited<ReturnType<typeof loadAppointment>>>;

/** A short plain email: greeting, a few lines, an optional button, sign-off. */
function compose(name: string, lines: string[], action?: { label: string; path: string }) {
  const link = action ? `${appUrl()}${action.path}` : undefined;
  const text = [`Hi ${name},`, "", ...lines, ...(link ? ["", `${action!.label}: ${link}`] : []), "", "HealthMatch Direct"].join("\n");
  // Explicit white card: some mail apps in dark mode would otherwise show dark text on black.
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2933;background:#ffffff;max-width:560px;padding:20px 24px;border:1px solid #e5e7eb;border-radius:8px">
<p>Hi ${escapeHtml(name)},</p>
${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n")}
${link ? `<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#0e7490;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${escapeHtml(action!.label)}</a></p>` : ""}
<p style="color:#6b7280;font-size:13px">HealthMatch Direct</p>
</div>`;
  return { text, html };
}

/** Who gets which email for each event. */
function messagesFor(event: AppointmentEvent, a: LoadedAppointment, actor?: "patient" | "doctor" | "admin") {
  const when = whenIST.format(a.dateTime);
  const doctor = /^dr\.?\s/i.test(a.doctor.name) ? a.doctor.name : `Dr. ${a.doctor.name}`;
  const specialty = a.doctor.doctorProfile?.specialization ? ` (${a.doctor.doctorProfile.specialization})` : "";
  const toPatient = (subject: string, lines: string[], action?: { label: string; path: string }) => ({ to: a.patient.email, subject, ...compose(a.patient.name, lines, action) });
  const toDoctor = (subject: string, lines: string[], action?: { label: string; path: string }) => ({ to: a.doctor.email, subject, ...compose(doctor, lines, action) });
  const patientAppointments = { label: "View your appointments", path: "/patient/appointments" };
  const doctorAppointments = { label: "Open your appointments", path: "/doctor/appointments" };

  switch (event) {
    case "requested":
      return [
        toPatient("Appointment requested", [`Your appointment request with ${doctor}${specialty} for ${when} has been sent.`, "You'll get another email when the doctor confirms it."], patientAppointments),
        toDoctor("New appointment request", [`${a.patient.name} has requested an appointment on ${when}.`, ...(a.reason ? [`Reason: ${a.reason}`] : []), "Please confirm or cancel it."], doctorAppointments),
      ];
    case "confirmed":
      return [toPatient("Appointment confirmed", [`${doctor}${specialty} has confirmed your appointment on ${when}.`], patientAppointments)];
    case "rescheduled":
      return [toDoctor("Appointment rescheduled", [`${a.patient.name} has moved their appointment to ${when}.`, "Please confirm the new time."], doctorAppointments)];
    case "cancelled":
      // Tell whoever didn't cancel it.
      if (actor === "patient") return [toDoctor("Appointment cancelled", [`${a.patient.name} has cancelled the appointment on ${when}.`])];
      if (actor === "doctor") return [toPatient("Appointment cancelled", [`${doctor} has cancelled your appointment on ${when}.`, "You can submit your symptoms again to book a new one."], patientAppointments)];
      return [
        toPatient("Appointment cancelled", [`Your appointment with ${doctor} on ${when} has been cancelled.`], patientAppointments),
        toDoctor("Appointment cancelled", [`The appointment with ${a.patient.name} on ${when} has been cancelled.`]),
      ];
    case "completed":
      if (!a.invoice) return [];
      return [toPatient(`Invoice ${formatInvoiceNumber(a.invoice.seq, a.invoice.issuedAt)}`, [`Thank you for your visit with ${doctor} on ${when}.`, `Your invoice for ${rupees(a.invoice.consultationFee)} is ready to download${a.invoice.status === "unpaid" ? " and pay" : ""}.`], patientAppointments)];
    case "prescription": {
      const items = a.prescription?._count.items ?? 0;
      return [toPatient("New prescription", [`${doctor} has written a prescription for your appointment on ${when}${items ? ` with ${items} medicine${items === 1 ? "" : "s"}` : ""}.`, ...(a.prescription?.diagnosis ? [`Diagnosis: ${a.prescription.diagnosis}`] : [])], { label: "View your prescriptions", path: "/patient/prescriptions" })];
    }
    case "paid":
      if (!a.invoice) return [];
      return [toPatient(`Payment received for ${formatInvoiceNumber(a.invoice.seq, a.invoice.issuedAt)}`, [`We received your payment of ${rupees(a.invoice.consultationFee)} for your consultation with ${doctor}.`, ...(a.invoice.razorpayPaymentId ? [`Payment reference: ${a.invoice.razorpayPaymentId}`] : []), "Your invoice now shows it as paid."], patientAppointments)];
    case "reminder":
      return [toPatient("Reminder: appointment tomorrow", [`This is a reminder of your appointment with ${doctor}${specialty} on ${when}.`], patientAppointments)];
  }
}

/** Sends the emails for an event right away (used by the reminder job, which runs outside a request). */
export async function sendAppointmentEmails(event: AppointmentEvent, appointmentId: string, actor?: "patient" | "doctor" | "admin"): Promise<number> {
  try {
    const appointment = await loadAppointment(appointmentId);
    if (!appointment) return 0;
    const results = await Promise.all(messagesFor(event, appointment, actor).map(sendEmail));
    return results.filter(Boolean).length;
  } catch (error) {
    console.error(`Could not send "${event}" emails:`, error instanceof Error ? error.message : error);
    return 0;
  }
}

/** Queues the emails for an event to be sent once the current request has finished. */
export function notifyAppointment(event: AppointmentEvent, appointmentId: string, actor?: "patient" | "doctor" | "admin"): void {
  after(() => sendAppointmentEmails(event, appointmentId, actor).then(() => undefined));
}
