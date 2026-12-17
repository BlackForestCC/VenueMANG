import { Badge, Card, CardHeader, EmptyState, Money, PageHeader, Stat, Table, Td, Th, buttonClass, inputClass } from "@/components/ui";
import { RecordPaymentForm, RefundForm } from "@/components/payment-form";
import { requireUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { paymentLabel } from "@/lib/money";
import { listPayments } from "@/lib/queries";
import { fmtDate, fmtDateTime, fmtMoney, todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "all", label: "All payments" },
  { key: "due", label: "Open balances" },
  { key: "deposits", label: "Security deposits" },
];

interface DueRow {
  id: number;
  code: string;
  event_name: string;
  start_date: string;
  status: string;
  customer_name: string;
  space_name: string;
  total_amount: number;
  net_paid: number;
  balance: number;
}

interface DepositRow {
  id: number;
  code: string;
  event_name: string;
  start_date: string;
  status: string;
  customer_name: string;
  space_name: string;
  deposit_amount: number;
  security_collected: number;
  security_refunded: number;
  held: number;
}

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; booking?: string; stripe?: string }>;
}) {
  const user = await requireUser();
  const { tab = "all", booking, stripe } = await searchParams;
  const today = todayISO();
  const monthStart = today.slice(0, 8) + "01";

  const collectedThisMonth =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(CASE WHEN kind IN ('deposit','rental','other') THEN amount WHEN kind = 'refund' THEN -amount ELSE 0 END),0) AS t
       FROM payments WHERE status = 'completed' AND paid_at >= ?`,
      monthStart,
    )?.t ?? 0;

  const refundedThisMonth =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(amount),0) AS t FROM payments
       WHERE status = 'completed' AND kind IN ('refund','security_refund') AND paid_at >= ?`,
      monthStart,
    )?.t ?? 0;

  const outstanding =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(open_amount),0) AS t FROM (
        SELECT b.total_amount - COALESCE((
          SELECT SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END)
          FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0) AS open_amount
        FROM bookings b WHERE b.status IN ('approved','confirmed','completed')
      ) WHERE open_amount > 0`,
    )?.t ?? 0;

  const securityHeld =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(CASE WHEN kind = 'security' THEN amount WHEN kind = 'security_refund' THEN -amount ELSE 0 END),0) AS t
       FROM payments WHERE status = 'completed'`,
    )?.t ?? 0;

  const payments = listPayments({ limit: 200 });
  const filteredPayments = booking ? payments.filter((p) => p.booking_id === Number(booking)) : payments;

  const dueRows = all<DueRow>(
    `SELECT b.id, b.code, b.event_name, b.start_date, b.status, c.name AS customer_name, s.name AS space_name,
       b.total_amount,
       COALESCE((SELECT SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END)
         FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0) AS net_paid,
       b.total_amount - COALESCE((SELECT SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END)
         FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0) AS balance
     FROM bookings b
     JOIN customers c ON c.id = b.customer_id
     JOIN spaces s ON s.id = b.space_id
     WHERE b.status IN ('approved','confirmed','completed')
     ORDER BY b.start_date ASC`,
  ).filter((r) => r.balance > 0);

  const depositRows = all<DepositRow>(
    `SELECT b.id, b.code, b.event_name, b.start_date, b.status, c.name AS customer_name, s.name AS space_name, b.deposit_amount,
       COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed' AND p.kind = 'security'), 0) AS security_collected,
       COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed' AND p.kind = 'security_refund'), 0) AS security_refunded,
       COALESCE((SELECT SUM(CASE WHEN p.kind = 'security' THEN p.amount WHEN p.kind = 'security_refund' THEN -p.amount ELSE 0 END)
         FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0) AS held
     FROM bookings b
     JOIN customers c ON c.id = b.customer_id
     JOIN spaces s ON s.id = b.space_id
     WHERE b.status IN ('approved','confirmed','completed')
     ORDER BY CASE WHEN b.status = 'completed' THEN 0 ELSE 1 END, b.start_date ASC`,
  );

  const bookingOptions = all<{ id: number; code: string; event_name: string; customer_name: string; balance: number }>(
    `SELECT b.id, b.code, b.event_name, c.name AS customer_name,
       b.total_amount - COALESCE((SELECT SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END)
         FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0) AS balance
     FROM bookings b JOIN customers c ON c.id = b.customer_id
     WHERE b.status IN ('inquiry','pending','approved','confirmed')
     ORDER BY b.start_date ASC`,
  ).filter((b) => b.balance > 0);

  return (
    <div>
      <PageHeader
        title="Payments"
        subtitle="Record card, cash and check payments, track deposits and refund them after the event."
        actions={
          <a href="/api/export/payments.csv" className={buttonClass("secondary")}>
            Export CSV
          </a>
        }
      />

      {stripe === "unavailable" ? (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
          Online card payments are not connected yet. Add a Stripe secret key to the environment to turn on payment
          links. Manual payments still work.
        </p>
      ) : null}
      {booking ? (
        <p className="mb-4 flex items-center justify-between rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800 ring-1 ring-brand-200">
          Showing payments for booking #{booking}.
          <a href="/payments" className="font-medium underline">
            Clear filter
          </a>
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Collected this month" value={fmtMoney(collectedThisMonth)} hint="Rental income, no security deposits" accent="brand" />
        <Stat label="Outstanding" value={fmtMoney(Math.max(0, outstanding))} hint="Open balance on approved, confirmed and completed rentals" accent="amber" href="/payments?tab=due" />
        <Stat label="Security deposits held" value={fmtMoney(Math.max(0, securityHeld))} hint="Refundable money still with the venue" accent="emerald" href="/payments?tab=deposits" />
        <Stat label="Refunds this month" value={fmtMoney(refundedThisMonth)} hint="Rental refunds and deposit returns" accent="rose" />
      </div>

      <div className="mt-6 flex flex-wrap gap-1 border-b border-ink-200">
        {TABS.map((t) => (
          <a
            key={t.key}
            href={`/payments${t.key === "all" ? "" : `?tab=${t.key}`}`}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
              tab === t.key ? "border-brand-600 text-brand-700" : "border-transparent text-ink-500 hover:text-ink-800"
            }`}
          >
            {t.label}
            {t.key === "due" && dueRows.length > 0 ? (
              <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                {dueRows.length}
              </span>
            ) : null}
          </a>
        ))}
      </div>

      {tab === "all" ? (
        <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <CardHeader
              title="Payment history"
              subtitle={`${filteredPayments.length} records. Security deposits are not rental income.`}
            />
            {filteredPayments.length === 0 ? (
              <EmptyState title="No payments yet" hint="Record the first payment with the form on the right." />
            ) : (
              <Table
                head={
                  <tr>
                    <Th>Date</Th>
                    <Th>Receipt</Th>
                    <Th>Customer / event</Th>
                    <Th>Type</Th>
                    <Th>Method</Th>
                    <Th className="text-right">Amount</Th>
                    <Th />
                  </tr>
                }
              >
                {filteredPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-ink-50/60">
                    <Td className="whitespace-nowrap text-xs">{fmtDate(p.paid_at.slice(0, 10))}</Td>
                    <Td className="font-mono text-[11px] text-ink-500">{p.receipt_no}</Td>
                    <Td>
                      <span className="text-xs font-medium text-ink-800">{p.customer_name || "—"}</span>
                      {p.booking_id ? (
                        <a href={`/bookings/${p.booking_id}`} className="block text-[11px] text-ink-500 hover:text-brand-700">
                          {p.event_name} · {p.booking_code}
                        </a>
                      ) : null}
                    </Td>
                    <Td className="text-xs">
                      {paymentLabel(p.kind)}
                      {p.status !== "completed" ? (
                        <span className="ml-1 text-[10px] uppercase text-rose-600">{p.status}</span>
                      ) : null}
                    </Td>
                    <Td className="text-xs capitalize">{p.method}</Td>
                    <Td className={`text-right font-medium ${p.kind.includes("refund") ? "text-rose-600" : "text-ink-900"}`}>
                      {p.kind.includes("refund") ? "−" : ""}
                      <Money cents={p.amount} />
                    </Td>
                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <a href={`/print/receipt/${p.id}`} target="_blank" className="text-[11px] font-medium text-brand-700 hover:underline">
                          Receipt
                        </a>
                        {p.booking_id && !p.kind.includes("refund") && p.status === "completed" ? (
                          <details className="relative">
                            <summary className="cursor-pointer list-none text-[11px] text-ink-500 hover:text-rose-700">
                              Refund
                            </summary>
                            <div className="absolute right-0 z-10 mt-1 w-72 rounded-lg border border-ink-200 bg-white p-3 text-left shadow-lg">
                              <RefundForm
                                bookingId={p.booking_id}
                                maxCents={p.amount}
                                kind={p.kind === "security" ? "security_refund" : "refund"}
                                label={`Refund up to ${fmtMoney(p.amount)}`}
                              />
                            </div>
                          </details>
                        ) : null}
                      </div>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader title="Record a payment" subtitle="Cash, check, transfer or a card taken in person" />
              <RecordPaymentForm bookings={bookingOptions.map((b) => ({ id: b.id, label: `${b.code} · ${b.event_name} · ${b.customer_name}`, balance: b.balance }))} bookingId={booking ? Number(booking) : undefined} />
            </Card>
            <Card>
              <CardHeader title="Online payments" subtitle="Cards through Stripe" />
              <div className="px-5 py-4 text-xs text-ink-600">
                <p>
                  Payment links open a secure Stripe page. When a card payment completes, it is recorded here
                  automatically and the customer gets a receipt.
                </p>
                <p className="mt-2 text-[11px] text-ink-500">
                  Provider connected: {process.env.STRIPE_SECRET_KEY ? "Stripe (test or live key found)" : "not connected"}
                </p>
                {user.role === "admin" ? (
                  <p className="mt-2">
                    <a href="/settings" className="text-[11px] font-medium text-brand-700 hover:underline">
                      Open settings →
                    </a>
                  </p>
                ) : null}
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "due" ? (
        <Card className="mt-5">
          <CardHeader
            title="Open balances"
            subtitle="Approved, confirmed and completed rentals that are not paid in full"
            action={<span className="text-xs text-ink-500">{fmtMoney(dueRows.reduce((s, r) => s + r.balance, 0))} open</span>}
          />
          {dueRows.length === 0 ? (
            <EmptyState title="Every rental is paid in full" hint="New charges appear here as soon as a booking is approved." />
          ) : (
            <Table
              head={
                <tr>
                  <Th>Event</Th>
                  <Th>Date</Th>
                  <Th>Customer</Th>
                  <Th className="text-right">Total</Th>
                  <Th className="text-right">Paid</Th>
                  <Th className="text-right">Balance</Th>
                  <Th />
                </tr>
              }
            >
              {dueRows.map((r) => (
                <tr key={r.id} className="align-top hover:bg-ink-50/60">
                  <Td>
                    <a href={`/bookings/${r.id}`} className="text-xs font-medium text-ink-800 hover:text-brand-700">
                      {r.event_name}
                    </a>
                    <p className="text-[11px] text-ink-500">
                      {r.code} · {r.space_name}
                    </p>
                  </Td>
                  <Td className="whitespace-nowrap text-xs">{fmtDate(r.start_date)}</Td>
                  <Td className="text-xs">
                    {r.customer_name}
                    <p className="text-[11px] text-ink-500 capitalize">{r.status}</p>
                  </Td>
                  <Td className="text-right text-xs">
                    <Money cents={r.total_amount} />
                  </Td>
                  <Td className="text-right text-xs text-emerald-700">
                    <Money cents={r.net_paid} />
                  </Td>
                  <Td className="text-right text-xs font-semibold text-amber-700">
                    <Money cents={r.balance} />
                  </Td>
                  <Td className="text-right">
                    <details>
                      <summary className="cursor-pointer list-none text-[11px] font-medium text-brand-700">Record</summary>
                      <div className="mt-2 w-64 rounded-lg border border-ink-200 bg-white p-3 text-left shadow-sm">
                        <RecordPaymentForm
                          bookingId={r.id}
                          defaultAmount={r.balance}
                          defaultKind="rental"
                          compact
                          title=""
                        />
                      </div>
                    </details>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      ) : null}

      {tab === "deposits" ? (
        <Card className="mt-5">
          <CardHeader
            title="Security deposits"
            subtitle="Refundable money held against damage or extra cleaning. Send it back after the event."
            action={<span className="text-xs text-ink-500">{fmtMoney(Math.max(0, securityHeld))} held</span>}
          />
          {depositRows.length === 0 ? (
            <EmptyState title="No security deposits in scope" hint="Approved and confirmed bookings appear here." />
          ) : (
            <Table
              head={
                <tr>
                  <Th>Event</Th>
                  <Th>Date</Th>
                  <Th>Customer</Th>
                  <Th className="text-right">Expected</Th>
                  <Th className="text-right">Collected</Th>
                  <Th className="text-right">Held</Th>
                  <Th />
                </tr>
              }
            >
              {depositRows.map((r) => (
                <tr key={r.id} className="align-top hover:bg-ink-50/60">
                  <Td>
                    <a href={`/bookings/${r.id}`} className="text-xs font-medium text-ink-800 hover:text-brand-700">
                      {r.event_name}
                    </a>
                    <p className="text-[11px] text-ink-500">
                      {r.code} · {r.space_name}
                    </p>
                  </Td>
                  <Td className="whitespace-nowrap text-xs">{fmtDate(r.start_date)}</Td>
                  <Td className="text-xs">
                    {r.customer_name}
                    <p className="text-[11px] text-ink-500 capitalize">{r.status}</p>
                  </Td>
                  <Td className="text-right text-xs">
                    <Money cents={r.deposit_amount} />
                  </Td>
                  <Td className="text-right text-xs">
                    <Money cents={r.security_collected} />
                  </Td>
                  <Td className="text-right text-xs font-semibold text-ink-900">
                    <Money cents={Math.max(0, r.held)} />
                    {r.security_refunded > 0 ? (
                      <p className="text-[10px] font-normal text-rose-600">
                        refunded <Money cents={r.security_refunded} />
                      </p>
                    ) : null}
                  </Td>
                  <Td className="text-right">
                    <details>
                      <summary className="cursor-pointer list-none text-[11px] font-medium text-brand-700">Manage</summary>
                      <div className="mt-2 w-64 space-y-3 rounded-lg border border-ink-200 bg-white p-3 text-left shadow-sm">
                        {r.held < r.deposit_amount ? (
                          <RecordPaymentForm
                            bookingId={r.id}
                            defaultAmount={r.deposit_amount - r.held}
                            defaultKind="security"
                            compact
                            title={`Collect ${fmtMoney(r.deposit_amount - r.held)}`}
                          />
                        ) : null}
                        {r.held > 0 ? (
                          <div className="rounded-lg border border-ink-200 p-2">
                            <p className="mb-2 text-[11px] text-ink-500">Refund the held deposit</p>
                            <RefundForm
                              bookingId={r.id}
                              maxCents={r.held}
                              kind="security_refund"
                              label="Refund"
                            />
                          </div>
                        ) : null}
                      </div>
                    </details>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      ) : null}

      {tab === "all" ? (
        <Card className="mt-4">
          <CardHeader title="Recent activity" subtitle="Who recorded or changed a payment" action={<a href="/settings?tab=activity" className="text-xs font-medium text-brand-700 hover:underline">Full log →</a>} />
          <div className="divide-y divide-ink-100">
            {all<{ id: number; user_name: string; detail: string; created_at: string }>(
              "SELECT id, user_name, detail, created_at FROM activity_logs WHERE entity IN ('payment','booking') AND (action IN ('payment','refund') OR detail LIKE '%payment%') ORDER BY created_at DESC LIMIT 6",
            ).map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-3 px-5 py-2.5 text-xs">
                <span className="text-ink-700">{a.detail || "Payment updated"}</span>
                <span className="whitespace-nowrap text-[11px] text-ink-500">
                  {a.user_name} · {fmtDateTime(a.created_at)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
