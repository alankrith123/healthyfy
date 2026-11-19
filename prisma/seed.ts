// Demo data so the app can be tried straight away: run `npm run db:seed`.
// Safe to run more than once: existing demo rows are left as they are.
import { PrismaClient, type AppointmentStatus } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

// Demo logins (also listed in the README). Change or remove before using real data.
const ADMIN_PASSWORD = "adminpassword";
const DEMO_PASSWORD = "password123";

const doctors = [
  { id: "doc001", email: "cardio@healthmatch.direct", name: "Dr. Eve Heartwell", specialization: "Cardiologist", bio: "Expert in heart-related issues.", availability: "Mon, Wed, Fri 9am-5pm" },
  { id: "doc002", email: "derma@healthmatch.direct", name: "Dr. Adam Skinnerton", specialization: "Dermatologist", bio: "Specializes in skin conditions.", availability: "Tue, Thu 10am-6pm" },
  { id: "doc003", email: "gp@healthmatch.direct", name: "Dr. John Citizen", specialization: "General Physician", bio: "Provides general medical care.", availability: "Mon-Fri 8am-4pm" },
  { id: "doc004", email: "alan@healthmatch.direct", name: "Dr. Alan Smith", specialization: "Neurologist", bio: "Treats disorders of the brain and nerves.", availability: "Mon, Thu 11am-7pm" },
];

const patients = [
  { id: "pat001", email: "patient@healthmatch.direct", name: "Sarah Johnson" },
  { id: "pat002", email: "james@healthmatch.direct", name: "James Carter" },
  { id: "pat003", email: "linda@healthmatch.direct", name: "Linda Martinez" },
];

const symptoms = [
  { id: "sym001", patientId: "pat001", date: "2026-11-15T10:00:00Z", symptoms: "Chest pain, shortness of breath, elevated blood pressure", matchedSpecialist: "Cardiologist" },
  { id: "sym002", patientId: "pat001", date: "2026-11-20T14:30:00Z", symptoms: "Acute chest pain, dizziness", matchedSpecialist: "Cardiologist" },
  { id: "sym003", patientId: "pat002", date: "2026-11-18T09:00:00Z", symptoms: "Palpitations, mild chest discomfort", matchedSpecialist: "Cardiologist" },
  { id: "sym004", patientId: "pat003", date: "2026-11-22T11:30:00Z", symptoms: "Shortness of breath during exercise", matchedSpecialist: "Cardiologist" },
];

// Dates are relative to "now" so there are always upcoming and past appointments to look at.
const day = 24 * 60 * 60 * 1000;
const at = (offsetDays: number, hour: number) => {
  const d = new Date(Date.now() + offsetDays * day);
  d.setUTCHours(hour - 5, 30, 0, 0); // hour is India time (UTC+5:30)
  return d;
};

const appointments: { id: string; patientId: string; doctorId: string; dateTime: Date; status: AppointmentStatus; reason: string; notes?: string; prescription?: string }[] = [
  { id: "appt001", patientId: "pat001", doctorId: "doc001", dateTime: at(-24, 10), status: "completed", reason: "Initial consultation for heart condition", notes: "Symptoms of hypertension. ECG shows normal rhythm. Started beta blockers.", prescription: "Metoprolol 25mg, once daily" },
  { id: "appt002", patientId: "pat001", doctorId: "doc001", dateTime: at(-19, 14), status: "completed", reason: "Emergency visit for chest pain", notes: "Acute chest pain. ECG shows slight abnormality. Dosage increased.", prescription: "Metoprolol 50mg, once daily" },
  { id: "appt003", patientId: "pat001", doctorId: "doc001", dateTime: at(3, 11), status: "confirmed", reason: "Follow-up: is the medication working?" },
  { id: "appt004", patientId: "pat002", doctorId: "doc001", dateTime: at(-20, 10), status: "completed", reason: "Consultation for palpitations", notes: "Palpitations and mild discomfort. Holter monitor recommended.", prescription: "24-hour Holter monitor" },
  { id: "appt005", patientId: "pat002", doctorId: "doc001", dateTime: at(5, 9), status: "pending", reason: "Follow-up for Holter results" },
  { id: "appt006", patientId: "pat003", doctorId: "doc001", dateTime: at(-16, 13), status: "completed", reason: "Shortness of breath during exercise", notes: "Stress test scheduled.", prescription: "Treadmill stress test" },
  { id: "appt007", patientId: "pat003", doctorId: "doc001", dateTime: at(7, 10), status: "confirmed", reason: "Review stress test results" },
];

async function main() {
  const [adminHash, demoHash] = await Promise.all([bcrypt.hash(ADMIN_PASSWORD, 10), bcrypt.hash(DEMO_PASSWORD, 10)]);

  await prisma.user.upsert({
    where: { email: "admin@healthmatch.direct" },
    update: {},
    create: { id: "admin001", email: "admin@healthmatch.direct", name: "Admin User", role: "admin", passwordHash: adminHash },
  });

  for (const d of doctors) {
    await prisma.user.upsert({
      where: { email: d.email },
      update: {},
      create: {
        id: d.id, email: d.email, name: d.name, role: "doctor", passwordHash: demoHash,
        doctorProfile: { create: { specialization: d.specialization, bio: d.bio, availability: d.availability, profilePictureUrl: "https://placehold.co/100x100.png" } },
      },
    });
  }

  for (const p of patients) {
    await prisma.user.upsert({
      where: { email: p.email },
      update: {},
      create: { id: p.id, email: p.email, name: p.name, role: "patient", passwordHash: demoHash, patientProfile: { create: { assignedDoctorId: "doc001" } } },
    });
  }

  await prisma.symptomEntry.createMany({
    data: symptoms.map((s) => ({ ...s, date: new Date(s.date) })),
    skipDuplicates: true,
  });
  await prisma.appointment.createMany({ data: appointments, skipDuplicates: true });

  const counts = await Promise.all([prisma.user.count(), prisma.appointment.count()]);
  console.log(`Seeded: ${counts[0]} users, ${counts[1]} appointments.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
