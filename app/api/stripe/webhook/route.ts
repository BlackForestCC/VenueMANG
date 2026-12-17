import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { get, run } from "@/lib/db";
import { bookingMoney, recordPayment } from "@/lib/money";
import { getBooking } from "@/lib/queries";
import { getSettings } from "@/lib/settings";
import { sendTemplatedEmail, templateVars } from "@/lib/email";
import { logActivity } from "@/lib/activity";
import { nowISO } from "@/lib/utils";
import type { Booking, Customer, Payment, Space, Venue } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validSignature(raw: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const parts = header.split(",").reduce<Record<string, string>>((acc, part) => {
    const [key, value] = part.split("=");
    if (key && value) acc[key.trim()] = value.trim();
    return acc;
  }, {});
  const timestamp = Number(parts.t);
  const signature = parts.v1;
  if (!timestamp || !signature) return false;
  if (Math.abs(Date.now() / 1000 - timestamp) > 300) return false;

  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${raw}`).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function sendReceiptEmail(bookingId: number, paymentId: number): Promise<void> {
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", bookingId);
  const payment = get<Payment>("SELECT * FROM payments WHERE id = ?", paymentId);
  if (!booking || !payment) return;
  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id);
  const space = get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id);
  const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id);
  if (!customer?.email || !space || !venue) return;
  const settings = getSettings();
  const base = (settings.portal_base_url || "http://localhost:3000").replace(/\/+$/, "");
  const portal = `${base}/portal/${customer.portal_token}`;
  const summary = bookingMoney(booking.id);
  try {
    await sendTemplatedEmail({
      templateKey: "payment_receipt",
      to: customer.email,
      bookingId: booking.id,
      customerId: customer.id,
      vars: templateVars({ ...booking }, customer, space, venue, {
        amount_cents: String(payment.amount),
        balance_cents: String(summary.balance),
        receipt_no: payment.receipt_no,
        portal_url: portal,
        payment_url: portal,
        contract_url: portal,
      }),
    });
  } catch {
    // Receipt email failure must not fail the webhook; Stripe would retry the event.
  }
}

export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "STRIPE_WEBHOOK_SECRET is not set." }, { status: 500 });
  }

  const raw = await request.text();
  if (!validSignature(raw, request.headers.get("stripe-signature"), secret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  let event: {
    id?: string;
    type?: string;
    data?: { object?: Record<string, unknown> };
  };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  if (event.type !== "checkout.session.completed") {
    return NextResponse.json({ received: true });
  }

  const session = event.data?.object ?? {};
  const metadata = (session.metadata ?? {}) as Record<string, string>;
  const bookingId = Number(metadata.bookingId);
  const sessionId = String(session.id ?? "");
  const amount = Number(session.amount_total ?? 0);
  const paid = session.payment_status === "paid" || session.payment_status === "no_payment_required";

  if (!bookingId || !sessionId || !amount || !paid) {
    return NextResponse.json({ received: true, ignored: "incomplete session" });
  }

  const booking = getBooking(bookingId);
  if (!booking) {
    return NextResponse.json({ received: true, ignored: "unknown booking" });
  }

  const existing = get<Payment>("SELECT id FROM payments WHERE stripe_session_id = ?", sessionId);
  if (existing) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  const summary = bookingMoney(bookingId);
  const kind = summary.balance > 0 ? "rental" : "other";

  const paymentId = recordPayment({
    bookingId,
    customerId: booking.customer_id,
    amount: Math.round(amount),
    kind,
    method: "card",
    reference: sessionId,
    note: "Paid online with Stripe Checkout",
    paidAt: nowISO(),
    stripeSessionId: sessionId,
  });

  logActivity(null, "payment", "booking", String(bookingId), `Stripe card payment of $${(amount / 100).toFixed(2)} recorded`);
  await sendReceiptEmail(bookingId, paymentId);

  revalidatePath("/payments");
  revalidatePath("/dashboard");
  revalidatePath(`/bookings/${bookingId}`);
  run("UPDATE bookings SET updated_at = ? WHERE id = ?", nowISO(), bookingId);

  return NextResponse.json({ received: true, paymentId });
}
