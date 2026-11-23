"use client";

import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { Pill } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PrescriptionView } from "@/components/prescriptions/PrescriptionView";
import { useAuth } from "@/hooks/useAuth";
import { getPrescriptions } from "@/lib/actions/prescriptions";
import type { PrescriptionRecord } from "@/types";

export default function PatientPrescriptionsPage() {
  const { user } = useAuth();
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!user) return;
    getPrescriptions()
      .then(setPrescriptions)
      .catch(() => setFailed(true))
      .finally(() => setIsLoading(false));
  }, [user]);

  return (
    <div className="space-y-6">
      <Card className="shadow-md">
        <CardHeader>
          <CardTitle className="font-headline text-3xl flex items-center">
            <Pill className="mr-3 h-8 w-8 text-primary" aria-hidden />
            My Prescriptions
          </CardTitle>
          <CardDescription>Every prescription your doctors have written for you, newest first.</CardDescription>
        </CardHeader>
      </Card>

      {isLoading ? (
        <p className="p-8 text-center text-muted-foreground">Loading prescriptions...</p>
      ) : failed ? (
        <p className="p-8 text-center text-destructive">Could not load your prescriptions. Please refresh the page.</p>
      ) : prescriptions.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            You don't have any prescriptions yet. They appear here after a doctor writes one for your appointment.
          </CardContent>
        </Card>
      ) : (
        prescriptions.map((prescription) => (
          <Card key={prescription.id} className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-lg font-headline">{format(parseISO(prescription.appointmentDateTime), "PPP")}</CardTitle>
              <CardDescription>
                {prescription.doctorName}
                {prescription.doctorSpecialization ? ` (${prescription.doctorSpecialization})` : ""}
                {prescription.reason ? ` · ${prescription.reason}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <PrescriptionView prescription={prescription} />
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
