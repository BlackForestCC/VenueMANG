"use client";

import { useActionState } from "react";
import { recordManualPayment, refundPayment, type ActionState } from "@/lib/actions/payments";
import { buttonClass, cn, Field, Input, Select, Textarea, inputClass } from "@/components/ui";

const initial: ActionState = {};

export interface BookingOption {
  id: number;
  label: string;
  balance: number;
}

export function RecordPaymentForm({
  bookings,
  bookingId,
  defaultAmount,
  defaultKind = "rental",
  title = "Record a payment",
  compact = false,
}: {
  bookings?: BookingOption[];
  bookingId?: number;
  defaultAmount?: number;
  defaultKind?: "deposit" | "rental" | "other" | "security";
  title?: string;
  compact?: boolean;
}) {
  const [state, formAction, pending] = useActionState(recordManualPayment, initial);
  const kindLocked = Boolean(bookingId && defaultKind === "security");

  return (
    <form action={formAction} className={compact ? "space-y-3" : "space-y-4 p-5"}>
      {title ? <p className="text-sm font-semibold text-ink-900">{title}</p> : null}
      {bookings?.length ? (
        <Field label="Booking">
          <Select name="booking_id" required defaultValue={bookingId ?? ""}>
            <option value="">Choose a booking</option>
            {bookings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label} — {b.balance > 0 ? `$${(b.balance / 100).toFixed(2)} open` : "paid"}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <input type="hidden" name="booking_id" value={bookingId ?? ""} />
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount">
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-400">$</span>
            <input
              name="amount"
              inputMode="decimal"
              required
              defaultValue={defaultAmount ? (defaultAmount / 100).toFixed(2) : ""}
              placeholder="0.00"
              className={cn(inputClass, "pl-6")}
            />
          </div>
        </Field>
        <Field label="Type">
          <Select name="kind" defaultValue={defaultKind} disabled={kindLocked}>
            {kindLocked ? null : <option value="rental">Rental payment</option>}
            {kindLocked ? null : <option value="deposit">Booking deposit</option>}
            {kindLocked ? null : <option value="other">Other payment</option>}
            <option value="security">Security deposit</option>
          </Select>
          {kindLocked ? <input type="hidden" name="kind" value="security" /> : null}
        </Field>
        <Field label="Method">
          <Select name="method" defaultValue="cash">
            <option value="cash">Cash</option>
            <option value="check">Check</option>
            <option value="card">Card</option>
            <option value="transfer">Bank transfer</option>
            <option value="other">Other</option>
          </Select>
        </Field>
        <Field label="Date received">
          <Input type="date" name="paid_at" defaultValue={new Date().toISOString().slice(0, 10)} />
        </Field>
      </div>

      <Field label="Reference (check number, note)">
        <Input name="reference" placeholder="Optional" />
      </Field>

      {state.error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">{state.error}</p>
      ) : null}
      {state.success ? (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 ring-1 ring-emerald-200">
          {state.success}
        </p>
      ) : null}

      <button type="submit" disabled={pending} className={cn(buttonClass("primary"), "w-full")}>
        {pending ? "Saving…" : "Record payment"}
      </button>
      <p className="text-[11px] text-ink-500">
        A receipt is saved and sent to the customer. Card payments taken online appear here automatically.
      </p>
    </form>
  );
}

export function RefundForm({
  bookingId,
  maxCents,
  kind,
  label,
  compact = true,
}: {
  bookingId: number;
  maxCents: number;
  kind: "refund" | "security_refund";
  label: string;
  compact?: boolean;
}) {
  const [state, formAction, pending] = useActionState(refundPayment, initial);

  return (
    <form action={formAction} className={compact ? "space-y-2" : "space-y-4 p-5"}>
      <input type="hidden" name="booking_id" value={bookingId} />
      <input type="hidden" name="kind" value={kind} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-ink-700">{label}</span>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-400">$</span>
            <input
              name="amount"
              inputMode="decimal"
              required
              defaultValue={(maxCents / 100).toFixed(2)}
              className={cn(inputClass, "w-32 pl-6 py-1.5 text-xs")}
            />
          </div>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-ink-700">Method</span>
          <Select name="method" defaultValue="card" className="w-28 py-1.5 text-xs">
            <option value="card">Card</option>
            <option value="check">Check</option>
            <option value="cash">Cash</option>
            <option value="transfer">Transfer</option>
            <option value="other">Other</option>
          </Select>
        </label>
        <button type="submit" disabled={pending} className={buttonClass("danger", "sm")}>
          {pending ? "Working…" : "Refund"}
        </button>
      </div>
      <Textarea name="note" placeholder="Reason for the refund (optional)" className="min-h-16 text-xs" />
      {state.error ? <p className="text-[11px] text-rose-700">{state.error}</p> : null}
      {state.success ? <p className="text-[11px] text-emerald-700">{state.success}</p> : null}
    </form>
  );
}
