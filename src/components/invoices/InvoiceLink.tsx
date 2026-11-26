import { FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatINR } from "@/lib/money";
import type { Appointment } from "@/types";

/**
 * "Download invoice" button for an appointment. Renders nothing until the appointment has
 * an invoice (it is issued when the doctor marks the appointment completed).
 */
export function InvoiceLink({ appointment, className }: { appointment: Appointment; className?: string }) {
  const { invoice } = appointment;
  if (!invoice) return null;
  return (
    <Button variant="outline" size="sm" asChild className={className}>
      <a href={`/api/invoices/${appointment.id}`} download={`${invoice.number}.pdf`} title={`${invoice.number} · ${invoice.status === "paid" ? "Paid" : "Payment due"}`}>
        <FileDown className="mr-2 h-4 w-4" aria-hidden />
        Invoice ({formatINR(invoice.consultationFee)})
      </a>
    </Button>
  );
}
