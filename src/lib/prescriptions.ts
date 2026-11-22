import "server-only";
import type { Prisma } from "@prisma/client";
import type { Prescription } from "@/types";

// How a prescription is loaded (medicines in the order the doctor entered them) and
// turned into the app's Prescription type. Used by the appointment and prescription actions.

export const prescriptionInclude = {
  items: { orderBy: { position: "asc" } },
} satisfies Prisma.PrescriptionInclude;

export type PrescriptionRow = Prisma.PrescriptionGetPayload<{ include: typeof prescriptionInclude }>;

export function toPrescription(row: PrescriptionRow): Prescription {
  return {
    id: row.id,
    appointmentId: row.appointmentId,
    diagnosis: row.diagnosis ?? undefined,
    advice: row.advice ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: row.items.map((item) => ({
      id: item.id,
      medicine: item.medicine,
      dosage: item.dosage,
      frequency: item.frequency,
      durationDays: item.durationDays,
      instructions: item.instructions ?? undefined,
    })),
  };
}
