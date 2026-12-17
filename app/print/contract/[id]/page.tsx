import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth";
import { get } from "@/lib/db";
import { getContract } from "@/lib/contracts";
import { getSettings } from "@/lib/settings";
import { fmtDate, fmtDateTime } from "@/lib/utils";
import type { Booking, Customer, Space, Venue } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PrintContractPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const contract = getContract(Number(id));
  if (!contract) notFound();

  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", contract.booking_id);
  const customer = booking ? get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id) : undefined;
  const space = booking ? get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id) : undefined;
  const venue = booking ? get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id) : undefined;
  const settings = getSettings();
  if (!booking || !customer || !space || !venue) notFound();

  return (
    <div className="min-h-screen bg-ink-100 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[8.5in] items-center justify-between px-2">
        <a href={`/contracts/${contract.id}`} className="text-sm text-ink-600 hover:text-ink-900">
          ← Back to contract
        </a>
        <PrintButton label="Print contract" />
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
            <p className="text-[11px] uppercase tracking-widest text-ink-500">Contract</p>
            <p className="text-base font-semibold text-ink-900">#{contract.id}</p>
            <p className="text-[11px] text-ink-600">{fmtDate(contract.created_at.slice(0, 10))}</p>
          </div>
        </header>

        <div className="mt-7 whitespace-pre-wrap font-serif text-[12.5px] leading-6 text-ink-900">{contract.body}</div>

        <div className="mt-10 grid grid-cols-2 gap-10 border-t border-ink-300 pt-8 text-[11px]">
          <div>
            <p className="mb-8 text-ink-500">Renter signature</p>
            <div className="border-b border-ink-500" />
            <p className="mt-1 text-ink-700">{contract.signed_name || customer.name}</p>
          </div>
          <div>
            <p className="mb-8 text-ink-500">Date</p>
            <div className="border-b border-ink-500" />
            <p className="mt-1 text-ink-700">{contract.signed_at ? fmtDateTime(contract.signed_at) : "Not signed"}</p>
          </div>
        </div>

        <footer className="mt-10 border-t border-ink-200 pt-3 text-[10px] text-ink-500">
          Event: {booking.event_name} · {space.name} · {fmtDate(booking.start_date)} · Booking {booking.code}
          <br />
          {contract.status === "signed"
            ? `Signed electronically by ${contract.signed_name} on ${fmtDateTime(contract.signed_at)}. Signature ${contract.signed_ip || "on file"}.`
            : "This copy is unsigned."}
        </footer>
      </article>
    </div>
  );
}
