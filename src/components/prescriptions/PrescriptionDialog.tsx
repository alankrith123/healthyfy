"use client";

import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { deletePrescription, savePrescription } from "@/lib/actions/prescriptions";
import { FREQUENCIES, PRESCRIPTION_LIMITS as LIMITS } from "@/lib/prescription-options";
import type { Appointment } from "@/types";

// Form rows keep the duration as text while the doctor types; it becomes a number on save.
interface ItemRow {
  key: string;
  medicine: string;
  dosage: string;
  frequency: string;
  durationDays: string;
  instructions: string;
}

const newRow = (): ItemRow => ({
  key: crypto.randomUUID(),
  medicine: "",
  dosage: "",
  frequency: FREQUENCIES[0],
  durationDays: "5",
  instructions: "",
});

interface Props {
  /** The appointment being prescribed for; the dialog is open while this is set. */
  appointment: Appointment | null;
  onClose: () => void;
  /** Called after a save or delete so the page can reload its data. */
  onChanged: () => void | Promise<void>;
}

/** Doctor's form for writing or editing the prescription of one appointment. */
export function PrescriptionDialog({ appointment, onClose, onChanged }: Props) {
  const { toast } = useToast();
  const [diagnosis, setDiagnosis] = useState("");
  const [advice, setAdvice] = useState("");
  const [rows, setRows] = useState<ItemRow[]>([newRow()]);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const existing = appointment?.prescription;

  // Load the appointment's current prescription into the form each time the dialog opens.
  useEffect(() => {
    if (!appointment) return;
    setError(null);
    setDiagnosis(existing?.diagnosis ?? "");
    setAdvice(existing?.advice ?? "");
    setRows(
      existing && existing.items.length > 0
        ? existing.items.map((item) => ({
            key: item.id ?? crypto.randomUUID(),
            medicine: item.medicine,
            dosage: item.dosage,
            frequency: item.frequency,
            durationDays: String(item.durationDays),
            instructions: item.instructions ?? "",
          }))
        : existing
          ? [] // an advice-only prescription has no medicine rows
          : [newRow()],
    );
  }, [appointment?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateRow = (key: string, patch: Partial<ItemRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const handleSave = async () => {
    if (!appointment) return;
    setIsSaving(true);
    setError(null);
    try {
      // Rows left completely empty are ignored instead of failing validation.
      const filled = rows.filter((row) => row.medicine.trim() || row.dosage.trim() || row.instructions.trim());
      const result = await savePrescription(appointment.id, {
        diagnosis,
        advice,
        items: filled.map((row) => ({
          medicine: row.medicine,
          dosage: row.dosage,
          frequency: row.frequency,
          durationDays: Number(row.durationDays),
          instructions: row.instructions,
        })),
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      toast({ title: "Prescription saved", description: `For ${appointment.patientName ?? "the patient"}.` });
      await onChanged();
      onClose();
    } catch {
      setError("Could not save the prescription. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!appointment) return;
    setIsSaving(true);
    try {
      await deletePrescription(appointment.id);
      toast({ title: "Prescription removed" });
      await onChanged();
      onClose();
    } catch {
      setError("Could not remove the prescription. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={!!appointment} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit Prescription" : "Write Prescription"}</DialogTitle>
          <DialogDescription>
            {appointment && `${appointment.patientName ?? "Patient"}, appointment on ${format(parseISO(appointment.dateTime), "PPp")}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <Label htmlFor="rx-diagnosis">Diagnosis</Label>
            <Input id="rx-diagnosis" value={diagnosis} maxLength={LIMITS.diagnosis} onChange={(e) => setDiagnosis(e.target.value)} placeholder="e.g. Seasonal allergic rhinitis" className="mt-1" />
          </div>

          <div className="space-y-2">
            <Label>Medicines</Label>
            {rows.length === 0 && <p className="text-sm text-muted-foreground">No medicines. Add one, or save advice only.</p>}
            {rows.map((row, index) => (
              <div key={row.key} data-testid="rx-row" className="grid grid-cols-2 gap-2 rounded-md border p-2 md:grid-cols-[1.8fr_1fr_1.8fr_0.7fr_1.8fr_auto]">
                <Input aria-label={`Medicine ${index + 1} name`} placeholder="Medicine" value={row.medicine} maxLength={LIMITS.medicine} onChange={(e) => updateRow(row.key, { medicine: e.target.value })} />
                <Input aria-label={`Medicine ${index + 1} dosage`} placeholder="Dosage, e.g. 500 mg" value={row.dosage} maxLength={LIMITS.dosage} onChange={(e) => updateRow(row.key, { dosage: e.target.value })} />
                <Select value={row.frequency} onValueChange={(frequency) => updateRow(row.key, { frequency })}>
                  <SelectTrigger aria-label={`Medicine ${index + 1} frequency`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {/* Keep a value that isn't in the standard list (e.g. from an older prescription) selectable */}
                    {[...new Set([...FREQUENCIES, row.frequency])].map((frequency) => (
                      <SelectItem key={frequency} value={frequency}>{frequency}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input aria-label={`Medicine ${index + 1} duration in days`} type="number" min={1} max={LIMITS.maxDurationDays} placeholder="Days" value={row.durationDays} onChange={(e) => updateRow(row.key, { durationDays: e.target.value })} />
                <Input aria-label={`Medicine ${index + 1} instructions`} placeholder="Instructions, e.g. after food" value={row.instructions} maxLength={LIMITS.instructions} onChange={(e) => updateRow(row.key, { instructions: e.target.value })} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove medicine ${index + 1}`} onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" disabled={rows.length >= LIMITS.maxItems} onClick={() => setRows((current) => [...current, newRow()])}>
              <Plus className="mr-1 h-4 w-4" /> Add medicine
            </Button>
          </div>

          <div>
            <Label htmlFor="rx-advice">Advice</Label>
            <Textarea id="rx-advice" value={advice} maxLength={LIMITS.advice} onChange={(e) => setAdvice(e.target.value)} rows={3} placeholder="Rest, diet, tests to get done, when to come back..." className="mt-1" />
          </div>

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <div>
            {existing && (
              <Button type="button" variant="destructive" disabled={isSaving} onClick={handleDelete}>Delete prescription</Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={isSaving} onClick={onClose}>Cancel</Button>
            <Button type="button" disabled={isSaving} onClick={handleSave}>{isSaving ? "Saving..." : "Save prescription"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
