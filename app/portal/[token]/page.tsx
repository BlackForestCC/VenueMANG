import type { Metadata } from "next";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Money,
  Table,
  Td,
  Th,
  buttonClass,
  inputClass,
  textareaClass,
} from "@/components/ui";
import { all } from "@/lib/db";
import { requestChange, signContract, uploadPortalDocument } from "@/lib/actions/portal";
import { getCustomerByToken, listBookings, listPayments } from "@/lib/queries";
import { getSettings } from "@/lib/settings";
import type { Contract, Customer, DocumentRow } from "@/lib/types";
import { fmtDate, fmtDateRange, fmtMoney, fmtTime, initials, todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Customer portal" };

function Shell({ org, children }: { org: { org_name: string; org_phone: string; org_email: string; org_address: string }; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">V</span>
            <div>
              <p className="text-sm font-semibold leading-tight text-ink-900">{org.org_name}</p>
              <p className="text-[11px] text-ink-500">{org.org_address}</p>
            </div>
          </div>
          <div className="text-right text-[11px] text-ink-500">
            <p>{org.org_phone}</p>
            <p>{org.org_email}</p>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-8">{children}</main>
      <footer className="mx-auto max-w-5xl px-5 pb-10 text-center text-[11px] text-ink-400">
        This portal link is private to one customer. Do not share it.
      </footer>
    </div>
  );
}

export default async function PortalPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ signed?: string; requested?: string; uploaded?: string; error?: string }>;
}) {
  const { token } = await params;
  const { signed, requested, uploaded, error } = await searchParams;
  const settings = getSettings();
  const customer: Customer | undefined = getCustomerByToken(token);

  if (!customer) {
    return (
      <Shell org={settings}>
        <div className="mx-auto max-w-md rounded-xl border border-ink-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-ink-900">This link is not valid</h1>
          <p className="mt-2 text-sm text-ink-500">
            The portal link is wrong, or the venue replaced it with a new link. Ask {settings.org_name} to send you a
            current link.
          </p>
          <p className="mt-4 text-xs text-ink-500">
            {settings.org_phone} · {settings.org_email}
          </p>
        </div>
      </Shell>
    );
  }

  const today = todayISO();
  const bookings = listBookings({ customerId: customer.id, order: "ORDER BY b.start_date DESC" });
  const upcoming = bookings
    .filter((b) => b.end_date >= today && ["inquiry", "pending", "approved", "confirmed"].includes(b.status))
    .reverse();
  const past = bookings.filter((b) => b.end_date < today || ["completed", "canceled"].includes(b.status));
  const openMoney = bookings.filter(
    (b) => !["inquiry", "canceled", "declined"].includes(b.status) && b.balance > 0,
  );
  const outstanding = openMoney.reduce((sum, b) => sum + b.balance, 0);
  const securityHeld = bookings.reduce((sum, b) => sum + Math.max(0, b.security_held), 0);

  const waitingContracts = all<Contract & { event_name: string; code: string; start_date: string; space_name: string }>(
    `SELECT ct.*, b.event_name, b.code, b.start_date, s.name AS space_name
     FROM contracts ct JOIN bookings b ON b.id = ct.booking_id JOIN spaces s ON s.id = b.space_id
     WHERE b.customer_id = ? AND ct.status IN ('draft','sent') AND b.status NOT IN ('canceled','declined')
     ORDER BY b.start_date ASC`,
    customer.id,
  );
  const payments = listPayments({ customerId: customer.id, limit: 20 });
  const documents = all<DocumentRow>(
    "SELECT * FROM documents WHERE customer_id = ? ORDER BY uploaded_at DESC",
    customer.id,
  );
  const requests = all<{ id: number; message: string; status: string; created_at: string; event_name: string }>(
    `SELECT cr.id, cr.message, cr.status, cr.created_at, b.event_name FROM change_requests cr
     JOIN bookings b ON b.id = cr.booking_id WHERE cr.customer_id = ? ORDER BY cr.created_at DESC LIMIT 10`,
    customer.id,
  );

  const notice = uploaded
    ? "Thank you. Your document is on file."
    : signed
      ? "Thank you. Your agreement is signed and your booking is confirmed."
      : requested
        ? "Your change request is sent. The venue will reply by email."
        : "";
  const errorText =
    error === "signature"
      ? "Type your full name and accept the agreement before you sign."
      : error === "contract"
        ? "That agreement is not on your account."
        : error === "void"
          ? "That agreement was replaced. Ask the venue for a new one."
          : error === "request"
            ? "Choose a booking and write at least a few words about the change."
            : error === "file"
              ? "Choose a file before you upload."
              : error === "toolarge"
                ? "The file is larger than 10 MB."
                : error === "payment"
                  ? "That booking is not on your account."
                  : "";

  return (
    <Shell org={settings}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-brand-700">Customer portal</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink-900">Hello, {customer.name.split(" ")[0]}</h1>
          <p className="mt-1 text-sm text-ink-500">
            {customer.company || "Your rental history, agreements and payments in one place."}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-ink-500">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-brand-700 ring-1 ring-ink-200">
            {initials(customer.name)}
          </span>
          <span>
            {customer.email}
            <span className="block text-[11px] text-ink-400">{customer.phone || ""}</span>
          </span>
        </div>
      </div>

      {notice ? (
        <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-200">{notice}</p>
      ) : null}
      {errorText ? (
        <p className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700 ring-1 ring-rose-200">{errorText}</p>
      ) : null}

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-ink-200 bg-white px-4 py-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-ink-500">Balance due</p>
          <p className={`mt-1 text-2xl font-semibold tabular-nums ${outstanding > 0 ? "text-amber-700" : "text-ink-900"}`}>
            {fmtMoney(outstanding)}
          </p>
          <p className="mt-1 text-xs text-ink-500">
            {openMoney.length === 0
              ? "No open balance"
              : `${openMoney.length} booking${openMoney.length === 1 ? "" : "s"} with a balance`}
          </p>
        </div>
        <div className="rounded-xl border border-ink-200 bg-white px-4 py-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-ink-500">Security deposit held</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-ink-900">{fmtMoney(securityHeld)}</p>
          <p className="mt-1 text-xs text-ink-500">Refunded after the event</p>
        </div>
        <div className="rounded-xl border border-ink-200 bg-white px-4 py-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-ink-500">Next rental</p>
          <p className="mt-1 text-lg font-semibold text-ink-900">
            {upcoming.length > 0 ? fmtDate(upcoming[upcoming.length - 1]?.start_date) : "None booked"}
          </p>
          <p className="mt-1 truncate text-xs text-ink-500">
            {upcoming.length > 0 ? upcoming[upcoming.length - 1]?.space_name : "Browse the venue and send a request"}
          </p>
        </div>
      </div>

      <div className="space-y-4">
        <div id="contracts" className="scroll-mt-4">
        <Card>
          <CardHeader
            title="Agreements to sign"
            subtitle={
              waitingContracts.length > 0
                ? "Read the full agreement, then type your name to sign."
                : "You have no agreements waiting for a signature."
            }
          />
          {waitingContracts.length === 0 ? (
            <EmptyState title="Nothing to sign" hint="Signed agreements stay in your records below." />
          ) : (
            <div className="divide-y divide-ink-100">
              {waitingContracts.map((c) => (
                <div key={c.id} className="px-5 py-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink-900">
                        {c.event_name} · {c.space_name}
                      </p>
                      <p className="text-xs text-ink-500">
                        {c.code} · {fmtDate(c.start_date)}
                      </p>
                    </div>
                    <Badge label={c.status === "draft" ? "Sent to you" : "Awaiting signature"} tone="sent" />
                  </div>

                  <details className="rounded-lg border border-ink-200 bg-ink-50/40">
                    <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-ink-700">
                      Read the full agreement
                    </summary>
                    <div className="max-h-96 overflow-y-auto border-t border-ink-200 bg-white px-4 py-3">
                      <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-ink-700">{c.body}</pre>
                    </div>
                  </details>

                  <form action={signContract} className="mt-3 space-y-3 rounded-lg border border-brand-200 bg-brand-50/50 p-3">
                    <input type="hidden" name="token" value={token} />
                    <input type="hidden" name="contract_id" value={c.id} />
                    <Field label="Type your full name to sign" hint="This is your electronic signature on the agreement.">
                      <input
                        name="signed_name"
                        required
                        defaultValue={customer.name}
                        className={`${inputClass} max-w-sm`}
                        autoComplete="name"
                      />
                    </Field>
                    <label className="flex items-start gap-2 text-xs text-ink-700">
                      <input type="checkbox" name="agree" required className="mt-0.5 h-4 w-4 rounded border-ink-300" />
                      I have read the agreement and I accept it. I agree that my typed name is my signature.
                    </label>
                    <button type="submit" className={buttonClass("primary")}>
                      Sign agreement
                    </button>
                  </form>
                </div>
              ))}
            </div>
          )}
        </Card>
        </div>

        <Card>
          <CardHeader title="Upcoming rentals" subtitle="Your confirmed and pending bookings" />
          {upcoming.length === 0 ? (
            <EmptyState title="No upcoming rentals" hint="When you book a space, the details appear here." />
          ) : (
            <div className="divide-y divide-ink-100">
              {upcoming.map((b) => (
                <div key={b.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink-900">{b.event_name}</p>
                      <Badge label={b.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-ink-500">
                      {b.space_name} · {b.venue_name}
                    </p>
                    <p className="mt-1 text-xs text-ink-600">
                      {fmtDateRange(b.start_date, b.end_date)} · {fmtTime(b.start_time)} to {fmtTime(b.end_time)}
                    </p>
                    {b.contract_status !== "signed" && b.status === "confirmed" ? (
                      <p className="mt-1 text-[11px] text-amber-700">The venue has this booking confirmed.</p>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-ink-500">Balance</p>
                    <p className={`text-sm font-semibold tabular-nums ${b.balance > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                      {b.balance > 0 ? fmtMoney(b.balance) : "Paid in full"}
                    </p>
                    {b.balance > 0 ? (
                      <a
                        href={`/api/stripe/checkout?bookingId=${b.id}&amount=${b.balance}`}
                        className={`${buttonClass("primary", "sm")} mt-1.5`}
                      >
                        Pay online
                      </a>
                    ) : null}
                    <p className="mt-1 text-[10px] text-ink-400">Card payment is on when the venue enables it.</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title="Payment history" subtitle="Download a receipt for any payment" />
            {payments.length === 0 ? (
              <EmptyState title="No payments yet" />
            ) : (
              <Table
                head={
                  <tr>
                    <Th>Date</Th>
                    <Th>For</Th>
                    <Th className="text-right">Amount</Th>
                    <Th>Receipt</Th>
                  </tr>
                }
              >
                {payments.map((p) => (
                  <tr key={p.id}>
                    <Td className="whitespace-nowrap text-xs">{fmtDate(p.paid_at)}</Td>
                    <Td className="text-xs">
                      {p.kind.replace(/_/g, " ")}
                      <span className="block text-ink-500">{p.event_name || "—"}</span>
                    </Td>
                    <Td className={`text-right tabular-nums ${p.kind.includes("refund") ? "text-rose-700" : ""}`}>
                      {p.kind.includes("refund") ? "−" : ""}
                      <Money cents={p.amount} />
                    </Td>
                    <Td className="text-xs">
                      <a href={`/print/receipt/${p.id}`} className="text-brand-700 hover:underline">
                        {p.receipt_no}
                      </a>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          <div id="documents" className="scroll-mt-4">
          <Card>
            <CardHeader title="Your documents" subtitle="Upload a certificate of insurance or another file" />
            <div className="space-y-3 px-5 py-4">
              {documents.length === 0 ? (
                <p className="text-xs text-ink-500">No documents on file.</p>
              ) : (
                <ul className="divide-y divide-ink-100">
                  {documents.map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <a href={`/api/files/${d.id}?token=${token}`} className="block truncate text-xs font-medium text-brand-700 hover:underline">
                          {d.name}
                        </a>
                        <p className="text-[11px] text-ink-500">
                          {d.kind} · {fmtDate(d.uploaded_at)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <form action={uploadPortalDocument} className="space-y-2 border-t border-ink-100 pt-3">
                <input type="hidden" name="token" value={token} />
                <Field label="Upload a document">
                  <input
                    type="file"
                    name="file"
                    required
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/*"
                    className="block w-full text-xs text-ink-600 file:mr-2 file:rounded-md file:border-0 file:bg-ink-100 file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-ink-700"
                  />
                </Field>
                {upcoming.length > 0 ? (
                  <Field label="Attach to rental (optional)">
                    <select name="booking_id" className={inputClass} defaultValue="">
                      <option value="">My account (all rentals)</option>
                      {upcoming.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.event_name} — {fmtDate(b.start_date)}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : null}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Field label="Label (optional)">
                    <input name="name" className={inputClass} placeholder="Certificate of insurance 2027" />
                  </Field>
                  <Field label="Note (optional)">
                    <input name="note" className={inputClass} placeholder="Policy ends Dec 2027" />
                  </Field>
                </div>
                <button type="submit" className={buttonClass("secondary", "sm")}>
                  Upload
                </button>
                <p className="text-[11px] text-ink-400">PDF or image up to 10 MB.</p>
              </form>
            </div>
          </Card>
          </div>
        </div>

        <div id="change" className="scroll-mt-4">
        <Card>
          <CardHeader
            title="Request a change"
            subtitle="Ask to move a date, change a time or add equipment. The venue replies by email."
          />
          <div className="grid grid-cols-1 gap-4 px-5 py-4 lg:grid-cols-2">
            <form action={requestChange} className="space-y-3">
              <input type="hidden" name="token" value={token} />
              <Field label="Which booking?">
                <select name="booking_id" required className={inputClass} defaultValue="">
                  <option value="" disabled>
                    Choose a booking
                  </option>
                  {upcoming.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.event_name} — {fmtDate(b.start_date)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="What do you need to change?">
                <textarea
                  name="message"
                  required
                  rows={4}
                  className={textareaClass}
                  placeholder="We would like to start the setup at 3:00 PM instead of 4:00 PM."
                />
              </Field>
              <button type="submit" className={buttonClass("primary")} disabled={upcoming.length === 0}>
                Send request
              </button>
            </form>

            <div>
              <p className="mb-2 text-xs font-semibold text-ink-800">Your recent requests</p>
              {requests.length === 0 ? (
                <p className="text-xs text-ink-500">You have not sent a change request.</p>
              ) : (
                <ul className="space-y-2">
                  {requests.map((r) => (
                    <li key={r.id} className="rounded-lg border border-ink-200 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-ink-800">{r.event_name}</span>
                        <Badge label={r.status} />
                      </div>
                      <p className="mt-1 text-xs text-ink-600">{r.message}</p>
                      <p className="mt-1 text-[10px] text-ink-400">{fmtDate(r.created_at)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Card>
        </div>

        <Card>
          <CardHeader title="Past rentals" subtitle="Earlier bookings on your account" />
          {past.length === 0 ? (
            <EmptyState title="No past rentals" />
          ) : (
            <Table
              head={
                <tr>
                  <Th>Event</Th>
                  <Th>Date</Th>
                  <Th>Space</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Total</Th>
                  <Th className="text-right">Balance</Th>
                </tr>
              }
            >
              {past.map((b) => (
                <tr key={b.id}>
                  <Td className="text-xs font-medium text-ink-800">{b.event_name}</Td>
                  <Td className="whitespace-nowrap text-xs">{fmtDate(b.start_date)}</Td>
                  <Td className="text-xs">{b.space_name}</Td>
                  <Td>
                    <Badge label={b.status} />
                  </Td>
                  <Td className="text-right tabular-nums">
                    <Money cents={b.total_amount} />
                  </Td>
                  <Td className={`text-right text-xs font-semibold tabular-nums ${b.balance > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                    {b.balance > 0 ? fmtMoney(b.balance) : "Paid in full"}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      <p className="mt-6 text-center text-[11px] text-ink-400">
        Questions? Call {settings.org_phone} or email {settings.org_email}.
      </p>
    </Shell>
  );
}
