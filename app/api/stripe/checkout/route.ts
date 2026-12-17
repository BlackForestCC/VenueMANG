import { NextResponse, type NextRequest } from "next/server";
import { get } from "@/lib/db";
import { bookingMoney } from "@/lib/money";
import { getBooking } from "@/lib/queries";
import { getSettings } from "@/lib/settings";
import type { Customer } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function origin(request: NextRequest): string {
  const proto = request.headers.get("x-forwarded-proto") ?? "http";
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  return `${proto}://${host}`;
}

function backTo(request: NextRequest, params: Record<string, string>): string {
  const referer = request.headers.get("referer");
  const fallback = `${origin(request)}/payments`;
  try {
    const url = new URL(referer ?? fallback);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return url.toString();
  } catch {
    return fallback;
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const bookingId = Number(searchParams.get("bookingId") ?? searchParams.get("booking"));
  const requestedAmount = Number(searchParams.get("amount") ?? "0");

  const booking = bookingId ? getBooking(bookingId) : undefined;
  if (!booking) {
    return NextResponse.redirect(backTo(request, { stripe: "nobooking" }), 303);
  }

  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    return NextResponse.redirect(backTo(request, { stripe: "unavailable" }), 303);
  }

  const summary = bookingMoney(booking.id);
  const amount = Math.min(
    summary.balance,
    requestedAmount > 0 ? Math.round(requestedAmount) : summary.balance,
  );
  if (!amount || amount <= 0) {
    return NextResponse.redirect(backTo(request, { stripe: "paid" }), 303);
  }

  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id);
  const settings = getSettings();
  const base = origin(request);
  const portal = customer ? `${base}/portal/${customer.portal_token}` : `${base}/payments`;

  const body = new URLSearchParams();
  body.set("mode", "payment");
  body.set("success_url", `${portal}?paid=1`);
  body.set("cancel_url", backTo(request, { stripe: "canceled" }));
  body.set("client_reference_id", booking.code);
  body.set("metadata[bookingId]", String(booking.id));
  body.set("metadata[kind]", "rental");
  body.set("line_items[0][quantity]", "1");
  body.set("line_items[0][price_data][currency]", (settings.currency || "USD").toLowerCase());
  body.set("line_items[0][price_data][unit_amount]", String(amount));
  body.set(
    "line_items[0][price_data][product_data][name]",
    `${booking.event_name} — ${booking.space_name}`.slice(0, 120),
  );
  body.set(
    "line_items[0][price_data][product_data][description]",
    `Booking ${booking.code} · ${booking.start_date} · ${settings.org_name}`,
  );
  if (customer?.email) body.set("customer_email", customer.email);

  try {
    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": `booking-${booking.id}-${amount}-${booking.updated_at}`,
      },
      body: body.toString(),
    });
    const json = (await res.json()) as { url?: string; error?: { message?: string } };
    if (!res.ok || !json.url) {
      const message = json.error?.message ?? "Stripe did not return a payment page.";
      return NextResponse.redirect(backTo(request, { stripe: "error", message: message.slice(0, 120) }), 303);
    }
    return NextResponse.redirect(json.url, 303);
  } catch {
    return NextResponse.redirect(backTo(request, { stripe: "error", message: "Stripe is not reachable." }), 303);
  }
}
