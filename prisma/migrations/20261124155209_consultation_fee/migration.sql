-- Each doctor gets a consultation fee, in whole rupees. Existing doctors start at 500.

-- AlterTable
ALTER TABLE "DoctorProfile" ADD COLUMN     "consultationFee" INTEGER NOT NULL DEFAULT 500;
