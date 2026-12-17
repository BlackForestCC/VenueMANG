import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { calcQuote } from "./pricing";
import { DEFAULT_TEMPLATES } from "./email";
import { DEFAULT_CONTRACT_BODY } from "./contracts";
import type { CustomerType, DiscountType, RateType } from "./types";

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

function adminFingerprint(email: string, password: string): string {
  return crypto.createHash("sha256").update(`${email}:${password}`).digest("hex");
}

/**
 * Make the administrator sign-in match ADMIN_EMAIL and ADMIN_PASSWORD.
 * Runs on each start, but writes only when those two values change. This lets
 * the owner reset a lost password from the Render Environment tab. An old
 * password is never shown or logged.
 */
export function applyAdminFromEnv(db: Database.Database): void {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";
  if (!email || !password) return;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.warn("[seed] ADMIN_EMAIL is not a valid email address. Administrator sign-in was not changed.");
    return;
  }
  const fingerprint = adminFingerprint(email, password);
  const saved = db.prepare("SELECT value FROM settings WHERE key = 'admin_password_fingerprint'").get() as
    | { value: string }
    | undefined;
  if (saved?.value === fingerprint) return;
  const existing = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(email) as
    | { id: number }
    | undefined;
  if (existing) {
    db.prepare("UPDATE users SET password_hash = ?, role = 'admin', active = 1 WHERE id = ?").run(
      hashPassword(password),
      existing.id,
    );
  } else {
    db.prepare(
      "INSERT INTO users (name, email, password_hash, role, phone, active, created_at) VALUES (?, ?, ?, 'admin', '', 1, ?)",
    ).run(
      (process.env.ADMIN_NAME || "Administrator").trim() || "Administrator",
      email,
      hashPassword(password),
      new Date().toISOString(),
    );
  }
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_password_fingerprint', ?)").run(fingerprint);
  console.log(`[seed] Administrator sign-in set for ${email} from ADMIN_EMAIL and ADMIN_PASSWORD.`);
}

const NOW = new Date().toISOString();

function isoDate(offsetDays: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function isoStamp(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString();
}

// First start for a real venue: one venue, one admin, no demo customers or
// bookings. Turned on with SEED_DEMO=0. The admin email and password come from
// ADMIN_EMAIL and ADMIN_PASSWORD. If no password is set, a random one is made
// and printed once in the server log.
function seedClean(db: Database.Database): void {
  const insertSetting = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
  const orgPhone = process.env.ORG_PHONE || "";
  const settingsRows: [string, string][] = [
    ["org_name", "Black Forest Community Center"],
    ["org_email", "bfccteam@gmail.com"],
    ["org_phone", orgPhone],
    ["org_address", "12530 Black Forest Rd, Colorado Springs, CO 80908"],
    ["currency", "USD"],
    ["tax_rate", "0"],
    ["tax_label", "Sales tax"],
    ["tax_enabled", "0"],
    ["member_discount", "0"],
    ["nonprofit_discount", "0"],
    ["auto_approve", "0"],
    ["min_lead_hours", "0"],
    ["cancellation_policy", ""],
    ["default_template_id", "1"],
    ["booking_terms", ""],
    ["email_from", "Black Forest Community Center <bfccteam@gmail.com>"],
    ["payment_provider", "manual"],
    ["deposit_percent", "0"],
    ["deposit_fixed", "50000"],
    ["membership_fee", "25000"],
    ["av_fee", "25000"],
    ["pavilion_rate", "10000"],
    ["pavilion_min_hours", "2"],
    ["portal_base_url", ""],
    ["time_zone", "America/Denver"],
  ];
  for (const [k, v] of settingsRows) insertSetting.run(k, v);

  const tplId = Number(
    db
      .prepare("INSERT INTO contract_templates (name, body, active, is_default, created_at) VALUES (?, ?, 1, 1, ?)")
      .run("Standard facility rental agreement", DEFAULT_CONTRACT_BODY, NOW).lastInsertRowid,
  );
  db.prepare("UPDATE settings SET value = ? WHERE key = 'default_template_id'").run(String(tplId));

  const insertEmail = db.prepare(
    "INSERT INTO email_templates (key, name, subject, body, active) VALUES (?, ?, ?, ?, 1)",
  );
  for (const t of DEFAULT_TEMPLATES) insertEmail.run(t.key, t.name, t.subject, t.body);

  db.prepare(
    "INSERT INTO venues (name, address, city, state, zip, phone, email, notes, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, '', 1, ?)",
  ).run(
    "Black Forest Community Center",
    "12530 Black Forest Rd",
    "Colorado Springs",
    "CO",
    "80908",
    orgPhone,
    "bfccteam@gmail.com",
    NOW,
  );

  const adminEmail = (process.env.ADMIN_EMAIL || "admin@example.com").trim().toLowerCase();
  let adminPassword = process.env.ADMIN_PASSWORD || "";
  const generated = !adminPassword;
  if (generated) adminPassword = crypto.randomBytes(12).toString("base64url");
  const adminName = (process.env.ADMIN_NAME || "Administrator").trim() || "Administrator";
  const adminId = Number(
    db
      .prepare(
        "INSERT INTO users (name, email, password_hash, role, phone, active, created_at) VALUES (?, ?, ?, 'admin', '', 1, ?)",
      )
      .run(adminName, adminEmail, hashPassword(adminPassword), NOW).lastInsertRowid,
  );
  db.prepare(
    "INSERT INTO activity_logs (user_id, user_name, action, entity, entity_id, detail, created_at) VALUES (?, ?, 'create', 'system', '', 'Clean start: venue and first administrator created', ?)",
  ).run(adminId, adminName, NOW);

  console.log("[seed] Clean start: one venue, no spaces, no customers, no bookings. Add your spaces and rates in Settings > Pricing and spaces.");
  if (generated) {
    console.log(`[seed] First administrator: ${adminEmail} / ${adminPassword}`);
    console.log("[seed] Set ADMIN_EMAIL and ADMIN_PASSWORD in the environment to choose your own. This password is shown only in this log.");
  } else {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_password_fingerprint', ?)").run(
      adminFingerprint(adminEmail, adminPassword),
    );
    console.log(`[seed] First administrator: ${adminEmail} (password from ADMIN_PASSWORD).`);
  }
}

export function seedDatabase(db: Database.Database): void {
  if (process.env.SEED_DEMO === "0") {
    seedClean(db);
    return;
  }
  const insertVenue = db.prepare(
    `INSERT INTO venues (name, address, city, state, zip, phone, email, notes, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
  );
  const v1 = Number(
    insertVenue.run("Black Forest Community Center", "12530 Black Forest Rd", "Colorado Springs", "CO", "80908", "(555) 214-8800", "bfccteam@gmail.com", "Main venue with three rentable spaces.", NOW).lastInsertRowid,
  );
  const v2 = Number(
    insertVenue.run("Harborview Hall", "88 Harbor Street", "Fairview", "CA", "94043", "(555) 214-8890", "harbor@riversidecenter.org", "Large event hall. Requires staff on site.", NOW).lastInsertRowid,
  );

  const insertSpace = db.prepare(
    `INSERT INTO spaces (venue_id, name, description, capacity, hourly_rate, half_day_rate, full_day_rate, cleaning_fee, setup_minutes, active, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
  );
  const spaceIds: number[] = [
    Number(insertSpace.run(v1, "Grand Hall", "Main hall with stage, kitchen access and 30 tables.", 250, 18000, 75000, 120000, 15000, 60, 1).lastInsertRowid),
    Number(insertSpace.run(v1, "Riverside Room", "Bright meeting room with windows and a small kitchenette.", 60, 7500, 27500, 45000, 7500, 30, 2).lastInsertRowid),
    Number(insertSpace.run(v1, "Conference Room A", "Small boardroom for meetings and classes.", 14, 3500, 12000, 20000, 4000, 15, 3).lastInsertRowid),
    Number(insertSpace.run(v2, "Harborview Ballroom", "Ballroom with harbor view, dance floor and prep kitchen.", 400, 25000, 110000, 180000, 25000, 90, 4).lastInsertRowid),
  ];

  const insertUser = db.prepare(
    `INSERT INTO users (name, email, password_hash, role, phone, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)`,
  );
  const adminId = Number(insertUser.run("Dana Whitfield", "admin@venueflow.test", hashPassword("admin123"), "admin", "(555) 214-8801", NOW).lastInsertRowid);
  const staffId = Number(insertUser.run("Marcus Lee", "staff@venueflow.test", hashPassword("staff123"), "staff", "(555) 214-8802", NOW).lastInsertRowid);
  insertUser.run("Priya Raman", "viewer@venueflow.test", hashPassword("viewer123"), "viewer", "(555) 214-8803", NOW);

  const insertCustomer = db.prepare(
    `INSERT INTO customers (name, company, type, email, phone, address, city, state, zip, billing_name, billing_email, billing_address, tax_exempt, notes, portal_token, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const customers: { name: string; company: string; type: CustomerType; email: string; phone: string; notes: string }[] = [
    { name: "Alicia Grant", company: "Fairview Rotary Club", type: "nonprofit", email: "alicia@fairviewrotary.org", phone: "(555) 301-1188", notes: "Books the Grand Hall twice a year. Needs the kitchen." },
    { name: "Ben Okafor", company: "Northline Design Studio", type: "business", email: "ben@northline.design", phone: "(555) 301-2244", notes: "Prefers invoices to the studio address." },
    { name: "Carla Mendez", company: "", type: "individual", email: "carla.mendez@example.com", phone: "(555) 301-3355", notes: "Birthday parties. Always asks for early setup." },
    { name: "Devon Park", company: "Fairview Yoga Collective", type: "member", email: "devon@fvyoga.com", phone: "(555) 301-4477", notes: "Member discount approved by board." },
    { name: "Elena Rossi", company: "Rossi Catering", type: "business", email: "elena@rossicatering.com", phone: "(555) 301-5599", notes: "Catering vendor. Uses the prep kitchen." },
    { name: "Fiona Walsh", company: "Harborview Wedding Co.", type: "business", email: "fiona@harborviewweddings.com", phone: "(555) 301-6611", notes: "Repeat wedding client. Always books the ballroom." },
    { name: "George Tran", company: "Tran Family Trust", type: "individual", email: "george.tran@example.com", phone: "(555) 301-7722", notes: "Memorial services. Quiet setup requested." },
    { name: "Hana Yoshida", company: "Fairview Arts Council", type: "nonprofit", email: "hana@fairviewarts.org", phone: "(555) 301-8833", notes: "Insurance certificate on file." },
  ];
  const customerIds = customers.map((c) =>
    Number(
      insertCustomer.run(
        c.name,
        c.company,
        c.type,
        c.email,
        c.phone,
        "12 Oak Street",
        "Fairview",
        "CA",
        "94041",
        c.company || c.name,
        c.email,
        "12 Oak Street, Fairview, CA 94041",
        0,
        c.notes,
        crypto.randomBytes(16).toString("hex"),
        NOW,
      ).lastInsertRowid,
    ),
  );

  const insertAddon = db.prepare(`INSERT INTO addons (name, price, unit, venue_id, active) VALUES (?, ?, ?, NULL, 1)`);
  [
    ["Projector and screen", 7500, "each"],
    ["Sound system", 12500, "each"],
    ["Stage lighting", 15000, "each"],
    ["Extra table (round, 8 seats)", 1000, "table"],
    ["Chair setup service", 2500, "event"],
    ["Kitchen use", 10000, "event"],
    ["Podium and microphone", 5000, "each"],
  ].forEach(([name, price, unit]) => insertAddon.run(name, price, unit));

  const settingsRows: [string, string][] = [
    ["org_name", "Black Forest Community Center"],
    ["org_email", "bfccteam@gmail.com"],
    ["org_phone", "(555) 214-8800"],
    ["org_address", "12530 Black Forest Rd, Colorado Springs, CO 80908"],
    ["currency", "USD"],
    ["tax_rate", "8.5"],
    ["tax_label", "Sales tax"],
    ["tax_enabled", "0"],
    ["member_discount", "15"],
    ["nonprofit_discount", "25"],
    ["auto_approve", "0"],
    ["min_lead_hours", "48"],
    ["cancellation_policy", "Cancel 14 or more days before the event for a full refund of all payments except the processing fee. Cancel 7 to 13 days before for a 50% refund. No refund within 7 days."],
    ["default_template_id", "1"],
    ["booking_terms", "Renter leaves the space clean and in its original condition. No smoking. Noise ends at 10:00 PM. The venue is not liable for lost or stolen items."],
    ["email_from", "Black Forest Community Center <bfccteam@gmail.com>"],
    ["payment_provider", "manual"],
    ["deposit_percent", "25"],
    ["portal_base_url", ""],
  ];
  const insertSetting = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
  for (const [k, v] of settingsRows) insertSetting.run(k, v);

  const insertTemplate = db.prepare(
    `INSERT INTO contract_templates (name, body, active, is_default, created_at) VALUES (?, ?, 1, ?, ?)`,
  );
  const tplId = Number(insertTemplate.run("Standard facility rental agreement", DEFAULT_CONTRACT_BODY, 1, NOW).lastInsertRowid);
  insertTemplate.run(
    "Short form agreement (small rooms)",
    DEFAULT_CONTRACT_BODY.replace("6. LIABILITY AND INSURANCE", "6. LIABILITY").replace(/The Renter is responsible for the conduct of guests and for any damage to the premises. The Renter must give the Venue a certificate of insurance when the Venue asks for it\./, "The Renter is responsible for guests and for any damage to the premises."),
    0,
    NOW,
  );
  const settings = db.prepare("UPDATE settings SET value = ? WHERE key = 'default_template_id'").run(String(tplId));

  const insertEmail = db.prepare(
    `INSERT INTO email_templates (key, name, subject, body, active) VALUES (?, ?, ?, ?, 1)`,
  );
  for (const t of DEFAULT_TEMPLATES) insertEmail.run(t.key, t.name, t.subject, t.body);

  const insertBlock = db.prepare(
    `INSERT INTO blocks (venue_id, space_id, title, reason, start_date, end_date, start_time, end_time, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertBlock.run(v1, spaceIds[0], "Floor refinishing", "Maintenance", isoDate(9), isoDate(11), "00:00", "23:59", adminId, NOW);
  insertBlock.run(v1, spaceIds[2], "HVAC service", "Maintenance", isoDate(21), isoDate(21), "08:00", "13:00", staffId, NOW);
  insertBlock.run(v2, null, "Holiday closure", "Closed for the holiday", isoDate(31), isoDate(31), "00:00", "23:59", adminId, NOW);

  const insertBooking = db.prepare(
    `INSERT INTO bookings (code, venue_id, space_id, customer_id, event_name, event_type, description, start_date, end_date,
      start_time, end_time, setup_minutes, cleanup_minutes, attendance, room_config, tables_qty, chairs_qty, kitchen, equipment,
      accommodations, requests, status, rate_type, hours, base_amount, discount_type, discount_value, discount_amount,
      cleaning_fee, addon_total, tax_rate, tax_amount, total_amount, deposit_amount, coordinator_id, internal_notes,
      source, template_id, contract_id, created_at, updated_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  type SeedBooking = {
    customer: number;
    space: number;
    day: number;
    days?: number;
    start: string;
    end: string;
    rate: RateType;
    status: string;
    name: string;
    type: string;
    attendance: number;
    discount?: DiscountType;
    addons?: [string, number][];
    pay?: "full" | "deposit" | "partial" | "none";
    source?: string;
    notes?: string;
  };

  const bookings: SeedBooking[] = [
    { customer: 0, space: 0, day: -72, start: "17:00", end: "22:00", rate: "hourly", status: "completed", name: "Rotary Annual Gala", type: "Fundraiser", attendance: 210, discount: "nonprofit", addons: [["Kitchen use", 1], ["Sound system", 1]], pay: "full" },
    { customer: 3, space: 1, day: -58, start: "07:00", end: "12:00", rate: "half_day", status: "completed", name: "Morning Yoga Workshop", type: "Class", attendance: 28, discount: "member", pay: "full" },
    { customer: 4, space: 0, day: -40, start: "15:00", end: "23:00", rate: "full_day", status: "completed", name: "Rossi Catering Tasting", type: "Corporate", attendance: 90, addons: [["Kitchen use", 1], ["Extra table (round, 8 seats)", 6]], pay: "full" },
    { customer: 1, space: 2, day: -25, start: "09:00", end: "13:00", rate: "hourly", status: "completed", name: "Northline Strategy Session", type: "Meeting", attendance: 11, pay: "full" },
    { customer: 5, space: 3, day: -18, start: "14:00", end: "23:00", rate: "full_day", status: "completed", name: "Walsh–Kim Wedding", type: "Wedding", attendance: 320, addons: [["Stage lighting", 1], ["Sound system", 1], ["Chair setup service", 1]], pay: "full" },
    { customer: 6, space: 1, day: -8, start: "13:00", end: "17:00", rate: "half_day", status: "completed", name: "Tran Family Memorial", type: "Memorial", attendance: 45, pay: "full", notes: "Flowers removed after the service. No invoice needed." },
    { customer: 2, space: 1, day: -2, start: "11:00", end: "16:00", rate: "half_day", status: "completed", name: "Mendez Birthday Party", type: "Party", attendance: 35, pay: "full" },
    { customer: 3, space: 1, day: 1, start: "07:00", end: "10:00", rate: "hourly", status: "confirmed", name: "Sunrise Yoga Class", type: "Class", attendance: 22, discount: "member", pay: "deposit" },
    { customer: 0, space: 0, day: 4, start: "16:00", end: "22:00", rate: "hourly", status: "confirmed", name: "Rotary Scholarship Dinner", type: "Fundraiser", attendance: 180, discount: "nonprofit", addons: [["Kitchen use", 1]], pay: "partial" },
    { customer: 5, space: 3, day: 7, start: "13:00", end: "23:00", rate: "full_day", status: "confirmed", name: "Mercer Wedding Reception", type: "Wedding", attendance: 280, addons: [["Stage lighting", 1], ["Extra table (round, 8 seats)", 8]], pay: "deposit" },
    { customer: 7, space: 0, day: 10, start: "18:00", end: "21:00", rate: "hourly", status: "approved", name: "Arts Council Open Studio", type: "Community", attendance: 120, discount: "nonprofit", pay: "none" },
    { customer: 1, space: 2, day: 12, start: "09:00", end: "17:00", rate: "full_day", status: "confirmed", name: "Northline Client Sprint", type: "Meeting", attendance: 14, addons: [["Projector and screen", 1]], pay: "full" },
    { customer: 4, space: 3, day: 15, start: "15:00", end: "22:00", rate: "half_day", status: "pending", name: "Rossi Winter Showcase", type: "Corporate", attendance: 200, pay: "none" },
    { customer: 2, space: 1, day: 19, start: "10:00", end: "15:00", rate: "half_day", status: "inquiry", name: "Mendez Baby Shower", type: "Party", attendance: 40, source: "online", pay: "none" },
    { customer: 6, space: 2, day: 22, start: "12:00", end: "15:00", rate: "hourly", status: "pending", name: "Tran Family Gathering", type: "Memorial", attendance: 12, source: "online", pay: "none" },
    { customer: 5, space: 3, day: 27, start: "12:00", end: "23:00", rate: "full_day", status: "approved", name: "Alvarez Wedding", type: "Wedding", attendance: 350, addons: [["Sound system", 1], ["Chair setup service", 1]], pay: "deposit" },
    { customer: 3, space: 2, day: 33, start: "08:00", end: "11:00", rate: "hourly", status: "confirmed", name: "Yoga Teacher Training", type: "Class", attendance: 12, discount: "member", pay: "deposit" },
    { customer: 0, space: 0, day: 40, start: "17:00", end: "22:00", rate: "hourly", status: "pending", name: "Rotary Spring Auction", type: "Fundraiser", attendance: 160, discount: "nonprofit", source: "online", pay: "none" },
    { customer: 1, space: 0, day: 47, start: "08:00", end: "17:00", rate: "full_day", status: "inquiry", name: "Northline Offsite", type: "Corporate", attendance: 85, source: "online", pay: "none" },
    { customer: 2, space: 1, day: -33, start: "12:00", end: "17:00", rate: "half_day", status: "canceled", name: "Mendez Reunion", type: "Party", attendance: 50, pay: "none", notes: "Canceled by renter. Refund of deposit sent." },
  ];

  const addonRows = db.prepare("SELECT id, name, price FROM addons").all() as { id: number; name: string; price: number }[];
  const insertBookingAddon = db.prepare(
    `INSERT INTO booking_addons (booking_id, addon_id, name, qty, unit_price) VALUES (?, ?, ?, ?, ?)`,
  );
  const insertPayment = db.prepare(
    `INSERT INTO payments (booking_id, customer_id, amount, kind, method, status, reference, note, paid_at, receipt_no, stripe_session_id, created_at)
     VALUES (?, ?, ?, ?, ?, 'completed', ?, '', ?, ?, '', ?)`,
  );
  const insertContract = db.prepare(
    `INSERT INTO contracts (booking_id, template_id, body, status, sent_at, signed_name, signed_at, signed_ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  let receiptSeq = 1000;
  bookings.forEach((b, index) => {
    const spaceRow = db.prepare("SELECT * FROM spaces WHERE id = ?").get(spaceIds[b.space]) as {
      hourly_rate: number;
      half_day_rate: number;
      full_day_rate: number;
      cleaning_fee: number;
      name: string;
    };
    const customerRow = db.prepare("SELECT * FROM customers WHERE id = ?").get(customerIds[b.customer]) as { type: CustomerType };
    const startDate = isoDate(b.day);
    const endDate = isoDate(b.day + (b.days ?? 0) - 1 + 1);
    const startMinutes = Number(b.start.split(":")[0]) * 60 + Number(b.start.split(":")[1]);
    const endMinutes = Number(b.end.split(":")[0]) * 60 + Number(b.end.split(":")[1]);
    const hours = Math.round(((endMinutes - startMinutes) / 60) * 100) / 100;

    const addonInputs = (b.addons ?? []).map(([name, qty]) => {
      const addon = addonRows.find((a) => a.name === name);
      return { qty, unitPrice: addon?.price ?? 0 };
    });

    const quote = calcQuote({
      rateType: b.rate,
      hours,
      days: 1,
      space: spaceRow,
      addons: addonInputs,
      discountType: b.discount ?? "none",
      discountValue: 0,
      taxRate: 0,
      taxEnabled: false,
      customerType: customerRow.type,
      memberDiscount: 15,
      nonprofitDiscount: 25,
      cleaningFee: spaceRow.cleaning_fee,
      depositPercent: 25,
    });

    const bookingId = Number(
      insertBooking.run(
        `V-${1001 + index}`,
        b.space === 3 ? v2 : v1,
        spaceIds[b.space],
        customerIds[b.customer],
        b.name,
        b.type,
        `${b.name} at the venue.`,
        startDate,
        endDate,
        b.start,
        b.end,
        30,
        30,
        b.attendance,
        b.attendance > 100 ? "Banquet rounds" : "Theater",
        Math.ceil(b.attendance / 8),
        b.attendance,
        b.addons?.some(([n]) => n === "Kitchen use") ? 1 : 0,
        (b.addons ?? []).map(([n]) => n).join(", "),
        "",
        "",
        b.status,
        b.rate,
        hours,
        quote.base_amount,
        b.discount ?? "none",
        0,
        quote.discount_amount,
        quote.cleaning_fee,
        quote.addon_total,
        0,
        0,
        quote.total_amount,
        quote.deposit_amount,
        b.day > 0 ? staffId : adminId,
        b.notes ?? "",
        b.source ?? "internal",
        tplId,
        null,
        isoStamp(Math.min(-1, b.day - 20)),
        NOW,
        adminId,
      ).lastInsertRowid,
    );

    for (const [idx, [name, qty]] of (b.addons ?? []).entries()) {
      const addon = addonRows.find((a) => a.name === name);
      insertBookingAddon.run(bookingId, addon?.id ?? null, name, qty, addon?.price ?? 0);
    }

    const money = (cents: number) => Math.round(cents);
    const pay = (amount: number, kind: string, method: string, dayOffset: number) => {
      receiptSeq += 1;
      insertPayment.run(bookingId, customerIds[b.customer], money(amount), kind, method, `REF-${receiptSeq}`, isoStamp(dayOffset), `RCPT-${new Date().getFullYear()}-${String(receiptSeq).padStart(4, "0")}`, isoStamp(dayOffset));
    };

    if (b.pay === "full") {
      pay(quote.total_amount, "rental", "card", Math.min(-2, b.day - 10));
      pay(quote.deposit_amount, "security", "card", Math.min(-2, b.day - 10));
      if (b.status === "completed") {
        pay(quote.deposit_amount, "security_refund", "card", b.day + 3);
      }
    } else if (b.pay === "partial") {
      pay(Math.round(quote.total_amount / 2), "rental", "check", b.day - 12);
    } else if (b.pay === "deposit") {
      pay(quote.deposit_amount, "deposit", "card", Math.min(-1, b.day - 6));
    }

    if (["confirmed", "completed", "approved"].includes(b.status)) {
      const signed = b.day < 0;
      const info = insertContract.run(
        bookingId,
        tplId,
        `FACILITY RENTAL AGREEMENT\n\nVenue: Black Forest Community Center\nRenter: ${customerRow.type === "business" ? "Northline Design Studio" : customers[b.customer].name}\nEvent: ${b.name}\nDate: ${startDate}\nTime: ${b.start} to ${b.end}\nTotal: ${(quote.total_amount / 100).toFixed(2)}\n\nThis agreement is between the Venue and the Renter. The Renter follows the venue rules and pays all fees before the event date.\n\nSigned: ${signed ? customers[b.customer].name : ""}\nDate: ${signed ? startDate : ""}`,
        signed ? "signed" : "sent",
        isoStamp(Math.min(-3, b.day - 14)),
        signed ? customers[b.customer].name : "",
        signed ? isoStamp(-6) : null,
        signed ? "203.0.113.24" : "",
        isoStamp(Math.min(-3, b.day - 15)),
      );
      db.prepare("UPDATE bookings SET contract_id = ? WHERE id = ?").run(Number(info.lastInsertRowid), bookingId);
    }
  });

  const insertMessage = db.prepare(
    `INSERT INTO messages (booking_id, customer_id, template_key, to_email, subject, body, status, error, sent_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
  );
  const firstBooking = db.prepare("SELECT * FROM bookings ORDER BY id LIMIT 1").get() as { id: number; customer_id: number } | undefined;
  if (firstBooking) {
    insertMessage.run(
      firstBooking.id,
      firstBooking.customer_id,
      "booking_confirmed",
      customers[0].email,
      "Confirmed: Rotary Annual Gala",
      "Hi Alicia,\n\nYour booking is confirmed.\n\nBlack Forest Community Center",
      "queued",
      "No email provider is connected. The message is stored in the outbox.",
      isoStamp(-30),
    );
  }

  const insertActivity = db.prepare(
    `INSERT INTO activity_logs (user_id, user_name, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  insertActivity.run(adminId, "Dana Whitfield", "seed", "system", "", "Demo data created", NOW);
  insertActivity.run(staffId, "Marcus Lee", "update", "booking", "V-1008", "Status changed to confirmed", isoStamp(-2));
  insertActivity.run(adminId, "Dana Whitfield", "create", "block", "3", "Holiday closure added", isoStamp(-1));
}
