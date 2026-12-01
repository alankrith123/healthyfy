export type UserRole = 'patient' | 'doctor' | 'admin';

export interface User {
  id: string;
  email: string;
  password?: string; // Password will not be stored directly in client-side state after login
  name: string;
  role: UserRole;
}

export interface DoctorProfile {
  userId: string;
  specialization: string;
  availability?: string; // e.g., "Mon-Fri 9am-5pm"
  bio?: string;
  profilePictureUrl?: string;
  consultationFee?: number; // in whole rupees; the server uses 500 when a new profile doesn't set one
}

export interface PatientData {
  userId: string;
  symptomsLog: SymptomEntry[];
  assignedDoctorId?: string;
}

export interface SymptomEntry {
  id: string;
  date: string; // ISO date string
  symptoms: string;
  matchedSpecialist?: string;
}

export type AppointmentStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'rescheduled';

export interface Appointment {
  id: string;
  patientId: string;
  patientName?: string; // Denormalized for easier display
  doctorId: string;
  doctorName?: string; // Denormalized
  doctorSpecialization?: string; // Denormalized
  dateTime: string; // ISO date string
  status: AppointmentStatus;
  reason?: string; // Symptoms or reason for visit
  notes?: string; // Doctor's notes
  prescription?: Prescription; // Written by the doctor for this appointment, if any
  invoice?: InvoiceSummary; // Issued when the appointment is completed
}

export type InvoiceStatus = 'unpaid' | 'paid';

export interface InvoiceSummary {
  id: string;
  number: string; // e.g. "INV-2026-00042"
  consultationFee: number; // in whole rupees, as charged at the time
  status: InvoiceStatus;
  issuedAt: string; // ISO date string
  paidAt?: string; // ISO date string, once paid
}

/** One medicine line on a prescription. */
export interface PrescriptionItem {
  id?: string;
  medicine: string;
  dosage: string; // e.g. "500 mg" or "1 tablet"
  frequency: string; // e.g. "Twice a day"
  durationDays: number;
  instructions?: string; // e.g. "After food"
}

/** What a doctor fills in when writing or editing a prescription. */
export interface PrescriptionInput {
  diagnosis?: string;
  advice?: string; // general instructions: rest, diet, tests, when to come back
  items: PrescriptionItem[];
}

export interface Prescription extends PrescriptionInput {
  id: string;
  appointmentId: string;
  createdAt: string; // ISO date string
  updatedAt: string; // ISO date string
}

/** A prescription together with the appointment it belongs to, for history lists. */
export interface PrescriptionRecord extends Prescription {
  appointmentDateTime: string; // ISO date string
  reason?: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  doctorSpecialization?: string;
}
