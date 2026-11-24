-- One invoice per completed appointment. "seq" is the running invoice number;
-- "consultationFee" is the fee charged at the time, copied from the doctor's profile.

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('unpaid', 'paid');

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "consultationFee" INTEGER NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'unpaid',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_seq_key" ON "Invoice"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_appointmentId_key" ON "Invoice"("appointmentId");

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Appointments that were already completed get their invoice now, numbered oldest first,
-- at the doctor's current fee.
INSERT INTO "Invoice" ("id", "appointmentId", "consultationFee", "issuedAt")
SELECT 'inv_' || a."id", a."id", COALESCE(d."consultationFee", 500), a."updatedAt"
FROM "Appointment" a
LEFT JOIN "DoctorProfile" d ON d."userId" = a."doctorId"
WHERE a."status" = 'completed'
ORDER BY a."dateTime";
