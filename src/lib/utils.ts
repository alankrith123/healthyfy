import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** "Eve Heartwell" -> "Dr. Eve Heartwell"; names that already start with "Dr." are left alone. */
export function withDr(name?: string): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "the doctor";
  return /^dr\.?\s/i.test(trimmed) ? trimmed : `Dr. ${trimmed}`;
}
