-- Remember when the day-before reminder email was sent, so each appointment gets one.

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "reminderSentAt" TIMESTAMP(3);
