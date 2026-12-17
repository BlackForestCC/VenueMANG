import { all, get } from "./db";
import { sendTemplatedEmail, templateVars } from "./email";
import { bookingMoney } from "./money";
import { getSettings } from "./settings";
import { addDays, todayISO } from "./utils";
import type { Booking, Customer, Settings, Space, Venue } from "./types";

export const REMINDER_30_KEY = "reminder_30_day";
export const REMINDER_7_KEY = "reminder_7_day";

function daysUntil(date: string, today: string): number {
  return Math.round(
    (new Date(date + "T12:00:00").getTime() - new Date(today + "T12:00:00").getTime()) / 86400000,
  );
}

function whenText(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

/** Proof of Event insurance counts when the document is on the booking or on the customer record. */
function insuranceOnFile(customerId: number, bookingId: number): boolean {
  return Boolean(
    get(
      `SELECT id FROM documents
       WHERE kind IN ('insurance', 'certificate')
         AND (booking_id = ? OR (booking_id IS NULL AND customer_id = ?))
       LIMIT 1`,
      bookingId,
      customerId,
    ),
  );
}

function reminderExists(bookingId: number, key: string): boolean {
  return Boolean(
    get("SELECT id FROM messages WHERE booking_id = ? AND template_key = ? LIMIT 1", bookingId, key),
  );
}

function publicBase(settings: Settings): string {
  return (
    process.env.PUBLIC_BASE_URL ||
    settings.portal_base_url ||
    process.env.RENDER_EXTERNAL_URL ||
    "http://localhost:3000"
  ).replace(/\/$/, "");
}

async function sendReminder(
  key: string,
  booking: Booking,
  customer: Customer,
  space: Space,
  venue: Venue,
  days: number,
): Promise<void> {
  const settings = getSettings();
  const money = (cents: number) =>
    (cents / 100).toLocaleString("en-US", { style: "currency", currency: settings.currency });
  const portal = `${publicBase(settings)}/portal/${customer.portal_token}`;
  const summary = bookingMoney(booking.id);
  const balance = summary.balance;
  const insured = insuranceOnFile(customer.id, booking.id);
  const insuranceMessage = insured
    ? "We have your proof of Event insurance on file. Thank you."
    : key === REMINDER_7_KEY
      ? `We do not have your proof of Event insurance yet. Please upload your certificate of insurance before the event: ${portal}#documents`
      : `Proof of Event insurance is required for your event. Please submit your certificate of insurance before the event: ${portal}#documents`;
  const balanceMessage =
    balance > 0
      ? key === REMINDER_7_KEY
        ? `Your balance of ${money(balance)} is still not paid. Please pay it now: ${portal}`
        : `Balance due: ${money(balance)}. Please pay your balance before the event: ${portal}`
      : "Your account is paid in full. Thank you.";

  const vars = templateVars(booking, customer, space, venue, {
    balance_cents: String(balance),
    paid_cents: String(summary.paid - summary.refunded),
    portal_url: portal,
    payment_url: portal,
    contract_url: portal,
    days_until: String(days),
    when_text: whenText(days),
    balance_message: balanceMessage,
    insurance_message: insuranceMessage,
  });

  await sendTemplatedEmail({
    templateKey: key,
    to: customer.email,
    bookingId: booking.id,
    customerId: customer.id,
    vars,
  });
}

/**
 * Prepare the automatic reminders for approved and confirmed bookings:
 * - 30-day reminder: balance due and proof of Event insurance request.
 * - 7-day reminder: unpaid balance, insurance request when still missing, and the welcome letter.
 * Each booking gets each reminder one time. A message in the outbox counts as prepared.
 */
export async function sendDueReminders(todayOverride?: string): Promise<{ sent30: number; sent7: number }> {
  const result = { sent30: 0, sent7: 0 };
  getSettings();
  const today = todayOverride ?? todayISO();
  const rows = all<Booking>(
    `SELECT * FROM bookings
     WHERE status IN ('approved', 'confirmed')
       AND start_date >= ?
       AND start_date <= ?
     ORDER BY start_date ASC, id ASC`,
    today,
    addDays(today, 30),
  );

  for (const booking of rows) {
    const days = daysUntil(booking.start_date, today);
    const key = days <= 7 ? REMINDER_7_KEY : REMINDER_30_KEY;
    if (reminderExists(booking.id, key)) continue;

    const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id);
    if (!customer?.email) continue;
    const space = get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id);
    const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id);
    if (!space || !venue) continue;

    try {
      await sendReminder(key, booking, customer, space, venue, days);
      if (key === REMINDER_7_KEY) result.sent7 += 1;
      else result.sent30 += 1;
      console.log(`[reminders] ${key} prepared for ${booking.code} (${customer.email})`);
    } catch (err) {
      console.error(`[reminders] ${key} failed for ${booking.code}:`, err);
    }
  }

  return result;
}

/** Check for due reminders at start and then every hour. Each reminder goes out one time. */
export function startReminderJob(): void {
  if (process.env.REMINDERS_DISABLED === "1") return;
  const store = globalThis as unknown as { __vfReminderTimer?: NodeJS.Timeout };
  if (store.__vfReminderTimer) return;
  const tick = (): void => {
    sendDueReminders().catch((err) => console.error("[reminders] check failed:", err));
  };
  const first = setTimeout(tick, 20_000);
  first.unref();
  const timer = setInterval(tick, 60 * 60 * 1000);
  timer.unref();
  store.__vfReminderTimer = timer;
}
