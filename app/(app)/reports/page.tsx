import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  Money,
  PageHeader,
  Progress,
  Stat,
  Table,
  Td,
  Th,
  buttonClass,
  cn,
} from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { listBookings, listCustomers, listPayments, listSpaces, listVenues } from "@/lib/queries";
import { getSettings } from "@/lib/settings";
import {
  dateList,
  endOfMonth,
  fmtDate,
  fmtMoney,
  toCSV,
  todayISO,
} from "@/lib/utils";

export const dynamic = "force-dynamic";

type Tab = "revenue" | "bookings" | "outstanding" | "customers" | "utilization";

const TABS: { key: Tab; label: string }[] = [
  { key: "revenue", label: "Revenue" },
  { key: "bookings", label: "Bookings" },
  { key: "outstanding", label: "Outstanding" },
  { key: "customers", label: "Customers" },
  { key: "utilization", label: "Utilization" },
];

const REVENUE_EXPR = "CASE WHEN kind IN ('deposit','rental','other') THEN amount WHEN kind = 'refund' THEN -amount ELSE 0 END";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthsBetween(from: string, to: string): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  const cursor = new Date(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, 1, 12);
  const end = new Date(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, 1, 12);
  let guard = 0;
  while (cursor <= end && guard < 60) {
    out.push({
      key: monthKey(cursor),
      label: cursor.toLocaleDateString("en-US", { month: "short", year: "2-digit" }),
    });
    cursor.setMonth(cursor.getMonth() + 1);
    guard++;
  }
  return out;
}

function pct(part: number, whole: number): number {
  if (!whole) return 0;
  return Math.round((part / whole) * 100);
}

function dayCount(from: string, to: string): number {
  return dateList(from, to).length;
}

function BarRow({ label, value, max, hint }: { label: string; value: number; max: number; hint?: string }) {
  return (
    <div className="grid grid-cols-[minmax(90px,1.2fr)_2fr_auto] items-center gap-3 px-5 py-2 text-sm">
      <span className="truncate text-ink-700">{label}</span>
      <span className="h-2 w-full overflow-hidden rounded-full bg-ink-100">
        <span
          className="block h-full rounded-full bg-brand-500"
          style={{ width: `${max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0}%` }}
        />
      </span>
      <span className="whitespace-nowrap text-right text-xs font-medium tabular-nums text-ink-800">
        {fmtMoney(value)}
        {hint ? <span className="ml-1 text-ink-400">{hint}</span> : null}
      </span>
    </div>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; from?: string; to?: string; venue?: string }>;
}) {
  await requireUser();
  const params = await searchParams;
  const settings = getSettings();
  const today = todayISO();
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const yearEnd = `${today.slice(0, 4)}-12-31`;
  const tab: Tab = TABS.some((t) => t.key === params.tab) ? (params.tab as Tab) : "revenue";
  let from = params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : yearStart;
  let to = params.to && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : yearEnd;
  if (from > to) [from, to] = [to, from];
  const venueId = params.venue && Number(params.venue) > 0 ? Number(params.venue) : 0;
  const venues = listVenues();
  const spaces = listSpaces(venueId || undefined);

  const venueClause = venueId ? " AND b.venue_id = ?" : "";
  const venueClauseNoAlias = venueId ? " AND venue_id = ?" : "";
  const vParams = venueId ? [venueId] : [];
  const rangeStart = from;
  const rangeEnd = to + "T23:59:59";

  const revenueTotal =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(${REVENUE_EXPR}),0) AS t FROM payments
       WHERE status = 'completed' AND kind NOT IN ('security','security_refund') AND paid_at >= ? AND paid_at <= ?${
         venueId ? " AND booking_id IN (SELECT id FROM bookings WHERE venue_id = ?)" : ""
       }`,
      rangeStart,
      rangeEnd,
      ...vParams,
    )?.t ?? 0;

  const monthKeys = monthsBetween(from, to);
  const monthRows = all<{ m: string; total: number; bookings: number }>(
    `SELECT substr(p.paid_at,1,7) AS m, COALESCE(SUM(${REVENUE_EXPR}), 0) AS total, COUNT(DISTINCT p.booking_id) AS bookings
     FROM payments p LEFT JOIN bookings b ON b.id = p.booking_id
     WHERE p.status = 'completed' AND p.kind NOT IN ('security','security_refund') AND p.paid_at >= ? AND p.paid_at <= ?${
       venueId ? " AND (b.venue_id IS NULL OR b.venue_id = ?)" : ""
     }
     GROUP BY m ORDER BY m`,
    rangeStart,
    rangeEnd,
    ...vParams,
  );
  const monthly = monthKeys.map((m) => {
    const row = monthRows.find((r) => r.m === m.key);
    return { ...m, revenue: row?.total ?? 0, bookings: row?.bookings ?? 0 };
  });
  const maxMonth = Math.max(...monthly.map((m) => m.revenue), 1);

  const bySpace = all<{ name: string; revenue: number; bookings: number }>(
    `SELECT s.name, COALESCE(SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END),0) AS revenue,
            COUNT(DISTINCT p.booking_id) AS bookings
     FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN spaces s ON s.id = b.space_id
     WHERE p.status = 'completed' AND p.kind NOT IN ('security','security_refund') AND p.paid_at >= ? AND p.paid_at <= ?${venueClause}
     GROUP BY s.id ORDER BY revenue DESC`,
    rangeStart,
    rangeEnd,
    ...vParams,
  );
  const maxSpace = Math.max(...bySpace.map((s) => s.revenue), 1);

  const byEventType = all<{ name: string; revenue: number; bookings: number }>(
    `SELECT COALESCE(NULLIF(b.event_type, ''), 'Unspecified') AS name,
            COALESCE(SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END),0) AS revenue,
            COUNT(DISTINCT b.id) AS bookings
     FROM payments p JOIN bookings b ON b.id = p.booking_id
     WHERE p.status = 'completed' AND p.kind NOT IN ('security','security_refund') AND p.paid_at >= ? AND p.paid_at <= ?${venueClause}
     GROUP BY name ORDER BY revenue DESC`,
    rangeStart,
    rangeEnd,
    ...vParams,
  );

  const byRateType = all<{ rate_type: string; revenue: number; bookings: number }>(
    `SELECT b.rate_type,
            COALESCE(SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END),0) AS revenue,
            COUNT(DISTINCT b.id) AS bookings
     FROM payments p JOIN bookings b ON b.id = p.booking_id
     WHERE p.status = 'completed' AND p.kind NOT IN ('security','security_refund') AND p.paid_at >= ? AND p.paid_at <= ?${venueClause}
     GROUP BY b.rate_type ORDER BY revenue DESC`,
    rangeStart,
    rangeEnd,
    ...vParams,
  ).map((r) => ({
    ...r,
    label: r.rate_type === "hourly" ? "Hourly" : r.rate_type === "half_day" ? "Half day" : "Full day",
  }));

  const deposits = get<{ collected: number; refunded: number }>(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'security' THEN amount ELSE 0 END),0) AS collected,
            COALESCE(SUM(CASE WHEN kind = 'security_refund' THEN amount ELSE 0 END),0) AS refunded
     FROM payments WHERE status = 'completed' AND paid_at >= ? AND paid_at <= ?${
       venueId ? " AND booking_id IN (SELECT id FROM bookings WHERE venue_id = ?)" : ""
     }`,
    rangeStart,
    rangeEnd,
    ...vParams,
  ) ?? { collected: 0, refunded: 0 };

  const refundsTotal =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(amount),0) AS t FROM payments WHERE status = 'completed' AND kind = 'refund' AND paid_at >= ? AND paid_at <= ?${
        venueId ? " AND booking_id IN (SELECT id FROM bookings WHERE venue_id = ?)" : ""
      }`,
      rangeStart,
      rangeEnd,
      ...vParams,
    )?.t ?? 0;

  const cleaningRevenue =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(cleaning_fee),0) AS t FROM bookings
       WHERE status IN ('confirmed','completed') AND start_date >= ? AND start_date <= ?${venueClauseNoAlias}`,
      rangeStart,
      to,
      ...vParams,
    )?.t ?? 0;

  const statusRows = all<{ status: string; c: number; v: number }>(
    `SELECT status, COUNT(*) AS c, COALESCE(SUM(total_amount),0) AS v FROM bookings
     WHERE start_date >= ? AND start_date <= ?${venueClauseNoAlias} GROUP BY status`,
    rangeStart,
    to,
    ...vParams,
  );
  const statusMap = new Map(statusRows.map((r) => [r.status, r]));
  const countOf = (s: string) => statusMap.get(s)?.c ?? 0;
  const valueOf = (s: string) => statusMap.get(s)?.v ?? 0;

  const rangeBookings = listBookings({ from, to, venueId: venueId || undefined, order: "ORDER BY b.start_date DESC" });
  const upcoming = listBookings({
    statuses: ["approved", "confirmed"],
    from: today,
    venueId: venueId || undefined,
    order: "ORDER BY b.start_date ASC",
  });
  const canceled = listBookings({
    status: "canceled",
    from,
    to,
    venueId: venueId || undefined,
    order: "ORDER BY b.start_date DESC",
  });
  const finalized = rangeBookings.filter((b) => b.status === "confirmed" || b.status === "completed");
  const avgBooking = finalized.length
    ? Math.round(finalized.reduce((s, b) => s + b.total_amount, 0) / finalized.length)
    : 0;
  const pipelineValue = rangeBookings
    .filter((b) => b.status === "inquiry" || b.status === "pending" || b.status === "approved")
    .reduce((s, b) => s + b.total_amount, 0);

  const weekdayRows = all<{ w: number; c: number; v: number }>(
    `SELECT CAST(strftime('%w', start_date) AS INTEGER) AS w, COUNT(*) AS c, COALESCE(SUM(total_amount),0) AS v
     FROM bookings WHERE status IN ('confirmed','completed') AND start_date >= ? AND start_date <= ?${venueClauseNoAlias}
     GROUP BY w ORDER BY c DESC`,
    rangeStart,
    to,
    ...vParams,
  );
  const maxWeekday = Math.max(...weekdayRows.map((r) => r.c), 1);

  const timeBuckets = [
    { label: "Before 10:00", min: 0, max: 9, count: 0 },
    { label: "10:00 – 13:59", min: 10, max: 13, count: 0 },
    { label: "14:00 – 17:59", min: 14, max: 17, count: 0 },
    { label: "18:00 and later", min: 18, max: 23, count: 0 },
  ];
  for (const b of finalized) {
    const hour = Number(b.start_time.slice(0, 2));
    const bucket = timeBuckets.find((x) => hour >= x.min && hour <= x.max);
    if (bucket) bucket.count += 1;
  }
  const maxBucket = Math.max(...timeBuckets.map((b) => b.count), 1);

  const yearlyRows = all<{ y: string; total: number; bookings: number }>(
    `SELECT substr(p.paid_at,1,4) AS y,
            COALESCE(SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END),0) AS total,
            COUNT(DISTINCT p.booking_id) AS bookings
     FROM payments p WHERE p.status = 'completed' AND p.kind NOT IN ('security','security_refund')${
       venueId ? " AND p.booking_id IN (SELECT id FROM bookings WHERE venue_id = ?)" : ""
     }
     GROUP BY y ORDER BY y DESC`,
    ...vParams,
  );
  const thisYear = yearlyRows.find((r) => r.y === today.slice(0, 4));
  const lastYear = yearlyRows.find((r) => String(Number(today.slice(0, 4)) - 1) === r.y);
  const yoyChange =
    lastYear && lastYear.total > 0 && thisYear
      ? Math.round(((thisYear.total - lastYear.total) / lastYear.total) * 100)
      : null;

  const outstanding = listBookings({
    statuses: ["approved", "confirmed", "completed"],
    venueId: venueId || undefined,
    order: "ORDER BY b.start_date ASC",
  }).filter((b) => b.balance > 0);
  const outstandingTotal = outstanding.reduce((s, b) => s + b.balance, 0);
  const aging = { current: 0, thirty: 0, sixty: 0, old: 0 };
  for (const b of outstanding) {
    const daysLate = Math.floor(
      (new Date(today + "T12:00:00").getTime() - new Date(b.start_date + "T12:00:00").getTime()) / 86400000,
    );
    if (daysLate <= 0) aging.current += b.balance;
    else if (daysLate <= 30) aging.thirty += b.balance;
    else if (daysLate <= 60) aging.sixty += b.balance;
    else aging.old += b.balance;
  }

  const customers = listCustomers();
  const repeatCustomers = customers.filter((c) => c.booking_count >= 2);
  const oneTimeCustomers = customers.filter((c) => c.booking_count === 1);
  const activeCustomers = customers.filter((c) => c.booking_count > 0);
  const retention = pct(repeatCustomers.length, activeCustomers.length);
  const lifetimeValue = activeCustomers.length
    ? Math.round(activeCustomers.reduce((s, c) => s + c.total_spend, 0) / activeCustomers.length)
    : 0;
  const customerRanking = [...customers].sort((a, b) => b.total_spend - a.total_spend);

  const rangeDays = dayCount(from, to);
  const utilBookings = listBookings({
    statuses: ["confirmed", "completed", "approved"],
    from,
    to,
    venueId: venueId || undefined,
    order: "ORDER BY b.start_date ASC",
  });
  const utilSpaces = new Map<number, { name: string; days: Set<string>; bookings: number; revenue: number }>();
  for (const s of spaces) utilSpaces.set(s.id, { name: s.name, days: new Set(), bookings: 0, revenue: 0 });
  for (const b of utilBookings) {
    const row = utilSpaces.get(b.space_id);
    if (!row) continue;
    row.bookings += 1;
    for (const day of dateList(b.start_date < from ? from : b.start_date, b.end_date > to ? to : b.end_date)) {
      row.days.add(day);
    }
  }
  for (const s of bySpace) {
    for (const row of utilSpaces.values()) {
      if (row.name === s.name) row.revenue = s.revenue;
    }
  }
  const utilizationRows = [...utilSpaces.values()]
    .map((r) => ({ ...r, utilization: pct(r.days.size, rangeDays) }))
    .sort((a, b) => b.utilization - a.utilization);
  const totalBookedDays = utilizationRows.reduce((s, r) => s + r.days.size, 0);
  const overallUtilization = pct(totalBookedDays, rangeDays * Math.max(1, spaces.length));

  const paymentsInRange = listPayments({ from, to, limit: 1000 });
  const bookingRentalPayments = paymentsInRange.filter((p) => p.booking_id && p.kind !== "security" && p.kind !== "security_refund");
  const exportedHours = finalized.reduce((s, b) => s + b.hours, 0);

  const tabHref = (key: Tab) => {
    const q = new URLSearchParams({ tab: key, from, to });
    if (venueId) q.set("venue", String(venueId));
    return `/reports?${q.toString()}`;
  };
  const exportSuffix = `?from=${from}&to=${to}${venueId ? `&venue=${venueId}` : ""}`;

  return (
    <div>
      <PageHeader
        title="Reports"
        subtitle="Revenue, bookings, receivables and space utilization for the selected period."
        actions={
          <>
            <a href={`/api/export/bookings.csv`} className={buttonClass("secondary", "sm")}>
              Export bookings
            </a>
            <a href={`/api/export/full.json`} className={buttonClass("secondary", "sm")}>
              Full backup (JSON)
            </a>
          </>
        }
      />

      <Card className="mb-5">
        <form method="get" className="flex flex-wrap items-end gap-3 px-5 py-4">
          <input type="hidden" name="tab" value={tab} />
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-700">From</span>
            <input
              type="date"
              name="from"
              defaultValue={from}
              className="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm shadow-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-700">To</span>
            <input
              type="date"
              name="to"
              defaultValue={to}
              className="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm shadow-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-700">Venue</span>
            <select
              name="venue"
              defaultValue={venueId ? String(venueId) : ""}
              className="min-w-44 rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-sm shadow-sm"
            >
              <option value="">All venues</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <button className={buttonClass("primary", "sm")}>Apply</button>
          <a href={`/reports?tab=${tab}`} className="text-xs text-ink-500 hover:text-ink-800">
            Reset to this year
          </a>
        </form>
      </Card>

      <div className="mb-5 flex flex-wrap gap-1 border-b border-ink-200">
        {TABS.map((t) => (
          <a
            key={t.key}
            href={tabHref(t.key)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
              tab === t.key ? "border-brand-600 text-brand-700" : "border-transparent text-ink-500 hover:text-ink-800",
            )}
          >
            {t.label}
          </a>
        ))}
      </div>

      {tab === "revenue" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Revenue in period"
              value={fmtMoney(revenueTotal)}
              hint={`${fmtDate(from)} – ${fmtDate(to)}`}
              accent="brand"
            />
            <Stat
              label="Payments recorded"
              value={fmtMoney(bookingRentalPayments.reduce((s, p) => s + (p.kind === "refund" ? -p.amount : p.amount), 0))}
              hint={`${bookingRentalPayments.length} entries, security deposits excluded`}
            />
            <Stat label="Cleaning fee revenue" value={fmtMoney(cleaningRevenue)} hint="Confirmed and completed rentals" />
            <Stat
              label="Refunds issued"
              value={fmtMoney(refundsTotal + deposits.refunded)}
              hint={`${fmtMoney(refundsTotal)} rental, ${fmtMoney(deposits.refunded)} security`}
              accent="rose"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                title="Revenue by month"
                subtitle="Money received from deposits, rental payments and other charges, less refunds."
              />
              {monthly.length === 0 ? (
                <EmptyState title="No months in this range" />
              ) : (
                <>
                  <div className="flex h-48 items-end gap-2 px-5 pb-2 pt-4">
                    {monthly.map((m) => (
                      <div key={m.key} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                        <span className="text-[10px] font-medium text-ink-500">
                          {m.revenue > 0 ? fmtMoney(m.revenue).replace(".00", "") : "—"}
                        </span>
                        <div
                          className="w-full rounded-t-md bg-brand-500/85"
                          style={{ height: `${Math.max(3, Math.round((m.revenue / maxMonth) * 120))}px` }}
                          title={`${m.bookings} bookings`}
                        />
                        <span className="w-full truncate text-center text-[10px] text-ink-500">{m.label}</span>
                      </div>
                    ))}
                  </div>
                  <div className="max-h-64 overflow-y-auto border-t border-ink-100">
                    <Table
                      head={
                        <tr>
                          <Th>Month</Th>
                          <Th className="text-right">Bookings paid</Th>
                          <Th className="text-right">Revenue</Th>
                        </tr>
                      }
                    >
                      {[...monthly].reverse().map((m) => (
                        <tr key={m.key}>
                          <Td>{m.label}</Td>
                          <Td className="text-right tabular-nums">{m.bookings}</Td>
                          <Td className="text-right font-medium">
                            <Money cents={m.revenue} />
                          </Td>
                        </tr>
                      ))}
                    </Table>
                  </div>
                </>
              )}
            </Card>

            <Card>
              <CardHeader title="Deposits and receivables" subtitle="Security deposits are held, not revenue." />
              <div className="space-y-3 px-5 py-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-ink-600">Security deposits collected</span>
                  <span className="font-semibold">{fmtMoney(deposits.collected)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink-600">Security deposits refunded</span>
                  <span className="font-semibold">{fmtMoney(deposits.refunded)}</span>
                </div>
                <div className="flex items-center justify-between border-t border-ink-100 pt-3">
                  <span className="text-ink-600">Still held</span>
                  <span className="font-semibold text-amber-700">
                    {fmtMoney(Math.max(0, deposits.collected - deposits.refunded))}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-ink-100 pt-3">
                  <span className="text-ink-600">Open balances today</span>
                  <span className="font-semibold text-rose-700">{fmtMoney(outstandingTotal)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink-600">Pipeline (inquiry, pending, approved)</span>
                  <span className="font-semibold">{fmtMoney(pipelineValue)}</span>
                </div>
                <p className="pt-2 text-[11px] text-ink-500">
                  Cleaning fees: {fmtMoney(cleaningRevenue)}. Tax is collected on behalf of the government and is
                  not counted as venue revenue.
                </p>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Revenue by space" subtitle="Paid rental income, not booking value." />
              {bySpace.length === 0 ? (
                <EmptyState title="No payments in this period" />
              ) : (
                <div className="py-2">
                  {bySpace.map((s) => (
                    <BarRow key={s.name} label={s.name} value={s.revenue} max={maxSpace} hint={`(${s.bookings})`} />
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Revenue by rental type" subtitle="How the space was priced." />
              {byRateType.length === 0 ? (
                <EmptyState title="No payments in this period" />
              ) : (
                <div className="py-2">
                  {byRateType.map((r) => (
                    <BarRow
                      key={r.rate_type}
                      label={r.label}
                      value={r.revenue}
                      max={Math.max(...byRateType.map((x) => x.revenue), 1)}
                      hint={`(${r.bookings})`}
                    />
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card>
            <CardHeader title="Revenue by event type" subtitle="Where the money comes from." />
            {byEventType.length === 0 ? (
              <EmptyState title="No payments in this period" />
            ) : (
              <Table
                head={
                  <tr>
                    <Th>Event type</Th>
                    <Th className="text-right">Bookings</Th>
                    <Th className="text-right">Revenue</Th>
                    <Th className="text-right">Share</Th>
                  </tr>
                }
              >
                {byEventType.map((e) => (
                  <tr key={e.name}>
                    <Td className="font-medium text-ink-800">{e.name}</Td>
                    <Td className="text-right tabular-nums">{e.bookings}</Td>
                    <Td className="text-right">
                      <Money cents={e.revenue} />
                    </Td>
                    <Td className="text-right tabular-nums text-ink-500">{pct(e.revenue, revenueTotal)}%</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      ) : null}

      {tab === "bookings" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Bookings in period" value={rangeBookings.length} hint={`${countOf("completed")} completed`} />
            <Stat label="Confirmed" value={countOf("confirmed")} hint={`${fmtMoney(valueOf("confirmed"))} contracted value`} accent="emerald" />
            <Stat label="Canceled" value={countOf("canceled")} hint={`${pct(countOf("canceled"), rangeBookings.length)}% of bookings`} accent="rose" />
            <Stat label="Average booking value" value={fmtMoney(avgBooking)} hint="Confirmed and completed only" accent="brand" />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Booking trends" subtitle="Bookings and value by month in this period." />
              <Table
                head={
                  <tr>
                    <Th>Month</Th>
                    <Th className="text-right">Bookings</Th>
                    <Th className="text-right">Value</Th>
                  </tr>
                }
              >
                {monthsBetween(from, to).map((m) => {
                  const rows = rangeBookings.filter((b) => b.start_date.slice(0, 7) === m.key && b.status !== "canceled");
                  return (
                    <tr key={m.key}>
                      <Td>{m.label}</Td>
                      <Td className="text-right tabular-nums">{rows.length}</Td>
                      <Td className="text-right">
                        <Money cents={rows.reduce((s, b) => s + b.total_amount, 0)} />
                      </Td>
                    </tr>
                  );
                })}
              </Table>
            </Card>

            <Card>
              <CardHeader title="Peak periods" subtitle="Confirmed and completed bookings." />
              <div className="px-5 py-4">
                <p className="mb-2 text-xs font-medium text-ink-700">By weekday</p>
                <div className="space-y-1.5">
                  {weekdayRows.length === 0 ? (
                    <p className="text-xs text-ink-500">No bookings in this period.</p>
                  ) : (
                    weekdayRows.map((r) => (
                      <div key={r.w} className="grid grid-cols-[100px_1fr_28px] items-center gap-2 text-xs">
                        <span className="text-ink-600">{WEEKDAYS[r.w] ?? "—"}</span>
                        <Progress value={pct(r.c, maxWeekday)} />
                        <span className="text-right tabular-nums text-ink-600">{r.c}</span>
                      </div>
                    ))
                  )}
                </div>
                <p className="mb-2 mt-4 text-xs font-medium text-ink-700">By start time</p>
                <div className="space-y-1.5">
                  {timeBuckets.map((b) => (
                    <div key={b.label} className="grid grid-cols-[100px_1fr_28px] items-center gap-2 text-xs">
                      <span className="text-ink-600">{b.label}</span>
                      <Progress value={pct(b.count, maxBucket)} tone="emerald" />
                      <span className="text-right tabular-nums text-ink-600">{b.count}</span>
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-[11px] text-ink-500">
                  {exportedHours.toFixed(0)} event hours booked in this period.
                </p>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Upcoming bookings" subtitle={`${upcoming.length} approved or confirmed events ahead.`} />
              {upcoming.length === 0 ? (
                <EmptyState title="Nothing booked ahead" />
              ) : (
                <Table
                  head={
                    <tr>
                      <Th>Event</Th>
                      <Th>Date</Th>
                      <Th>Space</Th>
                      <Th className="text-right">Value</Th>
                    </tr>
                  }
                >
                  {upcoming.slice(0, 10).map((b) => (
                    <tr key={b.id}>
                      <Td>
                        <a href={`/bookings/${b.id}`} className="font-medium text-ink-900 hover:text-brand-700">
                          {b.event_name}
                        </a>
                        <p className="text-xs text-ink-500">{b.customer_name}</p>
                      </Td>
                      <Td className="whitespace-nowrap text-xs">{fmtDate(b.start_date)}</Td>
                      <Td className="text-xs">{b.space_name}</Td>
                      <Td className="text-right">
                        <Money cents={b.total_amount} />
                      </Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>

            <Card>
              <CardHeader title="Canceled bookings" subtitle="Losses to review, with the reason on file." />
              {canceled.length === 0 ? (
                <EmptyState title="No cancellations in this period" />
              ) : (
                <Table
                  head={
                    <tr>
                      <Th>Event</Th>
                      <Th>Date</Th>
                      <Th className="text-right">Value</Th>
                      <Th>Reason</Th>
                    </tr>
                  }
                >
                  {canceled.slice(0, 10).map((b) => (
                    <tr key={b.id}>
                      <Td>
                        <a href={`/bookings/${b.id}`} className="font-medium text-ink-900 hover:text-brand-700">
                          {b.event_name}
                        </a>
                        <p className="text-xs text-ink-500">{b.customer_name}</p>
                      </Td>
                      <Td className="whitespace-nowrap text-xs">{fmtDate(b.start_date)}</Td>
                      <Td className="text-right">
                        <Money cents={b.total_amount} />
                      </Td>
                      <Td className="max-w-48 truncate text-xs text-ink-500">{b.cancellation_reason || "—"}</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          </div>

          <Card>
            <CardHeader title="Year over year" subtitle="Revenue recorded per calendar year, all venues unless filtered." />
            <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-3">
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-500">This year</p>
                <p className="mt-1 text-xl font-semibold">{fmtMoney(thisYear?.total ?? 0)}</p>
                <p className="text-xs text-ink-500">{thisYear?.bookings ?? 0} bookings paid</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-500">Last year</p>
                <p className="mt-1 text-xl font-semibold">{fmtMoney(lastYear?.total ?? 0)}</p>
                <p className="text-xs text-ink-500">{lastYear?.bookings ?? 0} bookings paid</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-500">Change</p>
                <p
                  className={cn(
                    "mt-1 text-xl font-semibold",
                    yoyChange === null ? "text-ink-500" : yoyChange >= 0 ? "text-emerald-700" : "text-rose-700",
                  )}
                >
                  {yoyChange === null ? "Not enough data" : `${yoyChange >= 0 ? "+" : ""}${yoyChange}%`}
                </p>
                <p className="text-xs text-ink-500">Compared with the same calendar year</p>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "outstanding" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Total outstanding" value={fmtMoney(outstandingTotal)} hint={`${outstanding.length} bookings with a balance`} accent="rose" />
            <Stat label="Not yet due" value={fmtMoney(aging.current)} hint="Event date is today or later" />
            <Stat label="1 – 30 days past" value={fmtMoney(aging.thirty)} hint="Follow up now" accent="amber" />
            <Stat label="Over 30 days past" value={fmtMoney(aging.sixty + aging.old)} hint="Consider a payment plan" accent="rose" />
          </div>

          <Card>
            <CardHeader
              title="Open balances"
              subtitle="Charges minus completed payments. Security deposits are not part of the balance."
              action={
                <a href={`/api/export/bookings.csv`} className={buttonClass("secondary", "sm")}>
                  Export bookings
                </a>
              }
            />
            {outstanding.length === 0 ? (
              <EmptyState title="Everything is paid" hint="No approved, confirmed or completed booking has an open balance." />
            ) : (
              <Table
                head={
                  <tr>
                    <Th>Event</Th>
                    <Th>Customer</Th>
                    <Th>Date</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Total</Th>
                    <Th className="text-right">Paid</Th>
                    <Th className="text-right">Balance</Th>
                    <Th className="text-right">Age</Th>
                  </tr>
                }
              >
                {outstanding.map((b) => {
                  const daysLate = Math.floor(
                    (new Date(today + "T12:00:00").getTime() - new Date(b.start_date + "T12:00:00").getTime()) / 86400000,
                  );
                  return (
                    <tr key={b.id} className="hover:bg-ink-50/60">
                      <Td>
                        <a href={`/bookings/${b.id}`} className="font-medium text-ink-900 hover:text-brand-700">
                          {b.event_name}
                        </a>
                        <p className="text-xs text-ink-500">
                          {b.code} · {b.space_name}
                        </p>
                      </Td>
                      <Td className="text-xs">
                        {b.customer_name}
                        <p className="text-ink-500">{b.customer_email}</p>
                      </Td>
                      <Td className="whitespace-nowrap text-xs">{fmtDate(b.start_date)}</Td>
                      <Td>
                        <Badge label={b.status} />
                      </Td>
                      <Td className="text-right">
                        <Money cents={b.total_amount} />
                      </Td>
                      <Td className="text-right text-ink-500">
                        <Money cents={b.net_paid} />
                      </Td>
                      <Td className="text-right font-medium text-rose-700">
                        <Money cents={b.balance} />
                      </Td>
                      <Td className={cn("text-right text-xs", daysLate > 30 ? "text-rose-700" : "text-ink-500")}>
                        {daysLate > 0 ? `${daysLate}d late` : "current"}
                      </Td>
                    </tr>
                  );
                })}
                <tr className="bg-ink-50 font-medium">
                  <Td className="text-xs text-ink-600">Total</Td>
                  <Td />
                  <Td />
                  <Td />
                  <Td />
                  <Td />
                  <Td className="text-right text-rose-700">
                    <Money cents={outstandingTotal} />
                  </Td>
                  <Td />
                </tr>
              </Table>
            )}
          </Card>
        </div>
      ) : null}

      {tab === "customers" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Active customers" value={activeCustomers.length} hint={`${customers.length} profiles in total`} accent="brand" />
            <Stat label="Returning customers" value={repeatCustomers.length} hint={`${retention}% retention rate`} accent="emerald" />
            <Stat label="One-time customers" value={oneTimeCustomers.length} hint="Good targets for a follow-up" />
            <Stat label="Average lifetime value" value={fmtMoney(lifetimeValue)} hint="Paid rentals per active customer" />
          </div>

          <Card>
            <CardHeader
              title="Customer rental history"
              subtitle="Lifetime paid rental income, open balances and booking counts."
              action={
                <a href="/api/export/customers.csv" className={buttonClass("secondary", "sm")}>
                  Export customers
                </a>
              }
            />
            {customerRanking.length === 0 ? (
              <EmptyState title="No customers yet" />
            ) : (
              <Table
                head={
                  <tr>
                    <Th>Customer</Th>
                    <Th>Type</Th>
                    <Th className="text-right">Bookings</Th>
                    <Th className="text-right">Lifetime paid</Th>
                    <Th className="text-right">Outstanding</Th>
                    <Th>Last event</Th>
                    <Th className="text-right">Segment</Th>
                  </tr>
                }
              >
                {customerRanking.map((c) => (
                  <tr key={c.id} className="hover:bg-ink-50/60">
                    <Td>
                      <a href={`/customers/${c.id}`} className="font-medium text-ink-900 hover:text-brand-700">
                        {c.name}
                      </a>
                      <p className="text-xs text-ink-500">{c.company || c.email}</p>
                    </Td>
                    <Td className="text-xs capitalize">{c.type}</Td>
                    <Td className="text-right tabular-nums">{c.booking_count}</Td>
                    <Td className="text-right font-medium">
                      <Money cents={c.total_spend} />
                    </Td>
                    <Td className={cn("text-right", c.outstanding > 0 ? "text-rose-700" : "text-ink-400")}>
                      <Money cents={c.outstanding} />
                    </Td>
                    <Td className="text-xs">{c.last_event ? fmtDate(c.last_event) : "—"}</Td>
                    <Td className="text-right">
                      <Badge
                        label={c.booking_count >= 2 ? "Returning" : c.booking_count === 1 ? "New" : "No rentals"}
                        tone={c.booking_count >= 2 ? "confirmed" : c.booking_count === 1 ? "sent" : "draft"}
                      />
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      ) : null}

      {tab === "utilization" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Overall utilization" value={`${overallUtilization}%`} hint={`${rangeDays} days × ${spaces.length} spaces`} accent="brand" />
            <Stat label="Booked space-days" value={totalBookedDays} hint="Approved, confirmed and completed" />
            <Stat label="Top space" value={utilizationRows[0]?.name ?? "—"} hint={utilizationRows[0] ? `${utilizationRows[0].utilization}% booked` : ""} />
            <Stat label="Revenue per booked day" value={fmtMoney(totalBookedDays ? Math.round(revenueTotal / totalBookedDays) : 0)} hint="Paid rental income" accent="emerald" />
          </div>

          <Card>
            <CardHeader
              title="Utilization by space"
              subtitle={`Share of available days with a booking, ${fmtDate(from)} to ${fmtDate(to)}.`}
              action={
                <a href="/api/export/full.json" className={buttonClass("secondary", "sm")}>
                  Export data
                </a>
              }
            />
            {utilizationRows.length === 0 ? (
              <EmptyState title="No spaces" />
            ) : (
              <Table
                head={
                  <tr>
                    <Th>Space</Th>
                    <Th className="text-right">Bookings</Th>
                    <Th className="text-right">Booked days</Th>
                    <Th className="w-1/3">Utilization</Th>
                    <Th className="text-right">Revenue</Th>
                  </tr>
                }
              >
                {utilizationRows.map((r) => (
                  <tr key={r.name}>
                    <Td className="font-medium text-ink-800">{r.name}</Td>
                    <Td className="text-right tabular-nums">{r.bookings}</Td>
                    <Td className="text-right tabular-nums">{r.days.size}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <Progress value={r.utilization} tone={r.utilization >= 60 ? "emerald" : "amber"} />
                        </div>
                        <span className="w-9 text-right text-xs tabular-nums text-ink-600">{r.utilization}%</span>
                      </div>
                    </Td>
                    <Td className="text-right">
                      <Money cents={r.revenue} />
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          <Card>
            <CardHeader title="Booked dates in this period" subtitle="Missing dates are open for new rentals." />
            <div className="flex flex-wrap gap-1 px-5 py-4">
              {(() => {
                const booked = new Set<string>();
                for (const b of utilBookings) {
                  for (const d of dateList(b.start_date < from ? from : b.start_date, b.end_date > to ? to : b.end_date)) {
                    booked.add(d);
                  }
                }
                const days = dateList(from, to).slice(0, 120);
                return days.map((d) => (
                  <span
                    key={d}
                    title={booked.has(d) ? "Booked" : "Open"}
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded text-[10px]",
                      booked.has(d) ? "bg-brand-500 text-white" : "bg-ink-100 text-ink-400",
                    )}
                  >
                    {Number(d.slice(8, 10))}
                  </span>
                ));
              })()}
            </div>
            <p className="px-5 pb-4 text-[11px] text-ink-500">
              Shows the first 120 days of the range. Dark squares have at least one booking across the selected
              spaces.
            </p>
          </Card>
        </div>
      ) : null}

      <Card className="mt-6">
        <CardHeader title="Data and exports" subtitle="Download your data any time. You own it." />
        <div className="flex flex-wrap gap-2 px-5 py-4">
          {[
            { href: "/api/export/bookings.csv", label: "Bookings (CSV)" },
            { href: "/api/export/customers.csv", label: "Customers (CSV)" },
            { href: "/api/export/payments.csv", label: "Payments (CSV)" },
            { href: "/api/export/contracts.csv", label: "Contracts (CSV)" },
            { href: "/api/export/activity.csv", label: "Activity log (CSV)" },
            { href: "/api/export/full.json", label: "Full backup (JSON)" },
          ].map((x) => (
            <a key={x.href} href={x.href} className={buttonClass("secondary", "sm")}>
              {x.label}
            </a>
          ))}
        </div>
        <p className="px-5 pb-4 text-[11px] text-ink-500">
          Exports include every record in the selected tables, not only the filtered period. Currency:{" "}
          {settings.currency}. Generate an invoice-ready PDF with your browser print dialog from any receipt or
          contract page.
        </p>
      </Card>

      <p className="mt-4 text-[11px] text-ink-400">
        Period: {fmtDate(from)} – {fmtDate(to)}
        {venueId ? ` · ${venues.find((v) => v.id === venueId)?.name ?? "Venue"}` : " · All venues"}. Revenue excludes
        security deposits and tax.
      </p>
    </div>
  );
}
