"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { all, get, run } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { DEFAULT_TEMPLATES, deliverEmail, renderTemplate } from "@/lib/email";
import { getSettings } from "@/lib/settings";
import { nowISO } from "@/lib/utils";
import type { Customer, EmailTemplate, Message } from "@/lib/types";

function back(tab: string, key: "ok" | "err", message: string): never {
  redirect(`/communications?tab=${tab}&${key}=${encodeURIComponent(message)}`);
}

async function editor(tab: string) {
  const user = await requireUser();
  if (user.role === "viewer") back(tab, "err", "Your role can read the outbox but cannot send or edit messages.");
  return user;
}

function baseVars(): Record<string, string> {
  const settings = getSettings();
  return {
    org_name: settings.org_name,
    org_email: settings.org_email,
    org_phone: settings.org_phone,
    org_address: settings.org_address,
  };
}

export async function saveEmailTemplate(formData: FormData): Promise<void> {
  const user = await editor("templates");
  const id = Number(formData.get("id"));
  const template = get<EmailTemplate>("SELECT * FROM email_templates WHERE id = ?", id);
  if (!template) back("templates", "err", "That template does not exist.");
  const name = String(formData.get("name") ?? "").trim();
  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body") ?? "");
  if (!name || !subject || !body) back("templates", "err", "Name, subject and body are all required.");
  run("UPDATE email_templates SET name = ?, subject = ?, body = ? WHERE id = ?", name, subject, body, id);
  logActivity(user, "update", "email_template", id, `Edited ${template.key}`);
  revalidatePath("/communications");
  back("templates", "ok", "Template saved.");
}

export async function restoreDefaultTemplate(formData: FormData): Promise<void> {
  const user = await editor("templates");
  const key = String(formData.get("key") ?? "");
  const defaults = key ? DEFAULT_TEMPLATES.filter((t) => t.key === key) : DEFAULT_TEMPLATES;
  if (defaults.length === 0) back("templates", "err", "No default exists for that template.");

  let created = 0;
  let restored = 0;
  for (const t of defaults) {
    const existing = get<EmailTemplate>("SELECT * FROM email_templates WHERE key = ?", t.key);
    if (!existing) {
      run(
        "INSERT INTO email_templates (key, name, subject, body, active) VALUES (?, ?, ?, ?, 1)",
        t.key,
        t.name,
        t.subject,
        t.body,
      );
      created++;
    } else if (key) {
      run("UPDATE email_templates SET name = ?, subject = ?, body = ?, active = 1 WHERE id = ?", t.name, t.subject, t.body, existing.id);
      restored++;
    }
  }
  logActivity(user, "update", "email_template", key || "all", `Restored defaults (${created} created, ${restored} replaced)`);
  revalidatePath("/communications");
  back(
    "templates",
    "ok",
    key ? `${key} restored to the default text.` : `${created} missing templates added. ${restored} replaced.`,
  );
}

export async function resendMessage(formData: FormData): Promise<void> {
  const user = await editor("outbox");
  const id = Number(formData.get("id"));
  const message = get<Message>("SELECT * FROM messages WHERE id = ?", id);
  if (!message) back("outbox", "err", "That message does not exist.");
  if (!message.to_email) back("outbox", "err", "That message has no recipient address.");
  const result = await deliverEmail({ to: message.to_email, subject: message.subject, body: message.body });
  run(
    `INSERT INTO messages (booking_id, customer_id, template_key, to_email, subject, body, status, error, sent_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    message.booking_id,
    message.customer_id,
    message.template_key,
    message.to_email,
    message.subject,
    message.body,
    result.status,
    result.error,
    result.status === "sent" ? nowISO() : null,
    nowISO(),
  );
  logActivity(user, "send", "message", id, `Resent to ${message.to_email} (${result.status})`);
  revalidatePath("/communications");
  back(
    "outbox",
    result.status === "sent" ? "ok" : "err",
    result.status === "sent"
      ? `Message sent to ${message.to_email}.`
      : `Not sent: ${result.error}`,
  );
}

export async function sendManualMessage(formData: FormData): Promise<void> {
  const user = await editor("outbox");
  const customerId = Number(formData.get("customer_id"));
  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const customer = customerId ? get<Customer>("SELECT * FROM customers WHERE id = ?", customerId) : undefined;

  if (!customer) back("outbox", "err", "Pick a customer.");
  if (!customer.email) back("outbox", "err", `${customer.name} has no email address on file.`);
  if (!subject) back("outbox", "err", "Enter a subject.");
  if (!body) back("outbox", "err", "Enter the message body.");

  const vars = { ...baseVars(), customer_name: customer.name, customer_company: customer.company || customer.name };
  const result = await deliverEmail({
    to: customer.email,
    subject: renderTemplate(subject, vars),
    body: renderTemplate(body, vars),
  });
  run(
    `INSERT INTO messages (booking_id, customer_id, template_key, to_email, subject, body, status, error, sent_at, created_at)
     VALUES (NULL, ?, 'manual', ?, ?, ?, ?, ?, ?, ?)`,
    customer.id,
    customer.email,
    renderTemplate(subject, vars),
    renderTemplate(body, vars),
    result.status,
    result.error,
    result.status === "sent" ? nowISO() : null,
    nowISO(),
  );
  logActivity(user, "send", "message", customer.id, `Manual message to ${customer.email} (${result.status})`);
  revalidatePath("/communications");
  back(
    "outbox",
    result.status === "sent" ? "ok" : "err",
    result.status === "sent" ? `Message sent to ${customer.name}.` : `Saved to the outbox, not sent: ${result.error}`,
  );
}
