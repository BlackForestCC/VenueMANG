import { all, get } from "./db";
import type { Booking, Customer, Payment, Space, Venue } from "./types";

export interface BookingRow extends Booking {
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  customer_type: string;
  space_name: string;
  venue_name: string;
  contract_status: string | null;
  net_paid: number;
  security_held: number;
  balance: number;
  payment_state: "paid" | "partial" | "unpaid";
}

export const BOOKING_SELECT = `
SELECT b.*,
  c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone, c.type AS customer_type,
  s.name AS space_name, v.name AS venue_name,
  ct.status AS contract_status,
  COALESCE((SELECT SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END)
    FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0) AS net_paid,
  COALESCE((SELECT SUM(CASE WHEN p.kind = 'security' THEN p.amount WHEN p.kind = 'security_refund' THEN -p.amount ELSE 0 END)
    FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0) AS security_held
FROM bookings b
JOIN customers c ON c.id = b.customer_id
JOIN spaces s ON s.id = b.space_id
JOIN venues v ON v.id = b.venue_id
LEFT JOIN contracts ct ON ct.id = b.contract_id
`;

function decorate(rows: BookingRow[]): BookingRow[] {
  for (const r of rows) {
    r.balance = Math.max(0, r.total_amount - r.net_paid);
    r.payment_state = r.net_paid >= r.total_amount && r.total_amount > 0 ? "paid" : r.net_paid > 0 ? "partial" : "unpaid";
  }
  return rows;
}

export function listBookings(opts: {
  status?: string;
  statuses?: string[];
  from?: string;
  to?: string;
  customerId?: number;
  venueId?: number;
  spaceId?: number;
  search?: string;
  contract?: string;
  limit?: number;
  order?: string;
} = {}): BookingRow[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.status) {
    where.push("b.status = ?");
    params.push(opts.status);
  }
  if (opts.statuses?.length) {
    where.push(`b.status IN (${opts.statuses.map(() => "?").join(",")})`);
    params.push(...opts.statuses);
  }
  if (opts.from) {
    where.push("b.end_date >= ?");
    params.push(opts.from);
  }
  if (opts.to) {
    where.push("b.start_date <= ?");
    params.push(opts.to);
  }
  if (opts.customerId) {
    where.push("b.customer_id = ?");
    params.push(opts.customerId);
  }
  if (opts.venueId) {
    where.push("b.venue_id = ?");
    params.push(opts.venueId);
  }
  if (opts.spaceId) {
    where.push("b.space_id = ?");
    params.push(opts.spaceId);
  }
  if (opts.search) {
    where.push("(b.event_name LIKE ? OR b.code LIKE ? OR c.name LIKE ? OR c.company LIKE ?)");
    const q = `%${opts.search}%`;
    params.push(q, q, q, q);
  }
  if (opts.contract === "unsigned") {
    where.push("b.status IN ('pending','approved','confirmed') AND (ct.status IS NULL OR ct.status <> 'signed')");
  }
  const sql = `${BOOKING_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ${
    opts.order ?? "ORDER BY b.start_date ASC, b.start_time ASC"
  } ${opts.limit ? "LIMIT " + Number(opts.limit) : ""}`;
  return decorate(all<BookingRow>(sql, ...params));
}

export function getBooking(id: number): BookingRow | undefined {
  const row = get<BookingRow>(`${BOOKING_SELECT} WHERE b.id = ?`, id);
  if (!row) return undefined;
  return decorate([row])[0];
}

export function getBookingByCode(code: string): BookingRow | undefined {
  const row = get<BookingRow>(`${BOOKING_SELECT} WHERE b.code = ?`, code);
  if (!row) return undefined;
  return decorate([row])[0];
}

export interface CustomerRow extends Customer {
  booking_count: number;
  total_spend: number;
  outstanding: number;
  last_event: string | null;
}

export function listCustomers(search?: string): CustomerRow[] {
  const rows = all<CustomerRow>(
    `SELECT c.*,
      (SELECT COUNT(*) FROM bookings b WHERE b.customer_id = c.id) AS booking_count,
      COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.customer_id = c.id AND p.status = 'completed' AND p.kind IN ('deposit','rental','other')), 0)
        - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.customer_id = c.id AND p.status = 'completed' AND p.kind = 'refund'), 0) AS total_spend,
      COALESCE((SELECT SUM(b.total_amount - COALESCE((SELECT SUM(CASE WHEN p.kind IN ('deposit','rental','other') THEN p.amount WHEN p.kind = 'refund' THEN -p.amount ELSE 0 END) FROM payments p WHERE p.booking_id = b.id AND p.status = 'completed'), 0))
        FROM bookings b WHERE b.customer_id = c.id AND b.status IN ('approved','confirmed','completed')), 0) AS outstanding,
      (SELECT MAX(b.start_date) FROM bookings b WHERE b.customer_id = c.id AND b.start_date <= date('now')) AS last_event
    FROM customers c
    ${search ? "WHERE c.name LIKE ? OR c.company LIKE ? OR c.email LIKE ?" : ""}
    ORDER BY c.name ASC`,
    ...(search ? [`%${search}%`, `%${search}%`, `%${search}%`] : []),
  );
  for (const r of rows) r.outstanding = Math.max(0, r.outstanding);
  return rows;
}

export function getCustomer(id: number): CustomerRow | undefined {
  return all<CustomerRow>(
    `SELECT c.*, 0 AS booking_count, 0 AS total_spend, 0 AS outstanding, NULL AS last_event FROM customers c WHERE c.id = ?`,
    id,
  )[0];
}

export function getCustomerByToken(token: string): Customer | undefined {
  return get<Customer>("SELECT * FROM customers WHERE portal_token = ?", token);
}

export function listVenues(): Venue[] {
  return all<Venue>("SELECT * FROM venues ORDER BY name");
}

export function listSpaces(venueId?: number): Space[] {
  return venueId
    ? all<Space>("SELECT * FROM spaces WHERE venue_id = ? AND active = 1 ORDER BY sort_order, name", venueId)
    : all<Space>("SELECT * FROM spaces WHERE active = 1 ORDER BY venue_id, sort_order, name");
}

export function listPayments(opts: { bookingId?: number; customerId?: number; limit?: number; from?: string; to?: string } = {}): (Payment & {
  event_name: string;
  booking_code: string;
  customer_name: string;
})[] {
  const where: string[] = ["p.status <> 'failed'"];
  const params: unknown[] = [];
  if (opts.bookingId) {
    where.push("p.booking_id = ?");
    params.push(opts.bookingId);
  }
  if (opts.customerId) {
    where.push("p.customer_id = ?");
    params.push(opts.customerId);
  }
  if (opts.from) {
    where.push("p.paid_at >= ?");
    params.push(opts.from);
  }
  if (opts.to) {
    where.push("p.paid_at <= ?");
    params.push(opts.to);
  }
  return all(
    `SELECT p.*, COALESCE(b.event_name, '') AS event_name, COALESCE(b.code, '') AS booking_code, COALESCE(c.name, '') AS customer_name
     FROM payments p
     LEFT JOIN bookings b ON b.id = p.booking_id
     LEFT JOIN customers c ON c.id = p.customer_id
     WHERE ${where.join(" AND ")}
     ORDER BY p.paid_at DESC, p.id DESC
     ${opts.limit ? "LIMIT " + Number(opts.limit) : ""}`,
    ...params,
  );
}

export interface DashboardData {
  inquiries: BookingRow[];
  inquiryCount: number;
  pendingCount: number;
  pendingValue: number;
  confirmedUpcoming: BookingRow[];
  confirmedCount: number;
  upcomingEvents: BookingRow[];
  paymentsDue: BookingRow[];
  paymentsDueTotal: number;
  outstandingTotal: number;
  unsignedContracts: BookingRow[];
  depositsToRefund: BookingRow[];
  depositsHeldTotal: number;
  monthRevenue: number;
  lastMonthRevenue: number;
  monthConfirmed: number;
  revenueSeries: { month: string; label: string; revenue: number; bookings: number }[];
  waitlist: { id: number; name: string; event_name: string; start_date: string }[];
  changeRequests: { id: number; booking_id: number; message: string; created_at: string; event_name: string }[];
}

export function dashboardData(today: string, monthStart: string, monthEnd: string): DashboardData {
  const inquiries = listBookings({ status: "inquiry", order: "ORDER BY b.created_at DESC", limit: 6 });
  const inquiryCount = get<{ c: number }>("SELECT COUNT(*) AS c FROM bookings WHERE status = 'inquiry'")?.c ?? 0;
  const pending = listBookings({ status: "pending", order: "ORDER BY b.start_date ASC" });
  const confirmedUpcoming = listBookings({
    statuses: ["approved", "confirmed"],
    from: today,
    order: "ORDER BY b.start_date ASC, b.start_time ASC",
  });
  const confirmedCount = get<{ c: number }>(
    "SELECT COUNT(*) AS c FROM bookings WHERE status = 'confirmed'",
  )?.c ?? 0;
  const paymentsDue = confirmedUpcoming.filter((b) => b.balance > 0);
  const paymentsDueTotal = paymentsDue.reduce((s, b) => s + b.balance, 0);
  const outstandingTotal =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(b.total_amount),0) AS t FROM bookings b WHERE b.status IN ('approved','confirmed','completed')`,
    )?.t ?? 0;
  const collected =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(CASE WHEN kind IN ('deposit','rental','other') THEN amount WHEN kind = 'refund' THEN -amount ELSE 0 END),0) AS t
       FROM payments WHERE status = 'completed' AND booking_id IN (SELECT id FROM bookings WHERE status IN ('approved','confirmed','completed'))`,
    )?.t ?? 0;
  const unsignedContracts = listBookings({ contract: "unsigned", order: "ORDER BY b.start_date ASC", limit: 8 });
  const depositsToRefund = listBookings({
    status: "completed",
    order: "ORDER BY b.start_date DESC",
  }).filter((b) => b.security_held > 0 && b.balance === 0);
  const depositsHeldTotal =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(CASE WHEN kind = 'security' THEN amount WHEN kind = 'security_refund' THEN -amount ELSE 0 END),0) AS t
       FROM payments WHERE status = 'completed'`,
    )?.t ?? 0;

  const monthRevenue =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(CASE WHEN kind IN ('deposit','rental','other') THEN amount WHEN kind = 'refund' THEN -amount ELSE 0 END),0) AS t
       FROM payments WHERE status = 'completed' AND paid_at >= ? AND paid_at <= ? AND kind <> 'security' AND kind <> 'security_refund'`,
      monthStart,
      monthEnd + "T23:59:59",
    )?.t ?? 0;

  const prevStart = new Date(monthStart + "T12:00:00");
  prevStart.setMonth(prevStart.getMonth() - 1);
  const prevStartISO = prevStart.toISOString().slice(0, 10);
  const prevEnd = new Date(monthStart + "T12:00:00");
  prevEnd.setDate(0);
  const lastMonthRevenue =
    get<{ t: number }>(
      `SELECT COALESCE(SUM(CASE WHEN kind IN ('deposit','rental','other') THEN amount WHEN kind = 'refund' THEN -amount ELSE 0 END),0) AS t
       FROM payments WHERE status = 'completed' AND paid_at >= ? AND paid_at <= ? AND kind NOT IN ('security','security_refund')`,
      prevStartISO,
      prevEnd.toISOString().slice(0, 10) + "T23:59:59",
    )?.t ?? 0;

  const revenueSeries: DashboardData["revenueSeries"] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(monthStart + "T12:00:00");
    d.setMonth(d.getMonth() - i);
    const start = new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
    const revenue =
      get<{ t: number }>(
        `SELECT COALESCE(SUM(CASE WHEN kind IN ('deposit','rental','other') THEN amount WHEN kind = 'refund' THEN -amount ELSE 0 END),0) AS t
         FROM payments WHERE status = 'completed' AND paid_at >= ? AND paid_at <= ? AND kind NOT IN ('security','security_refund')`,
        start,
        end + "T23:59:59",
      )?.t ?? 0;
    const bookings = get<{ c: number }>(
      "SELECT COUNT(*) AS c FROM bookings WHERE start_date >= ? AND start_date <= ? AND status IN ('confirmed','completed')",
      start,
      end,
    )?.c ?? 0;
    revenueSeries.push({
      month: start,
      label: new Date(start + "T12:00:00").toLocaleDateString("en-US", { month: "short" }),
      revenue,
      bookings,
    });
  }

  const waitlist = all<{ id: number; name: string; event_name: string; start_date: string }>(
    "SELECT id, name, event_name, start_date FROM waitlist WHERE status = 'waiting' ORDER BY start_date LIMIT 5",
  );
  const changeRequests = all<{ id: number; booking_id: number; message: string; created_at: string; event_name: string }>(
    `SELECT cr.id, cr.booking_id, cr.message, cr.created_at, b.event_name FROM change_requests cr
     JOIN bookings b ON b.id = cr.booking_id WHERE cr.status = 'pending' ORDER BY cr.created_at DESC LIMIT 5`,
  );

  return {
    inquiries,
    inquiryCount,
    pendingCount: pending.length,
    pendingValue: pending.reduce((s, b) => s + b.total_amount, 0),
    confirmedUpcoming,
    confirmedCount,
    upcomingEvents: confirmedUpcoming.filter((b) => b.start_date >= today).slice(0, 6),
    paymentsDue,
    paymentsDueTotal,
    outstandingTotal: Math.max(0, outstandingTotal - collected),
    unsignedContracts,
    depositsToRefund,
    depositsHeldTotal: Math.max(0, depositsHeldTotal),
    monthRevenue,
    lastMonthRevenue,
    monthConfirmed: confirmedCount,
    revenueSeries,
    waitlist,
    changeRequests,
  };
}
