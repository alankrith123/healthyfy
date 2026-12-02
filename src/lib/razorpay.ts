import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// A small Razorpay client: create an order, and check the signature Razorpay sends back
// after a payment. Uses the REST API directly, so no SDK is needed.

// Only ever changed in automated tests, to point at a stand-in server.
const API_BASE = process.env.RAZORPAY_API_BASE || "https://api.razorpay.com";

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
}

/** The API keys from the environment, or null when online payment isn't set up. */
export function getRazorpayConfig(): RazorpayConfig | null {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  return keyId && keySecret ? { keyId, keySecret } : null;
}

export interface RazorpayOrder {
  id: string;
  amount: number; // in paise
  currency: string;
}

/** Creates a Razorpay order. `amountPaise` is in paise (Rs 500 = 50000). */
export async function createRazorpayOrder(
  config: RazorpayConfig,
  order: { amountPaise: number; receipt: string; notes?: Record<string, string> },
): Promise<RazorpayOrder> {
  const response = await fetch(`${API_BASE}/v1/orders`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64")}`,
    },
    body: JSON.stringify({ amount: order.amountPaise, currency: "INR", receipt: order.receipt, notes: order.notes }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.id !== "string") {
    throw new Error(`Razorpay order failed (${response.status}): ${data?.error?.description ?? "unknown error"}`);
  }
  return { id: data.id, amount: data.amount, currency: data.currency };
}

/**
 * True when `signature` is the one Razorpay would produce for this order and payment.
 * Only someone holding the key secret can compute it, so a valid signature proves the
 * payment really went through Razorpay.
 */
export function isValidPaymentSignature(config: RazorpayConfig, orderId: string, paymentId: string, signature: string): boolean {
  const expected = createHmac("sha256", config.keySecret).update(`${orderId}|${paymentId}`).digest("hex");
  const given = Buffer.from(String(signature), "utf8");
  const wanted = Buffer.from(expected, "utf8");
  // Compare in constant time so the check doesn't leak how much of the signature was right.
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}
