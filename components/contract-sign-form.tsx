"use client";

import { useActionState } from "react";
import { markSignedByStaffAction, type ContractActionState } from "@/lib/actions/contracts";
import { buttonClass, cn, Field, Input, Textarea } from "@/components/ui";

const initial: ContractActionState = {};

export function ContractSignForm({ contractId, customerName }: { contractId: number; customerName: string }) {
  const [state, formAction, pending] = useActionState(markSignedByStaffAction, initial);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="id" value={contractId} />
      <p className="text-xs text-ink-500">
        Record a signature collected on paper. The signature is stored with the time and the staff name.
      </p>
      <Field label="Signed by">
        <Input name="signed_name" required defaultValue={customerName} />
      </Field>
      <Field label="Note (optional)">
        <Textarea name="note" placeholder="Paper copy filed in the office" className="min-h-16 text-xs" />
      </Field>
      {state.error ? <p className="text-[11px] text-rose-700">{state.error}</p> : null}
      {state.success ? <p className="text-[11px] text-emerald-700">{state.success}</p> : null}
      <button type="submit" disabled={pending} className={cn(buttonClass("success", "sm"), "w-full")}>
        {pending ? "Saving…" : "Record signature"}
      </button>
    </form>
  );
}
