"use server";

import fs from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { get, run, UPLOAD_DIR } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { deliverEmail, sendTemplatedEmail, templateVars } from "@/lib/email";
import { getSettings } from "@/lib/settings";
import { getCustomerByToken } from "@/lib/queries";
import { fmtDate, fmtDateTime, fmtTime, nowISO, token } from "@/lib/utils";
import type { Booking, Contract, Space, Venue } from "@/lib/types";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
}

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

export async function signContract(formData: FormData): Promise<void> {
  const portalToken = str(formData, "token");
  const contractId = Number(formData.get("contract_id"));
  const typedName = str(formData, "signed_name");
  const agreed = formData.get("agree") === "on";

  const customer = getCustomerByToken(portalToken);
  if (!customer) redirect("/portal/invalid");

  if (!typedName || !agreed) {
    redirect(`/portal/${portalToken}?error=signature#contracts`);
  }

  const contract = get<Contract & { customer_id: number; status: string }>(
    `SELECT ct.*, b.customer_id FROM contracts ct JOIN bookings b ON b.id = ct.booking_id
     WHERE ct.id = ? AND b.customer_id = ?`,
    contractId,
    customer.id,
  );
  if (!contract) redirect(`/portal/${portalToken}?error=contract#contracts`);
  if (contract.status === "signed") redirect(`/portal/${portalToken}?signed=1#contracts`);
  if (contract.status === "void") redirect(`/portal/${portalToken}?error=void#contracts`);

  const signedAt = nowISO();
  run(
    "UPDATE contracts SET status = 'signed', signed_name = ?, signed_at = ?, signed_ip = ? WHERE id = ?",
    typedName,
    signedAt,
    await clientIp(),
    contractId,
  );

  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", contract.booking_id);
  if (booking && (booking.status === "approved" || booking.status === "pending")) {
    run("UPDATE bookings SET status = 'confirmed', updated_at = ? WHERE id = ?", signedAt, booking.id);
  }

  logActivity(null, "sign", "contract", contractId, `${typedName} signed the agreement for booking #${contract.booking_id}`);

  if (booking) {
    const space = get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id);
    const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id);
    if (space && venue && customer.email) {
      const h = await headers();
      const host = h.get("host") ?? "localhost:3000";
      const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
      const portalUrl = `${proto}://${host}/portal/${customer.portal_token}`;
      const vars = templateVars({ ...booking }, customer, space, venue, {
        contract_url: portalUrl,
        portal_url: portalUrl,
        balance_cents: String(Math.max(0, booking.total_amount)),
      });
      await sendTemplatedEmail({
        templateKey: "booking_confirmed",
        to: customer.email,
        bookingId: booking.id,
        customerId: customer.id,
        vars,
      });
    }
  }

  revalidatePath(`/portal/${portalToken}`);
  revalidatePath(`/bookings/${contract.booking_id}`);
  revalidatePath("/contracts");
  revalidatePath("/dashboard");
  redirect(`/portal/${portalToken}?signed=1#contracts`);
}

export async function requestChange(formData: FormData): Promise<void> {
  const portalToken = str(formData, "token");
  const bookingId = Number(formData.get("booking_id"));
  const message = str(formData, "message");

  const customer = getCustomerByToken(portalToken);
  if (!customer) redirect("/portal/invalid");
  if (!bookingId || message.length < 4) {
    redirect(`/portal/${portalToken}?error=request#change`);
  }

  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ? AND customer_id = ?", bookingId, customer.id);
  if (!booking) redirect(`/portal/${portalToken}?error=request#change`);

  run(
    "INSERT INTO change_requests (booking_id, customer_id, message, status, response, created_at) VALUES (?, ?, ?, 'pending', '', ?)",
    bookingId,
    customer.id,
    message,
    nowISO(),
  );
  logActivity(null, "request", "booking", bookingId, `Customer asked for a change: ${message.slice(0, 120)}`);

  const settings = getSettings();
  const subject = `Change request from ${customer.name} — ${booking.event_name} (${booking.code})`;
  const body = `A customer sent a change request from the portal.

Customer: ${customer.name}${customer.company ? ` (${customer.company})` : ""}
Email: ${customer.email}
Booking: ${booking.code} — ${booking.event_name}
Date: ${fmtDate(booking.start_date)}, ${fmtTime(booking.start_time)} to ${fmtTime(booking.end_time)}
Sent: ${fmtDateTime(nowISO())}

Request
${message}

Open the booking to approve or decline the request.`;

  const result = await deliverEmail({ to: settings.org_email, subject, body });
  run(
    `INSERT INTO messages (booking_id, customer_id, template_key, to_email, subject, body, status, error, sent_at, created_at)
     VALUES (?, ?, 'change_request', ?, ?, ?, ?, ?, ?, ?)`,
    bookingId,
    customer.id,
    settings.org_email,
    subject,
    body,
    result.status,
    result.error,
    result.status === "sent" ? nowISO() : null,
    nowISO(),
  );

  revalidatePath(`/portal/${portalToken}`);
  revalidatePath(`/bookings/${bookingId}`);
  redirect(`/portal/${portalToken}?requested=1#change`);
}

export async function uploadPortalDocument(formData: FormData): Promise<void> {
  const portalToken = str(formData, "token");
  const customer = getCustomerByToken(portalToken);
  if (!customer) redirect("/portal/invalid");

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    redirect(`/portal/${portalToken}?error=file#documents`);
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    redirect(`/portal/${portalToken}?error=toolarge#documents`);
  }

  const requestedBookingId = Number(formData.get("booking_id")) || null;
  const ownedBooking = requestedBookingId
    ? get<{ id: number }>("SELECT id FROM bookings WHERE id = ? AND customer_id = ?", requestedBookingId, customer.id)
    : null;
  const bookingId = ownedBooking ? ownedBooking.id : null;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const ext = path.extname(file.name).slice(0, 10).replace(/[^a-zA-Z0-9.]/g, "");
  const stored = `${Date.now()}-${token(10)}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), Buffer.from(await file.arrayBuffer()));

  run(
    `INSERT INTO documents (customer_id, booking_id, kind, name, file_path, mime, size, note, uploaded_at)
     VALUES (?, ?, 'insurance', ?, ?, ?, ?, ?, ?)`,
    customer.id,
    bookingId,
    str(formData, "name") || file.name,
    stored,
    file.type || "application/octet-stream",
    file.size,
    str(formData, "note"),
    nowISO(),
  );
  logActivity(null, "upload", "customer", customer.id, `Customer uploaded ${file.name} from the portal`);

  revalidatePath(`/portal/${portalToken}`);
  revalidatePath(`/customers/${customer.id}`);
  if (bookingId) revalidatePath(`/bookings/${bookingId}`);
  redirect(`/portal/${portalToken}?uploaded=1#documents`);
}
