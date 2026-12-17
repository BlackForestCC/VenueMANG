"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { all, get, run, tx } from "@/lib/db";
import { getSessionUser, requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { getSettings } from "@/lib/settings";
import { calcQuote } from "@/lib/pricing";
import { blockConflicts, bookingConflicts } from "@/lib/availability";
import { sendTemplatedEmail, templateVars } from "@/lib/email";
import { bookingMoney } from "@/lib/money";
import { addDays, fmtDate, hoursBetween, nowISO, parseMoneyToCents, token } from "@/lib/utils";
import type {
  Addon,
  Booking,
  BookingStatus,
  Customer,
  CustomerType,
  DiscountType,
  RateType,
  Space,
  Venue,
} from "@/lib/types";

export interface FormState {
  error?: string;
}

const str = (fd: FormData, key: string, fallback = "") => String(fd.get(key) ?? fallback).trim();
const num = (fd: FormData, key: string, fallback = 0) => {
  const v = Number(fd.get(key));
  return Number.isFinite(v) ? v : fallback;
};

function publicBase(): string {
  const settings = getSettings();
  return (process.env.PUBLIC_BASE_URL || settings.portal_base_url || "http://localhost:3000").replace(/\/$/, "");
}

function nextCode(): string {
  const row = get<{ n: number }>(
    "SELECT COALESCE(MAX(CAST(SUBSTR(code, 3) AS INTEGER)), 1000) AS n FROM bookings",
  );
  return `V-${(row?.n ?? 1000) + 1}`;
}

function findOrCreateCustomer(fd: FormData): number {
  const existing = num(fd, "customer_id");
  if (existing > 0) return existing;

  const name = str(fd, "new_customer_name");
  const email = str(fd, "new_customer_email");
  if (!name) throw new Error("Enter the customer name.");
  const match = email
    ? get<Customer>("SELECT * FROM customers WHERE lower(email) = ?", email.toLowerCase())
    : undefined;
  if (match) return match.id;

  const type = (str(fd, "new_customer_type", "individual") || "individual") as CustomerType;
  const info = run(
    `INSERT INTO customers (name, company, type, email, phone, address, city, state, zip, billing_name, billing_email, billing_address, tax_exempt, notes, portal_token, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, '', ?, ?)`,
    name,
    str(fd, "new_customer_company"),
    type,
    email,
    str(fd, "new_customer_phone"),
    str(fd, "new_customer_address"),
    str(fd, "new_customer_city"),
    str(fd, "new_customer_state"),
    str(fd, "new_customer_zip"),
    str(fd, "new_customer_company") || name,
    email,
    token(24),
    nowISO(),
  );
  return Number(info.lastInsertRowid);
}

interface BookingInput {
  spaceId: number;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  setup: number;
  cleanup: number;
  excludeId?: number;
}

function slotProblem(input: BookingInput): string | null {
  const slot = {
    start_date: input.startDate,
    end_date: input.endDate,
    start_time: input.startTime,
    end_time: input.endTime,
    excludeBookingId: input.excludeId,
  };
  const conflicts = bookingConflicts(input.spaceId, slot, {
    start_time: input.startTime,
    end_time: input.endTime,
    setup_minutes: input.setup,
    cleanup_minutes: input.cleanup,
  });
  if (conflicts.length > 0) {
    const first = conflicts[0];
    return `${first.code} already holds the room from ${first.start_time} to ${first.end_time} on ${fmtDate(first.start_date)}.`;
  }
  const blocks = blockConflicts(input.spaceId, slot);
  if (blocks.length > 0) {
    return `The space is blocked for "${blocks[0].title}" on ${fmtDate(blocks[0].start_date)}.`;
  }
  return null;
}

function selectedAddons(fd: FormData): { id: number; name: string; qty: number; unitPrice: number }[] {
  const rows = all<Addon>("SELECT * FROM addons WHERE active = 1");
  return rows
    .filter((a) => fd.get(`addon_${a.id}`) !== null)
    .map((a) => ({
      id: a.id,
      name: a.name,
      qty: Math.max(1, num(fd, `addon_qty_${a.id}`, 1)),
      unitPrice: a.price,
    }));
}

function quoteFor(booking: Booking): {
  space: Space;
  customer: Customer;
  quote: ReturnType<typeof calcQuote>;
} {
  const space = get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id)!;
  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id)!;
  const settings = getSettings();
  const addons = all<{ qty: number; unit_price: number }>(
    "SELECT qty, unit_price FROM booking_addons WHERE booking_id = ?",
    booking.id,
  );
  const days = Math.max(
    1,
    Math.round(
      (new Date(booking.end_date + "T12:00:00").getTime() -
        new Date(booking.start_date + "T12:00:00").getTime()) /
        86400000,
    ) + 1,
  );
  const quote = calcQuote({
    rateType: booking.rate_type,
    hours: hoursBetween(booking.start_time, booking.end_time),
    days,
    space,
    addons: addons.map((a) => ({ qty: a.qty, unitPrice: a.unit_price })),
    discountType: booking.discount_type,
    discountValue: booking.discount_value,
    taxRate: settings.tax_rate,
    taxEnabled: settings.tax_enabled === 1 && booking.tax_rate >= 0 && customer.tax_exempt === 0,
    customerType: customer.type,
    memberDiscount: settings.member_discount,
    nonprofitDiscount: settings.nonprofit_discount,
    cleaningFee: booking.cleaning_fee >= 0 ? booking.cleaning_fee : space.cleaning_fee,
    membershipFee: booking.membership_fee,
    pavilionHours: booking.pavilion_hours,
    pavilionRate: booking.pavilion_rate || settings.pavilion_rate,
    pavilionMinHours: settings.pavilion_min_hours,
    avFee: booking.av_fee,
    securityDeposit: booking.deposit_amount,
    depositPercent: settings.deposit_percent,
    depositFixed: settings.deposit_fixed,
  });
  return { space, customer, quote };
}

function recalc(bookingId: number, opts: { securityDeposit?: number; taxRate?: number; taxEnabled?: boolean } = {}): void {
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", bookingId);
  if (!booking) return;
  const { space, customer, quote } = quoteFor(booking);
  const settings = getSettings();
  const taxRate = opts.taxRate ?? (booking.tax_rate > 0 ? booking.tax_rate : settings.tax_rate);
  const taxEnabled = opts.taxEnabled ?? settings.tax_enabled === 1;
  const hours = hoursBetween(booking.start_time, booking.end_time);
  const days = Math.max(
    1,
    Math.round(
      (new Date(booking.end_date + "T12:00:00").getTime() -
        new Date(booking.start_date + "T12:00:00").getTime()) /
        86400000,
    ) + 1,
  );
  const fresh = calcQuote({
    rateType: booking.rate_type,
    hours,
    days,
    space,
    addons: all<{ qty: number; unit_price: number }>(
      "SELECT qty, unit_price FROM booking_addons WHERE booking_id = ?",
      bookingId,
    ).map((a) => ({ qty: a.qty, unitPrice: a.unit_price })),
    discountType: booking.discount_type,
    discountValue: booking.discount_value,
    taxRate,
    taxEnabled: taxEnabled && customer.tax_exempt === 0,
    customerType: customer.type,
    memberDiscount: settings.member_discount,
    nonprofitDiscount: settings.nonprofit_discount,
    cleaningFee: booking.cleaning_fee,
    membershipFee: booking.membership_fee,
    pavilionHours: booking.pavilion_hours,
    pavilionRate: booking.pavilion_rate || settings.pavilion_rate,
    pavilionMinHours: settings.pavilion_min_hours,
    avFee: booking.av_fee,
    securityDeposit: opts.securityDeposit ?? booking.deposit_amount,
    depositPercent: settings.deposit_percent,
    depositFixed: settings.deposit_fixed,
  });
  run(
    `UPDATE bookings SET base_amount = ?, discount_amount = ?, cleaning_fee = ?, membership_fee = ?, pavilion_hours = ?, pavilion_rate = ?,
       pavilion_amount = ?, av_fee = ?, addon_total = ?, tax_rate = ?, tax_amount = ?,
       total_amount = ?, deposit_amount = ?, hours = ?, updated_at = ? WHERE id = ?`,
    fresh.base_amount,
    fresh.discount_amount,
    fresh.cleaning_fee,
    fresh.membership_fee,
    fresh.pavilion_hours,
    fresh.pavilion_rate,
    fresh.pavilion_amount,
    fresh.av_fee,
    fresh.addon_total,
    taxEnabled ? taxRate : 0,
    fresh.tax_amount,
    fresh.total_amount,
    fresh.deposit_amount,
    fresh.hours,
    nowISO(),
    bookingId,
  );
  void quote;
}

async function emailFor(bookingId: number, templateKey: string, extra: Record<string, string> = {}): Promise<void> {
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", bookingId);
  if (!booking) return;
  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id);
  const space = get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id);
  const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id);
  if (!customer?.email || !space || !venue) return;
  const money = bookingMoney(bookingId);
  const base = publicBase();
  const portal = `${base}/portal/${customer.portal_token}`;
  const vars = templateVars(booking as unknown as Booking & Record<string, unknown>, customer, space, venue, {
    balance_cents: String(money.balance),
    contract_url: `${portal}#contract`,
    portal_url: portal,
    payment_url: `${portal}#payments`,
    ...extra,
  });
  await sendTemplatedEmail({
    templateKey,
    to: customer.email,
    bookingId,
    customerId: customer.id,
    vars,
  });
}

export async function createBooking(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await getSessionUser();
  if (!user) return { error: "Please sign in again." };
  if (user.role === "viewer") return { error: "Your role cannot create bookings." };

  const settings = getSettings();
  const spaceId = num(fd, "space_id");
  const space = spaceId ? get<Space>("SELECT * FROM spaces WHERE id = ?", spaceId) : undefined;
  if (!space) return { error: "Choose a room or space." };

  const eventName = str(fd, "event_name");
  if (!eventName) return { error: "Enter an event name." };

  const startDate = str(fd, "start_date");
  if (!startDate) return { error: "Choose a rental date." };
  const endDate = str(fd, "end_date") || startDate;
  if (endDate < startDate) return { error: "The end date cannot be before the start date." };
  const startTime = str(fd, "start_time", "09:00");
  const endTime = str(fd, "end_time", "17:00");
  if (hoursBetween(startTime, endTime) <= 0) return { error: "The end time must be after the start time." };

  const setup = num(fd, "setup_minutes", 30);
  const cleanup = num(fd, "cleanup_minutes", 30);
  const repeatWeeks = Math.max(1, Math.min(52, num(fd, "repeat_weeks", 1)));

  let customerId: number;
  try {
    customerId = findOrCreateCustomer(fd);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "The customer could not be saved." };
  }

  const dates: string[] = [];
  for (let i = 0; i < repeatWeeks; i++) dates.push(addDays(startDate, i * 7));

  const problems: string[] = [];
  for (const date of dates) {
    const problem = slotProblem({
      spaceId,
      startDate: date,
      endDate: endDate === startDate ? date : addDays(date, Math.round((new Date(endDate + "T12:00:00").getTime() - new Date(startDate + "T12:00:00").getTime()) / 86400000)),
      startTime,
      endTime,
      setup,
      cleanup,
    });
    if (problem) problems.push(`${fmtDate(date)}: ${problem}`);
  }
  if (problems.length > 0) {
    return {
      error:
        problems.length === 1
          ? problems[0]
          : `These dates clash with other bookings:\n${problems.join("\n")}`,
    };
  }

  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", customerId)!;
  const addons = selectedAddons(fd);
  const rateType = (str(fd, "rate_type", "full_day") || "full_day") as RateType;
  const discountType = (str(fd, "discount_type", "none") || "none") as DiscountType;
  const discountValue =
    discountType === "custom_amount" ? parseMoneyToCents(fd.get("discount_amount")) : num(fd, "discount_percent");
  const securityDeposit = parseMoneyToCents(fd.get("security_deposit"));
  const membershipFee = fd.has("membership_fee") ? parseMoneyToCents(fd.get("membership_fee")) : settings.membership_fee;
  const avFee = fd.has("av_fee") ? parseMoneyToCents(fd.get("av_fee")) : settings.av_fee;
  const pavilionHours = Math.max(0, num(fd, "pavilion_hours"));
  const days = Math.max(
    1,
    Math.round((new Date(endDate + "T12:00:00").getTime() - new Date(startDate + "T12:00:00").getTime()) / 86400000) + 1,
  );

  const quote = calcQuote({
    rateType,
    hours: hoursBetween(startTime, endTime),
    days,
    space,
    addons: addons.map((a) => ({ qty: a.qty, unitPrice: a.unitPrice })),
    discountType,
    discountValue,
    taxRate: settings.tax_rate,
    taxEnabled: settings.tax_enabled === 1 && customer.tax_exempt === 0,
    customerType: customer.type,
    memberDiscount: settings.member_discount,
    nonprofitDiscount: settings.nonprofit_discount,
    cleaningFee: parseMoneyToCents(fd.get("cleaning_fee")) || space.cleaning_fee,
    membershipFee,
    pavilionHours,
    pavilionRate: settings.pavilion_rate,
    pavilionMinHours: settings.pavilion_min_hours,
    avFee,
    securityDeposit: securityDeposit || undefined,
    depositPercent: settings.deposit_percent,
    depositFixed: settings.deposit_fixed,
  });

  const status: BookingStatus = settings.auto_approve === 1 ? "pending" : "inquiry";
  const createdIds: number[] = [];

  tx(() => {
    for (const date of dates) {
      const offset = Math.round((new Date(endDate + "T12:00:00").getTime() - new Date(startDate + "T12:00:00").getTime()) / 86400000);
      const occurrenceEnd = addDays(date, offset);
      const info = run(
        `INSERT INTO bookings (code, venue_id, space_id, customer_id, event_name, event_type, description, start_date, end_date,
          start_time, end_time, setup_minutes, cleanup_minutes, attendance, room_config, tables_qty, chairs_qty, kitchen, equipment,
          accommodations, requests, status, rate_type, hours, base_amount, discount_type, discount_value, discount_amount,
          cleaning_fee, membership_fee, pavilion_hours, pavilion_rate, pavilion_amount, av_fee, addon_total, tax_rate, tax_amount, total_amount, deposit_amount, coordinator_id, internal_notes,
          source, template_id, contract_id, created_at, updated_at, canceled_at, cancellation_reason, created_by)
         VALUES (${Array(41).fill("?").join(", ")}, 'internal', ?, NULL, ?, ?, NULL, '', ?)`,
        nextCode(),
        space.venue_id,
        space.id,
        customerId,
        eventName,
        str(fd, "event_type"),
        str(fd, "description"),
        date,
        occurrenceEnd,
        startTime,
        endTime,
        setup,
        cleanup,
        num(fd, "attendance"),
        str(fd, "room_config"),
        num(fd, "tables_qty"),
        num(fd, "chairs_qty"),
        fd.get("kitchen") !== null ? 1 : 0,
        str(fd, "equipment"),
        str(fd, "accommodations"),
        str(fd, "requests"),
        status,
        rateType,
        quote.hours,
        quote.base_amount,
        discountType,
        discountValue,
        quote.discount_amount,
        quote.cleaning_fee,
        quote.membership_fee,
        quote.pavilion_hours,
        quote.pavilion_rate,
        quote.pavilion_amount,
        quote.av_fee,
        quote.addon_total,
        settings.tax_enabled === 1 ? settings.tax_rate : 0,
        quote.tax_amount,
        quote.total_amount,
        quote.deposit_amount,
        num(fd, "coordinator_id") || null,
        str(fd, "internal_notes"),
        settings.default_template_id || null,
        nowISO(),
        nowISO(),
        user.id,
      );
      const bookingId = Number(info.lastInsertRowid);
      for (const a of addons) {
        run(
          "INSERT INTO booking_addons (booking_id, addon_id, name, qty, unit_price) VALUES (?, ?, ?, ?, ?)",
          bookingId,
          a.id,
          a.name,
          a.qty,
          a.unitPrice,
        );
      }
      createdIds.push(bookingId);
    }
  });

  for (const id of createdIds) {
    logActivity(
      user,
      "create",
      "booking",
      id,
      `Created ${eventName} (${createdIds.length > 1 ? "recurring booking" : "booking"})`,
    );
    await emailFor(id, "inquiry_received");
  }

  revalidatePath("/bookings");
  revalidatePath("/dashboard");
  redirect(createdIds.length > 1 ? `/bookings?tab=upcoming&notice=recurring` : `/bookings/${createdIds[0]}?notice=created`);
}

export async function updateBooking(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = num(fd, "booking_id");
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", id);
  if (!booking || user.role === "viewer") {
    redirect(`/bookings/${id}?error=${encodeURIComponent("You cannot change this booking.")}`);
  }

  const spaceId = num(fd, "space_id", booking.space_id);
  const startDate = str(fd, "start_date", booking.start_date);
  const endDate = str(fd, "end_date", booking.end_date) || startDate;
  const startTime = str(fd, "start_time", booking.start_time);
  const endTime = str(fd, "end_time", booking.end_time);
  const setup = num(fd, "setup_minutes", booking.setup_minutes);
  const cleanup = num(fd, "cleanup_minutes", booking.cleanup_minutes);

  if (hoursBetween(startTime, endTime) <= 0) {
    redirect(`/bookings/${id}?error=${encodeURIComponent("The end time must be after the start time.")}`);
  }

  const problem = slotProblem({
    spaceId,
    startDate,
    endDate,
    startTime,
    endTime,
    setup,
    cleanup,
    excludeId: id,
  });
  if (problem) {
    redirect(`/bookings/${id}?error=${encodeURIComponent(problem)}`);
  }

  const space = get<Space>("SELECT * FROM spaces WHERE id = ?", spaceId)!;
  run(
    `UPDATE bookings SET venue_id = ?, space_id = ?, event_name = ?, event_type = ?, description = ?, start_date = ?, end_date = ?,
       start_time = ?, end_time = ?, setup_minutes = ?, cleanup_minutes = ?, attendance = ?, room_config = ?, tables_qty = ?,
       chairs_qty = ?, kitchen = ?, equipment = ?, accommodations = ?, requests = ?, coordinator_id = ?, internal_notes = ?,
       updated_at = ? WHERE id = ?`,
    space.venue_id,
    spaceId,
    str(fd, "event_name", booking.event_name),
    str(fd, "event_type"),
    str(fd, "description"),
    startDate,
    endDate,
    startTime,
    endTime,
    setup,
    cleanup,
    num(fd, "attendance"),
    str(fd, "room_config"),
    num(fd, "tables_qty"),
    num(fd, "chairs_qty"),
    fd.get("kitchen") !== null ? 1 : 0,
    str(fd, "equipment"),
    str(fd, "accommodations"),
    str(fd, "requests"),
    num(fd, "coordinator_id") || null,
    str(fd, "internal_notes"),
    nowISO(),
    id,
  );
  const hours = hoursBetween(startTime, endTime);
  run("UPDATE bookings SET hours = ? WHERE id = ?", hours, id);
  recalc(id);
  logActivity(user, "update", "booking", id, "Event details updated");
  revalidatePath(`/bookings/${id}`);
  revalidatePath("/bookings");
  redirect(`/bookings/${id}?notice=saved`);
}

export async function updateBookingPricing(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = num(fd, "booking_id");
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", id);
  if (!booking || user.role === "viewer") {
    redirect(`/bookings/${id}?error=${encodeURIComponent("You cannot change this booking.")}`);
  }

  const rateType = (str(fd, "rate_type", booking.rate_type) || booking.rate_type) as RateType;
  const discountType = (str(fd, "discount_type", "none") || "none") as DiscountType;
  const discountValue =
    discountType === "custom_amount"
      ? parseMoneyToCents(fd.get("discount_amount"))
      : num(fd, "discount_percent");
  const securityDeposit = parseMoneyToCents(fd.get("security_deposit"));
  const cleaningFee = parseMoneyToCents(fd.get("cleaning_fee"));
  const membershipFee = fd.has("membership_fee") ? parseMoneyToCents(fd.get("membership_fee")) : booking.membership_fee;
  const avFee = fd.has("av_fee") ? parseMoneyToCents(fd.get("av_fee")) : booking.av_fee;
  const pavilionHours = fd.has("pavilion_hours") ? Math.max(0, num(fd, "pavilion_hours")) : booking.pavilion_hours;
  const settings = getSettings();

  tx(() => {
    run(
      `UPDATE bookings SET rate_type = ?, discount_type = ?, discount_value = ?, cleaning_fee = ?, membership_fee = ?,
        pavilion_hours = ?, pavilion_rate = ?, av_fee = ?, deposit_amount = ?,
        tax_rate = ?, updated_at = ? WHERE id = ?`,
      rateType,
      discountType,
      discountValue,
      cleaningFee,
      membershipFee,
      pavilionHours,
      booking.pavilion_rate || settings.pavilion_rate,
      avFee,
      securityDeposit,
      booking.tax_rate,
      nowISO(),
      id,
    );
    run("DELETE FROM booking_addons WHERE booking_id = ?", id);
    for (const a of selectedAddons(fd)) {
      run(
        "INSERT INTO booking_addons (booking_id, addon_id, name, qty, unit_price) VALUES (?, ?, ?, ?, ?)",
        id,
        a.id,
        a.name,
        a.qty,
        a.unitPrice,
      );
    }
    recalc(id);
  });

  logActivity(user, "update", "booking", id, "Pricing updated");
  revalidatePath(`/bookings/${id}`);
  revalidatePath("/bookings");
  redirect(`/bookings/${id}?notice=pricing`);
}

export async function setBookingStatus(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = num(fd, "booking_id");
  const status = str(fd, "status") as BookingStatus;
  const reason = str(fd, "reason");
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", id);
  if (!booking || user.role === "viewer") {
    redirect(`/bookings/${id}?error=${encodeURIComponent("You cannot change this booking.")}`);
  }
  if (!["inquiry", "pending", "approved", "confirmed", "completed", "canceled", "declined"].includes(status)) {
    redirect(`/bookings/${id}?error=${encodeURIComponent("Unknown status.")}`);
  }

  if (status === "confirmed" || status === "approved") {
    const problem = slotProblem({
      spaceId: booking.space_id,
      startDate: booking.start_date,
      endDate: booking.end_date,
      startTime: booking.start_time,
      endTime: booking.end_time,
      setup: booking.setup_minutes,
      cleanup: booking.cleanup_minutes,
      excludeId: id,
    });
    if (problem) {
      redirect(`/bookings/${id}?error=${encodeURIComponent(problem)}`);
    }
  }

  const now = nowISO();
  run(
    "UPDATE bookings SET status = ?, updated_at = ?, canceled_at = ?, cancellation_reason = ? WHERE id = ?",
    status,
    now,
    status === "canceled" ? now : booking.canceled_at,
    status === "canceled" ? reason : booking.cancellation_reason,
    id,
  );

  const contract = booking.contract_id
    ? get<{ status: string }>("SELECT status FROM contracts WHERE id = ?", booking.contract_id)
    : undefined;
  const signed = contract?.status === "signed";

  logActivity(user, "status", "booking", id, `Status changed from ${booking.status} to ${status}${reason ? ` — ${reason}` : ""}`);

  if (status === "pending") await emailFor(id, "inquiry_received");
  if (status === "approved") await emailFor(id, "booking_approved");
  if (status === "confirmed") await emailFor(id, "booking_confirmed");
  if (status === "completed") await emailFor(id, "post_event");

  revalidatePath("/bookings");
  revalidatePath(`/bookings/${id}`);
  revalidatePath("/dashboard");

  if (status === "confirmed" && !signed) {
    redirect(`/bookings/${id}?notice=confirmed-unsigned`);
  }
  redirect(`/bookings/${id}?notice=status`);
}

export async function addBookingNote(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = num(fd, "booking_id");
  const note = str(fd, "note");
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", id);
  if (!booking || user.role === "viewer" || !note) {
    redirect(`/bookings/${id}?error=${encodeURIComponent("The note could not be saved.")}`);
  }
  const stamped = `[${new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} — ${user.name}] ${note}`;
  run(
    "UPDATE bookings SET internal_notes = ?, updated_at = ? WHERE id = ?",
    booking.internal_notes ? `${booking.internal_notes}\n${stamped}` : stamped,
    nowISO(),
    id,
  );
  logActivity(user, "note", "booking", id, note.slice(0, 140));
  revalidatePath(`/bookings/${id}`);
  redirect(`/bookings/${id}?notice=note`);
}

export async function resendBookingEmail(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = num(fd, "booking_id");
  const templateKey = str(fd, "template_key");
  if (user.role === "viewer" || !templateKey) {
    redirect(`/bookings/${id}?error=${encodeURIComponent("Your role cannot send messages.")}`);
  }
  await emailFor(id, templateKey, { sent_by: user.name });
  logActivity(user, "email", "booking", id, `Sent ${templateKey}`);
  revalidatePath(`/bookings/${id}`);
  redirect(`/bookings/${id}?notice=email`);
}

export async function approveChangeRequest(fd: FormData): Promise<void> {
  const user = await requireUser();
  const requestId = num(fd, "request_id");
  const response = str(fd, "response");
  if (user.role === "viewer") {
    redirect(`/bookings?tab=requests&error=${encodeURIComponent("Your role cannot approve requests.")}`);
  }
  const row = get<{ booking_id: number }>("SELECT booking_id FROM change_requests WHERE id = ?", requestId);
  run(
    "UPDATE change_requests SET status = 'approved', response = ?, resolved_at = ? WHERE id = ?",
    response,
    nowISO(),
    requestId,
  );
  logActivity(user, "approve", "change_request", requestId, `Approved change for booking ${row?.booking_id ?? ""}`);
  revalidatePath("/bookings");
  revalidatePath("/dashboard");
  redirect("/bookings?tab=requests&notice=request");
}

export async function declineChangeRequest(fd: FormData): Promise<void> {
  const user = await requireUser();
  const requestId = num(fd, "request_id");
  const response = str(fd, "response");
  if (user.role === "viewer") {
    redirect(`/bookings?tab=requests&error=${encodeURIComponent("Your role cannot decline requests.")}`);
  }
  run(
    "UPDATE change_requests SET status = 'declined', response = ?, resolved_at = ? WHERE id = ?",
    response,
    nowISO(),
    requestId,
  );
  logActivity(user, "decline", "change_request", requestId, response.slice(0, 140));
  revalidatePath("/bookings");
  redirect("/bookings?tab=requests&notice=request");
}

export async function updateWaitlistStatus(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = num(fd, "waitlist_id");
  const status = str(fd, "status", "waiting");
  if (user.role === "viewer") {
    redirect(`/bookings?tab=waitlist&error=${encodeURIComponent("Your role cannot change the waitlist.")}`);
  }
  run("UPDATE waitlist SET status = ? WHERE id = ?", status, id);
  logActivity(user, "update", "waitlist", id, `Status changed to ${status}`);
  revalidatePath("/bookings");
  redirect("/bookings?tab=waitlist&notice=waitlist");
}
