import { Badge, Card, CardHeader, EmptyState, Money, PageHeader, Table, Td, Th, buttonClass, cn, inputClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { listBookings } from "@/lib/queries";
import type { BookingRow } from "@/lib/queries";
import { approveChangeRequest, declineChangeRequest, updateWaitlistStatus } from "@/lib/actions/bookings";
import { fmtDate, fmtDateRange, fmtDateTime, fmtTime, todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "all", label: "All" },
  { key: "upcoming", label: "Upcoming" },
  { key: "inquiry", label: "Inquiries" },
  { key: "pending", label: "Pending" },
  { key: "confirmed", label: "Confirmed" },
  { key: "requests", label: "Change requests" },
  { key: "waitlist", label: "Waitlist" },
];

interface ChangeRow {
  id: number;
  message: string;
  status: string;
  response: string;
  created_at: string;
  booking_id: number;
  event_name: string;
  booking_code: string;
  customer_name: string;
  start_date: string;
}

interface WaitRow {
  id: number;
  name: string;
  email: string;
  phone: string;
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  event_name: string;
  notes: string;
  status: string;
  space_name: string | null;
}

export default async function BookingsPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    status?: string;
    q?: string;
    venue?: string;
    space?: string;
    from?: string;
    to?: string;
    notice?: string;
    error?: string;
  }>;
}) {
  await requireUser();
  const sp = await searchParams;
  const today = todayISO();
  const tab = sp.tab ?? (sp.status && ["inquiry", "pending", "confirmed"].includes(sp.status) ? sp.status : "all");

  const counts = {
    all: get<{ c: number }>("SELECT COUNT(*) AS c FROM bookings")?.c ?? 0,
    upcoming:
      get<{ c: number }>(
        "SELECT COUNT(*) AS c FROM bookings WHERE status IN ('approved','confirmed') AND end_date >= ?",
        today,
      )?.c ?? 0,
    inquiry: get<{ c: number }>("SELECT COUNT(*) AS c FROM bookings WHERE status = 'inquiry'")?.c ?? 0,
    pending: get<{ c: number }>("SELECT COUNT(*) AS c FROM bookings WHERE status = 'pending'")?.c ?? 0,
    confirmed: get<{ c: number }>("SELECT COUNT(*) AS c FROM bookings WHERE status = 'confirmed'")?.c ?? 0,
    requests:
      get<{ c: number }>("SELECT COUNT(*) AS c FROM change_requests WHERE status = 'pending'")?.c ?? 0,
    waitlist: get<{ c: number }>("SELECT COUNT(*) AS c FROM waitlist WHERE status = 'waiting'")?.c ?? 0,
  };

  const venues = all<{ id: number; name: string }>("SELECT id, name FROM venues ORDER BY name");
  const spaces = all<{ id: number; name: string; venue_id: number }>(
    "SELECT id, name, venue_id FROM spaces WHERE active = 1 ORDER BY name",
  );

  let rows: BookingRow[] = [];
  if (tab !== "requests" && tab !== "waitlist") {
    const filters = {
      search: sp.q || undefined,
      venueId: sp.venue ? Number(sp.venue) : undefined,
      spaceId: sp.space ? Number(sp.space) : undefined,
      from: sp.from || undefined,
      to: sp.to || undefined,
    };
    if (tab === "upcoming") rows = listBookings({ ...filters, statuses: ["approved", "confirmed"], from: sp.from || today });
    else if (tab === "inquiry" || tab === "pending" || tab === "confirmed") rows = listBookings({ ...filters, status: tab });
    else rows = listBookings({ ...filters, order: "ORDER BY b.start_date DESC, b.start_time DESC" });
  }

  const requests =
    tab === "requests"
      ? all<ChangeRow>(
          `SELECT cr.id, cr.message, cr.status, cr.response, cr.created_at, cr.booking_id,
            b.event_name, b.code AS booking_code, b.start_date, c.name AS customer_name
           FROM change_requests cr
           JOIN bookings b ON b.id = cr.booking_id
           JOIN customers c ON c.id = b.customer_id
           ORDER BY CASE WHEN cr.status = 'pending' THEN 0 ELSE 1 END, cr.created_at DESC
           LIMIT 60`,
        )
      : [];

  const waitlist =
    tab === "waitlist"
      ? all<WaitRow>(
          `SELECT w.*, s.name AS space_name FROM waitlist w
           LEFT JOIN spaces s ON s.id = w.space_id
           ORDER BY CASE WHEN w.status = 'waiting' THEN 0 ELSE 1 END, w.start_date
           LIMIT 100`,
        )
      : [];

  const monitor = {
    notice:
      sp.notice === "recurring"
        ? "The weekly series was created. Each date holds its own booking."
        : sp.notice === "request"
          ? "The change request was updated."
          : sp.notice === "waitlist"
            ? "The waitlist entry was updated."
            : "",
    error: sp.error ? decodeURIComponent(sp.error) : "",
  };

  return (
    <div>
      <PageHeader
        title="Bookings"
        subtitle={`${counts.upcoming} upcoming · ${counts.inquiry} inquiries · ${counts.pending} pending approval`}
        actions={
          <>
            <a href="/calendar" className={buttonClass("secondary")}>
              Calendar
            </a>
            <a href="/bookings/new" className={buttonClass("primary")}>
              New booking
            </a>
          </>
        }
      />

      {monitor.notice ? (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 ring-1 ring-emerald-200">{monitor.notice}</p>
      ) : null}
      {monitor.error ? (
        <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">{monitor.error}</p>
      ) : null}

      <div className="mb-5 flex flex-wrap gap-1 border-b border-ink-200">
        {TABS.map((t) => {
          const count = counts[t.key as keyof typeof counts] ?? 0;
          const active = tab === t.key;
          return (
            <a
              key={t.key}
              href={`/bookings${t.key === "all" ? "" : `?tab=${t.key}`}`}
              className={cn(
                "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium",
                active ? "border-brand-600 text-brand-700" : "border-transparent text-ink-500 hover:text-ink-800",
              )}
            >
              {t.label}
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                  active ? "bg-brand-50 text-brand-700" : "bg-ink-100 text-ink-500",
                )}
              >
                {count}
              </span>
            </a>
          );
        })}
      </div>

      {tab === "requests" ? (
        <div className="space-y-3">
          {requests.length === 0 ? (
            <Card>
              <EmptyState title="No change requests" hint="Customers can ask for changes from their portal." />
            </Card>
          ) : (
            requests.map((r) => (
              <Card key={r.id} className={r.status === "pending" ? "border-amber-200" : undefined}>
                <CardHeader
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      <a href={`/bookings/${r.booking_id}`} className="hover:text-brand-700">
                        {r.event_name}
                      </a>
                      <Badge label={r.status} tone={r.status === "pending" ? "pending" : r.status === "approved" ? "confirmed" : "canceled"} />
                    </span>
                  }
                  subtitle={`${r.customer_name} · ${r.booking_code} · ${fmtDateRange(r.start_date, r.start_date)} · asked ${fmtDateTime(r.created_at)}`}
                />
                <div className="px-5 py-4">
                  <p className="whitespace-pre-line text-sm text-ink-700">{r.message}</p>
                  {r.response ? (
                    <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">
                      <span className="font-medium">Staff reply:</span> {r.response}
                    </p>
                  ) : null}
                  {r.status === "pending" ? (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <form action={approveChangeRequest} className="flex items-end gap-2">
                        <input type="hidden" name="request_id" value={r.id} />
                        <input name="response" placeholder="Reply (optional)" className={cn(inputClass, "text-xs")} />
                        <button className={buttonClass("success", "sm")}>Approve</button>
                      </form>
                      <form action={declineChangeRequest} className="flex items-end gap-2">
                        <input type="hidden" name="request_id" value={r.id} />
                        <input name="response" placeholder="Reason (optional)" className={cn(inputClass, "text-xs")} />
                        <button className={buttonClass("danger", "sm")}>Decline</button>
                      </form>
                    </div>
                  ) : null}
                </div>
              </Card>
            ))
          )}
        </div>
      ) : tab === "waitlist" ? (
        <Card>
          <CardHeader title="Waitlist" subtitle="People who asked for a date that was already taken" />
          {waitlist.length === 0 ? (
            <EmptyState title="The waitlist is empty" hint="Requests for unavailable dates land here." />
          ) : (
            <Table
              head={
                <tr>
                  <Th>Person</Th>
                  <Th>Date and time</Th>
                  <Th>Space</Th>
                  <Th>Event</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Update</Th>
                </tr>
              }
            >
              {waitlist.map((w) => (
                <tr key={w.id} className="hover:bg-ink-50/60">
                  <Td>
                    <span className="font-medium text-ink-900">{w.name}</span>
                    <p className="text-xs text-ink-500">{w.email || w.phone || "—"}</p>
                  </Td>
                  <Td>
                    <span className="whitespace-nowrap">{fmtDateRange(w.start_date, w.end_date)}</span>
                    <p className="text-xs text-ink-500">
                      {fmtTime(w.start_time)} – {fmtTime(w.end_time)}
                    </p>
                  </Td>
                  <Td className="text-xs">{w.space_name ?? "Any space"}</Td>
                  <Td className="text-xs">{w.event_name || "—"}</Td>
                  <Td>
                    <Badge label={w.status} tone={w.status === "waiting" ? "waiting" : w.status === "contacted" ? "sent" : "confirmed"} />
                  </Td>
                  <Td className="text-right">
                    <form action={updateWaitlistStatus} className="flex items-center justify-end gap-1.5">
                      <input type="hidden" name="waitlist_id" value={w.id} />
                      <select name="status" defaultValue={w.status} className={cn(inputClass, "w-32 py-1 text-xs")}>
                        <option value="waiting">Waiting</option>
                        <option value="contacted">Contacted</option>
                        <option value="booked">Booked</option>
                        <option value="closed">Closed</option>
                      </select>
                      <button className={buttonClass("secondary", "sm")}>Save</button>
                    </form>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      ) : (
        <>
          <Card className="mb-3">
            <form method="get" action="/bookings" className="flex flex-wrap items-end gap-2 px-4 py-3">
              {tab !== "all" ? <input type="hidden" name="tab" value={tab} /> : null}
              <label className="min-w-48 flex-1">
                <span className="mb-1 block text-[11px] font-medium text-ink-600">Search</span>
                <input name="q" defaultValue={sp.q ?? ""} placeholder="Event, code, customer" className={inputClass} />
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-medium text-ink-600">Venue</span>
                <select name="venue" defaultValue={sp.venue ?? ""} className={inputClass}>
                  <option value="">All venues</option>
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-medium text-ink-600">Space</span>
                <select name="space" defaultValue={sp.space ?? ""} className={inputClass}>
                  <option value="">All spaces</option>
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-medium text-ink-600">From</span>
                <input type="date" name="from" defaultValue={sp.from ?? ""} className={inputClass} />
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-medium text-ink-600">To</span>
                <input type="date" name="to" defaultValue={sp.to ?? ""} className={inputClass} />
              </label>
              <button className={buttonClass("secondary", "sm")}>Apply</button>
              {sp.q || sp.venue || sp.space || sp.from || sp.to ? (
                <a href={`/bookings${tab === "all" ? "" : `?tab=${tab}`}`} className="px-2 py-2 text-xs text-ink-500 hover:text-ink-800">
                  Clear
                </a>
              ) : null}
            </form>
          </Card>

          <Card>
            {rows.length === 0 ? (
              <EmptyState
                title="No bookings match this view"
                hint="Change the filters or create a new booking."
                action={
                  <a href="/bookings/new" className={buttonClass("primary", "sm")}>
                    New booking
                  </a>
                }
              />
            ) : (
              <Table
                head={
                  <tr>
                    <Th>Event</Th>
                    <Th>Customer</Th>
                    <Th>Date</Th>
                    <Th>Space</Th>
                    <Th>Status</Th>
                    <Th>Contract</Th>
                    <Th className="text-right">Total</Th>
                    <Th className="text-right">Balance</Th>
                  </tr>
                }
              >
                {rows.map((b) => (
                  <tr key={b.id} className="hover:bg-ink-50/60">
                    <Td>
                      <a href={`/bookings/${b.id}`} className="font-medium text-ink-900 hover:text-brand-700">
                        {b.event_name}
                      </a>
                      <p className="text-xs text-ink-500">
                        {b.code}
                        {b.event_type ? ` · ${b.event_type}` : ""}
                        {b.source === "online" ? " · online" : ""}
                      </p>
                    </Td>
                    <Td>
                      <span className="text-sm">{b.customer_name}</span>
                      <p className="truncate text-xs text-ink-500">{b.customer_email}</p>
                    </Td>
                    <Td>
                      <span className="whitespace-nowrap text-sm">{fmtDateRange(b.start_date, b.end_date)}</span>
                      <p className="text-xs text-ink-500">
                        {fmtTime(b.start_time)} – {fmtTime(b.end_time)}
                      </p>
                    </Td>
                    <Td>
                      <span className="text-xs">{b.space_name}</span>
                      <p className="text-xs text-ink-500">{b.venue_name}</p>
                    </Td>
                    <Td>
                      <Badge label={b.status} />
                    </Td>
                    <Td>
                      {b.contract_status ? (
                        <Badge label={b.contract_status} />
                      ) : (
                        <span className="text-xs text-ink-400">None</span>
                      )}
                    </Td>
                    <Td className="text-right">
                      <Money cents={b.total_amount} />
                    </Td>
                    <Td className="text-right">
                      {b.payment_state === "paid" ? (
                        <span className="text-xs text-emerald-700">Paid</span>
                      ) : b.balance > 0 ? (
                        <span className={b.payment_state === "partial" ? "text-xs font-medium text-amber-700" : "text-xs font-medium text-rose-700"}>
                          <Money cents={b.balance} />
                        </span>
                      ) : (
                        <span className="text-xs text-ink-400">—</span>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <p className="mt-2 text-[11px] text-ink-500">
            Refunds, deposits and receipts are on the{" "}
            <a href="/payments" className="text-brand-700 hover:underline">
              payments page
            </a>
            . Today is {fmtDate(today)}.
          </p>
        </>
      )}
    </div>
  );
}
