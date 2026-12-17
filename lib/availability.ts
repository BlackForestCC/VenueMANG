import { all, get } from "./db";
import type { Block, Booking } from "./types";

export const BLOCKING_STATUSES = ["pending", "approved", "confirmed", "completed"];

export interface Slot {
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  excludeBookingId?: number;
  includeSetup?: boolean;
}

function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

function timesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function bookingConflicts(
  spaceId: number,
  slot: Slot,
  extra?: { start_time: string; end_time: string; setup_minutes: number; cleanup_minutes: number },
): Booking[] {
  const rows = all<Booking>(
    `SELECT * FROM bookings
     WHERE space_id = ?
       AND status IN ('pending','approved','confirmed','completed')
       ${slot.excludeBookingId ? "AND id <> ?" : ""}`,
    ...(slot.excludeBookingId ? [spaceId, slot.excludeBookingId] : [spaceId]),
  );
  return rows.filter((b) => {
    if (!rangesOverlap(slot.start_date, slot.end_date, b.start_date, b.end_date)) return false;
    const sameDay = b.start_date === b.end_date && slot.start_date === slot.end_date;
    if (!sameDay) return true;
    const aStart = toMinutes(extra?.start_time ?? slot.start_time) - (extra?.setup_minutes ?? 0);
    const aEnd = toMinutes(extra?.end_time ?? slot.end_time) + (extra?.cleanup_minutes ?? 0);
    const bStart = toMinutes(b.start_time) - (b.setup_minutes ?? 0);
    const bEnd = toMinutes(b.end_time) + (b.cleanup_minutes ?? 0);
    return timesOverlap(aStart, aEnd, bStart, bEnd);
  });
}

export function blockConflicts(spaceId: number, slot: Slot): Block[] {
  const rows = all<Block>(
    `SELECT * FROM blocks
     WHERE (space_id = ? OR space_id IS NULL)
       AND start_date <= ? AND end_date >= ?`,
    spaceId,
    slot.end_date,
    slot.start_date,
  );
  return rows.filter((b) => {
    if (!rangesOverlap(slot.start_date, slot.end_date, b.start_date, b.end_date)) return false;
    const sameDay = b.start_date === b.end_date && slot.start_date === slot.end_date;
    if (!sameDay) return true;
    return timesOverlap(toMinutes(slot.start_time), toMinutes(slot.end_time), toMinutes(b.start_time), toMinutes(b.end_time));
  });
}

export function checkAvailability(spaceId: number, slot: Slot): {
  available: boolean;
  conflicts: { code: string; event_name: string; start_date: string; start_time: string; end_time: string }[];
  blocks: { title: string; start_date: string; end_date: string }[];
} {
  const conflicts = bookingConflicts(spaceId, slot);
  const blocks = blockConflicts(spaceId, slot);
  return {
    available: conflicts.length === 0 && blocks.length === 0,
    conflicts: conflicts.map((b) => ({
      code: b.code,
      event_name: b.event_name,
      start_date: b.start_date,
      start_time: b.start_time,
      end_time: b.end_time,
    })),
    blocks: blocks.map((b) => ({ title: b.title, start_date: b.start_date, end_date: b.end_date })),
  };
}

export function bookingsBetween(start: string, end: string, spaceId?: number): Booking[] {
  const sql = `SELECT * FROM bookings
    WHERE start_date <= ? AND end_date >= ?
    ${spaceId ? "AND space_id = ?" : ""}
    ORDER BY start_date, start_time`;
  return spaceId ? all<Booking>(sql, end, start, spaceId) : all<Booking>(sql, end, start);
}

export function blocksBetween(start: string, end: string): Block[] {
  return all<Block>("SELECT * FROM blocks WHERE start_date <= ? AND end_date >= ? ORDER BY start_date", end, start);
}

export function monthLoad(start: string, end: string): Record<string, number> {
  const rows = all<{ start_date: string; end_date: string }>(
    "SELECT start_date, end_date FROM bookings WHERE status IN ('confirmed','approved','completed') AND start_date <= ? AND end_date >= ?",
    end,
    start,
  );
  const out: Record<string, number> = {};
  for (const r of rows) {
    let cur = r.start_date < start ? start : r.start_date;
    while (cur <= r.end_date && cur <= end) {
      out[cur] = (out[cur] ?? 0) + 1;
      const d = new Date(cur + "T12:00:00");
      d.setDate(d.getDate() + 1);
      cur = d.toISOString().slice(0, 10);
    }
  }
  return out;
}

export function spaceById(id: number) {
  return get("SELECT * FROM spaces WHERE id = ?", id);
}
