'use server';

/**
 * @fileOverview This file defines a Genkit flow to match a patient to a suitable medical specialist based on their symptoms.
 *
 * - matchSpecialist - A function that takes patient symptoms as input and returns the name of a suitable medical specialist.
 * - MatchSpecialistInput - The input type for the matchSpecialist function, defining the expected format for patient symptoms.
 * - MatchSpecialistOutput - The output type for the matchSpecialist function, defining the expected format for the specialist recommendation.
 */

import { z } from 'zod';
import { ai } from '../genkit';
import { requireUser } from '@/lib/auth/session';

const MatchSpecialistInputSchema = z.object({
  symptoms: z.string(),
});

const MatchSpecialistOutputSchema = z.object({
  specialist: z.string(),
  doctorResponse: z.string(),
});

export type MatchSpecialistInput = z.infer<typeof MatchSpecialistInputSchema>;
export type MatchSpecialistOutput = z.infer<typeof MatchSpecialistOutputSchema>;

// Gemini models to try, in order. Google retires model names (404) and busy models can
// answer 503 or not at all, so each one gets a time limit and the next is tried on any failure.
// Set GEMINI_MODEL in .env.local to put a model of your choice first.
const GEMINI_MODELS = [...new Set([process.env.GEMINI_MODEL, 'gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-flash-lite-latest'])].filter(
  (model): model is string => !!model,
);
const MODEL_TIMEOUT_MS = 15_000;

const FALLBACK: MatchSpecialistOutput = {
  specialist: 'General Physician',
  doctorResponse: 'We could not analyze your symptoms right now. Please consult a general physician. Do you have any more questions?',
};

export async function matchSpecialist(input: MatchSpecialistInput): Promise<MatchSpecialistOutput> {
  await requireUser(); // only logged-in users may use the AI quota
  const symptoms = String(input.symptoms ?? '').trim().slice(0, 2000);
  const apiKey = process.env.GOOGLE_API_KEY;
  if (!symptoms || !apiKey) {
    if (!apiKey) console.error('matchSpecialist: GOOGLE_API_KEY is not set');
    return FALLBACK;
  }

  const prompt = `You are an expert medical doctor. A patient will describe their symptoms.

1. Identify the single most suitable type of doctor for the symptoms, as a specialist title such as Cardiologist, Dermatologist, Neurologist or General Physician.
2. As that doctor, give brief advice or next steps based on the symptoms.
3. End your advice with: 'Do you have any more questions?'

Patient symptoms: ${symptoms}

Respond in this JSON format: {"specialist": "<doctor type>", "doctorResponse": "<doctor's advice ending with 'Do you have any more questions?'>"}`;

  // Symptoms are deliberately never logged: they are the patient's medical information.
  for (const model of GEMINI_MODELS) {
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey, // in a header, so the key never appears in a URL or log
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
        signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
      });

      const data = await response.json();
      if (!response.ok) {
        console.error(`matchSpecialist: ${model} returned ${response.status}: ${data?.error?.message ?? 'unknown error'}`);
        continue;
      }

      const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      // The model is asked for plain JSON, but strip a markdown code fence if it adds one anyway.
      const cleanText = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/)?.[1] ?? text;
      const parsed = JSON.parse(cleanText);
      if (typeof parsed.specialist !== 'string' || !parsed.specialist.trim()) throw new Error('reply had no specialist');
      return {
        specialist: parsed.specialist.trim(),
        doctorResponse: typeof parsed.doctorResponse === 'string' && parsed.doctorResponse.trim() ? parsed.doctorResponse.trim() : FALLBACK.doctorResponse,
      };
    } catch (error) {
      console.error(`matchSpecialist: ${model} failed:`, error instanceof Error ? error.message : error);
    }
  }
  return FALLBACK;
}

const prompt = ai.definePrompt({
  name: 'matchSpecialistPrompt',
  input: {schema: MatchSpecialistInputSchema},
  output: {schema: MatchSpecialistOutputSchema},
  prompt: `You are an AI medical assistant. A patient will describe their symptoms, and you will provide the single most suitable medical specialist for them to see.

Symptoms: {{{symptoms}}}

Specialist: `,
});

const matchSpecialistFlow = ai.defineFlow(
  {
    name: 'matchSpecialistFlow',
    inputSchema: MatchSpecialistInputSchema,
    outputSchema: MatchSpecialistOutputSchema,
  },
  async input => {
    const {output} = await prompt(input);
    return output!;
  }
);
