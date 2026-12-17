"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { get, run } from "@/lib/db";
import { bookingMoney, paymentLabel, recordPayment } from "@/lib/money";
import { getBooking } from "@/lib/queries";
import { getSettings } from "@/lib/settings";
import { sendTemplatedEmail, templateVars } from "@/lib/email";
import { fmtMoney, nowISO, parseMoneyToCents } from "@/lib/utils";
import type { Booking, Customer, Payment, Space, Venue } from "@/lib/types";

export interface ActionState {
  error?: string;
  success?: string;
}

const CHARGE_KINDS = ["deposit", "rental", "other", "security"];
const METHODS = ["card", "cash", "check", "transfer", "other"];

async function baseUrl(): Promise<string> {
  const settings = getSettings();
  if (settings.portal_base_url) return settings.portal_base_url.replace(/\/+$/, "");
  const store = await headers();
  const host = store.get("host") ?? "localhost:3000";
  const proto = store.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

async function sendReceipt(paymentId: number): Promise<void> {
  const payment = get<Payment>("SELECT * FROM payments WHERE id = ?", paymentId);
  if (!payment || !payment.booking_id) return;
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", payment.booking_id);
  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", payment.customer_id ?? booking?.customer_id ?? 0);
  if (!booking || !customer || !customer.email) return;
  const space = get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id);
  const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id);
  if (!space || !venue) return;

  const summary = bookingMoney(booking.id);
  const base = await baseUrl();
  const portal = `${base}/portal/${customer.portal_token}`;
  const templateKey = payment.kind === "security_refund" ? "deposit_refund" : "payment_receipt";
  try {
    await sendTemplatedEmail({
      templateKey,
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
    // The payment is saved even if the email provider fails. The outbox keeps the error.
  }
}

function revalidateMoney(bookingId?: number | null): void {
  revalidatePath("/payments");
  revalidatePath("/dashboard");
  revalidatePath("/reports");
  revalidatePath("/bookings");
  if (bookingId) revalidatePath(`/bookings/${bookingId}`);
}

function parsePaidAt(raw: FormDataEntryValue | null): string {
  const value = String(raw ?? "").trim();
  if (!value) return nowISO();
  const parsed = new Date(value.length <= 10 ? value + "T12:00:00" : value);
  return Number.isNaN(parsed.getTime()) ? nowISO() : parsed.toISOString();
}

export async function recordManualPayment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (user.role === "viewer") return { error: "Your role cannot record payments." };

  const bookingId = Number(formData.get("booking_id")) || null;
  const customerId = Number(formData.get("customer_id")) || null;
  const kind = String(formData.get("kind") ?? "rental");
  const method = String(formData.get("method") ?? "cash");
  const reference = String(formData.get("reference") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();
  const amount = parseMoneyToCents(formData.get("amount"));

  if (!CHARGE_KINDS.includes(kind)) return { error: "Choose a valid payment type." };
  if (!METHODS.includes(method)) return { error: "Choose a valid payment method." };
  if (!amount || amount <= 0) return { error: "Enter an amount greater than zero." };
  if (!bookingId && !customerId) return { error: "Choose a booking or a customer." };

  const booking = bookingId ? getBooking(bookingId) : undefined;
  if (bookingId && !booking) return { error: "That booking does not exist." };

  if (booking) {
    const summary = bookingMoney(booking.id);
    if (kind === "security") {
      const open = Math.max(0, booking.deposit_amount - summary.securityHeld);
      if (open <= 0) return { error: "The security deposit is already fully collected." };
      if (amount > open) {
        return { error: `The open security deposit is ${fmtMoney(open)}. Enter that amount or less.` };
      }
    } else {
      if (summary.balance <= 0) return { error: "This booking is already paid in full." };
      if (amount > summary.balance) {
        return { error: `The open balance is ${fmtMoney(summary.balance)}. Enter that amount or less.` };
      }
    }
  }

  const paymentId = recordPayment({
    bookingId,
    customerId: customerId ?? booking?.customer_id ?? null,
    amount,
    kind,
    method,
    reference,
    note,
    paidAt: parsePaidAt(formData.get("paid_at")),
  });

  logActivity(
    user,
    "payment",
    "booking",
    bookingId ?? "",
    `${paymentLabel(kind)} of ${fmtMoney(amount)} recorded by ${method} (receipt ${get<Payment>("SELECT receipt_no FROM payments WHERE id = ?", paymentId)?.receipt_no ?? paymentId})`,
  );

  await sendReceipt(paymentId);
  revalidateMoney(bookingId);
  return { success: `${fmtMoney(amount)} ${paymentLabel(kind).toLowerCase()} recorded.` };
}

export async function refundPayment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (user.role === "viewer") return { error: "Your role cannot process refunds." };

  const bookingId = Number(formData.get("booking_id")) || null;
  if (!bookingId) return { error: "A refund needs a booking." };
  const booking = getBooking(bookingId);
  if (!booking) return { error: "That booking does not exist." };

  const kind = String(formData.get("kind") ?? "refund");
  if (kind !== "refund" && kind !== "security_refund") return { error: "Choose a refund type." };
  const method = String(formData.get("method") ?? "card");
  if (!METHODS.includes(method)) return { error: "Choose a valid refund method." };
  const amount = parseMoneyToCents(formData.get("amount"));
  if (!amount || amount <= 0) return { error: "Enter a refund amount greater than zero." };

  const summary = bookingMoney(bookingId);
  const available = kind === "security_refund" ? summary.securityHeld : Math.max(0, summary.paid - summary.refunded);
  if (available <= 0) {
    return {
      error:
        kind === "security_refund"
          ? "No security deposit is held on this booking."
          : "This booking has no collected money to refund.",
    };
  }
  if (amount > available) {
    return { error: `The most you can refund is ${fmtMoney(available)}.` };
  }

  const paymentId = recordPayment({
    bookingId,
    customerId: booking.customer_id,
    amount,
    kind,
    method,
    note: String(formData.get("note") ?? "").trim(),
    paidAt: nowISO(),
  });

  logActivity(
    user,
    "refund",
    "booking",
    String(bookingId),
    `${paymentLabel(kind)} of ${fmtMoney(amount)} for ${booking.code}`,
  );

  await sendReceipt(paymentId);
  revalidateMoney(bookingId);
  return {
    success:
      kind === "security_refund"
        ? `${fmtMoney(amount)} security deposit refund recorded.`
        : `${fmtMoney(amount)} refund recorded.`,
  };
}

export async function deletePaymentAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role !== "admin") return;
  const id = Number(formData.get("id"));
  if (!id) return;
  const payment = get<Payment>("SELECT * FROM payments WHERE id = ?", id);
  if (!payment) return;
  run("DELETE FROM payments WHERE id = ?", id);
  logActivity(user, "delete", "payment", String(id), `Deleted ${paymentLabel(payment.kind)} of ${fmtMoney(payment.amount)}`);
  revalidateMoney(payment.booking_id);
}

export async function markPaymentFailedAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role !== "admin") return;
  const id = Number(formData.get("id"));
  if (!id) return;
  run("UPDATE payments SET status = 'failed' WHERE id = ?", id);
  logActivity(user, "update", "payment", String(id), "Payment marked as failed");
  revalidateMoney(null);
}
