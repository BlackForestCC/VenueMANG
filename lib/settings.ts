import { all, get, run } from "./db";
import { setTimeZone } from "./utils";
import type { Settings } from "./types";

export const TIME_ZONES = [
  { value: "America/New_York", label: "Eastern time" },
  { value: "America/Chicago", label: "Central time" },
  { value: "America/Denver", label: "Mountain time" },
  { value: "America/Phoenix", label: "Arizona time" },
  { value: "America/Los_Angeles", label: "Pacific time" },
  { value: "America/Anchorage", label: "Alaska time" },
  { value: "Pacific/Honolulu", label: "Hawaii time" },
];

const DEFAULTS: Settings = {
  org_name: "Black Forest Community Center",
  org_email: "bfccteam@gmail.com",
  org_phone: "(555) 214-8800",
  org_address: "12530 Black Forest Rd, Colorado Springs, CO 80908",
  currency: "USD",
  tax_rate: 8.5,
  tax_label: "Sales tax",
  tax_enabled: 0,
  member_discount: 15,
  nonprofit_discount: 25,
  auto_approve: 0,
  min_lead_hours: 48,
  cancellation_policy:
    "Cancel 14 or more days before the event for a full refund of all payments except the processing fee. Cancel 7-13 days before for a 50% refund. No refund for cancellations within 7 days.",
  default_template_id: 1,
  booking_terms:
    "Renter leaves the space clean and in its original condition. No smoking. Noise ends at 10:00 PM. The venue is not liable for lost or stolen items.",
  email_from: "Black Forest Community Center <bfccteam@gmail.com>",
  payment_provider: "manual",
  deposit_percent: 25,
  deposit_fixed: 50000,
  membership_fee: 25000,
  av_fee: 25000,
  pavilion_rate: 10000,
  pavilion_min_hours: 2,
  portal_base_url: "",
  time_zone: "America/Denver",
};

export function getSettings(): Settings {
  const rows = all<{ key: string; value: string }>("SELECT key, value FROM settings");
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const out = { ...DEFAULTS } as Record<string, unknown>;
  for (const [k, fallback] of Object.entries(DEFAULTS)) {
    const raw = map.get(k);
    if (raw === undefined) continue;
    out[k] = typeof fallback === "number" ? Number(raw) : raw;
  }
  const settings = out as unknown as Settings;
  setTimeZone(settings.time_zone);
  return settings;
}

export function saveSetting(key: string, value: string | number): void {
  run(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    String(value),
  );
  if (key === "time_zone") setTimeZone(String(value));
}

export function saveSettings(patch: Record<string, string | number>): void {
  for (const [k, v] of Object.entries(patch)) saveSetting(k, v);
}

export function getSetting(key: keyof Settings): string {
  const row = get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key);
  return row?.value ?? String(DEFAULTS[key]);
}
