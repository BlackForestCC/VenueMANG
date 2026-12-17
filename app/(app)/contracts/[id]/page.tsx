import { notFound } from "next/navigation";
import { Badge, Card, CardHeader, Money, PageHeader, buttonClass } from "@/components/ui";
import { ContractSignForm } from "@/components/contract-sign-form";
import { RentalFinancials } from "@/components/rental-financials";
import { requireUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { getContract } from "@/lib/contracts";
import { getSettings } from "@/lib/settings";
import { fmtDate, fmtDateTime, fmtTime } from "@/lib/utils";
import { sendContractAction, sendContractReminderAction, voidContractAction } from "@/lib/actions/contracts";
import type { Booking, Contract, Customer, Space, Venue } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ContractDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sent?: string; reminded?: string; error?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const { sent, reminded, error } = await searchParams;
  const contract = getContract(Number(id));
  if (!contract) notFound();

  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", contract.booking_id);
  const customer = booking ? get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id) : undefined;
  const space = booking ? get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id) : undefined;
  const venue = booking ? get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id) : undefined;
  const template = contract.template_id
    ? get<{ name: string }>("SELECT name FROM contract_templates WHERE id = ?", contract.template_id)
    : undefined;
  const settings = getSettings();
  const versions = all<Contract>("SELECT * FROM contracts WHERE booking_id = ? ORDER BY id DESC", contract.booking_id);

  if (!booking || !customer || !space || !venue) notFound();

  return (
    <div>
      <PageHeader
        title={`Contract #${contract.id}`}
        subtitle={`${booking.event_name} · ${customer.name} · ${fmtDate(booking.start_date)}`}
        actions={
          <>
            <a href={`/print/contract/${contract.id}`} target="_blank" className={buttonClass("secondary")}>
              Print / save as PDF
            </a>
            <a href={`/bookings/${booking.id}`} className={buttonClass("secondary")}>
              Open booking
            </a>
          </>
        }
      />

      {sent ? (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 ring-1 ring-emerald-200">
          The contract was sent to {customer.email}. The signature link is private to the customer.
        </p>
      ) : null}
      {reminded ? (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 ring-1 ring-emerald-200">
          A signature reminder was sent to {customer.email}.
        </p>
      ) : null}
      {error ? (
        <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200">{error}</p>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="border-b border-ink-100 px-8 py-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-ink-500">{settings.org_name}</p>
                <p className="mt-1 text-[11px] text-ink-500">
                  {settings.org_address} · {settings.org_phone} · {settings.org_email}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold text-ink-900">Rental agreement</p>
                <p className="text-[11px] text-ink-500">Contract #{contract.id}</p>
                <div className="mt-1 flex justify-end">
                  <Badge label={contract.status} />
                </div>
              </div>
            </div>
          </div>

          <div className="px-8 py-6">
            <div className="whitespace-pre-wrap font-serif text-[13.5px] leading-7 text-ink-800">{contract.body}</div>

            {contract.status === "signed" ? (
              <div className="mt-8 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                  Electronic signature on file
                </p>
                <p className="mt-1 font-serif text-lg italic text-ink-900">{contract.signed_name}</p>
                <p className="mt-1 text-[11px] text-ink-600">
                  Signed {fmtDateTime(contract.signed_at)} · IP record: {contract.signed_ip || "not recorded"}
                </p>
              </div>
            ) : (
              <div className="mt-8 border-t border-dashed border-ink-300 pt-4 text-[11px] text-ink-500">
                Signature: ______________________________ Date: ______________
              </div>
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Signature" subtitle={template ? template.name : "Default template"} />
            <div className="space-y-3 px-5 py-4">
              <dl className="grid grid-cols-2 gap-y-2 text-xs">
                <dt className="text-ink-500">Status</dt>
                <dd className="text-right">
                  <Badge label={contract.status} />
                </dd>
                <dt className="text-ink-500">Created</dt>
                <dd className="text-right text-ink-700">{fmtDateTime(contract.created_at)}</dd>
                <dt className="text-ink-500">Sent</dt>
                <dd className="text-right text-ink-700">{contract.sent_at ? fmtDateTime(contract.sent_at) : "—"}</dd>
                <dt className="text-ink-500">Signed</dt>
                <dd className="text-right text-ink-700">{contract.signed_at ? fmtDateTime(contract.signed_at) : "—"}</dd>
              </dl>

              {contract.status !== "void" && contract.status !== "signed" ? (
                <div className="flex flex-wrap gap-2">
                  <form action={sendContractAction}>
                    <input type="hidden" name="id" value={contract.id} />
                    <button className={buttonClass("primary", "sm")}>
                      {contract.status === "draft" ? "Send for signature" : "Resend email"}
                    </button>
                  </form>
                  <form action={sendContractReminderAction}>
                    <input type="hidden" name="id" value={contract.id} />
                    <button className={buttonClass("secondary", "sm")}>Send reminder</button>
                  </form>
                </div>
              ) : null}

              {contract.status !== "signed" && contract.status !== "void" ? (
                <details className="rounded-lg border border-ink-200 p-3">
                  <summary className="cursor-pointer text-[11px] font-medium text-ink-700">
                    Record a paper signature
                  </summary>
                  <div className="mt-3">
                    <ContractSignForm contractId={contract.id} customerName={customer.name} />
                  </div>
                </details>
              ) : null}

              {contract.status !== "void" ? (
                <form action={voidContractAction}>
                  <input type="hidden" name="id" value={contract.id} />
                  <button className={buttonClass("danger", "sm")}>Void this contract</button>
                </form>
              ) : (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                  This contract is void. Generate a new one from the booking.
                </p>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Booking summary" />
            <div className="space-y-2 px-5 py-4 text-xs">
              <div className="flex justify-between">
                <span className="text-ink-500">Event</span>
                <a href={`/bookings/${booking.id}`} className="text-right font-medium text-brand-700 hover:underline">
                  {booking.event_name}
                </a>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-500">Date</span>
                <span className="text-ink-800">{fmtDate(booking.start_date)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-500">Time</span>
                <span className="text-ink-800">
                  {fmtTime(booking.start_time)} – {fmtTime(booking.end_time)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-500">Space</span>
                <span className="text-right text-ink-800">
                  {space.name}
                  <span className="block text-[11px] text-ink-500">{venue.name}</span>
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-500">Renter</span>
                <span className="text-right text-ink-800">
                  {customer.name}
                  {customer.company ? <span className="block text-[11px] text-ink-500">{customer.company}</span> : null}
                </span>
              </div>
              <div className="mt-2 border-t border-ink-100 pt-3">
                <RentalFinancials
                  data={{
                    rate_type: booking.rate_type,
                    base_amount: booking.base_amount,
                    membership_fee: booking.membership_fee,
                    cleaning_fee: booking.cleaning_fee,
                    pavilion_hours: booking.pavilion_hours,
                    pavilion_rate: booking.pavilion_rate || settings.pavilion_rate,
                    pavilion_amount: booking.pavilion_amount,
                    av_fee: booking.av_fee,
                    addon_total: booking.addon_total,
                    discount_type: booking.discount_type,
                    discount_amount: booking.discount_amount,
                    tax_rate: booking.tax_rate,
                    tax_amount: booking.tax_amount,
                    total_amount: booking.total_amount,
                    deposit_amount: booking.deposit_amount,
                  }}
                  pavilionMinHours={settings.pavilion_min_hours}
                />
              </div>
            </div>
          </Card>

          {versions.length > 1 ? (
            <Card>
              <CardHeader title="Versions" subtitle={`${versions.length} contracts on this booking`} />
              <ul className="divide-y divide-ink-100 text-xs">
                {versions.map((v) => (
                  <li key={v.id} className="flex items-center justify-between px-5 py-2">
                    <a href={`/contracts/${v.id}`} className={v.id === contract.id ? "font-semibold text-brand-700" : "text-ink-700 hover:underline"}>
                      #{v.id} · {fmtDate(v.created_at.slice(0, 10))}
                    </a>
                    <Badge label={v.status} />
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
