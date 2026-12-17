"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { get, run } from "@/lib/db";
import { minutesUntilReset, recordAttempt, tooManyAttempts } from "@/lib/rate-limit";
import { logActivity } from "@/lib/activity";
import { getSettings } from "@/lib/settings";
import { calcQuote } from "@/lib/pricing";
import { checkAvailability } from "@/lib/availability";
import { sendTemplatedEmail, templateVars } from "@/lib/email";
import { addDays, fmtDate, hoursBetween, nowISO, todayISO, token } from "@/lib/utils";
import type { SlotCheck, InquiryState } from "@/lib/inquiry-types";
import type { Booking, Customer, Space, Venue, CustomerType, DiscountType, RateType } from "@/lib/types";

function text(value: FormDataEntryValue | null): string {
  return String(value ?? "").trim();
}

async function clientIp(): Promise<string> {
  const store = await headers();
  const forwarded = store.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return store.get("x-real-ip") || "local";
}

const INQUIRY_LIMIT = 5;
const INQUIRY_WINDOW_MS = 60 * 60 * 1000;

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(value + "T12:00:00").getTime());
}

function isTime(value: string): boolean {
  return /^\d{2}:\d{2}$/.test(value);
}

function nextCode(): string {
  const row = get<{ c: number }>("SELECT COUNT(*) AS c FROM bookings");
  let n = 1001 + (row?.c ?? 0);
  while (get<{ id: number }>("SELECT id FROM bookings WHERE code = ?", `V-${n}`)) n += 1;
  return `V-${n}`;
}

function rateTypeFor(hours: number): RateType {
  if (hours <= 4) return "hourly";
  if (hours <= 6) return "half_day";
  return "full_day";
}

function discountFor(type: CustomerType): DiscountType {
  if (type === "nonprofit") return "nonprofit";
  if (type === "member") return "member";
  return "none";
}

export async function checkSlot(input: {
  spaceId: number;
  start_date: string;
  end_date?: string;
  start_time: string;
  end_time: string;
  suggest?: number;
}): Promise<SlotCheck> {
  const empty: SlotCheck = { available: false, conflicts: [], blocks: [], alternatives: [] };
  if (!input?.spaceId || !isDate(input.start_date) || !isTime(input.start_time) || !isTime(input.end_time)) {
    return empty;
  }
  const endDate = input.end_date && isDate(input.end_date) ? input.end_date : input.start_date;
  const result = checkAvailability(input.spaceId, {
    start_date: input.start_date,
    end_date: endDate,
    start_time: input.start_time,
    end_time: input.end_time,
  });

  const alternatives: { date: string; available: boolean }[] = [];
  if (!result.available && input.suggest && input.suggest > 0) {
    const limit = Math.min(30, input.suggest);
    for (let i = 1; i <= limit && alternatives.length < 3; i++) {
      const day = addDays(input.start_date, i);
      const check = checkAvailability(input.spaceId, {
        start_date: day,
        end_date: day,
        start_time: input.start_time,
        end_time: input.end_time,
      });
      if (check.available) alternatives.push({ date: day, available: true });
    }
  }

  return { available: result.available, conflicts: result.conflicts, blocks: result.blocks, alternatives };
}

async function addToWaitlist(input: {
  space: Space;
  name: string;
  email: string;
  phone: string;
  eventName: string;
  date: string;
  startTime: string;
  endTime: string;
  notes: string;
  source: string;
}): Promise<void> {
  const existing = get<{ id: number }>(
    `SELECT id FROM waitlist WHERE lower(email) = ? AND start_date = ? AND status = 'waiting'`,
    input.email.toLowerCase(),
    input.date,
  );
  if (existing) return;
  run(
    `INSERT INTO waitlist (venue_id, space_id, name, email, phone, start_date, end_date, start_time, end_time, event_name, notes, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?)`,
    input.space.venue_id,
    input.space.id,
    input.name,
    input.email,
    input.phone,
    input.date,
    input.date,
    input.startTime,
    input.endTime,
    input.eventName,
    `${input.notes}${input.notes ? " — " : ""}Source: ${input.source}`,
    nowISO(),
  );
}

export async function submitInquiry(_prev: InquiryState, formData: FormData): Promise<InquiryState> {
  const settings = getSettings();
  const limitKey = `inquiry:${await clientIp()}`;
  if (tooManyAttempts(limitKey, INQUIRY_LIMIT)) {
    return {
      error: `Too many requests from this connection. Wait ${minutesUntilReset(limitKey)} minutes and try again, or call ${settings.org_phone}.`,
    };
  }

  const spaceId = Number(text(formData.get("space_id")));
  const eventName = text(formData.get("event_name"));
  const eventType = text(formData.get("event_type")) || "Other";
  const description = text(formData.get("description"));
  const date = text(formData.get("date"));
  const startTime = text(formData.get("start_time"));
  const endTime = text(formData.get("end_time"));
  const attendance = Number(text(formData.get("attendance")) || 0);
  const equipment = text(formData.get("setup_needs"));
  const requests = text(formData.get("requests"));
  const name = text(formData.get("name"));
  const email = text(formData.get("email"));
  const phone = text(formData.get("phone"));
  const company = text(formData.get("company"));
  const customerType = (text(formData.get("customer_type")) || "individual") as CustomerType;

  if (!spaceId) return { error: "Choose the space you want to rent." };
  if (!eventName) return { error: "Enter the name of your event." };
  if (!name) return { error: "Enter your full name." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email address." };
  if (!isDate(date)) return { error: "Choose a valid event date." };
  if (!isTime(startTime) || !isTime(endTime)) return { error: "Choose a start time and an end time." };
  if (endTime <= startTime) return { error: "The end time must be after the start time." };
  if (date < todayISO()) return { error: "Choose today or a later date." };

  const space = get<Space>("SELECT * FROM spaces WHERE id = ? AND active = 1", spaceId);
  if (!space) return { error: "That space is not available for rental." };
  const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", space.venue_id);
  if (!venue) return { error: "That venue is not available." };

  const hours = hoursBetween(startTime, endTime);
  const startStamp = new Date(`${date}T${startTime}:00`).getTime();
  const leadHours = (startStamp - Date.now()) / 3600000;
  if (settings.min_lead_hours > 0 && leadHours < settings.min_lead_hours) {
    return {
      error: `This venue asks for at least ${settings.min_lead_hours} hours of notice. Choose a later date or call ${settings.org_phone}.`,
    };
  }

  let customer = get<Customer>("SELECT * FROM customers WHERE lower(email) = ?", email.toLowerCase());
  if (!customer) {
    const info = run(
      `INSERT INTO customers (name, company, type, email, phone, address, city, state, zip, billing_name, billing_email, billing_address, tax_exempt, notes, portal_token, created_at)
       VALUES (?, ?, ?, ?, ?, '', '', '', '', ?, ?, '', 0, '', ?, ?)`,
      name,
      company,
      customerType,
      email,
      phone,
      company || name,
      email,
      token(20),
      nowISO(),
    );
    customer = get<Customer>("SELECT * FROM customers WHERE id = ?", Number(info.lastInsertRowid));
  }
  if (!customer) return { error: "The customer record could not be saved. Please try again." };

  const availability = checkAvailability(spaceId, {
    start_date: date,
    end_date: date,
    start_time: startTime,
    end_time: endTime,
  });

  if (!availability.available) {
    await addToWaitlist({
      space,
      name,
      email,
      phone,
      eventName,
      date,
      startTime,
      endTime,
      notes: requests,
      source: "Public inquiry form",
    });
    recordAttempt(limitKey, INQUIRY_WINDOW_MS);
    logActivity(null, "create", "waitlist", customer.id, `${name} — ${date} (space taken)`);
    revalidatePath("/calendar");
    return {
      ok: true,
      waitlisted: true,
      eventDate: date,
      spaceName: space.name,
      code: "",
      status: "waitlist",
    };
  }

  const rateType = rateTypeFor(hours);
  const quote = calcQuote({
    rateType,
    hours,
    days: 1,
    space,
    addons: [],
    discountType: discountFor(customer.type),
    discountValue: 0,
    taxRate: settings.tax_rate,
    taxEnabled: Boolean(settings.tax_enabled),
    customerType: customer.type,
    memberDiscount: settings.member_discount,
    nonprofitDiscount: settings.nonprofit_discount,
    cleaningFee: space.cleaning_fee,
    membershipFee: settings.membership_fee,
    pavilionHours: 0,
    pavilionRate: settings.pavilion_rate,
    pavilionMinHours: settings.pavilion_min_hours,
    avFee: settings.av_fee,
    depositPercent: settings.deposit_percent,
    depositFixed: settings.deposit_fixed,
  });

  const status = settings.auto_approve ? "approved" : "inquiry";
  const code = nextCode();

  const info = run(
    `INSERT INTO bookings (code, venue_id, space_id, customer_id, event_name, event_type, description, start_date, end_date,
      start_time, end_time, attendance, equipment, requests, status, rate_type, hours, base_amount, discount_type,
      discount_value, discount_amount, cleaning_fee, membership_fee, pavilion_hours, pavilion_rate, pavilion_amount, av_fee,
      addon_total, tax_rate, tax_amount, total_amount, deposit_amount,
      source, template_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, ?, ?)`,
    code,
    venue.id,
    space.id,
    customer.id,
    eventName,
    eventType,
    description,
    date,
    date,
    startTime,
    endTime,
    attendance,
    equipment,
    requests,
    status,
    rateType,
    hours,
    quote.base_amount,
    discountFor(customer.type),
    0,
    quote.discount_amount,
    quote.cleaning_fee,
    quote.membership_fee,
    quote.pavilion_hours,
    quote.pavilion_rate,
    quote.pavilion_amount,
    quote.av_fee,
    quote.addon_total,
    settings.tax_rate,
    quote.tax_amount,
    quote.total_amount,
    quote.deposit_amount,
    settings.default_template_id,
    nowISO(),
    nowISO(),
  );

  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", Number(info.lastInsertRowid));
  if (!booking) return { error: "The request could not be saved. Please try again." };

  try {
    await sendTemplatedEmail({
      templateKey: "inquiry_received",
      to: customer.email,
      bookingId: booking.id,
      customerId: customer.id,
      vars: templateVars(booking as Booking & Record<string, unknown>, customer, space, venue, {
        balance_cents: String(booking.total_amount),
        portal_url: `/portal/${customer.portal_token}`,
        contract_url: "",
        payment_url: "",
      }),
    });
  } catch {
    // The request is saved even when the email service is not reachable.
  }

  recordAttempt(limitKey, INQUIRY_WINDOW_MS);
  logActivity(null, "create", "booking", code, `Public inquiry — ${eventName}`);
  revalidatePath("/calendar");
  revalidatePath("/bookings");

  return {
    ok: true,
    waitlisted: false,
    code,
    eventDate: date,
    spaceName: space.name,
    status,
  };
}

export async function submitWaitlist(_prev: InquiryState, formData: FormData): Promise<InquiryState> {
  const spaceId = Number(text(formData.get("space_id")));
  const name = text(formData.get("name"));
  const email = text(formData.get("email"));
  const phone = text(formData.get("phone"));
  const eventName = text(formData.get("event_name")) || "Rental request";
  const date = text(formData.get("date"));
  const startTime = text(formData.get("start_time"));
  const endTime = text(formData.get("end_time"));
  const notes = text(formData.get("requests"));

  if (!spaceId) return { error: "Choose the space you want to rent." };
  if (!name) return { error: "Enter your full name." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email address." };
  if (!isDate(date)) return { error: "Choose a valid event date." };
  if (!isTime(startTime) || !isTime(endTime) || endTime <= startTime) {
    return { error: "Choose a valid start time and end time." };
  }

  const limitKey = `waitlist:${await clientIp()}`;
  if (tooManyAttempts(limitKey, INQUIRY_LIMIT)) {
    return {
      error: `Too many requests from this connection. Wait ${minutesUntilReset(limitKey)} minutes and try again.`,
    };
  }

  const space = get<Space>("SELECT * FROM spaces WHERE id = ? AND active = 1", spaceId);
  if (!space) return { error: "That space is not available for rental." };

  await addToWaitlist({
    space,
    name,
    email,
    phone,
    eventName,
    date,
    startTime,
    endTime,
    notes,
    source: "Waitlist form",
  });
  recordAttempt(limitKey, INQUIRY_WINDOW_MS);
  logActivity(null, "create", "waitlist", space.id, `${name} — ${fmtDate(date)}`);
  revalidatePath("/calendar");

  return { ok: true, waitlisted: true, eventDate: date, spaceName: space.name, status: "waitlist" };
}
