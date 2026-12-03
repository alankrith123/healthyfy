import { FileDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatINR } from "@/lib/money";
import type { Appointment } from "@/types";

/**
 * "Download invoice" button for an appointment, with a Paid / Payment due label. Renders
 * nothing until the appointment has an invoice (it is issued when the doctor marks the
 * appointment completed).
 */
export function InvoiceLink({ appointment, className }: { appointment: Appointment; className?: string }) {
  const { invoice } = appointment;
  if (!invoice) return null;
  const isPaid = invoice.status === "paid";
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`}>
      <Badge variant={isPaid ? "default" : "secondary"} className={isPaid ? "bg-green-600 hover:bg-green-600" : ""}>
        {isPaid ? "Paid" : "Payment due"}
      </Badge>
      <Button variant="outline" size="sm" asChild>
        <a href={`/api/invoices/${appointment.id}`} download={`${invoice.number}.pdf`} title={invoice.number}>
          <FileDown className="mr-2 h-4 w-4" aria-hidden />
          Invoice ({formatINR(invoice.consultationFee)})
        </a>
      </Button>
    </span>
  );
}
