"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { all, get, run } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { saveSettings, TIME_ZONES } from "@/lib/settings";
import { nowISO, parseMoneyToCents } from "@/lib/utils";
import type { Addon, ContractTemplate, Space, Venue } from "@/lib/types";

function back(tab: string, key: "ok" | "err", message: string): never {
  redirect(`/settings?tab=${tab}&${key}=${encodeURIComponent(message)}`);
}

async function editor(tab: string) {
  const user = await requireUser();
  if (user.role === "viewer") back(tab, "err", "Your role can view settings but cannot change them.");
  return user;
}

async function admin(tab: string) {
  const user = await requireUser();
  if (user.role !== "admin") back(tab, "err", "Administrator access is needed for that change.");
  return user;
}

function num(value: FormDataEntryValue | null, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function percent(value: FormDataEntryValue | null): number {
  return Math.max(0, Math.min(100, num(value, 0)));
}

function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function checkbox(formData: FormData, key: string): number {
  return formData.get(key) === "on" || formData.get(key) === "1" ? 1 : 0;
}

export async function saveOrgSettings(formData: FormData): Promise<void> {
  const user = await editor("organisation");
  const orgName = text(formData, "org_name");
  if (!orgName) back("organisation", "err", "The organisation name is required.");

  const orgEmail = text(formData, "org_email");
  if (orgEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(orgEmail)) {
    back("organisation", "err", "Enter a valid organisation email address.");
  }

  const timeZone = text(formData, "time_zone") || "America/Denver";
  if (!TIME_ZONES.some((z) => z.value === timeZone)) {
    back("organisation", "err", "Pick a time zone from the list.");
  }

  saveSettings({
    org_name: orgName,
    org_email: orgEmail,
    org_phone: text(formData, "org_phone"),
    org_address: text(formData, "org_address"),
    time_zone: timeZone,
    currency: text(formData, "currency") || "USD",
    email_from: text(formData, "email_from") || orgEmail,
    payment_provider: text(formData, "payment_provider") || "manual",
    portal_base_url: text(formData, "portal_base_url"),
    tax_label: text(formData, "tax_label") || "Sales tax",
    tax_rate: percent(formData.get("tax_rate")),
    tax_enabled: checkbox(formData, "tax_enabled"),
    member_discount: percent(formData.get("member_discount")),
    nonprofit_discount: percent(formData.get("nonprofit_discount")),
    deposit_percent: percent(formData.get("deposit_percent")),
    min_lead_hours: Math.max(0, Math.round(num(formData.get("min_lead_hours"), 0))),
    auto_approve: checkbox(formData, "auto_approve"),
    cancellation_policy: text(formData, "cancellation_policy"),
    booking_terms: text(formData, "booking_terms"),
  });

  logActivity(user, "update", "settings", "organisation", `Saved venue details and pricing rules for ${orgName}`);
  revalidatePath("/", "layout");
  revalidatePath("/settings");
  back("organisation", "ok", "Settings saved. New bookings use these rules.");
}

export async function saveRentalFees(formData: FormData): Promise<void> {
  const user = await editor("pricing");
  saveSettings({
    membership_fee: Math.max(0, parseMoneyToCents(formData.get("membership_fee"))),
    av_fee: Math.max(0, parseMoneyToCents(formData.get("av_fee"))),
    pavilion_rate: Math.max(0, parseMoneyToCents(formData.get("pavilion_rate"))),
    pavilion_min_hours: Math.max(0, Math.round(num(formData.get("pavilion_min_hours"), 2))),
    deposit_fixed: Math.max(0, parseMoneyToCents(formData.get("deposit_fixed"))),
  });
  logActivity(user, "update", "settings", "pricing", "Saved rental fee defaults");
  revalidatePath("/", "layout");
  revalidatePath("/settings");
  back("pricing", "ok", "Rental fee defaults saved. New bookings use these values.");
}

export async function createVenue(formData: FormData): Promise<void> {
  const user = await editor("venues");
  const name = text(formData, "name");
  if (!name) back("venues", "err", "The venue needs a name.");
  const info = run(
    `INSERT INTO venues (name, address, city, state, zip, phone, email, notes, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    name,
    text(formData, "address"),
    text(formData, "city"),
    text(formData, "state"),
    text(formData, "zip"),
    text(formData, "phone"),
    text(formData, "email"),
    text(formData, "notes"),
    checkbox(formData, "active"),
    nowISO(),
  );
  logActivity(user, "create", "venue", String(info.lastInsertRowid), name);
  revalidatePath("/settings");
  back("venues", "ok", `${name} added.`);
}

export async function saveVenue(formData: FormData): Promise<void> {
  const user = await editor("venues");
  const id = Number(formData.get("id"));
  const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", id);
  if (!venue) back("venues", "err", "That venue does not exist.");
  const name = text(formData, "name");
  if (!name) back("venues", "err", "The venue needs a name.");
  run(
    `UPDATE venues SET name = ?, address = ?, city = ?, state = ?, zip = ?, phone = ?, email = ?, notes = ?, active = ? WHERE id = ?`,
    name,
    text(formData, "address"),
    text(formData, "city"),
    text(formData, "state"),
    text(formData, "zip"),
    text(formData, "phone"),
    text(formData, "email"),
    text(formData, "notes"),
    checkbox(formData, "active"),
    id,
  );
  logActivity(user, "update", "venue", id, name);
  revalidatePath("/settings");
  back("venues", "ok", "Venue updated.");
}

export async function toggleVenue(formData: FormData): Promise<void> {
  const user = await editor("venues");
  const id = Number(formData.get("id"));
  const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", id);
  if (!venue) back("venues", "err", "That venue does not exist.");
  run("UPDATE venues SET active = ? WHERE id = ?", venue.active ? 0 : 1, id);
  logActivity(user, "update", "venue", id, `${venue.active ? "Archived" : "Restored"} ${venue.name}`);
  revalidatePath("/settings");
  back("venues", "ok", `${venue.name} ${venue.active ? "archived" : "restored"}.`);
}

export async function createSpace(formData: FormData): Promise<void> {
  const user = await editor("pricing");
  const name = text(formData, "name");
  const venueId = Number(formData.get("venue_id"));
  if (!name) back("pricing", "err", "The rental space needs a name.");
  if (!get<Venue>("SELECT id FROM venues WHERE id = ?", venueId)) back("pricing", "err", "Pick a venue for the space.");
  const info = run(
    `INSERT INTO spaces (venue_id, name, description, capacity, hourly_rate, half_day_rate, full_day_rate, cleaning_fee, setup_minutes, active, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    venueId,
    name,
    text(formData, "description"),
    Math.max(0, Math.round(num(formData.get("capacity")))),
    Math.max(0, parseMoneyToCents(formData.get("hourly_rate"))),
    Math.max(0, parseMoneyToCents(formData.get("half_day_rate"))),
    Math.max(0, parseMoneyToCents(formData.get("full_day_rate"))),
    Math.max(0, parseMoneyToCents(formData.get("cleaning_fee"))),
    Math.max(0, Math.round(num(formData.get("setup_minutes"), 30))),
    checkbox(formData, "active"),
    Math.max(0, Math.round(num(formData.get("sort_order")))),
  );
  logActivity(user, "create", "space", String(info.lastInsertRowid), `${name} — rates set`);
  revalidatePath("/settings");
  back("pricing", "ok", `${name} added.`);
}

export async function saveSpace(formData: FormData): Promise<void> {
  const user = await editor("pricing");
  const id = Number(formData.get("id"));
  const space = get<Space>("SELECT * FROM spaces WHERE id = ?", id);
  if (!space) back("pricing", "err", "That rental space does not exist.");
  const name = text(formData, "name");
  if (!name) back("pricing", "err", "The rental space needs a name.");
  run(
    `UPDATE spaces SET venue_id = ?, name = ?, description = ?, capacity = ?, hourly_rate = ?, half_day_rate = ?,
       full_day_rate = ?, cleaning_fee = ?, setup_minutes = ?, sort_order = ? WHERE id = ?`,
    Number(formData.get("venue_id")) || space.venue_id,
    name,
    text(formData, "description"),
    Math.max(0, Math.round(num(formData.get("capacity")))),
    Math.max(0, parseMoneyToCents(formData.get("hourly_rate"))),
    Math.max(0, parseMoneyToCents(formData.get("half_day_rate"))),
    Math.max(0, parseMoneyToCents(formData.get("full_day_rate"))),
    Math.max(0, parseMoneyToCents(formData.get("cleaning_fee"))),
    Math.max(0, Math.round(num(formData.get("setup_minutes"), 30))),
    Math.max(0, Math.round(num(formData.get("sort_order")))),
    id,
  );
  logActivity(user, "update", "space", id, `Rates updated for ${name}`);
  revalidatePath("/settings");
  back("pricing", "ok", "Rates saved. New and edited bookings use the new prices.");
}

export async function toggleSpace(formData: FormData): Promise<void> {
  const user = await editor("pricing");
  const id = Number(formData.get("id"));
  const space = get<Space>("SELECT * FROM spaces WHERE id = ?", id);
  if (!space) back("pricing", "err", "That rental space does not exist.");
  run("UPDATE spaces SET active = ? WHERE id = ?", space.active ? 0 : 1, id);
  logActivity(user, "update", "space", id, `${space.active ? "Archived" : "Restored"} ${space.name}`);
  revalidatePath("/settings");
  back("pricing", "ok", `${space.name} ${space.active ? "archived" : "restored"}.`);
}

export async function createAddon(formData: FormData): Promise<void> {
  const user = await editor("pricing");
  const name = text(formData, "name");
  if (!name) back("pricing", "err", "The add-on needs a name.");
  const info = run(
    "INSERT INTO addons (name, price, unit, venue_id, active) VALUES (?, ?, ?, NULL, 1)",
    name,
    Math.max(0, parseMoneyToCents(formData.get("price"))),
    text(formData, "unit") || "each",
  );
  logActivity(user, "create", "addon", String(info.lastInsertRowid), name);
  revalidatePath("/settings");
  back("pricing", "ok", `${name} added to the price list.`);
}

export async function saveAddon(formData: FormData): Promise<void> {
  const user = await editor("pricing");
  const id = Number(formData.get("id"));
  const addon = get<Addon>("SELECT * FROM addons WHERE id = ?", id);
  if (!addon) back("pricing", "err", "That add-on does not exist.");
  const name = text(formData, "name");
  if (!name) back("pricing", "err", "The add-on needs a name.");
  run(
    "UPDATE addons SET name = ?, price = ?, unit = ? WHERE id = ?",
    name,
    Math.max(0, parseMoneyToCents(formData.get("price"))),
    text(formData, "unit") || "each",
    id,
  );
  logActivity(user, "update", "addon", id, name);
  revalidatePath("/settings");
  back("pricing", "ok", "Add-on updated.");
}

export async function toggleAddon(formData: FormData): Promise<void> {
  const user = await editor("pricing");
  const id = Number(formData.get("id"));
  const addon = get<Addon>("SELECT * FROM addons WHERE id = ?", id);
  if (!addon) back("pricing", "err", "That add-on does not exist.");
  run("UPDATE addons SET active = ? WHERE id = ?", addon.active ? 0 : 1, id);
  logActivity(user, "update", "addon", id, `${addon.active ? "Archived" : "Restored"} ${addon.name}`);
  revalidatePath("/settings");
  back("pricing", "ok", `${addon.name} ${addon.active ? "archived" : "restored"}.`);
}

export async function createContractTemplate(formData: FormData): Promise<void> {
  const user = await editor("contracts");
  const name = text(formData, "name");
  const body = text(formData, "body");
  if (!name) back("contracts", "err", "The template needs a name.");
  if (body.length < 40) back("contracts", "err", "The contract body is too short to use.");
  const info = run(
    "INSERT INTO contract_templates (name, body, active, is_default, created_at) VALUES (?, ?, 1, 0, ?)",
    name,
    body,
    nowISO(),
  );
  logActivity(user, "create", "contract_template", String(info.lastInsertRowid), name);
  revalidatePath("/settings");
  back("contracts", "ok", "Template created.");
}

export async function saveContractTemplate(formData: FormData): Promise<void> {
  const user = await editor("contracts");
  const id = Number(formData.get("id"));
  const template = get<ContractTemplate>("SELECT * FROM contract_templates WHERE id = ?", id);
  if (!template) back("contracts", "err", "That template does not exist.");
  const name = text(formData, "name");
  const body = text(formData, "body");
  if (!name) back("contracts", "err", "The template needs a name.");
  if (body.length < 40) back("contracts", "err", "The contract body is too short to use.");
  run("UPDATE contract_templates SET name = ?, body = ?, active = ? WHERE id = ?", name, body, checkbox(formData, "active"), id);
  logActivity(user, "update", "contract_template", id, `Edited ${name}. New contracts use the new text; signed contracts keep their original text.`);
  revalidatePath("/settings");
  back("contracts", "ok", "Template saved. Existing signed contracts do not change.");
}

export async function setDefaultTemplate(formData: FormData): Promise<void> {
  const user = await editor("contracts");
  const id = Number(formData.get("id"));
  const template = get<ContractTemplate>("SELECT * FROM contract_templates WHERE id = ?", id);
  if (!template) back("contracts", "err", "That template does not exist.");
  run("UPDATE contract_templates SET is_default = 0");
  run("UPDATE contract_templates SET is_default = 1, active = 1 WHERE id = ?", id);
  run("INSERT INTO settings (key, value) VALUES ('default_template_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(id));
  logActivity(user, "update", "contract_template", id, `Default template set to ${template.name}`);
  revalidatePath("/settings");
  back("contracts", "ok", `${template.name} is now the default template.`);
}

export async function deleteContractTemplate(formData: FormData): Promise<void> {
  const user = await admin("contracts");
  const id = Number(formData.get("id"));
  const template = get<ContractTemplate>("SELECT * FROM contract_templates WHERE id = ?", id);
  if (!template) back("contracts", "err", "That template does not exist.");
  const used = get<{ c: number }>("SELECT COUNT(*) AS c FROM bookings WHERE template_id = ?", id)?.c ?? 0;
  if (used > 0) {
    run("UPDATE contract_templates SET active = 0 WHERE id = ?", id);
    logActivity(user, "update", "contract_template", id, `Archived ${template.name} (used by ${used} bookings)`);
    revalidatePath("/settings");
    back("contracts", "ok", `${template.name} is archived because ${used} bookings still reference it.`);
  }
  run("DELETE FROM contract_templates WHERE id = ?", id);
  if (template.is_default) {
    const next = get<ContractTemplate>("SELECT * FROM contract_templates WHERE active = 1 ORDER BY id LIMIT 1");
    if (next) run("UPDATE contract_templates SET is_default = 1 WHERE id = ?", next.id);
  }
  logActivity(user, "delete", "contract_template", id, template.name);
  revalidatePath("/settings");
  back("contracts", "ok", "Template deleted.");
}

export async function updateSpaceRatesBulk(formData: FormData): Promise<void> {
  const user = await editor("pricing");
  const venueId = Number(formData.get("venue_id"));
  const increase = percent(formData.get("increase"));
  if (!venueId || !increase) back("pricing", "err", "Pick a venue and a percentage greater than zero.");
  const spaces = all<Space>("SELECT * FROM spaces WHERE venue_id = ?", venueId);
  if (spaces.length === 0) back("pricing", "err", "This venue has no spaces yet.");
  for (const s of spaces) {
    run(
      "UPDATE spaces SET hourly_rate = ?, half_day_rate = ?, full_day_rate = ?, cleaning_fee = ? WHERE id = ?",
      Math.round(s.hourly_rate * (1 + increase / 100)),
      Math.round(s.half_day_rate * (1 + increase / 100)),
      Math.round(s.full_day_rate * (1 + increase / 100)),
      Math.round(s.cleaning_fee * (1 + increase / 100)),
      s.id,
    );
  }
  logActivity(user, "update", "space", String(venueId), `Rates increased ${increase}% for ${spaces.length} spaces`);
  revalidatePath("/settings");
  back("pricing", "ok", `Rates increased ${increase}% for ${spaces.length} spaces.`);
}
