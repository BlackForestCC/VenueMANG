import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { applyAdminFromEnv, seedDatabase } from "./seed";
import { DEFAULT_CONTRACT_BODY, OLD_DEFAULT_CONTRACT_BODY } from "./contract-body";
import { REMINDER_TEMPLATES } from "./reminder-templates";
import { setTimeZone } from "./utils";

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "venueflow.db");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff',
  phone TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS venues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  address TEXT DEFAULT '',
  city TEXT DEFAULT '',
  state TEXT DEFAULT '',
  zip TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS spaces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  capacity INTEGER NOT NULL DEFAULT 0,
  hourly_rate INTEGER NOT NULL DEFAULT 0,
  half_day_rate INTEGER NOT NULL DEFAULT 0,
  full_day_rate INTEGER NOT NULL DEFAULT 0,
  cleaning_fee INTEGER NOT NULL DEFAULT 0,
  setup_minutes INTEGER NOT NULL DEFAULT 30,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  company TEXT DEFAULT '',
  type TEXT NOT NULL DEFAULT 'individual',
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  address TEXT DEFAULT '',
  city TEXT DEFAULT '',
  state TEXT DEFAULT '',
  zip TEXT DEFAULT '',
  billing_name TEXT DEFAULT '',
  billing_email TEXT DEFAULT '',
  billing_address TEXT DEFAULT '',
  tax_exempt INTEGER NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  portal_token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS contract_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  space_id INTEGER NOT NULL REFERENCES spaces(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  event_name TEXT NOT NULL,
  event_type TEXT DEFAULT '',
  description TEXT DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  start_time TEXT NOT NULL DEFAULT '09:00',
  end_time TEXT NOT NULL DEFAULT '17:00',
  setup_minutes INTEGER NOT NULL DEFAULT 30,
  cleanup_minutes INTEGER NOT NULL DEFAULT 30,
  attendance INTEGER NOT NULL DEFAULT 0,
  room_config TEXT DEFAULT '',
  tables_qty INTEGER NOT NULL DEFAULT 0,
  chairs_qty INTEGER NOT NULL DEFAULT 0,
  kitchen INTEGER NOT NULL DEFAULT 0,
  equipment TEXT DEFAULT '',
  accommodations TEXT DEFAULT '',
  requests TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'inquiry',
  rate_type TEXT NOT NULL DEFAULT 'full_day',
  hours REAL NOT NULL DEFAULT 0,
  base_amount INTEGER NOT NULL DEFAULT 0,
  discount_type TEXT NOT NULL DEFAULT 'none',
  discount_value REAL NOT NULL DEFAULT 0,
  discount_amount INTEGER NOT NULL DEFAULT 0,
  cleaning_fee INTEGER NOT NULL DEFAULT 0,
  membership_fee INTEGER NOT NULL DEFAULT 0,
  pavilion_hours REAL NOT NULL DEFAULT 0,
  pavilion_rate INTEGER NOT NULL DEFAULT 0,
  pavilion_amount INTEGER NOT NULL DEFAULT 0,
  av_fee INTEGER NOT NULL DEFAULT 0,
  addon_total INTEGER NOT NULL DEFAULT 0,
  tax_rate REAL NOT NULL DEFAULT 0,
  tax_amount INTEGER NOT NULL DEFAULT 0,
  total_amount INTEGER NOT NULL DEFAULT 0,
  deposit_amount INTEGER NOT NULL DEFAULT 0,
  coordinator_id INTEGER REFERENCES users(id),
  internal_notes TEXT DEFAULT '',
  source TEXT NOT NULL DEFAULT 'internal',
  template_id INTEGER,
  contract_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  canceled_at TEXT,
  cancellation_reason TEXT DEFAULT '',
  created_by INTEGER
);

CREATE TABLE IF NOT EXISTS contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  template_id INTEGER,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  sent_at TEXT,
  signed_name TEXT DEFAULT '',
  signed_at TEXT,
  signed_ip TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER REFERENCES bookings(id),
  customer_id INTEGER REFERENCES customers(id),
  amount INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'rental',
  method TEXT NOT NULL DEFAULT 'card',
  status TEXT NOT NULL DEFAULT 'completed',
  reference TEXT DEFAULT '',
  note TEXT DEFAULT '',
  paid_at TEXT NOT NULL,
  receipt_no TEXT DEFAULT '',
  stripe_session_id TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS addons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'each',
  venue_id INTEGER,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS booking_addons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  addon_id INTEGER,
  name TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  space_id INTEGER,
  title TEXT NOT NULL,
  reason TEXT DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  start_time TEXT NOT NULL DEFAULT '00:00',
  end_time TEXT NOT NULL DEFAULT '23:59',
  created_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER,
  booking_id INTEGER,
  kind TEXT NOT NULL DEFAULT 'insurance',
  name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  mime TEXT DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  uploaded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER,
  customer_id INTEGER,
  template_key TEXT DEFAULT '',
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  error TEXT DEFAULT '',
  sent_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  user_name TEXT DEFAULT '',
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT DEFAULT '',
  detail TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  venue_id INTEGER NOT NULL,
  space_id INTEGER,
  name TEXT NOT NULL,
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  start_time TEXT DEFAULT '09:00',
  end_time TEXT DEFAULT '17:00',
  event_name TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'waiting',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS change_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL,
  customer_id INTEGER,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  response TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_bookings_dates ON bookings(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_bookings_space ON bookings(space_id);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings(customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments(booking_id);
CREATE INDEX IF NOT EXISTS idx_messages_booking ON messages(booking_id);
CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at);
`;

// Existing databases get the six rental sections: membership fee, pavilion
// rental, audio visual, plus a fixed refundable deposit. Runs once.
function migrateRentalSections(database: Database.Database): void {
  const cols = database.prepare("PRAGMA table_info(bookings)").all() as { name: string }[];
  if (cols.some((c) => c.name === "membership_fee")) return;
  database.exec(`
    ALTER TABLE bookings ADD COLUMN membership_fee INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN pavilion_hours REAL NOT NULL DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN pavilion_rate INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN pavilion_amount INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN av_fee INTEGER NOT NULL DEFAULT 0;
  `);
  const insertSetting = database.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
  const defaults: [string, string][] = [
    ["membership_fee", "25000"],
    ["av_fee", "25000"],
    ["pavilion_rate", "10000"],
    ["pavilion_min_hours", "2"],
    ["deposit_fixed", "50000"],
  ];
  for (const [key, value] of defaults) insertSetting.run(key, value);
  database.prepare("UPDATE spaces SET cleaning_fee = 30000 WHERE cleaning_fee = 0").run();
  database.prepare("UPDATE contract_templates SET body = ? WHERE body = ?").run(DEFAULT_CONTRACT_BODY, OLD_DEFAULT_CONTRACT_BODY);
}

// Add the automatic reminder email templates to existing databases. Edits to an
// existing template are kept.
function ensureReminderTemplates(database: Database.Database): void {
  const insert = database.prepare(
    "INSERT OR IGNORE INTO email_templates (key, name, subject, body, active) VALUES (?, ?, ?, ?, 1)",
  );
  for (const t of REMINDER_TEMPLATES) insert.run(t.key, t.name, t.subject, t.body);
}

function createDb(): Database.Database {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const database = new Database(DB_FILE);
  database.pragma("journal_mode = WAL");
  database.pragma("foreign_keys = ON");
  database.exec(SCHEMA);
  migrateRentalSections(database);
  const count = database.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number };
  if (count.c === 0) {
    const seed = database.transaction(() => seedDatabase(database));
    seed();
  }
  ensureReminderTemplates(database);
  applyAdminFromEnv(database);
  const tz = database.prepare("SELECT value FROM settings WHERE key = 'time_zone'").get() as { value: string } | undefined;
  setTimeZone(tz?.value);
  return database;
}

const globalForDb = globalThis as unknown as { __venueDb?: Database.Database };

/**
 * Open the database on first use, not at import time. Next.js loads app modules
 * while it builds, and DATA_DIR is not mounted during a Render build.
 */
export function getDb(): Database.Database {
  if (!globalForDb.__venueDb) globalForDb.__venueDb = createDb();
  return globalForDb.__venueDb;
}

// Lets existing code call `db.prepare(...)` without opening the file until then.
export const db: Database.Database = new Proxy({} as Database.Database, {
  get(_target, prop) {
    const database = getDb();
    const value = Reflect.get(database, prop, database);
    return typeof value === "function" ? value.bind(database) : value;
  },
});

export function all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
  return getDb().prepare(sql).all(...params) as T[];
}

export function get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
  return getDb().prepare(sql).get(...params) as T | undefined;
}

export function run(sql: string, ...params: unknown[]): Database.RunResult {
  return getDb().prepare(sql).run(...params);
}

export function tx<T>(fn: () => T): T {
  return getDb().transaction(fn)();
}

export function lastId(): number {
  const row = getDb().prepare("SELECT last_insert_rowid() AS id").get() as { id: number } | undefined;
  return Number(row?.id ?? 0);
}

export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
