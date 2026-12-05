import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

// Sends email through Gmail (or any SMTP server) using nodemailer.
// Settings come from .env.local; when EMAIL_FROM / EMAIL_APP_PASSWORD are missing,
// emails are skipped and the app keeps working.

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

let transporter: Transporter | null | undefined;

function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;
  const user = process.env.EMAIL_FROM;
  const pass = process.env.EMAIL_APP_PASSWORD;
  if (!user || !pass) {
    console.warn("Email is not set up (EMAIL_FROM / EMAIL_APP_PASSWORD missing): emails will be skipped.");
    transporter = null;
    return null;
  }
  const port = Number(process.env.SMTP_PORT || 465);
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port,
    secure: port === 465, // 465 = TLS from the start; other ports upgrade with STARTTLS
    auth: { user, pass: pass.replace(/\s+/g, "") }, // Gmail shows app passwords with spaces
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transporter;
}

/**
 * Sends one email. Never throws: a failed email is logged and must not break the action
 * that triggered it. Returns true when the email was handed to the mail server.
 */
export async function sendEmail(message: EmailMessage): Promise<boolean> {
  const transport = getTransporter();
  if (!transport) return false;

  // For demos: send every email to one inbox (the demo accounts use made-up addresses).
  const redirect = process.env.EMAIL_REDIRECT_TO;
  const to = redirect || message.to;
  const subject = redirect ? `${message.subject} [for ${message.to}]` : message.subject;

  try {
    await transport.sendMail({
      from: `"HealthMatch Direct" <${process.env.EMAIL_FROM}>`,
      to,
      subject,
      text: message.text,
      html: message.html,
    });
    return true;
  } catch (error) {
    // The address is logged to help debugging; the content is not (it can contain medical details).
    console.error(`Email "${message.subject}" to ${to} failed:`, error instanceof Error ? error.message : error);
    return false;
  }
}
