import { all, get, run } from "./db";
import { fmtDate, fmtTime, nowISO } from "./utils";
import { getSettings } from "./settings";
import type { Booking, Contract, Customer, Space, Venue } from "./types";

export const DEFAULT_CONTRACT_BODY = `FACILITY RENTAL AGREEMENT

This agreement is between {{org_name}} ("Venue") and {{customer_name}}{{customer_company}} ("Renter").

1. EVENT
Event: {{event_name}} ({{event_type}})
Space: {{space_name}}
Date: {{event_date}}
Time: {{start_time}} to {{end_time}}
Expected attendance: {{attendance}}

2. FEES
Rental subtotal: {{subtotal}}
Cleaning fee: {{cleaning_fee}}
Discount: {{discount}}
Tax: {{tax}}
Total: {{total}}
Refundable security deposit: {{deposit}}

3. PAYMENT
The security deposit and any balance are due before the event date. The Venue refunds the security deposit after the event, less the cost of repairs or extra cleaning.

4. CANCELLATION
{{cancellation_policy}}

5. RENTER RULES
{{booking_terms}}

6. LIABILITY AND INSURANCE
The Renter is responsible for the conduct of guests and for any damage to the premises. The Renter must give the Venue a certificate of insurance when the Venue asks for it.

7. SIGNATURE
By signing, the Renter agrees to this agreement.

Renter: {{customer_name}}
Signed: {{signed_name}}
Date: {{signed_date}}
On file with {{org_name}} — {{org_email}}`;

export function contractVars(
  booking: Booking,
  customer: Customer,
  space: Space,
  venue: Venue,
): Record<string, string> {
  const settings = getSettings();
  const money = (c: number) =>
    (c / 100).toLocaleString("en-US", { style: "currency", currency: settings.currency });
  return {
    org_name: settings.org_name,
    org_email: settings.org_email,
    org_phone: settings.org_phone,
    org_address: settings.org_address,
    customer_name: customer.name,
    customer_company: customer.company ? ` (${customer.company})` : "",
    customer_email: customer.email,
    event_name: booking.event_name,
    event_type: booking.event_type || "—",
    booking_code: booking.code,
    space_name: space?.name ?? "",
    venue_name: venue?.name ?? "",
    event_date: fmtDate(booking.start_date),
    start_time: fmtTime(booking.start_time),
    end_time: fmtTime(booking.end_time),
    attendance: String(booking.attendance ?? 0),
    subtotal: money(booking.base_amount + booking.addon_total),
    cleaning_fee: money(booking.cleaning_fee),
    discount: money(booking.discount_amount),
    tax: money(booking.tax_amount),
    total: money(booking.total_amount),
    deposit: money(booking.deposit_amount),
    balance: money(Math.max(0, booking.total_amount)),
    cancellation_policy: settings.cancellation_policy,
    booking_terms: settings.booking_terms,
    signed_name: "",
    signed_date: "",
  };
}

export function renderContract(body: string, vars: Record<string, string>): string {
  return body.replace(/{{\s*([a-z0-9_]+)\s*}}/gi, (_, key: string) => vars[key.toLowerCase()] ?? "");
}

export function getContract(id: number | null): Contract | undefined {
  if (!id) return undefined;
  return get<Contract>("SELECT * FROM contracts WHERE id = ?", id);
}

export function contractsForBooking(bookingId: number): Contract[] {
  return all<Contract>("SELECT * FROM contracts WHERE booking_id = ? ORDER BY id DESC", bookingId);
}

export function createContract(bookingId: number, templateId: number | null): number {
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", bookingId);
  if (!booking) throw new Error("Booking not found");
  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id)!;
  const space = get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id)!;
  const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id)!;
  const settings = getSettings();
  const tplId = templateId ?? booking.template_id ?? settings.default_template_id;
  const tpl = tplId ? get<{ id: number; body: string }>("SELECT id, body FROM contract_templates WHERE id = ?", tplId) : undefined;
  const body = renderContract(tpl?.body ?? DEFAULT_CONTRACT_BODY, contractVars(booking, customer, space, venue));
  const info = run(
    "INSERT INTO contracts (booking_id, template_id, body, status, sent_at, signed_name, signed_at, signed_ip, created_at) VALUES (?, ?, ?, 'draft', NULL, '', NULL, '', ?)",
    bookingId,
    tpl?.id ?? null,
    body,
    nowISO(),
  );
  const contractId = Number(info.lastInsertRowid);
  run("UPDATE bookings SET contract_id = ?, template_id = ?, updated_at = ? WHERE id = ?", contractId, tpl?.id ?? null, nowISO(), bookingId);
  return contractId;
}
