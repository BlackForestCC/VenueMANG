import { all, get, run } from "./db";
import { fmtDate, fmtTime, nowISO } from "./utils";
import { getSettings } from "./settings";
import { DEFAULT_CONTRACT_BODY } from "./contract-body";
import type { Booking, Contract, Customer, Space, Venue } from "./types";

export { DEFAULT_CONTRACT_BODY };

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
    base_rental: money(booking.base_amount),
    membership_fee: money(booking.membership_fee),
    cleaning_fee: money(booking.cleaning_fee),
    pavilion: booking.pavilion_amount > 0
      ? `${money(booking.pavilion_amount)} (${Math.max(booking.pavilion_hours, settings.pavilion_min_hours)} hour${Math.max(booking.pavilion_hours, settings.pavilion_min_hours) === 1 ? "" : "s"} × ${money(booking.pavilion_rate)} per hour)`
      : money(0),
    audio_visual: money(booking.av_fee),
    addons: money(booking.addon_total),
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
