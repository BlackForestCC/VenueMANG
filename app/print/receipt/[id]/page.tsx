import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth";
import { get } from "@/lib/db";
import { bookingMoney, paymentLabel } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { fmtDate, fmtDateTime, fmtTime } from "@/lib/utils";
import type { Booking, Customer, Payment, Space, Venue } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PrintReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const payment = get<Payment>("SELECT * FROM payments WHERE id = ?", Number(id));
  if (!payment) notFound();

  const booking = payment.booking_id
    ? get<Booking>("SELECT * FROM bookings WHERE id = ?", payment.booking_id)
    : undefined;
  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", payment.customer_id ?? booking?.customer_id ?? 0);
  const space = booking ? get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id) : undefined;
  const venue = booking ? get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id) : undefined;
  const settings = getSettings();
  if (!customer) notFound();

  const isRefund = payment.kind === "refund" || payment.kind === "security_refund";
  const summary = booking ? bookingMoney(booking.id) : null;

  return (
    <div className="min-h-screen bg-ink-100 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[8.5in] items-center justify-between px-2">
        <a
          href={booking ? `/bookings/${booking.id}` : "/payments"}
          className="text-sm text-ink-600 hover:text-ink-900"
        >
          ← Back
        </a>
        <PrintButton label="Print receipt" />
      </div>

      <article className="mx-auto max-w-[8.5in] bg-white px-12 py-12 shadow-sm print:shadow-none print:px-10">
        <header className="flex items-start justify-between border-b-2 border-ink-900 pb-5">
          <div>
            <p className="text-lg font-semibold tracking-tight text-ink-900">{settings.org_name}</p>
            <p className="mt-1 text-[11px] leading-5 text-ink-600">
              {settings.org_address}
              <br />
              {settings.org_phone} · {settings.org_email}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] uppercase tracking-widest text-ink-500">{isRefund ? "Refund receipt" : "Receipt"}</p>
            <p className="text-base font-semibold text-ink-900">{payment.receipt_no || `#${payment.id}`}</p>
            <p className="text-[11px] text-ink-600">{fmtDate(payment.paid_at.slice(0, 10))}</p>
          </div>
        </header>

        <div className="mt-6 grid grid-cols-2 gap-6 text-[11px]">
          <div>
            <p className="uppercase tracking-wide text-ink-500">Received from</p>
            <p className="mt-1 text-sm font-medium text-ink-900">{customer.name}</p>
            {customer.company ? <p className="text-ink-600">{customer.company}</p> : null}
            <p className="text-ink-600">{customer.email}</p>
            {customer.phone ? <p className="text-ink-600">{customer.phone}</p> : null}
            {customer.billing_address ? <p className="mt-1 text-ink-600">{customer.billing_address}</p> : null}
          </div>
          <div className="text-right">
            <p className="uppercase tracking-wide text-ink-500">Payment</p>
            <p className="mt-1 text-sm font-medium text-ink-900">{paymentLabel(payment.kind)}</p>
            <p className="capitalize text-ink-600">Method: {payment.method}</p>
            {payment.reference ? <p className="text-ink-600">Reference: {payment.reference}</p> : null}
            {payment.status !== "completed" ? <p className="text-rose-600">Status: {payment.status}</p> : null}
          </div>
        </div>

        <table className="mt-8 w-full border-collapse text-[12px]">
          <thead>
            <tr className="border-y border-ink-300 text-left text-[10px] uppercase tracking-wide text-ink-500">
              <th className="py-2">Description</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-ink-200">
              <td className="py-3">
                {booking ? (
                  <>
                    {booking.event_name} — {space?.name ?? "Space"}
                    <span className="block text-[10px] text-ink-500">
                      {fmtDate(booking.start_date)} · {fmtTime(booking.start_time)} to {fmtTime(booking.end_time)} ·{" "}
                      {venue?.name ?? ""} · Booking {booking.code}
                    </span>
                  </>
                ) : (
                  "Payment on account"
                )}
              </td>
              <td className="py-3 text-right tabular-nums">
                {isRefund ? "−" : ""}
                {(payment.amount / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}
              </td>
            </tr>
            <tr>
              <td className="py-3 text-right text-[11px] font-medium text-ink-600">
                {isRefund ? "Total refunded" : "Total received"}
              </td>
              <td className="py-3 text-right text-base font-semibold tabular-nums text-ink-900">
                {isRefund ? "−" : ""}
                {(payment.amount / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}
              </td>
            </tr>
          </tbody>
        </table>

        {payment.note ? <p className="mt-4 text-[11px] text-ink-600">Note: {payment.note}</p> : null}

        {booking && summary ? (
          <div className="mt-6 grid grid-cols-3 gap-4 border-t border-ink-200 pt-4 text-[11px]">
            <div>
              <p className="uppercase tracking-wide text-ink-500">Booking total</p>
              <p className="mt-1 font-medium text-ink-900">
                {(summary.charged / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}
              </p>
            </div>
            <div>
              <p className="uppercase tracking-wide text-ink-500">Paid to date</p>
              <p className="mt-1 font-medium text-ink-900">
                {((summary.paid - summary.refunded) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}
              </p>
            </div>
            <div>
              <p className="uppercase tracking-wide text-ink-500">Balance remaining</p>
              <p className="mt-1 font-medium text-ink-900">
                {(summary.balance / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}
              </p>
            </div>
          </div>
        ) : null}

        <p className="mt-8 border-t border-ink-200 pt-3 text-[10px] text-ink-500">
          {payment.kind === "security"
            ? "This is a refundable security deposit. It is held against damage or extra cleaning and refunded after the event."
            : payment.kind === "security_refund"
              ? "This refund returns part or all of the security deposit held on the booking."
              : "Thank you. Keep this receipt for your records."}
          <br />
          Issued {fmtDateTime(payment.created_at)} · {settings.org_name}
        </p>
      </article>
    </div>
  );
}
