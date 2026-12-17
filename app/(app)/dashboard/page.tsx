import { Badge, Card, CardHeader, EmptyState, Money, PageHeader, Progress, Stat, Table, Td, Th, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dashboardData } from "@/lib/queries";
import { getSettings } from "@/lib/settings";
import { endOfMonth, fmtDate, fmtDateShort, fmtMoney, fmtTime, startOfMonth, todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";

function delta(current: number, previous: number): string {
  if (previous === 0) return current > 0 ? "New revenue this month" : "No revenue recorded";
  const pct = Math.round(((current - previous) / previous) * 100);
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct}% vs last month`;
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const user = await requireUser();
  const { denied } = await searchParams;
  const settings = getSettings();
  const today = todayISO();
  const data = dashboardData(today, startOfMonth(today), endOfMonth(today));
  const maxRevenue = Math.max(...data.revenueSeries.map((s) => s.revenue), 1);

  const attention = [
    {
      label: "Payment reminders",
      count: data.paymentsDue.filter((b) => b.balance > 0).length,
      detail: `${fmtMoney(data.paymentsDueTotal)} due on approved and confirmed rentals`,
      href: "/payments?tab=due",
    },
    {
      label: "Contracts awaiting signature",
      count: data.unsignedContracts.length,
      detail: "A booking confirms after the contract is signed",
      href: "/contracts?tab=pending",
    },
    {
      label: "Security deposits to refund",
      count: data.depositsToRefund.length,
      detail: `${fmtMoney(data.depositsHeldTotal)} held across all bookings`,
      href: "/payments?tab=deposits",
    },
    {
      label: "Customer change requests",
      count: data.changeRequests.length,
      detail: "Requests sent from the customer portal",
      href: "/bookings?tab=requests",
    },
  ].filter((a) => a.count > 0);

  return (
    <div>
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 18 ? "afternoon" : "evening"}, ${user.name.split(" ")[0]}`}
        subtitle={`${settings.org_name} — here is where the rental business stands today.`}
        actions={
          <>
            <a href="/calendar" className={buttonClass("secondary")}>
              Calendar
            </a>
            {user.role !== "viewer" ? (
              <a href="/bookings/new" className={buttonClass("primary")}>
                New booking
              </a>
            ) : null}
          </>
        }
      />

      {denied ? (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
          Your role does not allow that change. Ask an administrator for access.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Revenue this month"
          value={fmtMoney(data.monthRevenue)}
          hint={delta(data.monthRevenue, data.lastMonthRevenue)}
          href="/reports?tab=revenue"
          accent="brand"
        />
        <Stat
          label="Upcoming events"
          value={data.upcomingEvents.length}
          hint={`${data.confirmedCount} confirmed in total`}
          href="/bookings?status=confirmed"
          accent="emerald"
        />
        <Stat
          label="Payments due"
          value={fmtMoney(data.paymentsDueTotal)}
          hint={`${data.paymentsDue.length} bookings with an open balance`}
          href="/payments?tab=due"
          accent="amber"
        />
        <Stat
          label="Outstanding balance"
          value={fmtMoney(data.outstandingTotal)}
          hint="All approved, confirmed and completed rentals"
          href="/reports?tab=outstanding"
          accent="rose"
        />
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="New inquiries" value={data.inquiryCount} hint="Waiting for review" href="/bookings?status=inquiry" />
        <Stat label="Pending bookings" value={data.pendingCount} hint={`${fmtMoney(data.pendingValue)} in requested value`} href="/bookings?status=pending" />
        <Stat label="Confirmed bookings" value={data.confirmedCount} hint="Signed or ready to run" href="/bookings?status=confirmed" />
        <Stat
          label="Contracts awaiting signature"
          value={data.unsignedContracts.length}
          hint={`${data.depositsToRefund.length} deposits ready to refund`}
          href="/contracts"
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Upcoming rentals"
            subtitle="Approved and confirmed events, nearest first"
            action={
              <a href="/bookings" className="text-xs font-medium text-brand-700 hover:underline">
                All bookings →
              </a>
            }
          />
          {data.confirmedUpcoming.length === 0 ? (
            <EmptyState title="No upcoming rentals" hint="Approve a pending booking or add one yourself." />
          ) : (
            <Table
              head={
                <tr>
                  <Th>Event</Th>
                  <Th>Date</Th>
                  <Th>Space</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Balance</Th>
                </tr>
              }
            >
              {data.confirmedUpcoming.slice(0, 7).map((b) => (
                <tr key={b.id} className="hover:bg-ink-50/60">
                  <Td>
                    <a href={`/bookings/${b.id}`} className="font-medium text-ink-900 hover:text-brand-700">
                      {b.event_name}
                    </a>
                    <p className="text-xs text-ink-500">
                      {b.customer_name} · {b.code}
                    </p>
                  </Td>
                  <Td>
                    <span className="whitespace-nowrap">{fmtDateShort(b.start_date)}</span>
                    <p className="text-xs text-ink-500">
                      {fmtTime(b.start_time)} – {fmtTime(b.end_time)}
                    </p>
                  </Td>
                  <Td className="text-xs">{b.space_name}</Td>
                  <Td>
                    <Badge label={b.status} />
                  </Td>
                  <Td className="text-right">
                    <span className={b.balance > 0 ? "font-medium text-amber-700" : "text-ink-500"}>
                      {b.balance > 0 ? <Money cents={b.balance} /> : "Paid"}
                    </span>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Needs attention" subtitle="Work that is waiting on your team" />
            <div className="divide-y divide-ink-100">
              {attention.length === 0 ? (
                <EmptyState title="Nothing is waiting" hint="All contracts, payments and deposits are current." />
              ) : (
                attention.map((a) => (
                  <a key={a.label} href={a.href} className="flex items-start justify-between gap-3 px-5 py-3 hover:bg-ink-50">
                    <span>
                      <span className="block text-sm font-medium text-ink-800">{a.label}</span>
                      <span className="mt-0.5 block text-xs text-ink-500">{a.detail}</span>
                    </span>
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
                      {a.count}
                    </span>
                  </a>
                ))
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="New inquiries" subtitle="Requests from the public form" />
            <div className="divide-y divide-ink-100">
              {data.inquiries.length === 0 ? (
                <EmptyState title="No open inquiries" />
              ) : (
                data.inquiries.map((b) => (
                  <a key={b.id} href={`/bookings/${b.id}`} className="block px-5 py-3 hover:bg-ink-50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-ink-800">{b.event_name}</span>
                      <Badge label={b.source === "online" ? "Online" : "Staff"} tone={b.source === "online" ? "sent" : "draft"} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-ink-500">
                      {b.customer_name} · {fmtDate(b.start_date)} · {b.space_name}
                    </p>
                  </a>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Revenue, last 6 months"
            subtitle="Rental income recorded from payments. Security deposits are excluded."
            action={
              <a href="/reports" className="text-xs font-medium text-brand-700 hover:underline">
                Full report →
              </a>
            }
          />
          <div className="flex h-44 items-end gap-4 px-5 pb-4 pt-2">
            {data.revenueSeries.map((s) => (
              <div key={s.month} className="flex flex-1 flex-col items-center justify-end gap-2">
                <span className="text-[10px] font-medium text-ink-500">{fmtMoney(s.revenue).replace(".00", "")}</span>
                <div
                  className="w-full rounded-t-md bg-brand-500/85 transition hover:bg-brand-600"
                  style={{ height: `${Math.max(4, Math.round((s.revenue / maxRevenue) * 110))}px` }}
                  title={`${s.bookings} bookings`}
                />
                <span className="text-[11px] text-ink-500">{s.label}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="Deposits and waitlist" subtitle="Money held and dates people want" />
          <div className="space-y-4 px-5 py-4">
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-500">Security deposits held</span>
                <span className="font-semibold text-ink-800">{fmtMoney(data.depositsHeldTotal)}</span>
              </div>
              <div className="mt-2">
                <Progress value={data.depositsToRefund.length > 0 ? 60 : 15} tone="amber" />
              </div>
              <p className="mt-1.5 text-[11px] text-ink-500">
                {data.depositsToRefund.length} completed rentals still hold a deposit.
              </p>
            </div>
            <div className="border-t border-ink-100 pt-3">
              <p className="text-xs font-medium text-ink-700">Waitlist</p>
              {data.waitlist.length === 0 ? (
                <p className="mt-1 text-[11px] text-ink-500">No one is waiting for a date.</p>
              ) : (
                <ul className="mt-1.5 space-y-1.5">
                  {data.waitlist.map((w) => (
                    <li key={w.id} className="flex items-center justify-between gap-2 text-[11px] text-ink-600">
                      <span className="truncate">
                        {w.name} · {w.event_name}
                      </span>
                      <span className="shrink-0 text-ink-500">{fmtDate(w.start_date)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
