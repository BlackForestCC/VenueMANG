import { all, get, run } from "./db";
import type { Booking, Payment, Settings } from "./types";

export interface MoneySummary {
  charged: number;
  paid: number;
  refunded: number;
  balance: number;
  securityHeld: number;
  securityCollected: number;
  securityRefunded: number;
  isPaid: boolean;
  paymentCount: number;
}

export function bookingMoney(bookingId: number): MoneySummary {
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", bookingId);
  const payments = all<Payment>(
    "SELECT * FROM payments WHERE booking_id = ? AND status = 'completed'",
    bookingId,
  );
  let paid = 0;
  let refunded = 0;
  let securityCollected = 0;
  let securityRefunded = 0;
  for (const p of payments) {
    if (p.kind === "refund") refunded += p.amount;
    else if (p.kind === "security_refund") securityRefunded += p.amount;
    else if (p.kind === "security") securityCollected += p.amount;
    else paid += p.amount;
  }
  const charged = booking?.total_amount ?? 0;
  const net = paid - refunded;
  return {
    charged,
    paid,
    refunded,
    balance: Math.max(0, charged - net),
    securityHeld: Math.max(0, securityCollected - securityRefunded),
    securityCollected,
    securityRefunded,
    isPaid: charged > 0 && net >= charged,
    paymentCount: payments.length,
  };
}

export function receiptNumber(): string {
  const row = get<{ c: number }>("SELECT COUNT(*) AS c FROM payments");
  const seq = (row?.c ?? 0) + 1001;
  return `RCPT-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;
}

export function recordPayment(input: {
  bookingId: number | null;
  customerId: number | null;
  amount: number;
  kind: string;
  method: string;
  status?: string;
  reference?: string;
  note?: string;
  paidAt?: string;
  stripeSessionId?: string;
}): number {
  const booking = input.bookingId
    ? get<Booking>("SELECT * FROM bookings WHERE id = ?", input.bookingId)
    : undefined;
  const customerId = input.customerId ?? booking?.customer_id ?? null;
  const info = run(
    `INSERT INTO payments (booking_id, customer_id, amount, kind, method, status, reference, note, paid_at, receipt_no, stripe_session_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.bookingId,
    customerId,
    Math.max(0, Math.round(input.amount)),
    input.kind,
    input.method,
    input.status ?? "completed",
    input.reference ?? "",
    input.note ?? "",
    input.paidAt ?? new Date().toISOString(),
    receiptNumber(),
    input.stripeSessionId ?? "",
    new Date().toISOString(),
  );
  return Number(info.lastInsertRowid);
}

export function paymentLabel(kind: string): string {
  switch (kind) {
    case "deposit":
      return "Booking deposit";
    case "rental":
      return "Rental payment";
    case "other":
      return "Other payment";
    case "security":
      return "Security deposit";
    case "refund":
      return "Refund";
    case "security_refund":
      return "Security deposit refund";
    default:
      return kind;
  }
}

export function utilization(start: string, end: string, spaces: number): number {
  const rows = all<{ start_date: string; end_date: string }>(
    `SELECT start_date, end_date FROM bookings WHERE status IN ('confirmed','approved','completed') AND start_date <= ? AND end_date >= ?`,
    end,
    start,
  );
  const days = new Set<string>();
  for (const r of rows) {
    let cur = r.start_date < start ? start : r.start_date;
    while (cur <= r.end_date && cur <= end) {
      days.add(cur);
      const d = new Date(cur + "T12:00:00");
      d.setDate(d.getDate() + 1);
      cur = d.toISOString().slice(0, 10);
    }
  }
  const span =
    Math.round((new Date(end + "T12:00:00").getTime() - new Date(start + "T12:00:00").getTime()) / 86400000) + 1;
  return Math.min(100, Math.round((days.size / Math.max(1, span * spaces)) * 100));
}

export function depositPercentFor(settings: Settings): number {
  return settings.deposit_percent;
}
