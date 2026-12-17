import { notFound } from "next/navigation";
import { Badge, Card, CardHeader, EmptyState, Field, Input, PageHeader, Select, Textarea, buttonClass, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { getBooking, listSpaces } from "@/lib/queries";
import { addBookingNote, resendBookingEmail, setBookingStatus, updateBooking, updateBookingPricing } from "@/lib/actions/bookings";
import { deleteDocument, saveDocument } from "@/lib/actions/customers";
import { messagesForBooking } from "@/lib/email";
import { BookingContractPanel } from "@/components/booking-contract-panel";
import { BookingPaymentsPanel } from "@/components/booking-payments-panel";
import { RentalFinancials } from "@/components/rental-financials";
import { getSettings } from "@/lib/settings";
import type { ActivityLog, Addon, BookingAddon, Customer, DocumentRow } from "@/lib/types";
import { fmtDate, fmtDateRange, fmtDateTime, fmtMoney, fmtTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  created: "Booking created. The inquiry confirmation is in the outbox for this customer.",
  saved: "Event details saved. The price was recalculated from the room rates.",
  pricing: "Pricing saved and the total was updated.",
  note: "Internal note added.",
  email: "The message was generated and stored in the outbox.",
  status: "Booking status updated.",
  confirmed: "Booking confirmed.",
  "confirmed-unsigned": "Booking confirmed, but the rental agreement is not signed yet. Send it to the customer.",
  uploaded: "Document attached to this rental.",
  removed: "Document removed.",
};

const DOC_KINDS: Record<string, string> = {
  insurance: "Proof of insurance",
  certificate: "Certificate",
  contract: "Signed contract",
  check: "Check image",
  tax: "Tax form",
  other: "Other",
};

function StatusForm({
  bookingId,
  status,
  label,
  variant = "secondary",
}: {
  bookingId: number;
  status: string;
  label: string;
  variant?: "primary" | "secondary" | "danger" | "success" | "ghost";
}) {
  return (
    <form action={setBookingStatus}>
      <input type="hidden" name="booking_id" value={bookingId} />
      <input type="hidden" name="status" value={status} />
      <button className={buttonClass(variant, "sm")}>{label}</button>
    </form>
  );
}

export default async function BookingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { notice, error } = await searchParams;
  const booking = getBooking(Number(id));
  if (!booking) notFound();
  const readOnly = user.role === "viewer";

  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id)!;
  const settings = getSettings();
  const spaces = listSpaces();
  const addons = all<Addon>("SELECT * FROM addons WHERE active = 1 ORDER BY name");
  const chosen = all<BookingAddon>("SELECT * FROM booking_addons WHERE booking_id = ?", booking.id);
  const chosenIds = new Set(chosen.map((c) => c.addon_id));
  const coordinators = all<{ id: number; name: string }>("SELECT id, name FROM users WHERE active = 1 ORDER BY name");
  const messages = messagesForBooking(booking.id);
  const activity = all<ActivityLog>(
    "SELECT * FROM activity_logs WHERE entity = 'booking' AND entity_id = ? ORDER BY created_at DESC LIMIT 25",
    String(booking.id),
  );
  const documents = all<DocumentRow>(
    "SELECT * FROM documents WHERE booking_id = ? OR customer_id = ? ORDER BY uploaded_at DESC",
    booking.id,
    booking.customer_id,
  );
  const subtotal = booking.base_amount + booking.addon_total;
  const due = booking.balance;
  const isActive = ["inquiry", "pending", "approved", "confirmed"].includes(booking.status);

  return (
    <div>
      <PageHeader
        title={booking.event_name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span>{booking.code}</span>
            <span className="text-ink-300">·</span>
            <Badge label={booking.status} />
            <span className="text-ink-300">·</span>
            <span>{fmtDateRange(booking.start_date, booking.end_date)}</span>
            <span className="text-ink-300">·</span>
            <span>{booking.space_name}</span>
          </span>
        }
        actions={
          <>
            <a href="/bookings" className={buttonClass("ghost", "sm")}>
              ← Bookings
            </a>
            {!readOnly && ["inquiry", "pending"].includes(booking.status) ? (
              <StatusForm bookingId={booking.id} status="pending" label="Move to pending" />
            ) : null}
            {!readOnly && booking.status === "pending" ? (
              <StatusForm bookingId={booking.id} status="approved" label="Approve" variant="success" />
            ) : null}
            {!readOnly && booking.status === "approved" ? (
              <StatusForm bookingId={booking.id} status="confirmed" label="Confirm booking" variant="success" />
            ) : null}
            {!readOnly && booking.status === "confirmed" ? (
              <StatusForm bookingId={booking.id} status="completed" label="Mark completed" variant="success" />
            ) : null}
            {!readOnly && (booking.status === "canceled" || booking.status === "declined") ? (
              <StatusForm bookingId={booking.id} status="pending" label="Reopen" />
            ) : null}
            {!readOnly && ["inquiry", "pending"].includes(booking.status) ? (
              <StatusForm bookingId={booking.id} status="declined" label="Decline" variant="danger" />
            ) : null}
          </>
        }
      />

      {notice && NOTICES[notice] ? (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 ring-1 ring-emerald-200">{NOTICES[notice]}</p>
      ) : null}
      {error ? (
        <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">{decodeURIComponent(error)}</p>
      ) : null}
      {booking.status === "confirmed" && booking.contract_status !== "signed" ? (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
          This booking is confirmed but the rental agreement is not signed. Send it from the contract panel below.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card>
            <CardHeader
              title="Event details"
              subtitle="Changes recalculate the price and check the calendar again"
              action={<span className="text-[11px] text-ink-500">Updated {fmtDateTime(booking.updated_at)}</span>}
            />
            <form action={updateBooking} className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
              <input type="hidden" name="booking_id" value={booking.id} />
              <Field label="Event name" className="sm:col-span-2">
                <Input name="event_name" defaultValue={booking.event_name} required disabled={readOnly} />
              </Field>
              <Field label="Event type">
                <Input name="event_type" defaultValue={booking.event_type} disabled={readOnly} />
              </Field>
              <Field label="Attendance">
                <Input name="attendance" type="number" min={0} defaultValue={booking.attendance} disabled={readOnly} />
              </Field>
              <Field label="Space" className="sm:col-span-2">
                <Select name="space_id" defaultValue={booking.space_id} disabled={readOnly}>
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Coordinator">
                <Select name="coordinator_id" defaultValue={booking.coordinator_id ?? ""} disabled={readOnly}>
                  <option value="">Not assigned</option>
                  {coordinators.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Room configuration">
                <Input name="room_config" defaultValue={booking.room_config} disabled={readOnly} />
              </Field>
              <Field label="Start date">
                <Input name="start_date" type="date" defaultValue={booking.start_date} disabled={readOnly} />
              </Field>
              <Field label="End date">
                <Input name="end_date" type="date" defaultValue={booking.end_date} disabled={readOnly} />
              </Field>
              <Field label="Start time">
                <Input name="start_time" type="time" defaultValue={booking.start_time} disabled={readOnly} />
              </Field>
              <Field label="End time">
                <Input name="end_time" type="time" defaultValue={booking.end_time} disabled={readOnly} />
              </Field>
              <Field label="Setup (min)">
                <Input name="setup_minutes" type="number" min={0} step={5} defaultValue={booking.setup_minutes} disabled={readOnly} />
              </Field>
              <Field label="Cleanup (min)">
                <Input name="cleanup_minutes" type="number" min={0} step={5} defaultValue={booking.cleanup_minutes} disabled={readOnly} />
              </Field>
              <Field label="Tables">
                <Input name="tables_qty" type="number" min={0} defaultValue={booking.tables_qty} disabled={readOnly} />
              </Field>
              <Field label="Chairs">
                <Input name="chairs_qty" type="number" min={0} defaultValue={booking.chairs_qty} disabled={readOnly} />
              </Field>
              <Field label="Equipment" className="sm:col-span-2 lg:col-span-4">
                <Input name="equipment" defaultValue={booking.equipment} disabled={readOnly} />
              </Field>
              <Field label="Accommodations" className="sm:col-span-2">
                <Input name="accommodations" defaultValue={booking.accommodations} disabled={readOnly} />
              </Field>
              <Field label="Renter requests" className="sm:col-span-2">
                <Input name="requests" defaultValue={booking.requests} disabled={readOnly} />
              </Field>
              <Field label="Description" className="sm:col-span-2 lg:col-span-4">
                <Textarea name="description" rows={2} defaultValue={booking.description} disabled={readOnly} />
              </Field>
              <label className="flex items-center gap-2 sm:col-span-2">
                <input type="checkbox" name="kitchen" defaultChecked={booking.kitchen === 1} disabled={readOnly} className="h-4 w-4 rounded border-ink-300" />
                <span className="text-sm text-ink-700">Kitchen use</span>
              </label>
              {!readOnly ? (
                <div className="sm:col-span-2 lg:col-span-4">
                  <button className={buttonClass("primary", "sm")}>Save event details</button>
                </div>
              ) : null}
            </form>
          </Card>

          <Card>
            <CardHeader
              title="Financials"
              subtitle="Six sections: Base Rental, 24 hour membership fee, Cleaning Fee, Pavilion rental, Audio Visual and Deposit"
            />
            <div className="grid grid-cols-1 gap-4 px-5 py-4 lg:grid-cols-2">
              <div className="rounded-lg border border-ink-100 bg-ink-50/40 px-4 py-3 text-sm">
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
                <dl className="mt-3 space-y-1.5 border-t border-ink-200 pt-2 text-xs">
                  <div className="flex justify-between text-xs">
                    <dt className="text-ink-500">Paid to date</dt>
                    <dd className="tabular-nums text-emerald-700">{fmtMoney(booking.net_paid)}</dd>
                  </div>
                  <div className="flex justify-between text-xs">
                    <dt className="text-ink-500">Balance due</dt>
                    <dd className={cn("tabular-nums font-medium", due > 0 ? "text-amber-700" : "text-emerald-700")}>
                      {fmtMoney(due)}
                    </dd>
                  </div>
                </dl>
                {chosen.length > 0 ? (
                  <ul className="mt-3 space-y-1 border-t border-ink-200 pt-2 text-[11px] text-ink-500">
                    {chosen.map((c) => (
                      <li key={c.id} className="flex justify-between">
                        <span>
                          {c.name} × {c.qty}
                        </span>
                        <span className="tabular-nums">{fmtMoney(c.qty * c.unit_price)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="mt-2 text-[11px] text-ink-400">
                  {booking.hours} h · {booking.rate_type.replace("_", " ")} · {subtotal > 0 ? "auto-calculated" : "not priced"}
                </p>
              </div>

              {readOnly ? null : (
                <form action={updateBookingPricing} className="space-y-3">
                  <input type="hidden" name="booking_id" value={booking.id} />
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Base Rental">
                      <Select name="rate_type" defaultValue={booking.rate_type}>
                        <option value="hourly">Hourly</option>
                        <option value="half_day">Half day</option>
                        <option value="full_day">Full day</option>
                      </Select>
                    </Field>
                    <Field label="24 hour membership fee ($)">
                      <Input name="membership_fee" type="number" min={0} step="0.01" defaultValue={(booking.membership_fee / 100).toFixed(2)} />
                    </Field>
                    <Field label="Cleaning Fee ($)">
                      <Input name="cleaning_fee" type="number" min={0} step="0.01" defaultValue={(booking.cleaning_fee / 100).toFixed(2)} />
                    </Field>
                    <Field
                      label="Pavilion rental (hours)"
                      hint={`${fmtMoney(booking.pavilion_rate || settings.pavilion_rate)} per hour · ${settings.pavilion_min_hours} hour minimum`}
                    >
                      <Input name="pavilion_hours" type="number" min={0} step="0.5" defaultValue={booking.pavilion_hours} />
                    </Field>
                    <Field label="Audio Visual ($)">
                      <Input name="av_fee" type="number" min={0} step="0.01" defaultValue={(booking.av_fee / 100).toFixed(2)} />
                    </Field>
                    <Field label="Deposit (refundable) ($)">
                      <Input name="security_deposit" type="number" min={0} step="0.01" defaultValue={(booking.deposit_amount / 100).toFixed(2)} />
                    </Field>
                    <Field label="Discount">
                      <Select name="discount_type" defaultValue={booking.discount_type}>
                        <option value="none">No discount</option>
                        <option value="member">Member</option>
                        <option value="nonprofit">Nonprofit</option>
                        <option value="custom_percent">Custom percent</option>
                        <option value="custom_amount">Custom amount</option>
                      </Select>
                    </Field>
                    <Field label="Discount percent">
                      <Input
                        name="discount_percent"
                        type="number"
                        min={0}
                        max={100}
                        defaultValue={booking.discount_type === "custom_percent" ? booking.discount_value : 0}
                      />
                    </Field>
                    <Field label="Discount amount ($)">
                      <Input
                        name="discount_amount"
                        type="number"
                        min={0}
                        step="0.01"
                        defaultValue={booking.discount_type === "custom_amount" ? (booking.discount_value / 100).toFixed(2) : "0"}
                      />
                    </Field>
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-medium text-ink-700">Add-ons</p>
                    <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
                      {addons.map((a) => {
                        const row = chosen.find((c) => c.addon_id === a.id);
                        return (
                          <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-ink-100 px-2 py-1.5">
                            <label className="flex min-w-0 items-center gap-2 text-xs text-ink-700">
                              <input
                                type="checkbox"
                                name={`addon_${a.id}`}
                                defaultChecked={chosenIds.has(a.id)}
                                className="h-3.5 w-3.5 rounded border-ink-300"
                              />
                              <span className="truncate">{a.name}</span>
                            </label>
                            <span className="flex shrink-0 items-center gap-1.5">
                              <input
                                type="number"
                                name={`addon_qty_${a.id}`}
                                min={1}
                                defaultValue={row?.qty ?? 1}
                                className="w-14 rounded-md border border-ink-200 px-1.5 py-0.5 text-xs"
                                aria-label={`Quantity for ${a.name}`}
                              />
                              <span className="text-[11px] text-ink-500">{fmtMoney(a.price)}</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <button className={buttonClass("primary", "sm")}>Recalculate and save</button>
                </form>
              )}
            </div>
          </Card>

          <BookingPaymentsPanel bookingId={booking.id} />

          <Card>
            <CardHeader
              title="Messages"
              subtitle={`${messages.length} message${messages.length === 1 ? "" : "s"} sent or queued for this booking`}
            />
            <div className="px-5 py-4">
              {!readOnly ? (
                <form action={resendBookingEmail} className="mb-4 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="booking_id" value={booking.id} />
                  <Field label="Send an email" className="min-w-56 flex-1">
                    <Select name="template_key" defaultValue="booking_confirmed">
                      <option value="inquiry_received">Inquiry confirmation</option>
                      <option value="booking_approved">Booking approved</option>
                      <option value="booking_confirmed">Booking confirmation</option>
                      <option value="contract_sent">Contract delivery</option>
                      <option value="contract_reminder">Contract reminder</option>
                      <option value="payment_reminder">Payment reminder</option>
                      <option value="event_reminder">Upcoming rental reminder</option>
                      <option value="payment_receipt">Payment receipt</option>
                      <option value="post_event">Post-event follow-up</option>
                    </Select>
                  </Field>
                  <button className={buttonClass("secondary", "sm")}>Send</button>
                </form>
              ) : null}

              {messages.length === 0 ? (
                <EmptyState title="No messages yet" hint="Send an inquiry confirmation or a booking confirmation." />
              ) : (
                <ul className="divide-y divide-ink-100">
                  {messages.slice(0, 12).map((m) => (
                    <li key={m.id} className="py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm text-ink-800">{m.subject}</span>
                        <Badge label={m.status} />
                      </div>
                      <p className="mt-0.5 text-[11px] text-ink-500">
                        {m.to_email} · {fmtDateTime(m.sent_at ?? m.created_at)}
                        {m.error ? ` · ${m.error}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Notes and audit trail" subtitle="Internal only. Every change is logged." />
            <div className="px-5 py-4">
              {!readOnly ? (
                <form action={addBookingNote} className="mb-4 flex flex-col gap-2">
                  <input type="hidden" name="booking_id" value={booking.id} />
                  <Textarea name="note" rows={2} placeholder="Add an internal note — a phone call, a setup detail, a staff handover." required />
                  <div>
                    <button className={buttonClass("secondary", "sm")}>Add note</button>
                  </div>
                </form>
              ) : null}

              {booking.internal_notes ? (
                <pre className="mb-4 max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg bg-amber-50/60 px-3 py-2 text-xs text-ink-700 ring-1 ring-amber-100">
                  {booking.internal_notes}
                </pre>
              ) : (
                <p className="mb-4 text-xs text-ink-500">No internal notes.</p>
              )}

              {activity.length === 0 ? (
                <p className="text-xs text-ink-500">No recorded changes yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {activity.map((a) => (
                    <li key={a.id} className="flex items-baseline justify-between gap-3 text-xs">
                      <span className="text-ink-700">
                        <span className="font-medium capitalize">{a.action}</span> — {a.detail}
                      </span>
                      <span className="shrink-0 text-[11px] text-ink-400">
                        {a.user_name} · {fmtDateTime(a.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Customer"
              action={
                <a href={`/customers/${customer.id}`} className="text-xs font-medium text-brand-700 hover:underline">
                  Open profile →
                </a>
              }
            />
            <div className="space-y-2 px-5 py-4 text-sm">
              <p className="font-medium text-ink-900">{customer.name}</p>
              {customer.company ? <p className="text-xs text-ink-500">{customer.company}</p> : null}
              <p className="text-xs text-ink-600">{customer.email || "No email"}</p>
              <p className="text-xs text-ink-600">{customer.phone || "No phone"}</p>
              <div className="border-t border-ink-100 pt-2 text-xs text-ink-600">
                <p className="mb-0.5 font-medium text-ink-700">Address</p>
                {customer.address || customer.city || customer.state || customer.zip ? (
                  <>
                    {customer.address ? <p>{customer.address}</p> : null}
                    <p>
                      {[customer.city, customer.state].filter(Boolean).join(", ")}
                      {customer.zip ? ` ${customer.zip}` : ""}
                    </p>
                  </>
                ) : (
                  <p className="text-ink-400">No address on file.</p>
                )}
              </div>
              <Badge label={customer.type} tone="draft" />
              <div className="border-t border-ink-100 pt-2">
                <a
                  href={`/portal/${customer.portal_token}`}
                  target="_blank"
                  className="text-[11px] font-medium text-brand-700 hover:underline"
                >
                  Open customer portal ↗
                </a>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Rental window" />
            <div className="space-y-2 px-5 py-4 text-xs text-ink-600">
              <div className="flex justify-between">
                <span>Setup begins</span>
                <span className="tabular-nums">{fmtTime(booking.start_time)}</span>
              </div>
              <div className="flex justify-between font-medium text-ink-900">
                <span>Event starts</span>
                <span className="tabular-nums">{fmtTime(booking.start_time)}</span>
              </div>
              <div className="flex justify-between font-medium text-ink-900">
                <span>Event ends</span>
                <span className="tabular-nums">{fmtTime(booking.end_time)}</span>
              </div>
              <div className="flex justify-between">
                <span>Cleanup ends</span>
                <span className="tabular-nums">{fmtTime(booking.end_time)}</span>
              </div>
              <p className="border-t border-ink-100 pt-2 text-[11px] text-ink-500">
                {fmtDate(booking.start_date)} · {booking.setup_minutes} min setup + {booking.cleanup_minutes} min cleanup
              </p>
            </div>
          </Card>

          <BookingContractPanel bookingId={booking.id} />

          <Card>
            <CardHeader title="Documents" subtitle="Proof of insurance, check images and scanned contracts" />
            <div className="space-y-3 px-5 py-4">
              {documents.length === 0 ? (
                <p className="text-xs text-ink-500">No documents on file. Upload a PDF or image below. The customer can also upload insurance from the portal.</p>
              ) : (
                <ul className="divide-y divide-ink-100">
                  {documents.map((d) => (
                    <li key={d.id} className="flex items-start justify-between gap-2 py-2 text-xs">
                      <div className="min-w-0">
                        <a href={`/api/files/${d.id}`} target="_blank" className="block truncate font-medium text-brand-700 hover:underline">
                          {d.name}
                        </a>
                        <p className="text-[11px] text-ink-500">
                          {DOC_KINDS[d.kind] ?? d.kind} · {(d.size / 1024).toFixed(0)} KB · {fmtDate(d.uploaded_at)}
                          {" · "}
                          {d.booking_id === booking.id ? "This rental" : "Customer file"}
                        </p>
                        {d.note ? <p className="text-[11px] text-ink-400">{d.note}</p> : null}
                      </div>
                      {!readOnly && d.booking_id === booking.id ? (
                        <form action={deleteDocument}>
                          <input type="hidden" name="document_id" value={d.id} />
                          <input type="hidden" name="booking_id" value={booking.id} />
                          <button type="submit" className="shrink-0 text-[11px] text-rose-600 hover:underline">
                            Remove
                          </button>
                        </form>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}

              {!readOnly ? (
                <form action={saveDocument} className="space-y-2 border-t border-ink-100 pt-3">
                  <input type="hidden" name="booking_id" value={booking.id} />
                  <Field label="Attach a file">
                    <input
                      type="file"
                      name="file"
                      required
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/*"
                      className="block w-full text-xs text-ink-600 file:mr-2 file:rounded-md file:border-0 file:bg-ink-100 file:px-3.5 file:py-2 file:text-xs file:font-medium file:text-ink-700"
                    />
                  </Field>
                  <Field label="Kind">
                    <Select name="kind" defaultValue="insurance">
                      <option value="insurance">Proof of insurance</option>
                      <option value="contract">Signed contract</option>
                      <option value="check">Check image</option>
                      <option value="other">Other</option>
                    </Select>
                  </Field>
                  <Field label="Note (optional)">
                    <Input name="note" placeholder="Check #1042 or policy ends Dec 2027" />
                  </Field>
                  <button className={buttonClass("secondary", "sm")}>Attach to rental</button>
                  <p className="text-[11px] text-ink-400">PDF or image up to 10 MB.</p>
                </form>
              ) : null}
            </div>
          </Card>

          <Card>
            <CardHeader title="Record" />
            <div className="space-y-1.5 px-5 py-4 text-[11px] text-ink-500">
              <p>Created {fmtDateTime(booking.created_at)}</p>
              <p>Updated {fmtDateTime(booking.updated_at)}</p>
              <p>Source: {booking.source === "online" ? "Online inquiry form" : "Staff entry"}</p>
              {booking.canceled_at ? <p className="text-rose-600">Canceled {fmtDateTime(booking.canceled_at)}</p> : null}
              {booking.cancellation_reason ? <p className="text-rose-600">Reason: {booking.cancellation_reason}</p> : null}
              {isActive && !readOnly ? (
                <details className="mt-2 border-t border-ink-100 pt-2">
                  <summary className="cursor-pointer text-xs font-medium text-rose-700">Cancel this booking</summary>
                  <form action={setBookingStatus} className="mt-2 space-y-2">
                    <input type="hidden" name="booking_id" value={booking.id} />
                    <input type="hidden" name="status" value="canceled" />
                    <Textarea name="reason" rows={2} placeholder="Reason for the customer record" />
                    <button className={buttonClass("danger", "sm")}>Cancel booking</button>
                  </form>
                </details>
              ) : null}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
