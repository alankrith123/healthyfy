import { Pill } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Prescription } from "@/types";

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/**
 * Read-only prescription: diagnosis, a table of medicines, and the doctor's advice.
 * `compact` drops the table for a short list, for use inside small cards.
 */
export function PrescriptionView({ prescription, compact = false }: { prescription: Prescription; compact?: boolean }) {
  const { diagnosis, advice, items } = prescription;

  if (compact) {
    return (
      <div className="mt-2 rounded-md border bg-background p-2 text-xs">
        <p className="flex items-center gap-1 font-semibold">
          <Pill className="h-3.5 w-3.5 text-primary" aria-hidden /> Prescription{diagnosis ? `: ${diagnosis}` : ""}
        </p>
        {items.length > 0 && (
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
            {items.map((item, index) => (
              <li key={item.id ?? index}>
                <span className="font-medium text-foreground">{item.medicine}</span> {item.dosage}, {item.frequency.toLowerCase()}, for {days(item.durationDays)}
                {item.instructions ? ` (${item.instructions})` : ""}
              </li>
            ))}
          </ul>
        )}
        {advice && <p className="mt-1 text-muted-foreground"><span className="font-medium text-foreground">Advice:</span> {advice}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {diagnosis && (
        <p className="text-sm">
          <span className="font-semibold">Diagnosis:</span> {diagnosis}
        </p>
      )}
      {items.length > 0 ? (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Medicine</TableHead>
                <TableHead>Dosage</TableHead>
                <TableHead>Frequency</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Instructions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item, index) => (
                <TableRow key={item.id ?? index}>
                  <TableCell className="font-medium">{item.medicine}</TableCell>
                  <TableCell>{item.dosage}</TableCell>
                  <TableCell>{item.frequency}</TableCell>
                  <TableCell>{days(item.durationDays)}</TableCell>
                  <TableCell className="text-muted-foreground">{item.instructions || "-"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No medicines prescribed.</p>
      )}
      {advice && (
        <p className="text-sm">
          <span className="font-semibold">Advice:</span> {advice}
        </p>
      )}
    </div>
  );
}
