"use server";

// Server-side data layer. Every function here is a Next.js server action: it runs on the
// server, reads and writes PostgreSQL through Prisma, and checks who is calling before
// returning or changing anything. The function names match the old browser-only version,
// so pages only had to start awaiting them.

import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser, AuthError } from "@/lib/auth/session";
import { addLog } from "@/lib/logs";
import { prescriptionInclude, toPrescription } from "@/lib/prescriptions";
import { ensureInvoice, toInvoiceSummary } from "@/lib/invoices";
import { MAX_CONSULTATION_FEE } from "@/lib/money";
import { notifyAppointment } from "@/lib/notifications";
import type { Appointment, AppointmentStatus, DoctorProfile, PatientData, User, UserRole } from "@/types";

// ---------- mapping database rows to the app's types ----------

const publicUserSelect = { id: true, email: true, name: true, role: true } as const;

type DoctorProfileRow = Prisma.DoctorProfileGetPayload<object>;
const toDoctorProfile = (row: DoctorProfileRow): DoctorProfile => ({
  userId: row.userId,
  specialization: row.specialization,
  availability: row.availability ?? undefined,
  bio: row.bio ?? undefined,
  profilePictureUrl: row.profilePictureUrl ?? undefined,
  consultationFee: row.consultationFee,
});

const patientInclude = { symptoms: { orderBy: { date: "asc" } } } satisfies Prisma.PatientProfileInclude;
type PatientRow = Prisma.PatientProfileGetPayload<{ include: typeof patientInclude }>;
const toPatientData = (row: PatientRow): PatientData => ({
  userId: row.userId,
  assignedDoctorId: row.assignedDoctorId ?? undefined,
  symptomsLog: row.symptoms.map((s) => ({
    id: s.id,
    date: s.date.toISOString(),
    symptoms: s.symptoms,
    matchedSpecialist: s.matchedSpecialist ?? undefined,
  })),
});

const appointmentInclude = {
  patient: { select: { name: true } },
  doctor: { select: { name: true, doctorProfile: { select: { specialization: true } } } },
  prescription: { include: prescriptionInclude },
  invoice: true,
} satisfies Prisma.AppointmentInclude;
type AppointmentRow = Prisma.AppointmentGetPayload<{ include: typeof appointmentInclude }>;
const toAppointment = (row: AppointmentRow): Appointment => ({
  id: row.id,
  patientId: row.patientId,
  patientName: row.patient.name,
  doctorId: row.doctorId,
  doctorName: row.doctor.name,
  doctorSpecialization: row.doctor.doctorProfile?.specialization,
  dateTime: row.dateTime.toISOString(),
  status: row.status,
  reason: row.reason ?? undefined,
  notes: row.notes ?? undefined,
  prescription: row.prescription ? toPrescription(row.prescription) : undefined,
  invoice: row.invoice ? toInvoiceSummary(row.invoice) : undefined,
});

const STATUSES: AppointmentStatus[] = ["pending", "confirmed", "cancelled", "completed", "rescheduled"];

function parseDate(value: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("Invalid date.");
  return date;
}

function cleanText(value: string | undefined, max = 5000): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

// ---------- users ----------

export async function findUserByEmail(email: string): Promise<User | undefined> {
  await requireUser("admin");
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: publicUserSelect });
  return user ?? undefined;
}

/** Patients can look up themselves and doctors; doctors can look up patients and doctors; admins anyone. */
export async function findUserById(userId: string): Promise<User | undefined> {
  const viewer = await requireUser();
  const user = await prisma.user.findUnique({ where: { id: userId }, select: publicUserSelect });
  if (!user) return undefined;
  if (viewer.role === "admin" || user.id === viewer.id) return user;
  if (viewer.role === "patient") return user.role === "doctor" ? user : undefined;
  return user.role === "admin" ? undefined : user; // doctor viewer
}

export async function getUsers(role?: UserRole): Promise<User[]> {
  const viewer = await requireUser();
  const allowed: UserRole[] =
    viewer.role === "admin" ? ["patient", "doctor", "admin"] : viewer.role === "doctor" ? ["patient", "doctor"] : ["doctor"];
  const roles = role ? allowed.filter((r) => r === role) : allowed;
  if (roles.length === 0) return [];
  return prisma.user.findMany({ where: { role: { in: roles } }, select: publicUserSelect, orderBy: { name: "asc" } });
}

/** Admin only: create a user. A password is required; it is stored hashed. */
export async function addUser(user: Omit<User, "id">): Promise<User> {
  const admin = await requireUser("admin");
  const email = user.email.trim().toLowerCase();
  if (!user.password || user.password.length < 6) throw new Error("Password must be at least 6 characters.");
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw new Error("An account with this email already exists.");
  }
  const created = await prisma.user.create({
    data: {
      name: user.name.trim(),
      email,
      role: user.role,
      passwordHash: await bcrypt.hash(user.password, 10),
      ...(user.role === "patient" ? { patientProfile: { create: {} } } : {}),
    },
    select: publicUserSelect,
  });
  await addLog(`Admin created ${created.role} account: ${created.name}`, admin.id);
  return created;
}

/** Admins can edit anyone (including a new password); users can edit their own name and email. Roles never change here. */
export async function updateUser(updatedUser: User): Promise<void> {
  const viewer = await requireUser();
  if (viewer.role !== "admin" && viewer.id !== updatedUser.id) throw new AuthError("You can only edit your own account.");
  const data: Prisma.UserUpdateInput = {
    name: updatedUser.name.trim(),
    email: updatedUser.email.trim().toLowerCase(),
  };
  if (viewer.role === "admin" && updatedUser.password) {
    if (updatedUser.password.length < 6) throw new Error("Password must be at least 6 characters.");
    data.passwordHash = await bcrypt.hash(updatedUser.password, 10);
  }
  await prisma.user.update({ where: { id: updatedUser.id }, data });
}

/** Admin only. Deleting a user also deletes their profile and appointments (database cascade). */
export async function removeUser(userId: string): Promise<void> {
  const admin = await requireUser("admin");
  if (userId === admin.id) throw new Error("You can't delete your own admin account.");
  const removed = await prisma.user.delete({ where: { id: userId }, select: { name: true, role: true } });
  await addLog(`Admin deleted ${removed.role} account: ${removed.name}`, admin.id);
}

// ---------- doctor profiles ----------

export async function getDoctorProfile(userId: string): Promise<DoctorProfile | undefined> {
  await requireUser();
  const row = await prisma.doctorProfile.findUnique({ where: { userId } });
  return row ? toDoctorProfile(row) : undefined;
}

export async function getAllDoctorProfiles(): Promise<DoctorProfile[]> {
  await requireUser();
  return (await prisma.doctorProfile.findMany()).map(toDoctorProfile);
}

export async function getDoctorsBySpecialization(specialization: string): Promise<DoctorProfile[]> {
  await requireUser();
  const rows = await prisma.doctorProfile.findMany({
    where: { specialization: { equals: specialization, mode: "insensitive" } },
  });
  return rows.map(toDoctorProfile);
}

function doctorProfileData(profile: DoctorProfile) {
  // Left out when not given, so a new profile gets the default fee and an existing one keeps its own.
  let consultationFee: number | undefined;
  if (profile.consultationFee !== undefined && profile.consultationFee !== null) {
    consultationFee = Number(profile.consultationFee);
    if (!Number.isInteger(consultationFee) || consultationFee < 0 || consultationFee > MAX_CONSULTATION_FEE) {
      throw new Error(`Consultation fee must be a whole number of rupees between 0 and ${MAX_CONSULTATION_FEE}.`);
    }
  }
  return {
    specialization: profile.specialization.trim(),
    availability: cleanText(profile.availability, 200),
    bio: cleanText(profile.bio, 2000),
    profilePictureUrl: cleanText(profile.profilePictureUrl, 500),
    consultationFee,
  };
}

export async function addDoctorProfile(profile: DoctorProfile): Promise<void> {
  await requireUser("admin");
  const data = doctorProfileData(profile);
  await prisma.doctorProfile.upsert({ where: { userId: profile.userId }, create: { userId: profile.userId, ...data }, update: data });
}

export async function updateDoctorProfile(updatedProfile: DoctorProfile): Promise<void> {
  const viewer = await requireUser("admin", "doctor");
  if (viewer.role === "doctor" && viewer.id !== updatedProfile.userId) throw new AuthError("You can only edit your own profile.");
  const data = doctorProfileData(updatedProfile);
  await prisma.doctorProfile.upsert({
    where: { userId: updatedProfile.userId },
    create: { userId: updatedProfile.userId, ...data },
    update: data,
  });
}

// ---------- patient data ----------

export async function getPatientData(userId: string): Promise<PatientData | undefined> {
  const viewer = await requireUser();
  if (viewer.role === "patient" && viewer.id !== userId) return undefined;
  const row = await prisma.patientProfile.findUnique({ where: { userId }, include: patientInclude });
  return row ? toPatientData(row) : undefined;
}

/** Doctor only: the patients assigned to the calling doctor, with their symptom logs (one query). */
export async function getAssignedPatients(): Promise<{ user: User; data: PatientData }[]> {
  const doctor = await requireUser("doctor");
  const rows = await prisma.patientProfile.findMany({
    where: { assignedDoctorId: doctor.id },
    include: { ...patientInclude, user: { select: publicUserSelect } },
    orderBy: { user: { name: "asc" } },
  });
  return rows.map((row) => ({ user: row.user, data: toPatientData(row) }));
}

export async function addPatientData(data: PatientData): Promise<void> {
  const viewer = await requireUser("admin", "patient");
  if (viewer.role === "patient" && viewer.id !== data.userId) throw new AuthError("You can only edit your own data.");
  await prisma.patientProfile.upsert({ where: { userId: data.userId }, create: { userId: data.userId }, update: {} });
  await updatePatientData(data);
}

/**
 * Saves a patient's assigned doctor and any new symptom-log entries. Existing entries are
 * never deleted or rewritten. The patient themselves or an admin can call it.
 */
export async function updatePatientData(updatedData: PatientData): Promise<void> {
  const viewer = await requireUser("admin", "patient");
  if (viewer.role === "patient" && viewer.id !== updatedData.userId) throw new AuthError("You can only edit your own data.");

  const assignedDoctorId = updatedData.assignedDoctorId || null;
  if (assignedDoctorId) {
    const doctor = await prisma.user.findUnique({ where: { id: assignedDoctorId }, select: { role: true } });
    if (doctor?.role !== "doctor") throw new Error("The assigned doctor doesn't exist.");
  }

  await prisma.$transaction([
    prisma.patientProfile.upsert({
      where: { userId: updatedData.userId },
      create: { userId: updatedData.userId, assignedDoctorId },
      update: { assignedDoctorId },
    }),
    prisma.symptomEntry.createMany({
      data: (updatedData.symptomsLog ?? []).slice(-200).map((entry) => ({
        id: String(entry.id).slice(0, 100),
        patientId: updatedData.userId,
        date: parseDate(entry.date),
        symptoms: String(entry.symptoms).slice(0, 5000),
        matchedSpecialist: cleanText(entry.matchedSpecialist, 100),
      })),
      skipDuplicates: true, // entries already saved keep their original content
    }),
  ]);
}

// ---------- appointments ----------

/** Patients only ever see their own appointments, doctors only theirs; admins can filter freely. */
export async function getAppointments(filters?: {
  patientId?: string;
  doctorId?: string;
  status?: Appointment["status"];
}): Promise<Appointment[]> {
  const viewer = await requireUser();
  const where: Prisma.AppointmentWhereInput = {
    patientId: filters?.patientId,
    doctorId: filters?.doctorId,
    status: filters?.status,
  };
  if (viewer.role === "patient") where.patientId = viewer.id;
  if (viewer.role === "doctor") where.doctorId = viewer.id;
  const rows = await prisma.appointment.findMany({ where, include: appointmentInclude, orderBy: { dateTime: "asc" } });
  return rows.map(toAppointment);
}

async function loadOwnAppointment(appointmentId: string, viewer: User): Promise<AppointmentRow> {
  const row = await prisma.appointment.findUnique({ where: { id: appointmentId }, include: appointmentInclude });
  if (!row) throw new Error("Appointment not found.");
  const isParticipant = row.patientId === viewer.id || row.doctorId === viewer.id;
  if (viewer.role !== "admin" && !isParticipant) throw new AuthError("This isn't your appointment.");
  return row;
}

export async function getAppointmentById(appointmentId: string): Promise<Appointment | undefined> {
  const viewer = await requireUser();
  try {
    return toAppointment(await loadOwnAppointment(appointmentId, viewer));
  } catch {
    return undefined;
  }
}

export async function addAppointment(appointment: Omit<Appointment, "id">): Promise<Appointment> {
  const viewer = await requireUser();
  if (viewer.role === "patient" && appointment.patientId !== viewer.id) throw new AuthError("You can only book for yourself.");
  if (viewer.role === "doctor" && appointment.doctorId !== viewer.id) throw new AuthError("You can only add your own appointments.");

  const [patient, doctor] = await Promise.all([
    prisma.user.findUnique({ where: { id: appointment.patientId }, select: { role: true } }),
    prisma.user.findUnique({ where: { id: appointment.doctorId }, select: { role: true } }),
  ]);
  if (patient?.role !== "patient" || doctor?.role !== "doctor") throw new Error("Unknown patient or doctor.");

  const status = STATUSES.includes(appointment.status) ? appointment.status : "pending";
  const created = await prisma.appointment.create({
    data: {
      patientId: appointment.patientId,
      doctorId: appointment.doctorId,
      dateTime: parseDate(appointment.dateTime),
      status: viewer.role === "patient" ? "pending" : status, // patients request; the doctor confirms
      reason: cleanText(appointment.reason),
      notes: viewer.role === "patient" ? null : cleanText(appointment.notes),
    },
    include: appointmentInclude,
  });
  await addLog(`Appointment booked: ${created.patient.name} with ${created.doctor.name}`, viewer.id);
  if (created.status === "pending") notifyAppointment("requested", created.id);
  if (created.status === "completed") {
    return toAppointment({ ...created, invoice: await ensureInvoice(created.id) });
  }
  return toAppointment(created);
}

/**
 * Doctors and admins can change everything; patients can only reschedule, cancel or
 * edit the reason (never the doctor's notes). Prescriptions are saved separately, through
 * savePrescription in src/lib/actions/prescriptions.ts.
 */
export async function updateAppointment(updatedAppointment: Appointment): Promise<void> {
  const viewer = await requireUser();
  const existing = await loadOwnAppointment(updatedAppointment.id, viewer);
  if (!STATUSES.includes(updatedAppointment.status)) throw new Error("Invalid status.");

  const data: Prisma.AppointmentUpdateInput = {
    dateTime: parseDate(updatedAppointment.dateTime),
    reason: cleanText(updatedAppointment.reason),
  };
  if (viewer.role === "patient") {
    const patientStatuses: AppointmentStatus[] = ["pending", "cancelled", "rescheduled"];
    if (updatedAppointment.status !== existing.status && !patientStatuses.includes(updatedAppointment.status)) {
      throw new AuthError("Only the doctor can confirm or complete an appointment.");
    }
    data.status = updatedAppointment.status;
  } else {
    data.status = updatedAppointment.status;
    data.notes = cleanText(updatedAppointment.notes);
  }
  // Only admins can move an appointment to a different patient or doctor.
  if (viewer.role === "admin" && (updatedAppointment.patientId !== existing.patientId || updatedAppointment.doctorId !== existing.doctorId)) {
    const [patient, doctor] = await Promise.all([
      prisma.user.findUnique({ where: { id: updatedAppointment.patientId }, select: { role: true } }),
      prisma.user.findUnique({ where: { id: updatedAppointment.doctorId }, select: { role: true } }),
    ]);
    if (patient?.role !== "patient" || doctor?.role !== "doctor") throw new Error("Unknown patient or doctor.");
    data.patient = { connect: { id: updatedAppointment.patientId } };
    data.doctor = { connect: { id: updatedAppointment.doctorId } };
  }
  const timeChanged = (data.dateTime as Date).getTime() !== existing.dateTime.getTime();
  if (timeChanged) data.reminderSentAt = null; // a new time gets its own reminder
  await prisma.appointment.update({ where: { id: existing.id }, data });
  if (data.status !== existing.status) {
    await addLog(`Appointment ${existing.patient.name} / ${existing.doctor.name}: ${existing.status} → ${data.status}`, viewer.id);
  }
  // Completing an appointment issues its invoice (at the doctor's fee right now).
  if (data.status === "completed") await ensureInvoice(existing.id);

  // Emails, sent after the response so they never slow the page down.
  const statusChanged = data.status !== existing.status;
  if (statusChanged && data.status === "confirmed") notifyAppointment("confirmed", existing.id);
  else if (statusChanged && data.status === "cancelled") notifyAppointment("cancelled", existing.id, viewer.role);
  else if (statusChanged && data.status === "completed") notifyAppointment("completed", existing.id);
  else if (viewer.role === "patient" && timeChanged && data.status !== "cancelled") notifyAppointment("rescheduled", existing.id);
}

export async function cancelAppointment(appointmentId: string): Promise<void> {
  const viewer = await requireUser();
  const existing = await loadOwnAppointment(appointmentId, viewer);
  await prisma.appointment.update({ where: { id: existing.id }, data: { status: "cancelled" } });
  await addLog(`Appointment cancelled: ${existing.patient.name} with ${existing.doctor.name}`, viewer.id);
  if (existing.status !== "cancelled") notifyAppointment("cancelled", existing.id, viewer.role);
}
