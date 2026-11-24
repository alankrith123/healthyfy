// Demo data so the app can be tried straight away: run `npm run db:seed`.
// Safe to run more than once: existing demo rows are left as they are.
import { PrismaClient, type AppointmentStatus } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

// Demo logins (also listed in the README). Change or remove before using real data.
const ADMIN_PASSWORD = "adminpassword";
const DEMO_PASSWORD = "password123";

const doctors = [
  { id: "doc001", email: "cardio@healthmatch.direct", name: "Dr. Eve Heartwell", specialization: "Cardiologist", consultationFee: 800, bio: "Expert in heart-related issues.", availability: "Mon, Wed, Fri 9am-5pm" },
  { id: "doc002", email: "derma@healthmatch.direct", name: "Dr. Adam Skinnerton", specialization: "Dermatologist", consultationFee: 600, bio: "Specializes in skin conditions.", availability: "Tue, Thu 10am-6pm" },
  { id: "doc003", email: "gp@healthmatch.direct", name: "Dr. John Citizen", specialization: "General Physician", consultationFee: 500, bio: "Provides general medical care.", availability: "Mon-Fri 8am-4pm" },
  { id: "doc004", email: "alan@healthmatch.direct", name: "Dr. Alan Smith", specialization: "Neurologist", consultationFee: 700, bio: "Treats disorders of the brain and nerves.", availability: "Mon, Thu 11am-7pm" },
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
  d.setUTCHours(hour - 6, 30, 0, 0); // hour is India time (UTC+5:30), e.g. 10:00 IST = 04:30 UTC
  return d;
};

const appointments: { id: string; patientId: string; doctorId: string; dateTime: Date; status: AppointmentStatus; reason: string; notes?: string }[] = [
  { id: "appt001", patientId: "pat001", doctorId: "doc001", dateTime: at(-24, 10), status: "completed", reason: "Initial consultation for heart condition", notes: "Symptoms of hypertension. ECG shows normal rhythm. Started beta blockers." },
  { id: "appt002", patientId: "pat001", doctorId: "doc001", dateTime: at(-19, 14), status: "completed", reason: "Emergency visit for chest pain", notes: "Acute chest pain. ECG shows slight abnormality. Dosage increased." },
  { id: "appt003", patientId: "pat001", doctorId: "doc001", dateTime: at(3, 11), status: "confirmed", reason: "Follow-up: is the medication working?" },
  { id: "appt004", patientId: "pat002", doctorId: "doc001", dateTime: at(-20, 10), status: "completed", reason: "Consultation for palpitations", notes: "Palpitations and mild discomfort. Holter monitor recommended." },
  { id: "appt005", patientId: "pat002", doctorId: "doc001", dateTime: at(5, 9), status: "pending", reason: "Follow-up for Holter results" },
  { id: "appt006", patientId: "pat003", doctorId: "doc001", dateTime: at(-16, 13), status: "completed", reason: "Shortness of breath during exercise", notes: "Stress test scheduled." },
  { id: "appt007", patientId: "pat003", doctorId: "doc001", dateTime: at(7, 10), status: "confirmed", reason: "Review stress test results" },
];

// One prescription per completed appointment. Each item: [medicine, dosage, frequency, days, instructions?]
type ItemTuple = [string, string, string, number, string?];
const prescriptions: { appointmentId: string; diagnosis: string; advice: string; items: ItemTuple[] }[] = [
  {
    appointmentId: "appt001",
    diagnosis: "Stage 1 hypertension",
    advice: "Check blood pressure every morning and keep a log. Cut down on salt. Come back in 2 weeks.",
    items: [
      ["Metoprolol", "25 mg", "Once a day", 14, "In the morning, after breakfast"],
      ["Aspirin", "75 mg", "Once a day", 14, "After dinner"],
    ],
  },
  {
    appointmentId: "appt002",
    diagnosis: "Hypertension with episodic chest pain",
    advice: "Go to the emergency room if chest pain lasts more than 15 minutes. Avoid heavy exercise until the follow-up.",
    items: [
      ["Metoprolol", "50 mg", "Once a day", 30, "In the morning, after breakfast"],
      ["Aspirin", "75 mg", "Once a day", 30, "After dinner"],
      ["Nitroglycerin", "0.4 mg", "When needed", 30, "One tablet under the tongue for chest pain"],
    ],
  },
  {
    appointmentId: "appt004",
    diagnosis: "Palpitations, cause under investigation",
    advice: "Wear the Holter monitor for 24 hours and note the time of any palpitations. Avoid caffeine.",
    items: [["Propranolol", "10 mg", "Twice a day", 7, "Skip a dose if you feel dizzy"]],
  },
  {
    appointmentId: "appt006",
    diagnosis: "Exertional breathlessness",
    advice: "Treadmill stress test booked. No caffeine for 12 hours before the test; wear comfortable shoes.",
    items: [],
  },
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
        doctorProfile: { create: { specialization: d.specialization, consultationFee: d.consultationFee, bio: d.bio, availability: d.availability, profilePictureUrl: "https://placehold.co/100x100.png" } },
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

  for (const rx of prescriptions) {
    // Only add a demo prescription where the appointment has none yet.
    const existing = await prisma.prescription.findUnique({ where: { appointmentId: rx.appointmentId }, select: { id: true } });
    if (existing) continue;
    await prisma.prescription.create({
      data: {
        appointmentId: rx.appointmentId,
        diagnosis: rx.diagnosis,
        advice: rx.advice,
        items: {
          create: rx.items.map(([medicine, dosage, frequency, durationDays, instructions], position) => ({
            position, medicine, dosage, frequency, durationDays, instructions,
          })),
        },
      },
    });
  }

  // Completed demo appointments get an invoice at their doctor's fee, numbered oldest first.
  const feeByDoctor = new Map(doctors.map((d) => [d.id, d.consultationFee]));
  const completed = appointments.filter((a) => a.status === "completed").sort((a, b) => a.dateTime.getTime() - b.dateTime.getTime());
  for (const appt of completed) {
    await prisma.invoice.upsert({
      where: { appointmentId: appt.id },
      update: {},
      create: { appointmentId: appt.id, consultationFee: feeByDoctor.get(appt.doctorId) ?? 500, issuedAt: appt.dateTime },
    });
  }

  const counts = await Promise.all([prisma.user.count(), prisma.appointment.count(), prisma.prescription.count(), prisma.invoice.count()]);
  console.log(`Seeded: ${counts[0]} users, ${counts[1]} appointments, ${counts[2]} prescriptions, ${counts[3]} invoices.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
