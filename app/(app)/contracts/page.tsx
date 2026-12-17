import { Badge, Card, CardHeader, EmptyState, Money, PageHeader, Stat, Table, Td, Th, buttonClass, inputClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { all, get } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

interface ContractListRow {
  id: number;
  booking_id: number;
  status: string;
  sent_at: string | null;
  signed_at: string | null;
  signed_name: string;
  created_at: string;
  booking_status: string;
  code: string;
  event_name: string;
  start_date: string;
  total_amount: number;
  customer_name: string;
  customer_email: string;
  space_name: string;
  venue_name: string;
  template_name: string | null;
}

const TABS = [
  { key: "all", label: "All contracts" },
  { key: "pending", label: "Awaiting signature" },
  { key: "signed", label: "Signed" },
  { key: "draft", label: "Drafts" },
  { key: "void", label: "Void" },
];

export default async function ContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string }>;
}) {
  await requireUser();
  const { tab = "all", q = "" } = await searchParams;

  const where: string[] = [];
  const params: unknown[] = [];
  if (tab === "pending") {
    where.push("ct.status IN ('draft','sent') AND b.status NOT IN ('canceled','declined')");
  } else if (tab === "signed") {
    where.push("ct.status = 'signed'");
  } else if (tab === "draft") {
    where.push("ct.status = 'draft'");
  } else if (tab === "void") {
    where.push("ct.status = 'void'");
  }
  if (q) {
    where.push("(c.name LIKE ? OR c.company LIKE ? OR b.event_name LIKE ? OR b.code LIKE ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }

  const rows = all<ContractListRow>(
    `SELECT ct.id, ct.booking_id, ct.status, ct.sent_at, ct.signed_at, ct.signed_name, ct.created_at,
       b.status AS booking_status, b.code, b.event_name, b.start_date, b.total_amount,
       c.name AS customer_name, c.email AS customer_email,
       s.name AS space_name, v.name AS venue_name,
       t.name AS template_name
     FROM contracts ct
     JOIN bookings b ON b.id = ct.booking_id
     JOIN customers c ON c.id = b.customer_id
     JOIN spaces s ON s.id = b.space_id
     JOIN venues v ON v.id = b.venue_id
     LEFT JOIN contract_templates t ON t.id = ct.template_id
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY CASE ct.status WHEN 'sent' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, b.start_date ASC`,
    ...params,
  );

  const counts = get<{ total: number; pending: number; signed: number; draft: number }>(
    `SELECT
      (SELECT COUNT(*) FROM contracts) AS total,
      (SELECT COUNT(*) FROM contracts WHERE status IN ('draft','sent')) AS pending,
      (SELECT COUNT(*) FROM contracts WHERE status = 'signed') AS signed,
      (SELECT COUNT(*) FROM contracts WHERE status = 'draft') AS draft`,
  ) ?? { total: 0, pending: 0, signed: 0, draft: 0 };

  const signedThisMonth =
    get<{ c: number }>(
      "SELECT COUNT(*) AS c FROM contracts WHERE status = 'signed' AND signed_at >= ?",
      new Date().toISOString().slice(0, 8) + "01",
    )?.c ?? 0;

  return (
    <div>
      <PageHeader
        title="Contracts"
        subtitle="Agreements generated from bookings, sent for signature and stored with the event."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Awaiting signature" value={counts.pending} hint="Draft or sent, not signed" accent="amber" href="/contracts?tab=pending" />
        <Stat label="Signed contracts" value={counts.signed} hint={`${signedThisMonth} signed this month`} accent="emerald" href="/contracts?tab=signed" />
        <Stat label="Drafts" value={counts.draft} hint="Not sent to the customer yet" href="/contracts?tab=draft" />
        <Stat label="All contracts" value={counts.total} hint="Every version on file" href="/contracts" />
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-b border-ink-200">
        <div className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <a
              key={t.key}
              href={`/contracts${t.key === "all" ? "" : `?tab=${t.key}`}`}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
                tab === t.key ? "border-brand-600 text-brand-700" : "border-transparent text-ink-500 hover:text-ink-800"
              }`}
            >
              {t.label}
            </a>
          ))}
        </div>
        <form className="mb-2 flex items-center gap-2">
          <input type="hidden" name="tab" value={tab} />
          <input name="q" defaultValue={q} placeholder="Search customer, event or code" className={`${inputClass} w-64 py-1.5 text-xs`} />
          <button className={buttonClass("secondary", "sm")}>Search</button>
        </form>
      </div>

      <Card className="mt-5">
        {rows.length === 0 ? (
          <EmptyState
            title="No contracts here"
            hint="Generate a contract from a booking detail page. The customer then signs it in their portal."
          />
        ) : (
          <Table
            head={
              <tr>
                <Th>Contract</Th>
                <Th>Event</Th>
                <Th>Customer</Th>
                <Th>Status</Th>
                <Th>Sent</Th>
                <Th>Signed</Th>
                <Th className="text-right">Total</Th>
              </tr>
            }
          >
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-ink-50/60">
                <Td>
                  <a href={`/contracts/${r.id}`} className="font-medium text-brand-700 hover:underline">
                    #{r.id}
                  </a>
                  <p className="text-[11px] text-ink-500">{r.template_name ?? "Default template"}</p>
                </Td>
                <Td>
                  <a href={`/bookings/${r.booking_id}`} className="font-medium text-ink-800 hover:text-brand-700">
                    {r.event_name}
                  </a>
                  <p className="text-[11px] text-ink-500">
                    {r.code} · {fmtDate(r.start_date)} · {r.space_name}
                  </p>
                </Td>
                <Td className="text-xs">
                  {r.customer_name}
                  <p className="text-[11px] text-ink-500">{r.customer_email}</p>
                </Td>
                <Td>
                  <Badge label={r.status} />
                  {r.booking_status === "canceled" ? <p className="mt-1 text-[11px] text-rose-600">Booking canceled</p> : null}
                </Td>
                <Td className="whitespace-nowrap text-[11px] text-ink-500">
                  {r.sent_at ? fmtDateTime(r.sent_at) : "—"}
                </Td>
                <Td className="whitespace-nowrap text-[11px] text-ink-500">
                  {r.signed_at ? (
                    <>
                      {r.signed_name}
                      <p>{fmtDateTime(r.signed_at)}</p>
                    </>
                  ) : (
                    "—"
                  )}
                </Td>
                <Td className="text-right font-medium">
                  <Money cents={r.total_amount} />
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
