# Healthyfy

A healthcare portal with three kinds of users. Patients describe their symptoms and are matched to the right kind of specialist by AI, then manage appointments, prescriptions and invoices. Doctors run their appointments and write prescriptions. Admins manage doctors, patients and appointments.

Inside the app the product is called **HealthMatch Direct**.

> This is a portfolio project with demo data. It is not meant for real medical use.

## Screenshots

| | |
|---|---|
| ![AI specialist matching](docs/screenshots/ai-specialist-match.png) <br> **Symptoms in, specialist out.** Gemini reads the symptoms, suggests a specialist, and an appointment is requested with a matching doctor. | ![Prescription form](docs/screenshots/doctor-prescription-form.png) <br> **Prescriptions.** Doctors add medicines with dosage, frequency and duration. |
| ![Patient prescriptions](docs/screenshots/patient-prescriptions.png) <br> **Prescription history** for the patient. | ![Invoice PDF](docs/screenshots/invoice-pdf.png) <br> **Invoice PDF**, generated on the server when an appointment is completed. |
| ![Patient invoices](docs/screenshots/patient-invoices.png) <br> **Paying an invoice** online with Razorpay; paid and unpaid invoices are labelled. | ![Doctor appointments](docs/screenshots/doctor-appointments.png) <br> **Doctor's appointments:** confirm, cancel, add notes, mark completed. |
| ![Admin doctors](docs/screenshots/admin-doctors.png) <br> **Admin:** manage doctors and their consultation fees. | |

## Features

**Patients**
- Describe symptoms in plain words; Google Gemini suggests the type of specialist and gives first advice
- An appointment is requested automatically with a doctor of that specialty
- Reschedule or cancel appointments
- See every prescription written for them: diagnosis, medicines, dosage, duration, advice
- Download a PDF invoice for each completed appointment
- Pay an invoice online through Razorpay

**Doctors**
- Confirm, cancel and complete appointments, and add diagnostic notes
- See assigned patients with their symptom history
- Write, edit and delete prescriptions
- Edit their own profile, availability and consultation fee

**Admins**
- Add, edit and remove doctors; remove patients
- Reassign a patient to another doctor, and edit any appointment
- System log of logins, signups, appointment changes and prescriptions

## How it is built

| Area | What is used |
|---|---|
| Framework | Next.js 15 (App Router, Server Actions), React 18, TypeScript |
| UI | Tailwind CSS, Radix UI components (shadcn/ui), react-hook-form |
| Database | PostgreSQL with Prisma (migrations and a seed script) |
| Login | Passwords hashed with bcrypt; a signed JWT kept in an httpOnly cookie (jose) |
| Validation | zod, on the server |
| AI | Google Gemini API |
| PDF | pdf-lib |
| Payments | Razorpay Checkout and REST API |

A few things worth pointing out:

- **Permissions are checked on the server, twice.** Middleware keeps each role inside its own area (`/patient`, `/doctor`, `/admin`), and every server action checks again who is calling. A patient can only read their own records; a doctor can only touch their own appointments and prescriptions.
- **Invoices don't change after they are issued.** The consultation fee is copied onto the invoice when the appointment is completed, so a doctor changing their fee later doesn't alter old invoices.
- **Schema changes keep existing data.** For example, the migration that introduced structured prescriptions copies the old free-text prescriptions into the new tables before removing the old column.
- **A payment only counts after the server has verified it.** The amount comes from the invoice in the database, never from the browser, and an invoice is marked paid only when Razorpay's signature on the payment checks out against the secret key.
- **The AI call has a fallback.** Models are tried in order with a time limit, so a retired or overloaded model doesn't break symptom matching. If none answers, the patient is sent to a general physician.

## Running it locally

You need Node.js 20 or newer and a PostgreSQL database. A free [Neon](https://neon.tech) database works well.

```bash
git clone https://github.com/alankrith123/healthyfy.git
cd healthyfy
npm install
cp .env.example .env.local    # then fill in the values below
npm run db:deploy             # create the tables
npm run db:seed               # add demo doctors, patients and appointments
npm run dev
```

Open http://localhost:9002.

### Environment variables (`.env.local`)

| Variable | What it is |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. On Neon, use the pooled one. |
| `DIRECT_URL` | Direct connection string, used for migrations. On Neon it is the same string without `-pooler` in the host. For a local database, use the same value as `DATABASE_URL`. |
| `SESSION_SECRET` | Any random string of 32 or more characters. It signs the login cookie. |
| `GOOGLE_API_KEY` | A Google AI Studio key, for symptom matching. |
| `GEMINI_MODEL` | Optional. A Gemini model name to try first. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Optional. Razorpay API keys; use Test Mode keys (`rzp_test_...`) so no real money moves. Without them the Pay button is hidden. |

### Demo logins

Available after `npm run db:seed`:

| Role | Email | Password |
|---|---|---|
| Patient | `patient@healthmatch.direct` | `password123` |
| Doctor (cardiologist) | `cardio@healthmatch.direct` | `password123` |
| Doctor (dermatologist) | `derma@healthmatch.direct` | `password123` |
| Admin | `admin@healthmatch.direct` | `adminpassword` |

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server on port 9002 |
| `npm run build` / `npm start` | Build and run for production |
| `npm run typecheck` | Run the TypeScript compiler without emitting files |
| `npm run db:deploy` | Apply migrations to the database |
| `npm run db:migrate` | Create a new migration after changing `prisma/schema.prisma` |
| `npm run db:seed` | Add the demo data (safe to run more than once) |
| `npm run db:studio` | Browse the database with Prisma Studio |

## Project layout

```
prisma/
  schema.prisma        database tables
  migrations/          one folder per schema change
  seed.ts              demo data
src/
  app/
    (app)/patient/     patient pages
    (app)/doctor/      doctor pages
    (app)/admin/       admin pages
    api/invoices/      invoice PDF download
  ai/flows/            Gemini specialist matching
  components/          UI, prescription and invoice components
  lib/
    actions/           server actions (login, prescriptions)
    auth/              session cookie and permission helpers
    dataService.ts     server actions for users, appointments, patient data
    invoice-pdf.ts     builds the invoice PDF
  middleware.ts        keeps each role inside its own area
```

## Planned next

- Email for appointment confirmations and reminders
- A Razorpay webhook, so a payment still counts if the browser closes before it is confirmed
