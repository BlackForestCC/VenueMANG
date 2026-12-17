import { getSessionUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { toCSV, todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TABLES = [
  "venues",
  "spaces",
  "customers",
  "contract_templates",
  "bookings",
  "contracts",
  "payments",
  "addons",
  "booking_addons",
  "blocks",
  "documents",
  "email_templates",
  "messages",
  "activity_logs",
  "waitlist",
  "change_requests",
  "settings",
] as const;

type Row = Record<string, unknown>;

function dollars(cents: unknown): string {
  const n = Number(cents);
  if (!Number.isFinite(n)) return "0.00";
  return (n / 100).toFixed(2);
}

function text(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}

function csvResponse(filename: string, csv: string): Response {
  return new Response("\uFEFF" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

function exportBookings(): Response {
  const rows = all<Row>(
    `SELECT b.code, b.event_name, b.event_type, b.start_date, b.end_date, b.start_time, b.end_time, b.status,
            c.name AS customer, c.company, c.email, c.phone, c.address, c.city, c.state, c.zip, v.name AS venue, s.name AS space,
            b.attendance, b.rate_type, b.hours, b.base_amount, b.membership_fee, b.pavilion_hours, b.pavilion_rate, b.pavilion_amount, b.av_fee,
            b.discount_type, b.discount_value, b.discount_amount, b.cleaning_fee, b.addon_total,
            (SELECT group_concat(name || ' x' || qty, '; ') FROM booking_addons ba WHERE ba.booking_id = b.id) AS addon_detail,
            b.tax_rate, b.tax_amount, b.total_amount, b.deposit_amount, b.source, b.created_at, b.cancellation_reason,
            COALESCE((SELECT SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END)
              FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0) AS net_paid,
            COALESCE((SELECT SUM(CASE WHEN p.kind = 'security' THEN p.amount WHEN p.kind = 'security_refund' THEN -p.amount ELSE 0 END)
              FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0) AS security_held,
            ct.status AS contract_status
     FROM bookings b
     JOIN customers c ON c.id = b.customer_id
     JOIN spaces s ON s.id = b.space_id
     JOIN venues v ON v.id = b.venue_id
     LEFT JOIN contracts ct ON ct.id = b.contract_id
     ORDER BY b.start_date, b.id`,
  );
  return csvResponse(
    `venueflow-bookings-${todayISO()}.csv`,
    toCSV(
      [
        "Code", "Event", "Event type", "Start date", "End date", "Start time", "End time", "Status",
        "Customer", "Company", "Email", "Phone", "Street address", "City", "State", "Zip", "Venue", "Space", "Attendance", "Rate type", "Hours",
        "Base Rental", "24 hour membership fee", "Cleaning Fee", "Pavilion hours", "Pavilion rate per hour", "Pavilion rental", "Audio Visual",
        "Add-ons", "Add-on detail", "Discount type", "Discount value", "Discount amount", "Tax rate", "Tax", "Total", "Deposit (refundable)",
        "Paid", "Balance", "Deposit held", "Contract", "Source", "Created", "Cancellation reason",
      ],
      rows.map((r) => [
        r.code, r.event_name, r.event_type, r.start_date, r.end_date, r.start_time, r.end_time, r.status,
        r.customer, r.company, r.email, r.phone, r.address, r.city, r.state, r.zip, r.venue, r.space, r.attendance, r.rate_type, r.hours,
        dollars(r.base_amount), dollars(r.membership_fee), dollars(r.cleaning_fee), r.pavilion_hours, dollars(r.pavilion_rate), dollars(r.pavilion_amount), dollars(r.av_fee),
        dollars(r.addon_total), r.addon_detail ?? "", r.discount_type, r.discount_value, dollars(r.discount_amount), r.tax_rate, dollars(r.tax_amount),
        dollars(r.total_amount), dollars(r.deposit_amount), dollars(r.net_paid),
        dollars(Math.max(0, Number(r.total_amount ?? 0) - Number(r.net_paid ?? 0))),
        dollars(r.security_held), r.contract_status ?? "none", r.source, r.created_at, r.cancellation_reason,
      ]),
    ),
  );
}

function exportCustomers(): Response {
  const rows = all<Row>(
    `SELECT c.name, c.company, c.type, c.email, c.phone, c.address, c.city, c.state, c.zip,
            c.billing_name, c.billing_email, c.tax_exempt, c.notes, c.created_at,
            (SELECT COUNT(*) FROM bookings b WHERE b.customer_id = c.id) AS booking_count,
            COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.customer_id = c.id AND p.status = 'completed' AND p.kind IN ('deposit','rental','other')), 0)
              - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.customer_id = c.id AND p.status = 'completed' AND p.kind = 'refund'), 0) AS lifetime_paid,
            COALESCE((SELECT SUM(b.total_amount - COALESCE((SELECT SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END)
              FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0))
              FROM bookings b WHERE b.customer_id = c.id AND b.status IN ('approved','confirmed','completed')), 0) AS outstanding
     FROM customers c ORDER BY c.name`,
  );
  return csvResponse(
    `venueflow-customers-${todayISO()}.csv`,
    toCSV(
      [
        "Name", "Company", "Type", "Email", "Phone", "Address", "City", "State", "Zip",
        "Billing name", "Billing email", "Tax exempt", "Bookings", "Lifetime paid", "Outstanding", "Notes", "Created",
      ],
      rows.map((r) => [
        r.name, r.company, r.type, r.email, r.phone, r.address, r.city, r.state, r.zip,
        r.billing_name, r.billing_email, Number(r.tax_exempt) ? "yes" : "no", r.booking_count,
        dollars(r.lifetime_paid), dollars(Math.max(0, Number(r.outstanding ?? 0))), r.notes, r.created_at,
      ]),
    ),
  );
}

function exportPayments(): Response {
  const rows = all<Row>(
    `SELECT p.receipt_no, p.paid_at, p.kind, p.method, p.status, p.amount, p.reference, p.note,
            COALESCE(b.code, '') AS booking_code, COALESCE(b.event_name, '') AS event_name,
            COALESCE(c.name, '') AS customer, COALESCE(c.company, '') AS company
     FROM payments p
     LEFT JOIN bookings b ON b.id = p.booking_id
     LEFT JOIN customers c ON c.id = p.customer_id
     ORDER BY p.paid_at, p.id`,
  );
  return csvResponse(
    `venueflow-payments-${todayISO()}.csv`,
    toCSV(
      ["Receipt", "Date", "Customer", "Company", "Booking code", "Event", "Kind", "Method", "Status", "Amount", "Reference", "Note"],
      rows.map((r) => [
        r.receipt_no, r.paid_at, r.customer, r.company, r.booking_code, r.event_name, r.kind, r.method,
        r.status, dollars(r.amount), r.reference, r.note,
      ]),
    ),
  );
}

function exportContracts(): Response {
  const rows = all<Row>(
    `SELECT ct.id, ct.status, ct.sent_at, ct.signed_name, ct.signed_at, ct.created_at, ct.body,
            b.code AS booking_code, b.event_name, c.name AS customer, c.email
     FROM contracts ct
     JOIN bookings b ON b.id = ct.booking_id
     JOIN customers c ON c.id = b.customer_id
     ORDER BY ct.created_at DESC`,
  );
  return csvResponse(
    `venueflow-contracts-${todayISO()}.csv`,
    toCSV(
      ["Contract ID", "Booking code", "Event", "Customer", "Email", "Status", "Sent", "Signed name", "Signed at", "Created", "Body"],
      rows.map((r) => [
        r.id, r.booking_code, r.event_name, r.customer, r.email, r.status, r.sent_at, r.signed_name,
        r.signed_at, r.created_at, r.body,
      ]),
    ),
  );
}

function exportActivity(): Response {
  const rows = all<Row>(
    "SELECT created_at, user_name, action, entity, entity_id, detail FROM activity_logs ORDER BY created_at DESC",
  );
  return csvResponse(
    `venueflow-activity-${todayISO()}.csv`,
    toCSV(
      ["Date", "User", "Action", "Entity", "Entity ID", "Detail"],
      rows.map((r) => [r.created_at, r.user_name, r.action, r.entity, r.entity_id, r.detail]),
    ),
  );
}

function exportFull(): Response {
  const payload: Record<string, unknown> = {
    exported_at: new Date().toISOString(),
    app: "VenueFlow",
    schema_version: 1,
    tables: {} as Record<string, Row[]>,
  };
  const tables = payload.tables as Record<string, Row[]>;
  for (const table of TABLES) {
    tables[table] = all<Row>(`SELECT * FROM ${table}`);
  }
  tables.users = all<Row>("SELECT id, name, email, role, phone, active, created_at FROM users");
  payload.counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="venueflow-backup-${todayISO()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(_request: Request, context: { params: Promise<{ type: string }> }) {
  const user = await getSessionUser();
  if (!user) {
    return new Response("Unauthorized. Sign in to export data.", { status: 401 });
  }
  const { type } = await context.params;
  const clean = String(type).toLowerCase().replace(/\.(csv|json)$/, "");

  switch (clean) {
    case "bookings":
      return exportBookings();
    case "customers":
      return exportCustomers();
    case "payments":
      return exportPayments();
    case "contracts":
      return exportContracts();
    case "activity":
    case "activity_logs":
      return exportActivity();
    case "full":
    case "backup":
      return exportFull();
    default:
      return new Response(
        `Unknown export "${type}". Use bookings, customers, payments, contracts, activity or full.`,
        { status: 404 },
      );
  }
}
