// Shared by the doctor's prescription form (browser) and the server-side validation.

export const FREQUENCIES = [
  "Once a day",
  "Twice a day",
  "Three times a day",
  "Four times a day",
  "Every 6 hours",
  "Every 8 hours",
  "At bedtime",
  "When needed",
  "Once a week",
] as const;

export const PRESCRIPTION_LIMITS = {
  maxItems: 20,
  maxDurationDays: 365,
  medicine: 120,
  dosage: 60,
  frequency: 60,
  instructions: 200,
  diagnosis: 300,
  advice: 2000,
} as const;
