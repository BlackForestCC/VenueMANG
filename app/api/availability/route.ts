import { NextResponse } from "next/server";
import { checkAvailability } from "@/lib/availability";
import { todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const spaceId = Number(url.searchParams.get("spaceId"));
  const startDate = url.searchParams.get("start_date") || todayISO();
  const endDate = url.searchParams.get("end_date") || startDate;
  const startTime = url.searchParams.get("start_time") || "09:00";
  const endTime = url.searchParams.get("end_time") || "17:00";
  const exclude = Number(url.searchParams.get("exclude"));

  if (!Number.isInteger(spaceId) || spaceId <= 0) {
    return NextResponse.json({ error: "spaceId is required" }, { status: 400 });
  }
  if (endDate < startDate) {
    return NextResponse.json({ available: false, conflicts: [], blocks: [], error: "End date is before the start date." });
  }

  const result = checkAvailability(spaceId, {
    start_date: startDate,
    end_date: endDate,
    start_time: startTime,
    end_time: endTime,
    excludeBookingId: Number.isInteger(exclude) && exclude > 0 ? exclude : undefined,
  });

  return NextResponse.json(
    { ...result, spaceId, start_date: startDate, end_date: endDate, start_time: startTime, end_time: endTime },
    { headers: { "Cache-Control": "no-store" } },
  );
}
