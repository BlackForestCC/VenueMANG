"use server";

import fs from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { all, get, run, UPLOAD_DIR } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { deliverEmail, sendTemplatedEmail } from "@/lib/email";
import { getSettings } from "@/lib/settings";
import { fmtDate, nowISO, token } from "@/lib/utils";
import type { Booking, Customer, Space, Venue } from "@/lib/types";

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function bool(formData: FormData, key: string): number {
  const v = formData.get(key);
  return v === "on" || v === "1" || v === "true" ? 1 : 0;
}

async function baseUrl(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function createCustomer(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") redirect("/customers?error=readonly");

  const name = str(formData, "name");
  if (!name) redirect("/customers?error=name");

  const info = run(
    `INSERT INTO customers (name, company, type, email, phone, address, city, state, zip, billing_name, billing_email, billing_address, tax_exempt, notes, portal_token, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    name,
    str(formData, "company"),
    str(formData, "type") || "individual",
    str(formData, "email"),
    str(formData, "phone"),
    str(formData, "address"),
    str(formData, "city"),
    str(formData, "state"),
    str(formData, "zip"),
    str(formData, "billing_name"),
    str(formData, "billing_email"),
    str(formData, "billing_address"),
    bool(formData, "tax_exempt"),
    str(formData, "notes"),
    token(24),
    nowISO(),
  );
  const id = Number(info.lastInsertRowid);
  logActivity(user, "create", "customer", id, `Customer ${name} created`);
  revalidatePath("/customers");
  redirect(`/customers/${id}`);
}

export async function updateCustomer(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = Number(formData.get("id"));
  if (user.role === "viewer" || !id) redirect(`/customers/${id}?error=readonly`);

  const name = str(formData, "name");
  if (!name) redirect(`/customers/${id}?error=name`);

  run(
    `UPDATE customers SET name = ?, company = ?, type = ?, email = ?, phone = ?, address = ?, city = ?, state = ?, zip = ?,
      billing_name = ?, billing_email = ?, billing_address = ?, tax_exempt = ?, notes = ? WHERE id = ?`,
    name,
    str(formData, "company"),
    str(formData, "type") || "individual",
    str(formData, "email"),
    str(formData, "phone"),
    str(formData, "address"),
    str(formData, "city"),
    str(formData, "state"),
    str(formData, "zip"),
    str(formData, "billing_name"),
    str(formData, "billing_email"),
    str(formData, "billing_address"),
    bool(formData, "tax_exempt"),
    str(formData, "notes"),
    id,
  );
  logActivity(user, "update", "customer", id, `Customer ${name} updated`);
  revalidatePath(`/customers/${id}`);
  revalidatePath("/customers");
  redirect(`/customers/${id}?saved=1`);
}

export async function archiveCustomer(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = Number(formData.get("id"));
  if (user.role === "viewer" || !id) redirect(`/customers/${id}?error=readonly`);

  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", id);
  if (!customer) redirect("/customers");

  const archived = customer.notes.startsWith("[Archived");
  const notes = archived
    ? customer.notes.replace(/^\[Archived[^\]]*\]\s*/, "")
    : `[Archived ${fmtDate(nowISO())}] ${customer.notes}`.trim();

  run("UPDATE customers SET notes = ? WHERE id = ?", notes, id);
  logActivity(user, archived ? "restore" : "archive", "customer", id, `${customer.name} ${archived ? "restored" : "archived"}`);
  revalidatePath(`/customers/${id}`);
  revalidatePath("/customers");
  redirect(`/customers/${id}?saved=1`);
}

export async function regeneratePortalToken(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = Number(formData.get("id"));
  if (user.role === "viewer" || !id) redirect(`/customers/${id}?error=readonly`);
  const newToken = token(24);
  run("UPDATE customers SET portal_token = ? WHERE id = ?", newToken, id);
  logActivity(user, "update", "customer", id, "Portal link regenerated. The old link stops working.");
  revalidatePath(`/customers/${id}`);
  redirect(`/customers/${id}?saved=1`);
}

export async function sendPortalLink(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = Number(formData.get("id"));
  if (user.role === "viewer" || !id) redirect(`/customers/${id}?error=readonly`);
  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", id);
  if (!customer) redirect("/customers");
  if (!customer.email) redirect(`/customers/${id}?error=noemail`);

  const settings = getSettings();
  const link = `${await baseUrl()}/portal/${customer.portal_token}`;
  const subject = `Your ${settings.org_name} customer portal`;
  const body = `Hi ${customer.name},

Use this private link to see your bookings, sign agreements, pay a balance and upload insurance documents:

${link}

Keep this link private. Only you can open it.

${settings.org_name}
${settings.org_phone}`;

  const result = await deliverEmail({ to: customer.email, subject, body });
  run(
    `INSERT INTO messages (booking_id, customer_id, template_key, to_email, subject, body, status, error, sent_at, created_at)
     VALUES (NULL, ?, 'portal_link', ?, ?, ?, ?, ?, ?, ?)`,
    customer.id,
    customer.email,
    subject,
    body,
    result.status,
    result.error,
    result.status === "sent" ? nowISO() : null,
    nowISO(),
  );
  logActivity(user, "email", "customer", id, `Portal link sent to ${customer.email}`);
  revalidatePath(`/customers/${id}`);
  redirect(`/customers/${id}?sent=1`);
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const SAFE_KINDS = ["insurance", "certificate", "contract", "check", "tax", "other"];

export async function saveDocument(formData: FormData): Promise<void> {
  const user = await requireUser();
  let customerId = Number(formData.get("customer_id")) || null;
  const bookingId = Number(formData.get("booking_id")) || null;
  if (bookingId) {
    const booking = get<Booking>("SELECT id, customer_id FROM bookings WHERE id = ?", bookingId);
    if (booking) customerId = booking.customer_id;
  }
  const errorUrl = (code: string) =>
    bookingId
      ? `/bookings/${bookingId}?error=${encodeURIComponent(FILE_ERRORS[code] ?? "Upload failed.")}`
      : customerId
        ? `/customers/${customerId}?error=${code}`
        : `/customers?error=${code}`;
  if (user.role === "viewer") redirect(errorUrl("readonly"));

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    redirect(errorUrl("file"));
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    redirect(errorUrl("toolarge"));
  }

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const ext = path.extname(file.name).slice(0, 10).replace(/[^a-zA-Z0-9.]/g, "");
  const stored = `${Date.now()}-${token(10)}${ext}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), bytes);

  const kind = SAFE_KINDS.includes(str(formData, "kind")) ? str(formData, "kind") : "other";
  const name = str(formData, "name") || file.name;
  run(
    `INSERT INTO documents (customer_id, booking_id, kind, name, file_path, mime, size, note, uploaded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    customerId,
    bookingId,
    kind,
    name,
    stored,
    file.type || "application/octet-stream",
    file.size,
    str(formData, "note"),
    nowISO(),
  );
  if (bookingId) {
    logActivity(user, "upload", "booking", bookingId, `Document ${name} attached`);
  } else {
    logActivity(user, "upload", "document", customerId ?? "", `${kind} document ${name} uploaded`);
  }
  if (customerId) revalidatePath(`/customers/${customerId}`);
  if (bookingId) revalidatePath(`/bookings/${bookingId}`);
  redirect(bookingId ? `/bookings/${bookingId}?notice=uploaded` : customerId ? `/customers/${customerId}?uploaded=1` : "/customers");
}

const FILE_ERRORS: Record<string, string> = {
  readonly: "Your role cannot change records.",
  file: "Choose a file before you upload.",
  toolarge: "The file is larger than 10 MB.",
};

export async function deleteDocument(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = Number(formData.get("document_id"));
  const customerId = Number(formData.get("customer_id")) || null;
  const bookingId = Number(formData.get("booking_id")) || null;
  if (user.role === "viewer") redirect(bookingId ? `/bookings/${bookingId}?error=readonly` : customerId ? `/customers/${customerId}?error=readonly` : "/customers");
  const doc = get<{ id: number; file_path: string; customer_id: number | null; booking_id: number | null; name: string }>(
    "SELECT * FROM documents WHERE id = ?",
    id,
  );
  if (!doc) redirect(bookingId ? `/bookings/${bookingId}` : customerId ? `/customers/${customerId}` : "/customers");
  try {
    fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(doc.file_path)));
  } catch {
    // the row can still go if the file on disk is already gone
  }
  run("DELETE FROM documents WHERE id = ?", id);
  logActivity(user, "delete", "document", id, `Document ${doc.name} removed`);
  if (doc.customer_id) revalidatePath(`/customers/${doc.customer_id}`);
  if (doc.booking_id) revalidatePath(`/bookings/${doc.booking_id}`);
  if (bookingId) {
    logActivity(user, "delete", "booking", bookingId, `Document ${doc.name} removed`);
    revalidatePath(`/bookings/${bookingId}`);
    redirect(`/bookings/${bookingId}?notice=removed`);
  }
  redirect(customerId ? `/customers/${customerId}?saved=1` : "/customers");
}

/**
 * Send a booking-related email to a customer from the customer record.
 * Used by the detail page buttons (booking_confirmed, payment_reminder, event_reminder).
 */
export async function emailCustomerAboutBooking(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") redirect("/customers?error=readonly");
  const bookingId = Number(formData.get("booking_id"));
  const templateKey = str(formData, "template_key");
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", bookingId);
  if (!booking) redirect("/customers");
  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id);
  const space = get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id);
  const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id);
  if (!customer || !space || !venue) redirect("/customers");

  const paidRows = all<{ amount: number; kind: string }>(
    "SELECT amount, kind FROM payments WHERE booking_id = ? AND status = 'completed'",
    bookingId,
  );
  const paid = paidRows.reduce(
    (sum, p) => sum + (p.kind === "refund" || p.kind === "security_refund" ? -p.amount : p.kind === "security" ? 0 : p.amount),
    0,
  );
  const base = await baseUrl();
  const settings = getSettings();
  const vars: Record<string, string> = {
    customer_name: customer.name,
    customer_email: customer.email,
    event_name: booking.event_name,
    event_date: booking.start_date,
    start_time: booking.start_time,
    end_time: booking.end_time,
    booking_code: booking.code,
    space_name: space.name,
    venue_name: venue.name,
    total: String(booking.total_amount),
    balance: String(Math.max(0, booking.total_amount - paid)),
    portal_url: `${base}/portal/${customer.portal_token}`,
    contract_url: `${base}/portal/${customer.portal_token}`,
    payment_url: `${base}/portal/${customer.portal_token}`,
    org_name: settings.org_name,
  };

  await sendTemplatedEmail({
    templateKey,
    to: customer.email,
    bookingId,
    customerId: customer.id,
    vars,
  });
  logActivity(user, "email", "booking", bookingId, `${templateKey} email sent to ${customer.email}`);
  revalidatePath(`/customers/${customer.id}`);
  redirect(`/customers/${customer.id}?sent=1`);
}
