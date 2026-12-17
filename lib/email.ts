import { all, get, run } from "./db";
import { fmtDate, fmtTime, nowISO } from "./utils";
import { getSettings } from "./settings";
import type { Booking, Customer, EmailTemplate, Message, Space, Venue } from "./types";
import { REMINDER_TEMPLATES } from "./reminder-templates";

export const DEFAULT_TEMPLATES: { key: string; name: string; subject: string; body: string }[] = [
  {
    key: "inquiry_received",
    name: "Inquiry confirmation",
    subject: "We received your request for {{event_date}} — {{booking_code}}",
    body: `Hi {{customer_name}},

Thank you for your rental request. We received your inquiry for {{event_name}} at {{venue_name}} on {{event_date}}.

Request details
Space: {{space_name}}
Date: {{event_date}}
Time: {{start_time}} to {{end_time}}
Estimated total: {{total}}

Our team reviews each request and replies within one business day. Your request is not yet a confirmed booking.

{{org_name}}
{{org_phone}}`,
  },
  {
    key: "booking_confirmed",
    name: "Booking confirmation",
    subject: "Confirmed: {{event_name}} on {{event_date}} ({{booking_code}})",
    body: `Hi {{customer_name}},

Your booking is confirmed.

Event: {{event_name}}
Space: {{space_name}} at {{venue_name}}
Date: {{event_date}}, {{start_time}} to {{end_time}}
Total: {{total}}
Balance due: {{balance}}

Please review and sign your rental agreement: {{contract_url}}

Thank you,
{{org_name}}`,
  },
  {
    key: "booking_approved",
    name: "Booking approved",
    subject: "Approved: {{event_name}} on {{event_date}}",
    body: `Hi {{customer_name}},

Good news. We approved your rental request for {{event_name}} on {{event_date}}.

Next steps
1. Sign the rental agreement: {{contract_url}}
2. Pay the security deposit or a partial payment: {{payment_url}}

Your booking becomes confirmed after we receive the signed contract.

{{org_name}}`,
  },
  {
    key: "contract_sent",
    name: "Contract delivery",
    subject: "Rental agreement for {{booking_code}} — please sign",
    body: `Hi {{customer_name}},

Your rental agreement for {{event_name}} on {{event_date}} is ready.

Review and sign here: {{contract_url}}

This link is private to you.

{{org_name}}`,
  },
  {
    key: "contract_reminder",
    name: "Contract reminder",
    subject: "Reminder: sign your rental agreement for {{booking_code}}",
    body: `Hi {{customer_name}},

We are waiting for your signature on the rental agreement for {{event_name}} on {{event_date}}.

Sign here: {{contract_url}}

{{org_name}}`,
  },
  {
    key: "payment_receipt",
    name: "Payment receipt",
    subject: "Receipt for your payment of {{amount}} — {{booking_code}}",
    body: `Hi {{customer_name}},

We received your payment of {{amount}}.

Event: {{event_name}}
Date: {{event_date}}
Receipt number: {{receipt_no}}
Balance remaining: {{balance}}

You can view all receipts in your customer portal: {{portal_url}}

{{org_name}}`,
  },
  {
    key: "payment_reminder",
    name: "Payment reminder",
    subject: "Payment due for {{event_name}} — {{balance}} outstanding",
    body: `Hi {{customer_name}},

This is a reminder that {{balance}} is still open on your booking for {{event_name}} on {{event_date}}.

Pay online: {{payment_url}}
Or reply to arrange another payment method.

{{org_name}}`,
  },
  {
    key: "event_reminder",
    name: "Upcoming rental reminder",
    subject: "Your rental is coming up: {{event_date}}",
    body: `Hi {{customer_name}},

Your rental of {{space_name}} is on {{event_date}}, from {{start_time}} to {{end_time}}.

Setup and cleanup time is included in your booking window. Please leave the room in its original condition.

Questions? Call {{org_phone}}.

{{org_name}}`,
  },
  {
    key: "post_event",
    name: "Post-event follow-up",
    subject: "Thank you for renting {{space_name}}",
    body: `Hi {{customer_name}},

Thank you for choosing {{venue_name}} for {{event_name}}. We hope it went well.

If anything was not right, reply to this message. We read every note.

We would be glad to host you again.

{{org_name}}`,
  },
  {
    key: "deposit_refund",
    name: "Deposit refund notice",
    subject: "Security deposit refund for {{booking_code}}",
    body: `Hi {{customer_name}},

We processed your security deposit refund of {{amount}} for {{event_name}}.

Refunds usually appear in 5 to 10 business days.

{{org_name}}
`,
  },
  ...REMINDER_TEMPLATES,
];

export function templateVars(
  booking: Booking,
  customer: Customer,
  space: Space,
  venue: Venue,
  extra: Record<string, string> = {},
): Record<string, string> {
  const settings = getSettings();
  const money = (cents: number) =>
    (cents / 100).toLocaleString("en-US", { style: "currency", currency: settings.currency });
  return {
    customer_name: customer.name,
    customer_email: customer.email,
    customer_company: customer.company || customer.name,
    event_name: booking.event_name,
    event_type: booking.event_type,
    booking_code: booking.code,
    event_date: booking.start_date,
    event_date_long: fmtDate(booking.start_date),
    start_time: booking.start_time,
    start_time_long: fmtTime(booking.start_time),
    end_time: booking.end_time,
    end_time_long: fmtTime(booking.end_time),
    space_name: space?.name ?? "",
    venue_name: venue?.name ?? "",
    venue_address: venue
      ? [venue.address, venue.city, [venue.state, venue.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")
      : "",
    total: money(booking.total_amount),
    balance: money(Number(extra.balance_cents ?? 0)),
    amount: money(Number(extra.amount_cents ?? 0)),
    deposit: money(booking.deposit_amount),
    paid: money(Number(extra.paid_cents ?? 0)),
    attendance: String(booking.attendance ?? 0),
    room_config: booking.room_config || "Standard setup",
    setup_minutes: String(booking.setup_minutes ?? 0),
    cleanup_minutes: String(booking.cleanup_minutes ?? 0),
    tables_qty: String(booking.tables_qty ?? 0),
    chairs_qty: String(booking.chairs_qty ?? 0),
    kitchen: booking.kitchen ? "Yes" : "No",
    equipment: booking.equipment || "None",
    accommodations: booking.accommodations || "None",
    requests: booking.requests || "None",
    booking_terms: settings.booking_terms || "",
    cancellation_policy: settings.cancellation_policy || "",
    org_address: settings.org_address,
    receipt_no: extra.receipt_no ?? "",
    contract_url: extra.contract_url ?? "",
    payment_url: extra.payment_url ?? "",
    portal_url: extra.portal_url ?? "",
    org_name: settings.org_name,
    org_email: settings.org_email,
    org_phone: settings.org_phone,
    ...extra,
  };
}

export function renderTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(/{{\s*([a-z0-9_]+)\s*}}/gi, (_, key: string) => {
    return vars[key.toLowerCase()] ?? "";
  });
}

export async function deliverEmail(message: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ status: "sent" | "queued" | "failed"; error: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return {
      status: "queued",
      error: "No email provider is connected. The message is stored in the outbox.",
    };
  }
  try {
    const settings = getSettings();
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: settings.email_from,
        to: [message.to],
        subject: message.subject,
        text: message.body,
      }),
    });
    if (!res.ok) {
      return { status: "failed", error: `Email provider returned ${res.status}` };
    }
    return { status: "sent", error: "" };
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : "Send failed" };
  }
}

export async function sendTemplatedEmail(input: {
  templateKey: string;
  to: string;
  bookingId?: number | null;
  customerId?: number | null;
  vars: Record<string, string>;
  subjectOverride?: string;
}): Promise<number> {
  const tpl =
    get<EmailTemplate>("SELECT * FROM email_templates WHERE key = ?", input.templateKey) ??
    (DEFAULT_TEMPLATES.find((t) => t.key === input.templateKey) as unknown as EmailTemplate);
  const subject = renderTemplate(input.subjectOverride ?? tpl?.subject ?? "Message from the venue", input.vars);
  const body = renderTemplate(tpl?.body ?? "", input.vars);
  const result = await deliverEmail({ to: input.to, subject, body });
  const info = run(
    `INSERT INTO messages (booking_id, customer_id, template_key, to_email, subject, body, status, error, sent_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.bookingId ?? null,
    input.customerId ?? null,
    input.templateKey,
    input.to,
    subject,
    body,
    result.status,
    result.error,
    result.status === "sent" ? nowISO() : null,
    nowISO(),
  );
  return Number(info.lastInsertRowid);
}

export function messagesForBooking(bookingId: number): Message[] {
  return all<Message>("SELECT * FROM messages WHERE booking_id = ? ORDER BY created_at DESC", bookingId);
}
