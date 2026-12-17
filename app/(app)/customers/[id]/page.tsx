import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
  inputClass,
  textareaClass,
} from "@/components/ui";
import CopyField from "@/components/copy-field";
import { requireUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import {
  archiveCustomer,
  deleteDocument,
  regeneratePortalToken,
  saveDocument,
  sendPortalLink,
  updateCustomer,
} from "@/lib/actions/customers";
import { listBookings, listPayments } from "@/lib/queries";
import type { ChangeRequest, Contract, Customer, DocumentRow } from "@/lib/types";
import { fmtDate, fmtDateTime, fmtMoney, initials } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const customer = get<Customer>("SELECT name FROM customers WHERE id = ?", Number(id));
  return { title: `${customer?.name ?? "Customer"} — VenueFlow` };
}

const TYPE_LABEL: Record<string, string> = {
  individual: "Individual",
  business: "Business",
  nonprofit: "Nonprofit",
  member: "Member",
};

export default async function CustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; sent?: string; uploaded?: string; error?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { saved, sent, uploaded, error } = await searchParams;
  const customerId = Number(id);
  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", customerId);
  if (!customer) notFound();

  const bookings = listBookings({ customerId, order: "ORDER BY b.start_date DESC" });
  const payments = listPayments({ customerId, limit: 12 });
  const documents = all<DocumentRow>(
    "SELECT * FROM documents WHERE customer_id = ? ORDER BY uploaded_at DESC",
    customerId,
  );
  const contracts = all<Contract & { code: string; event_name: string; start_date: string }>(
    `SELECT ct.*, b.code, b.event_name, b.start_date FROM contracts ct
     JOIN bookings b ON b.id = ct.booking_id WHERE b.customer_id = ? ORDER BY ct.id DESC`,
    customerId,
  );
  const changeRequests = all<ChangeRequest & { event_name: string }>(
    `SELECT cr.*, b.event_name FROM change_requests cr JOIN bookings b ON b.id = cr.booking_id
     WHERE cr.customer_id = ? ORDER BY cr.created_at DESC`,
    customerId,
  );
  const activeBookings = bookings.filter((b) => ["inquiry", "pending", "approved", "confirmed"].includes(b.status));

  const lifetime = bookings
    .filter((b) => b.status !== "canceled")
    .reduce((sum, b) => sum + b.net_paid, 0);
  const outstanding = bookings
    .filter((b) => ["approved", "confirmed", "completed"].includes(b.status))
    .reduce((sum, b) => sum + b.balance, 0);
  const securityHeld = bookings.reduce((sum, b) => sum + Math.max(0, b.security_held), 0);

  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const portalUrl = `${proto}://${host}/portal/${customer.portal_token}`;
  const archived = customer.notes.startsWith("[Archived");
  const canEdit = user.role !== "viewer";

  return (
    <div>
      <PageHeader
        title={customer.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge label={TYPE_LABEL[customer.type] ?? customer.type} tone={customer.type === "nonprofit" ? "approved" : "draft"} />
            {customer.company ? <span>{customer.company}</span> : null}
            {archived ? <Badge label="Archived" tone="draft" /> : null}
            <span className="text-ink-300">·</span>
            <span>Customer since {fmtDate(customer.created_at)}</span>
          </span>
        }
        actions={
          <>
            <a href="/customers" className="text-sm text-ink-500 hover:text-ink-800">
              ← All customers
            </a>
            {canEdit ? (
              <form action={sendPortalLink}>
                <input type="hidden" name="id" value={customer.id} />
                <Button variant="secondary" size="sm" type="submit">
                  Email portal link
                </Button>
              </form>
            ) : null}
            <a href={`/bookings/new?customer=${customer.id}`} className="rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700">
              New booking
            </a>
          </>
        }
      />

      {saved || sent || uploaded ? (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 ring-1 ring-emerald-200">
          {uploaded ? "Document uploaded and filed on this record." : sent ? "Portal link email saved. Check the outbox in Communications." : "Customer record saved."}
        </p>
      ) : null}
      {error ? (
        <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">
          {error === "readonly"
            ? "Your role cannot change customer records."
            : error === "file"
              ? "Choose a file before you upload."
              : error === "toolarge"
                ? "The file is larger than 10 MB."
                : error === "noemail"
                  ? "Add an email address before you send the portal link."
                  : "The customer name is required."}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Lifetime paid" value={fmtMoney(lifetime)} hint={`${bookings.length} rentals on record`} accent="brand" />
        <Stat
          label="Outstanding balance"
          value={fmtMoney(outstanding)}
          hint={outstanding > 0 ? "Open on active bookings" : "Nothing open"}
          accent={outstanding > 0 ? "rose" : "none"}
        />
        <Stat label="Security deposits held" value={fmtMoney(securityHeld)} hint={`${activeBookings.length} active bookings`} />
        <Stat
          label="Last event"
          value={bookings.find((b) => b.start_date <= new Date().toISOString().slice(0, 10))?.start_date
            ? fmtDate(bookings.find((b) => b.start_date <= new Date().toISOString().slice(0, 10))!.start_date)
            : "None yet"}
          hint={customer.email || "No email address"}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card>
            <CardHeader
              title="Rental history"
              subtitle="Every booking on this record, newest first"
              action={
                <a href={`/bookings?q=${encodeURIComponent(customer.name)}`} className="text-xs font-medium text-brand-700 hover:underline">
                  Open in bookings →
                </a>
              }
            />
            {bookings.length === 0 ? (
              <EmptyState title="No rentals yet" hint="Create a booking to start the history for this customer." />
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
                {bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-ink-50/60">
                    <Td>
                      <a href={`/bookings/${b.id}`} className="font-medium text-ink-900 hover:text-brand-700">
                        {b.event_name}
                      </a>
                      <p className="text-xs text-ink-500">
                        {b.code} · {b.event_type || "No type"}
                      </p>
                    </Td>
                    <Td className="whitespace-nowrap text-xs">{fmtDate(b.start_date)}</Td>
                    <Td className="text-xs">{b.space_name}</Td>
                    <Td>
                      <Badge label={b.status} />
                    </Td>
                    <Td className="text-right tabular-nums">
                      <Money cents={b.total_amount} />
                    </Td>
                    <Td className="text-right tabular-nums">
                      {b.balance > 0 ? <span className="font-medium text-amber-700">{fmtMoney(b.balance)}</span> : <span className="text-ink-400">Paid</span>}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          <Card>
            <CardHeader title="Payment history" subtitle="Receipts are kept for every payment" action={<a href="/payments" className="text-xs font-medium text-brand-700 hover:underline">All payments →</a>} />
            {payments.length === 0 ? (
              <EmptyState title="No payments recorded" />
            ) : (
              <Table
                head={
                  <tr>
                    <Th>Date</Th>
                    <Th>Kind</Th>
                    <Th>Method</Th>
                    <Th>Event</Th>
                    <Th className="text-right">Amount</Th>
                    <Th>Receipt</Th>
                  </tr>
                }
              >
                {payments.map((p) => (
                  <tr key={p.id}>
                    <Td className="whitespace-nowrap text-xs">{fmtDate(p.paid_at)}</Td>
                    <Td className="text-xs capitalize">{p.kind.replace(/_/g, " ")}</Td>
                    <Td className="text-xs capitalize">{p.method}</Td>
                    <Td className="text-xs">{p.event_name || "—"}</Td>
                    <Td className={`text-right tabular-nums ${p.kind.includes("refund") ? "text-rose-700" : "text-ink-800"}`}>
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

          <Card>
            <CardHeader title="Contracts" subtitle="Agreements generated for this customer" />
            {contracts.length === 0 ? (
              <EmptyState title="No contracts yet" hint="Contracts are created from a booking." />
            ) : (
              <Table
                head={
                  <tr>
                    <Th>Agreement</Th>
                    <Th>Event</Th>
                    <Th>Status</Th>
                    <Th>Signed</Th>
                    <Th />
                  </tr>
                }
              >
                {contracts.map((c) => (
                  <tr key={c.id}>
                    <Td className="text-xs">#{c.id}</Td>
                    <Td className="text-xs">
                      {c.event_name}
                      <span className="block text-ink-500">{c.code}</span>
                    </Td>
                    <Td>
                      <Badge label={c.status} />
                    </Td>
                    <Td className="text-xs">
                      {c.signed_at ? (
                        <>
                          {c.signed_name}
                          <span className="block text-ink-500">{fmtDateTime(c.signed_at)}</span>
                        </>
                      ) : (
                        <span className="text-ink-400">Not signed</span>
                      )}
                    </Td>
                    <Td className="text-right">
                      <a href={`/contracts/${c.id}`} className="text-xs text-brand-700 hover:underline">
                        Open
                      </a>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          <Card>
            <CardHeader title="Change requests" subtitle="Messages the customer sent from the portal" />
            {changeRequests.length === 0 ? (
              <EmptyState title="No change requests" />
            ) : (
              <ul className="divide-y divide-ink-100">
                {changeRequests.map((cr) => (
                  <li key={cr.id} className="px-5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <a href={`/bookings/${cr.booking_id}`} className="text-sm font-medium text-ink-800 hover:text-brand-700">
                        {cr.event_name}
                      </a>
                      <Badge label={cr.status} />
                    </div>
                    <p className="mt-1 text-xs text-ink-600">{cr.message}</p>
                    <p className="mt-1 text-[11px] text-ink-400">{fmtDateTime(cr.created_at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Portal access" subtitle="One private link for this customer" />
            <div className="space-y-3 px-5 py-4">
              <CopyField value={portalUrl} label="Customer portal link" />
              <p className="text-[11px] text-ink-500">
                The link shows bookings, contracts, receipts and documents for this customer only. Anyone with the
                link can open it, so send it to the customer&apos;s own address.
              </p>
              {canEdit ? (
                <div className="flex flex-wrap gap-2">
                  <form action={regeneratePortalToken}>
                    <input type="hidden" name="id" value={customer.id} />
                    <Button variant="secondary" size="sm" type="submit">
                      New link
                    </Button>
                  </form>
                  <a href={portalUrl} target="_blank" className="inline-flex items-center rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs font-medium text-ink-700 hover:bg-ink-50">
                    Open portal ↗
                  </a>
                </div>
              ) : null}
            </div>
          </Card>

          <Card>
            <CardHeader title="Insurance and documents" subtitle="Certificates, tax forms and signed files" />
            <div className="space-y-3 px-5 py-4">
              {documents.length === 0 ? (
                <p className="text-xs text-ink-500">No documents on file.</p>
              ) : (
                <ul className="divide-y divide-ink-100">
                  {documents.map((d) => (
                    <li key={d.id} className="flex items-start justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <a
                          href={`/api/files/${d.id}`}
                          target="_blank"
                          className="block truncate text-xs font-medium text-brand-700 hover:underline"
                        >
                          {d.name}
                        </a>
                        <p className="text-[11px] text-ink-500">
                          {d.kind} · {(d.size / 1024).toFixed(0)} KB · {fmtDate(d.uploaded_at)}
                        </p>
                        {d.note ? <p className="text-[11px] text-ink-400">{d.note}</p> : null}
                      </div>
                      {canEdit ? (
                        <form action={deleteDocument}>
                          <input type="hidden" name="document_id" value={d.id} />
                          <input type="hidden" name="customer_id" value={customer.id} />
                          <button type="submit" className="text-[11px] text-rose-600 hover:underline">
                            Remove
                          </button>
                        </form>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}

              {canEdit ? (
                <form action={saveDocument} className="space-y-2 border-t border-ink-100 pt-3">
                  <input type="hidden" name="customer_id" value={customer.id} />
                  <Field label="Upload document">
                    <input type="file" name="file" required className="block w-full text-xs text-ink-600 file:mr-2 file:rounded-md file:border-0 file:bg-ink-100 file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-ink-700" />
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Kind">
                      <select name="kind" className={inputClass} defaultValue="insurance">
                        <option value="insurance">Insurance</option>
                        <option value="certificate">Certificate</option>
                        <option value="contract">Contract</option>
                        <option value="check">Check image</option>
                        <option value="tax">Tax form</option>
                        <option value="other">Other</option>
                      </select>
                    </Field>
                    <Field label="Note">
                      <input name="note" className={inputClass} placeholder="Policy ends Dec 2027" />
                    </Field>
                  </div>
                  <Button type="submit" variant="secondary" size="sm">
                    Upload
                  </Button>
                  <p className="text-[11px] text-ink-400">PDF, image or document up to 10 MB.</p>
                </form>
              ) : null}
            </div>
          </Card>

          <Card>
            <CardHeader title="Profile and billing" subtitle="Edits are kept in the activity log" />
            <form action={updateCustomer} className="space-y-3 px-5 py-4">
              <input type="hidden" name="id" value={customer.id} />
              <Field label="Name">
                <input name="name" defaultValue={customer.name} required className={inputClass} />
              </Field>
              <Field label="Business or organization">
                <input name="company" defaultValue={customer.company} className={inputClass} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Type">
                  <select name="type" defaultValue={customer.type} className={inputClass}>
                    <option value="individual">Individual</option>
                    <option value="business">Business</option>
                    <option value="nonprofit">Nonprofit</option>
                    <option value="member">Member</option>
                  </select>
                </Field>
                <Field label="Phone">
                  <input name="phone" defaultValue={customer.phone} className={inputClass} />
                </Field>
              </div>
              <Field label="Email">
                <input name="email" type="email" defaultValue={customer.email} className={inputClass} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Street address" className="col-span-2">
                  <input name="address" defaultValue={customer.address} className={inputClass} />
                </Field>
                <Field label="City">
                  <input name="city" defaultValue={customer.city} className={inputClass} />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="State">
                    <input name="state" defaultValue={customer.state} className={inputClass} />
                  </Field>
                  <Field label="ZIP">
                    <input name="zip" defaultValue={customer.zip} className={inputClass} />
                  </Field>
                </div>
              </div>

              <div className="border-t border-ink-100 pt-3">
                <p className="mb-2 text-xs font-semibold text-ink-800">Billing information</p>
                <div className="space-y-2">
                  <Field label="Billing name">
                    <input name="billing_name" defaultValue={customer.billing_name} className={inputClass} />
                  </Field>
                  <Field label="Billing email">
                    <input name="billing_email" type="email" defaultValue={customer.billing_email} className={inputClass} />
                  </Field>
                  <Field label="Billing address">
                    <textarea name="billing_address" defaultValue={customer.billing_address} className={textareaClass} rows={2} />
                  </Field>
                  <label className="flex items-center gap-2 text-xs text-ink-700">
                    <input type="checkbox" name="tax_exempt" defaultChecked={customer.tax_exempt === 1} className="h-3.5 w-3.5 rounded border-ink-300" />
                    Tax exempt
                  </label>
                </div>
              </div>

              <Field label="Internal notes" hint="Not shown to the customer">
                <textarea name="notes" defaultValue={customer.notes} rows={3} className={textareaClass} />
              </Field>

              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" disabled={!canEdit}>
                  Save customer
                </Button>
              </div>
            </form>
            {canEdit ? (
              <form action={archiveCustomer} className="border-t border-ink-100 px-5 py-3">
                <input type="hidden" name="id" value={customer.id} />
                <Button type="submit" variant="danger" size="sm">
                  {archived ? "Restore customer" : "Archive customer"}
                </Button>
                <p className="mt-1.5 text-[11px] text-ink-500">
                  Archived records keep their bookings, payments and documents. Nothing is deleted.
                </p>
              </form>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  );
}
