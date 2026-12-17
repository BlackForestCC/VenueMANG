import { Badge, Card, CardHeader, Money, Table, Td, Th, buttonClass } from "@/components/ui";
import { RefundForm, RecordPaymentForm } from "@/components/payment-form";
import { bookingMoney, paymentLabel } from "@/lib/money";
import { getBooking, listPayments } from "@/lib/queries";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/utils";
import type { Payment } from "@/lib/types";

export async function BookingPaymentsPanel({ bookingId }: { bookingId: number }) {
  const booking = getBooking(bookingId);
  if (!booking) return null;
  const summary = bookingMoney(bookingId);
  const payments = listPayments({ bookingId }) as (Payment & { event_name: string; booking_code: string; customer_name: string })[];

  const tone = summary.isPaid ? "paid" : summary.paid > 0 ? "partial" : "unpaid";

  return (
    <Card>
      <CardHeader
        title="Payments"
        subtitle="Card, cash and check payments with receipts"
        action={<Badge label={tone === "paid" ? "Paid in full" : tone === "partial" ? "Partly paid" : "Unpaid"} tone={tone} />}
      />

      <div className="grid grid-cols-2 gap-px bg-ink-100 sm:grid-cols-4">
        {[
          { label: "Charged", value: summary.charged, tone: "text-ink-900" },
          { label: "Paid", value: summary.paid - summary.refunded, tone: "text-emerald-700" },
          { label: "Balance", value: summary.balance, tone: summary.balance > 0 ? "text-amber-700" : "text-ink-500" },
          { label: "Security deposit held", value: summary.securityHeld, tone: "text-ink-900" },
        ].map((s) => (
          <div key={s.label} className="bg-white px-4 py-3">
            <p className="text-[10px] font-medium uppercase tracking-wide text-ink-500">{s.label}</p>
            <p className={`mt-1 text-base font-semibold tabular-nums ${s.tone}`}>
              <Money cents={s.value} />
            </p>
          </div>
        ))}
      </div>

      {payments.length === 0 ? (
        <p className="px-5 py-4 text-xs text-ink-500">No payments recorded yet.</p>
      ) : (
        <Table
          head={
            <tr>
              <Th>Date</Th>
              <Th>Receipt</Th>
              <Th>Type</Th>
              <Th>Method</Th>
              <Th className="text-right">Amount</Th>
              <Th />
            </tr>
          }
        >
          {payments.map((p) => (
            <tr key={p.id} className="hover:bg-ink-50/60">
              <Td className="whitespace-nowrap text-xs">{fmtDate(p.paid_at.slice(0, 10))}</Td>
              <Td className="font-mono text-[11px] text-ink-500">{p.receipt_no}</Td>
              <Td className="text-xs">
                {paymentLabel(p.kind)}
                {p.status !== "completed" ? <span className="ml-1 text-rose-600">({p.status})</span> : null}
              </Td>
              <Td className="text-xs capitalize">{p.method}</Td>
              <Td className="text-right">
                <span className={p.kind.includes("refund") ? "text-rose-600" : ""}>
                  {p.kind.includes("refund") ? "−" : ""}
                  <Money cents={p.amount} />
                </span>
              </Td>
              <Td className="text-right">
                <a href={`/print/receipt/${p.id}`} className="text-[11px] font-medium text-brand-700 hover:underline">
                  Receipt
                </a>
              </Td>
            </tr>
          ))}
        </Table>
      )}

      <div className="border-t border-ink-100">
        {summary.balance > 0 ? (
          <details open={summary.paid === 0}>
            <summary className="cursor-pointer px-5 py-3 text-xs font-medium text-brand-700">
              Record a payment of up to {fmtMoney(summary.balance)}
            </summary>
            <div className="border-t border-ink-100 bg-ink-50/40 p-4">
              <RecordPaymentForm
                bookingId={bookingId}
                defaultAmount={summary.balance}
                defaultKind="rental"
                compact
                title=""
              />
            </div>
          </details>
        ) : (
          <p className="px-5 py-3 text-xs text-emerald-700">Rental is paid in full.</p>
        )}

        {booking.deposit_amount > 0 ? (
          <details>
            <summary className="cursor-pointer border-t border-ink-100 px-5 py-3 text-xs font-medium text-ink-700">
              Security deposit — {fmtMoney(summary.securityHeld)} of {fmtMoney(booking.deposit_amount)} held
            </summary>
            <div className="space-y-3 border-t border-ink-100 bg-ink-50/40 p-4">
              {summary.securityHeld < booking.deposit_amount ? (
                <RecordPaymentForm
                  bookingId={bookingId}
                  defaultAmount={booking.deposit_amount - summary.securityHeld}
                  defaultKind="security"
                  compact
                  title=""
                />
              ) : null}
              {summary.securityHeld > 0 ? (
                <div className="rounded-lg border border-ink-200 bg-white p-3">
                  <p className="mb-2 text-[11px] text-ink-500">
                    Refund part or all of the held deposit. Completed rentals usually get a full refund.
                  </p>
                  <RefundForm
                    bookingId={bookingId}
                    maxCents={summary.securityHeld}
                    kind="security_refund"
                    label="Refund deposit"
                  />
                </div>
              ) : null}
            </div>
          </details>
        ) : null}

        {summary.paid - summary.refunded > 0 ? (
          <details>
            <summary className="cursor-pointer border-t border-ink-100 px-5 py-3 text-xs font-medium text-ink-700">
              Refund a rental payment
            </summary>
            <div className="border-t border-ink-100 bg-ink-50/40 p-4">
              <RefundForm
                bookingId={bookingId}
                maxCents={Math.max(0, summary.paid - summary.refunded)}
                kind="refund"
                label="Refund rental"
              />
            </div>
          </details>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 px-5 py-3">
          <span className="text-[11px] text-ink-500">Last update {fmtDateTime(booking.updated_at)}</span>
          <a href={`/payments?tab=due&booking=${bookingId}`} className={buttonClass("secondary", "sm")}>
            Open in payments
          </a>
        </div>
      </div>
    </Card>
  );
}
