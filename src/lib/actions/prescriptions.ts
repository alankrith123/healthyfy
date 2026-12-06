"use server";

// Prescriptions: one per appointment, made of medicine lines. Only the appointment's own
// doctor (or an admin) can write one; patients can read their own.

import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { addLog } from "@/lib/logs";
import { notifyAppointment } from "@/lib/notifications";
import { prescriptionInclude, toPrescription } from "@/lib/prescriptions";
import { PRESCRIPTION_LIMITS as LIMITS } from "@/lib/prescription-options";
import type { Prescription, PrescriptionInput, PrescriptionRecord } from "@/types";

export type SavePrescriptionResult = { prescription: Prescription; error?: undefined } | { prescription?: undefined; error: string };

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => value || null);

const itemSchema = z.object({
  medicine: z.string().trim().min(1, "Each medicine needs a name.").max(LIMITS.medicine),
  dosage: z.string().trim().min(1, "Each medicine needs a dosage.").max(LIMITS.dosage),
  frequency: z.string().trim().min(1, "Each medicine needs a frequency.").max(LIMITS.frequency),
  durationDays: z.coerce
    .number({ invalid_type_error: "Duration must be a number of days." })
    .int("Duration must be a whole number of days.")
    .min(1, "Duration must be at least 1 day.")
    .max(LIMITS.maxDurationDays, `Duration can't be longer than ${LIMITS.maxDurationDays} days.`),
  instructions: optionalText(LIMITS.instructions),
});

const prescriptionSchema = z
  .object({
    diagnosis: optionalText(LIMITS.diagnosis),
    advice: optionalText(LIMITS.advice),
    items: z.array(itemSchema).max(LIMITS.maxItems, `A prescription can have at most ${LIMITS.maxItems} medicines.`),
  })
  .refine((value) => value.items.length > 0 || value.advice, {
    message: "Add at least one medicine, or write some advice.",
  });

/** Create or replace the prescription for an appointment. Returns a readable error instead of throwing. */
export async function savePrescription(appointmentId: string, input: PrescriptionInput): Promise<SavePrescriptionResult> {
  const viewer = await requireUser("doctor", "admin");

  const parsed = prescriptionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid prescription." };

  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    select: { doctorId: true, status: true, patient: { select: { name: true } } },
  });
  if (!appointment) return { error: "Appointment not found." };
  if (viewer.role === "doctor" && appointment.doctorId !== viewer.id) return { error: "This isn't your appointment." };
  if (appointment.status === "cancelled") return { error: "A cancelled appointment can't have a prescription." };

  const { diagnosis, advice, items } = parsed.data;
  const itemRows = items.map((item, position) => ({ ...item, position }));

  // Replace the medicine lines in one transaction, so a failure can't leave half a prescription.
  const saved = await prisma.$transaction(async (tx) => {
    const prescription = await tx.prescription.upsert({
      where: { appointmentId },
      create: { appointmentId, diagnosis, advice },
      update: { diagnosis, advice },
      select: { id: true },
    });
    await tx.prescriptionItem.deleteMany({ where: { prescriptionId: prescription.id } });
    if (itemRows.length > 0) {
      await tx.prescriptionItem.createMany({ data: itemRows.map((item) => ({ ...item, prescriptionId: prescription.id })) });
    }
    return tx.prescription.findUniqueOrThrow({ where: { id: prescription.id }, include: prescriptionInclude });
  });

  notifyAppointment("prescription", appointmentId);
  await addLog(`Prescription saved for ${appointment.patient.name} (${items.length} medicine${items.length === 1 ? "" : "s"})`, viewer.id);
  return { prescription: toPrescription(saved) };
}

export async function deletePrescription(appointmentId: string): Promise<void> {
  const viewer = await requireUser("doctor", "admin");
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    select: { doctorId: true, patient: { select: { name: true } } },
  });
  if (!appointment) throw new Error("Appointment not found.");
  if (viewer.role === "doctor" && appointment.doctorId !== viewer.id) throw new Error("This isn't your appointment.");
  const { count } = await prisma.prescription.deleteMany({ where: { appointmentId } });
  if (count > 0) await addLog(`Prescription removed for ${appointment.patient.name}`, viewer.id);
}

/**
 * Prescription history, newest appointment first. Patients get their own, doctors the ones
 * they wrote (optionally for one patient), admins everything.
 */
export async function getPrescriptions(filters?: { patientId?: string }): Promise<PrescriptionRecord[]> {
  const viewer = await requireUser();
  const appointmentWhere: Prisma.AppointmentWhereInput = { patientId: filters?.patientId };
  if (viewer.role === "patient") appointmentWhere.patientId = viewer.id;
  if (viewer.role === "doctor") appointmentWhere.doctorId = viewer.id;

  const rows = await prisma.prescription.findMany({
    where: { appointment: appointmentWhere },
    include: {
      ...prescriptionInclude,
      appointment: {
        select: {
          dateTime: true,
          reason: true,
          patientId: true,
          doctorId: true,
          patient: { select: { name: true } },
          doctor: { select: { name: true, doctorProfile: { select: { specialization: true } } } },
        },
      },
    },
    orderBy: { appointment: { dateTime: "desc" } },
  });

  return rows.map((row) => ({
    ...toPrescription(row),
    appointmentDateTime: row.appointment.dateTime.toISOString(),
    reason: row.appointment.reason ?? undefined,
    patientId: row.appointment.patientId,
    patientName: row.appointment.patient.name,
    doctorId: row.appointment.doctorId,
    doctorName: row.appointment.doctor.name,
    doctorSpecialization: row.appointment.doctor.doctorProfile?.specialization,
  }));
}
