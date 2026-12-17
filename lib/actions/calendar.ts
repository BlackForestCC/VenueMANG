"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { get, run } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { bookingConflicts } from "@/lib/availability";
import { fmtTime, nowISO, todayISO } from "@/lib/utils";

function text(value: FormDataEntryValue | null): string {
  return String(value ?? "").trim();
}

function fail(formData: FormData, message: string): never {
  const to = text(formData.get("return_to")) || "/calendar";
  const sep = to.includes("?") ? "&" : "?";
  redirect(`${to}${sep}error=${encodeURIComponent(message)}`);
}

function done(formData: FormData, message: string): never {
  const to = text(formData.get("return_to")) || "/calendar";
  const sep = to.includes("?") ? "&" : "?";
  redirect(`${to}${sep}success=${encodeURIComponent(message)}`);
}

export async function createBlock(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") fail(formData, "Your role cannot add blocks.");

  const title = text(formData.get("title"));
  const reason = text(formData.get("reason"));
  const venueId = Number(text(formData.get("venue_id")));
  const spaceRaw = text(formData.get("space_id"));
  const spaceId = spaceRaw ? Number(spaceRaw) : null;
  const startDate = text(formData.get("start_date"));
  const endDate = text(formData.get("end_date")) || startDate;
  const startTime = text(formData.get("start_time")) || "00:00";
  const endTime = text(formData.get("end_time")) || "23:59";

  if (!title) fail(formData, "Enter a title for the block.");
  if (!venueId) fail(formData, "Choose a venue.");
  if (!startDate) fail(formData, "Choose a start date.");
  if (endDate < startDate) fail(formData, "The end date must be on or after the start date.");
  if (endDate === startDate && endTime <= startTime) {
    fail(formData, "The end time must be after the start time on a single day.");
  }
  if (startDate < todayISO() && endDate < todayISO()) {
    fail(formData, "Past dates cannot be blocked.");
  }

  if (spaceId) {
    const space = get<{ id: number; name: string }>("SELECT id, name FROM spaces WHERE id = ?", spaceId);
    if (!space) fail(formData, "That space does not exist.");
    const conflicts = bookingConflicts(spaceId, {
      start_date: startDate,
      end_date: endDate,
      start_time: startTime,
      end_time: endTime,
    });
    if (conflicts.length > 0) {
      const c = conflicts[0];
      fail(
        formData,
        `${space.name} already has "${c.event_name}" (${c.code}) on ${c.start_date} from ${fmtTime(c.start_time)} to ${fmtTime(c.end_time)}. Choose another time or space.`,
      );
    }
  }

  const info = run(
    `INSERT INTO blocks (venue_id, space_id, title, reason, start_date, end_date, start_time, end_time, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    venueId,
    spaceId,
    title,
    reason,
    startDate,
    endDate,
    startTime,
    endTime,
    user.id,
    nowISO(),
  );

  logActivity(user, "create", "block", String(info.lastInsertRowid), `${title} (${startDate} to ${endDate})`);
  revalidatePath("/calendar");
  done(formData, `Block "${title}" added.`);
}

export async function deleteBlock(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") fail(formData, "Your role cannot remove blocks.");

  const id = Number(text(formData.get("id")));
  if (!id) fail(formData, "Block not found.");
  const block = get<{ title: string }>("SELECT title FROM blocks WHERE id = ?", id);
  if (!block) fail(formData, "That block no longer exists.");

  run("DELETE FROM blocks WHERE id = ?", id);
  logActivity(user, "delete", "block", id, block.title);
  revalidatePath("/calendar");
  done(formData, `Block "${block.title}" removed.`);
}

export async function createWaitlistEntry(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") fail(formData, "Your role cannot add waitlist entries.");

  const name = text(formData.get("name"));
  const email = text(formData.get("email"));
  const phone = text(formData.get("phone"));
  const venueId = Number(text(formData.get("venue_id")));
  const spaceRaw = text(formData.get("space_id"));
  const spaceId = spaceRaw ? Number(spaceRaw) : null;
  const startDate = text(formData.get("start_date"));
  const endDate = text(formData.get("end_date")) || startDate;
  const startTime = text(formData.get("start_time")) || "09:00";
  const endTime = text(formData.get("end_time")) || "17:00";
  const eventName = text(formData.get("event_name"));
  const notes = text(formData.get("notes"));

  if (!name) fail(formData, "Enter a name for the waitlist entry.");
  if (!name && !email) fail(formData, "Enter at least an email address.");
  if (!venueId) fail(formData, "Choose a venue.");
  if (!startDate) fail(formData, "Choose a date.");

  const info = run(
    `INSERT INTO waitlist (venue_id, space_id, name, email, phone, start_date, end_date, start_time, end_time, event_name, notes, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?)`,
    venueId,
    spaceId,
    name,
    email,
    phone,
    startDate,
    endDate,
    startTime,
    endTime,
    eventName,
    notes,
    nowISO(),
  );

  logActivity(user, "create", "waitlist", String(info.lastInsertRowid), `${name} — ${startDate}`);
  revalidatePath("/calendar");
  done(formData, `${name} added to the waitlist for ${startDate}.`);
}

export async function setWaitlistStatus(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") fail(formData, "Your role cannot change the waitlist.");
  const id = Number(text(formData.get("id")));
  const status = text(formData.get("status"));
  if (!id || !["waiting", "contacted", "booked", "closed"].includes(status)) {
    fail(formData, "That waitlist change is not valid.");
  }
  run("UPDATE waitlist SET status = ? WHERE id = ?", status, id);
  logActivity(user, "update", "waitlist", id, `Status set to ${status}`);
  revalidatePath("/calendar");
  done(formData, `Waitlist entry marked ${status}.`);
}

export async function deleteWaitlistEntry(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") fail(formData, "Your role cannot remove waitlist entries.");
  const id = Number(text(formData.get("id")));
  if (!id) fail(formData, "Waitlist entry not found.");
  run("DELETE FROM waitlist WHERE id = ?", id);
  logActivity(user, "delete", "waitlist", id, "Removed from waitlist");
  revalidatePath("/calendar");
  done(formData, "Waitlist entry removed.");
}
