"use client";

import { useState } from "react";
import { CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { confirmInvoicePayment, startInvoicePayment } from "@/lib/actions/payments";
import { formatINR } from "@/lib/money";
import type { Appointment } from "@/types";

const CHECKOUT_SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

// The parts of Razorpay's checkout that this button uses.
interface RazorpayPaymentResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
interface RazorpayCheckout {
  open: () => void;
  on: (event: "payment.failed", handler: (response: { error?: { description?: string } }) => void) => void;
}
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckout;
  }
}

/** Loads Razorpay's checkout script the first time someone pays; later calls reuse it. */
let checkoutLoading: Promise<void> | null = null;
function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  checkoutLoading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = CHECKOUT_SCRIPT;
    script.onload = () => resolve();
    script.onerror = () => {
      checkoutLoading = null; // allow a retry
      reject(new Error("Could not load the payment window."));
    };
    document.body.appendChild(script);
  });
  return checkoutLoading;
}

/**
 * "Pay" button for a patient's unpaid invoice. Opens Razorpay's checkout, then asks the
 * server to verify the payment before showing it as paid.
 */
export function PayInvoiceButton({ appointment, onPaid }: { appointment: Appointment; onPaid: () => void | Promise<void> }) {
  const { toast } = useToast();
  const [isBusy, setIsBusy] = useState(false);
  const { invoice } = appointment;
  if (!invoice || invoice.status === "paid") return null;

  const fail = (description: string) => toast({ title: "Payment not completed", description, variant: "destructive" });

  const handlePay = async () => {
    setIsBusy(true);
    try {
      const order = await startInvoicePayment(appointment.id);
      if (order.error !== undefined) {
        fail(order.error);
        return;
      }
      await loadCheckout();
      if (!window.Razorpay) throw new Error("Could not load the payment window.");

      const checkout = new window.Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amountPaise,
        currency: order.currency,
        name: "HealthMatch Direct",
        description: `${order.invoiceNumber} - ${order.description}`,
        prefill: order.prefill,
        handler: async (response: RazorpayPaymentResponse) => {
          // Razorpay says the payment went through; the server checks its signature before trusting that.
          const result = await confirmInvoicePayment(appointment.id, {
            orderId: response.razorpay_order_id,
            paymentId: response.razorpay_payment_id,
            signature: response.razorpay_signature,
          }).catch(() => ({ error: "We could not confirm the payment. Please refresh the page in a minute." }));
          if (result.error !== undefined) {
            fail(result.error);
          } else {
            toast({ title: "Payment received", description: `${order.invoiceNumber} is paid. Thank you.` });
            await onPaid();
          }
        },
      });
      checkout.on("payment.failed", (response) => fail(response.error?.description ?? "The payment failed. You have not been charged."));
      checkout.open();
    } catch (error) {
      fail(error instanceof Error ? error.message : "Something went wrong. Please try again.");
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Button size="sm" onClick={handlePay} disabled={isBusy}>
      <CreditCard className="mr-2 h-4 w-4" aria-hidden />
      {isBusy ? "Opening..." : `Pay ${formatINR(invoice.consultationFee)}`}
    </Button>
  );
}
