import { Badge, Card, CardHeader, Field, Input, PageHeader, Select, buttonClass, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { createBlock, createWaitlistEntry, deleteBlock, deleteWaitlistEntry, setWaitlistStatus } from "@/lib/actions/calendar";
import { all } from "@/lib/db";
import { listBookings, listSpaces, listVenues } from "@/lib/queries";
import { getSettings } from "@/lib/settings";
import type { Block, WaitlistEntry } from "@/lib/types";
import {
  addDays,
  addMonths,
  endOfMonth,
  fmtDate,
  fmtDateRange,
  fmtDateShort,
  fmtTime,
  isoWeekStart,
  monthLabel,
  startOfMonth,
  todayISO,
} from "@/lib/utils";

export const dynamic = "force-dynamic";

const CHIP: Record<string, string> = {
  inquiry: "bg-sky-50 text-sky-800 ring-sky-200 hover:bg-sky-100",
  pending: "bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100",
  approved: "bg-violet-50 text-violet-800 ring-violet-200 hover:bg-violet-100",
  confirmed: "bg-emerald-50 text-emerald-800 ring-emerald-200 hover:bg-emerald-100",
  completed: "bg-ink-100 text-ink-600 ring-ink-200 hover:bg-ink-200",
  canceled: "bg-rose-50 text-rose-600 ring-rose-200 line-through hover:bg-rose-100",
  declined: "bg-rose-50 text-rose-600 ring-rose-200 line-through hover:bg-rose-100",
};

const DOT: Record<string, string> = {
  inquiry: "bg-sky-400",
  pending: "bg-amber-400",
  approved: "bg-violet-400",
  confirmed: "bg-emerald-500",
  completed: "bg-ink-400",
  canceled: "bg-rose-400",
  declined: "bg-rose-400",
};

const STATUSES = ["inquiry", "pending", "approved", "confirmed", "completed", "canceled"];

function buildQuery(base: Record<string, string | undefined>, over: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  const merged = { ...base, ...over };
  for (const [k, v] of Object.entries(merged)) {
    if (v) params.set(k, v);
  }
  return `?${params.toString()}`;
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const settings = getSettings();
  const one = (key: string): string | undefined => {
    const v = sp[key];
    return Array.isArray(v) ? v[0] : v;
  };

  const view = ["month", "week", "day"].includes(one("view") ?? "") ? (one("view") as "month" | "week" | "day") : "month";
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(one("date") ?? "") ? one("date")! : todayISO();
  const spaceFilter = Number(one("space") ?? "") || undefined;
  const venueFilter = Number(one("venue") ?? "") || undefined;
  const error = one("error");
  const success = one("success");

  const venues = listVenues();
  const spaces = listSpaces();

  let rangeStart = anchor;
  let rangeEnd = anchor;
  if (view === "month") {
    rangeStart = isoWeekStart(startOfMonth(anchor));
    rangeEnd = addDays(rangeStart, 41);
  } else if (view === "week") {
    rangeStart = isoWeekStart(anchor);
    rangeEnd = addDays(rangeStart, 6);
  }

  const bookings = listBookings({
    from: rangeStart,
    to: rangeEnd,
    spaceId: spaceFilter,
    venueId: venueFilter,
    statuses: STATUSES,
    order: "ORDER BY b.start_time ASC, b.event_name ASC",
  });

  const blocks = all<Block>(
    "SELECT * FROM blocks WHERE start_date <= ? AND end_date >= ? ORDER BY start_date, start_time",
    rangeEnd,
    rangeStart,
  ).filter((b) => (!spaceFilter || b.space_id === spaceFilter || b.space_id === null) && (!venueFilter || b.venue_id === venueFilter));

  const waitlist = all<WaitlistEntry>(
    "SELECT * FROM waitlist WHERE start_date <= ? AND end_date >= ? AND status = 'waiting' ORDER BY start_date, start_time",
    rangeEnd,
    rangeStart,
  ).filter((w) => (!spaceFilter || w.space_id === spaceFilter) && (!venueFilter || w.venue_id === venueFilter));

  const base = {
    view,
    date: anchor,
    space: spaceFilter ? String(spaceFilter) : undefined,
    venue: venueFilter ? String(venueFilter) : undefined,
  };
  const currentPath = `/calendar${buildQuery(base, {})}`;
  const returnField = <input type="hidden" name="return_to" value={currentPath} />;

  const step = view === "month" ? { months: 1 } : { days: view === "week" ? 7 : 1 };
  const prevDate = view === "month" ? addMonths(anchor, -1) : addDays(anchor, -step.days!);
  const nextDate = view === "month" ? addMonths(anchor, 1) : addDays(anchor, step.days!);
  const title =
    view === "month"
      ? monthLabel(anchor)
      : view === "week"
        ? `${fmtDateShort(rangeStart)} – ${fmtDate(rangeEnd)}`.replace(",", "")
        : fmtDate(anchor);

  const dayHasBooking = (day: string) =>
    bookings.some((b) => b.start_date <= day && b.end_date >= day);

  const monthCells: string[] = [];
  if (view === "month") {
    for (let i = 0; i < 42; i++) monthCells.push(addDays(rangeStart, i));
  }
  const weekCells: string[] = [];
  if (view === "week") {
    for (let i = 0; i < 7; i++) weekCells.push(addDays(rangeStart, i));
  }

  const today = todayISO();
  const blocksForDay = (day: string) => blocks.filter((b) => b.start_date <= day && b.end_date >= day);
  const bookingsForDay = (day: string) => bookings.filter((b) => b.start_date <= day && b.end_date >= day);

  const viewTab = (key: "month" | "week" | "day") => (
    <a
      key={key}
      href={`/calendar${buildQuery(base, { view: key, date: anchor })}`}
      className={cn(
        "rounded-md px-2.5 py-1.5 text-xs font-medium capitalize",
        view === key ? "bg-brand-600 text-white" : "text-ink-600 hover:bg-ink-100",
      )}
    >
      {key}
    </a>
  );

  return (
    <div>
      <PageHeader
        title="Calendar"
        subtitle="Availability, rentals and maintenance blocks across every space."
        actions={
          <>
            <div className="flex items-center gap-1 rounded-lg border border-ink-200 bg-white p-1">
              {viewTab("month")}
              {viewTab("week")}
              {viewTab("day")}
            </div>
            {user.role !== "viewer" ? (
              <a href={`/bookings/new?date=${anchor}`} className={buttonClass("primary")}>
                New booking
              </a>
            ) : null}
          </>
        }
      />

      {error ? (
        <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">{error}</p>
      ) : null}
      {success ? (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 ring-1 ring-emerald-200">{success}</p>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-4 py-3">
          <div className="flex items-center gap-1.5">
            <a
              href={`/calendar${buildQuery(base, { date: prevDate })}`}
              className={buttonClass("secondary", "sm")}
              aria-label="Previous"
            >
              ←
            </a>
            <a href={`/calendar${buildQuery(base, { date: today })}`} className={buttonClass("secondary", "sm")}>
              Today
            </a>
            <a
              href={`/calendar${buildQuery(base, { date: nextDate })}`}
              className={buttonClass("secondary", "sm")}
              aria-label="Next"
            >
              →
            </a>
            <h2 className="ml-2 text-sm font-semibold text-ink-900">{title}</h2>
          </div>

          <form method="get" action="/calendar" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="date" value={anchor} />
            <select
              name="venue"
              defaultValue={venueFilter ? String(venueFilter) : ""}
              className="rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs text-ink-700"
            >
              <option value="">All venues</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <select
              name="space"
              defaultValue={spaceFilter ? String(spaceFilter) : ""}
              className="rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs text-ink-700"
            >
              <option value="">All spaces</option>
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button type="submit" className={buttonClass("secondary", "sm")}>
              Apply
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 px-4 py-2 text-[11px] text-ink-500">
          <span className="font-medium text-ink-600">Legend</span>
          {STATUSES.map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5 capitalize">
              <span className={cn("h-2 w-2 rounded-full", DOT[s])} />
              {s}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-ink-700" />
            Blocked
          </span>
          <span className="ml-auto">
            {bookings.length} rentals · {blocks.length} blocks in view
          </span>
        </div>

        {view === "month" ? (
          <div className="overflow-x-auto">
            <div className="min-w-[820px]">
              <div className="grid grid-cols-7 border-b border-ink-100 bg-ink-50/60">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <div key={d} className="px-2 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {monthCells.map((day) => {
                  const dayBookings = bookingsForDay(day);
                  const dayBlocks = blocksForDay(day);
                  const inMonth = day.slice(0, 7) === anchor.slice(0, 7);
                  const isToday = day === today;
                  const visible = dayBookings.slice(0, 3);
                  const extra = dayBookings.length - visible.length;
                  return (
                    <div
                      key={day}
                      className={cn(
                        "min-h-[116px] border-b border-r border-ink-100 p-1.5",
                        !inMonth && "bg-ink-50/40",
                        isToday && "bg-brand-50/50",
                      )}
                    >
                      <div className="mb-1 flex items-center justify-between">
                        <a
                          href={`/calendar${buildQuery(base, { view: "day", date: day })}`}
                          className={cn(
                            "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[11px] font-medium",
                            isToday ? "bg-brand-600 text-white" : inMonth ? "text-ink-700 hover:bg-ink-100" : "text-ink-400",
                          )}
                        >
                          {Number(day.slice(8, 10))}
                        </a>
                        {user.role !== "viewer" && dayBookings.length === 0 ? (
                          <a
                            href={`/bookings/new?date=${day}${spaceFilter ? `&spaceId=${spaceFilter}` : ""}`}
                            className="text-[11px] text-ink-300 hover:text-brand-600"
                            title="Add a booking"
                          >
                            +
                          </a>
                        ) : null}
                      </div>
                      <div className="space-y-1">
                        {dayBlocks.map((b) => (
                          <div
                            key={`blk-${b.id}`}
                            className="truncate rounded border border-ink-300 bg-ink-100 px-1.5 py-0.5 text-[10px] font-medium text-ink-700"
                            title={`${b.title}${b.reason ? " — " + b.reason : ""}`}
                          >
                            <span className="font-semibold">Blocked</span> · {b.title}
                          </div>
                        ))}
                        {visible.map((b) => (
                          <a
                            key={b.id}
                            href={`/bookings/${b.id}`}
                            className={cn(
                              "block truncate rounded px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset",
                              CHIP[b.status] ?? CHIP.pending,
                            )}
                            title={`${b.event_name} · ${b.space_name} · ${fmtTime(b.start_time)}–${fmtTime(b.end_time)}`}
                          >
                            <span className="tabular-nums">{fmtTime(b.start_time)}</span> {b.event_name}
                          </a>
                        ))}
                        {extra > 0 ? (
                          <a
                            href={`/calendar${buildQuery(base, { view: "day", date: day })}`}
                            className="block pl-1 text-[10px] font-medium text-ink-500 hover:text-brand-700"
                          >
                            +{extra} more
                          </a>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {view === "week" ? (
          <div className="grid grid-cols-1 divide-y divide-ink-100 sm:grid-cols-7 sm:divide-x sm:divide-y-0">
            {weekCells.map((day) => {
              const dayBookings = bookingsForDay(day);
              const dayBlocks = blocksForDay(day);
              return (
                <div key={day} className="min-h-[220px] p-2">
                  <div className="mb-2 flex items-baseline justify-between">
                    <a
                      href={`/calendar${buildQuery(base, { view: "day", date: day })}`}
                      className={cn(
                        "text-[11px] font-semibold",
                        day === today ? "text-brand-700" : "text-ink-600",
                      )}
                    >
                      {new Date(day + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" })} {Number(day.slice(8, 10))}
                    </a>
                    {user.role !== "viewer" ? (
                      <a href={`/bookings/new?date=${day}`} className="text-[11px] text-ink-300 hover:text-brand-600">
                        +
                      </a>
                    ) : null}
                  </div>
                  <div className="space-y-1.5">
                    {dayBlocks.map((b) => (
                      <div key={b.id} className="rounded border border-ink-300 bg-ink-100 px-2 py-1 text-[10px] text-ink-700">
                        <p className="font-medium">Blocked</p>
                        <p>{fmtTime(b.start_time)}–{fmtTime(b.end_time)}</p>
                        <p className="truncate">{b.title}</p>
                      </div>
                    ))}
                    {dayBookings.map((b) => (
                      <a
                        key={b.id}
                        href={`/bookings/${b.id}`}
                        className={cn("block rounded px-2 py-1.5 text-[11px] ring-1 ring-inset", CHIP[b.status])}
                      >
                        <p className="font-medium tabular-nums">
                          {fmtTime(b.start_time)}–{fmtTime(b.end_time)}
                        </p>
                        <p className="truncate font-medium">{b.event_name}</p>
                        <p className="truncate opacity-80">{b.space_name}</p>
                        <p className="truncate capitalize opacity-80">{b.status}</p>
                      </a>
                    ))}
                    {dayBookings.length === 0 && dayBlocks.length === 0 ? (
                      <p className="px-1 text-[10px] text-ink-400">Open</p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {view === "day" ? (
          <div className="divide-y divide-ink-100">
            {Array.from({ length: 18 }, (_, i) => i + 6).map((hour) => {
              const hh = String(hour).padStart(2, "0");
              const hourBookings = bookingsForDay(anchor).filter((b) => b.start_time.slice(0, 2) === hh);
              const hourBlocks = blocksForDay(anchor).filter(
                (b) => b.start_time.slice(0, 2) === hh || (b.start_time < `${hh}:00` && b.end_time > `${hh}:00`),
              );
              const label = fmtTime(`${hh}:00`);
              return (
                <div key={hour} className="flex gap-3 px-4 py-2">
                  <div className="w-16 shrink-0 pt-0.5 text-right text-[11px] tabular-nums text-ink-400">{label}</div>
                  <div className="flex-1 space-y-1.5 border-l border-ink-100 pl-3">
                    {hourBlocks.map((b) => (
                      <div key={`b-${b.id}`} className="rounded border border-ink-300 bg-ink-100 px-2 py-1 text-[11px] text-ink-700">
                        <span className="font-medium">Blocked — {b.title}</span>
                        <span className="ml-2">
                          {fmtTime(b.start_time)}–{fmtTime(b.end_time)}
                          {b.space_id === null ? " · all spaces" : ""}
                        </span>
                      </div>
                    ))}
                    {hourBookings.map((b) => (
                      <a
                        key={b.id}
                        href={`/bookings/${b.id}`}
                        className={cn("flex flex-wrap items-center gap-2 rounded px-2 py-1 text-[11px] ring-1 ring-inset", CHIP[b.status])}
                      >
                        <span className="font-medium tabular-nums">
                          {fmtTime(b.start_time)}–{fmtTime(b.end_time)}
                        </span>
                        <span className="font-medium">{b.event_name}</span>
                        <span className="opacity-80">{b.space_name}</span>
                        <span className="opacity-80">{b.customer_name}</span>
                      </a>
                    ))}
                    {hourBookings.length === 0 && hourBlocks.length === 0 ? (
                      <div className="h-3" />
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div className="bg-ink-50/60 px-4 py-2 text-[11px] text-ink-500">
              Showing {fmtDate(anchor)} · {bookingsForDay(anchor).length} rentals · {blocksForDay(anchor).length} blocks
            </div>
          </div>
        ) : null}
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Maintenance and private blocks"
            subtitle="Blocked time does not accept new bookings. Existing bookings must be moved first."
          />
          <div className="divide-y divide-ink-100">
            {blocks.length === 0 ? (
              <p className="px-5 py-6 text-xs text-ink-500">No blocks in this range.</p>
            ) : (
              blocks.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                  <div>
                    <p className="text-sm font-medium text-ink-800">
                      {b.title}
                      <span className="ml-2 text-xs font-normal text-ink-500">{fmtDateRange(b.start_date, b.end_date)}</span>
                    </p>
                    <p className="text-xs text-ink-500">
                      {b.start_time === "00:00" && b.end_time === "23:59"
                        ? "All day"
                        : `${fmtTime(b.start_time)}–${fmtTime(b.end_time)}`}
                      {" · "}
                      {b.space_id === null ? "All spaces" : spaces.find((s) => s.id === b.space_id)?.name ?? "Space"}
                      {b.reason ? ` · ${b.reason}` : ""}
                    </p>
                  </div>
                  {user.role !== "viewer" ? (
                    <form action={deleteBlock}>
                      {returnField}
                      <input type="hidden" name="id" value={b.id} />
                      <button className="text-xs font-medium text-rose-600 hover:underline">Remove</button>
                    </form>
                  ) : null}
                </div>
              ))
            )}
          </div>
          {user.role !== "viewer" ? (
            <details className="border-t border-ink-100 px-5 py-3">
              <summary className="cursor-pointer text-xs font-medium text-brand-700">Add a block</summary>
              <form action={createBlock} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {returnField}
                <Field label="Title">
                  <Input name="title" required placeholder="Floor refinishing" />
                </Field>
                <Field label="Reason">
                  <Input name="reason" placeholder="Maintenance, holiday, private event" />
                </Field>
                <Field label="Venue">
                  <Select name="venue_id" required defaultValue={String(venues[0]?.id ?? "")}>
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Space">
                  <Select name="space_id" defaultValue={spaceFilter ? String(spaceFilter) : ""}>
                    <option value="">All spaces at the venue</option>
                    {spaces.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Start date">
                  <Input type="date" name="start_date" required defaultValue={anchor} />
                </Field>
                <Field label="End date">
                  <Input type="date" name="end_date" defaultValue={anchor} />
                </Field>
                <Field label="Start time">
                  <Input type="time" name="start_time" defaultValue="00:00" />
                </Field>
                <Field label="End time">
                  <Input type="time" name="end_time" defaultValue="23:59" />
                </Field>
                <div className="sm:col-span-2">
                  <button type="submit" className={buttonClass("primary", "sm")}>
                    Add block
                  </button>
                </div>
              </form>
            </details>
          ) : null}
        </Card>

        <Card>
          <CardHeader title="Waitlist" subtitle="Requests for dates that were already taken." />
          <div className="divide-y divide-ink-100">
            {waitlist.length === 0 ? (
              <p className="px-5 py-6 text-xs text-ink-500">No one is waiting for these dates.</p>
            ) : (
              waitlist.map((w) => (
                <div key={w.id} className="px-5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-ink-800">{w.name}</p>
                      <p className="text-xs text-ink-500">
                        {w.event_name || "Rental"} · {fmtDateRange(w.start_date, w.end_date)}
                      </p>
                      <p className="text-xs text-ink-500">{w.email || w.phone || "No contact details"}</p>
                    </div>
                    <Badge label="waiting" tone="waiting" />
                  </div>
                  {user.role !== "viewer" ? (
                    <div className="mt-2 flex gap-2">
                      <form action={setWaitlistStatus}>
                        {returnField}
                        <input type="hidden" name="id" value={w.id} />
                        <input type="hidden" name="status" value="contacted" />
                        <button className="text-[11px] font-medium text-brand-700 hover:underline">Mark contacted</button>
                      </form>
                      <form action={deleteWaitlistEntry}>
                        {returnField}
                        <input type="hidden" name="id" value={w.id} />
                        <button className="text-[11px] font-medium text-rose-600 hover:underline">Remove</button>
                      </form>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
          {user.role !== "viewer" ? (
            <details className="border-t border-ink-100 px-5 py-3">
              <summary className="cursor-pointer text-xs font-medium text-brand-700">Add someone to the waitlist</summary>
              <form action={createWaitlistEntry} className="mt-4 space-y-3">
                {returnField}
                <Field label="Name">
                  <Input name="name" required />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Email">
                    <Input type="email" name="email" />
                  </Field>
                  <Field label="Phone">
                    <Input name="phone" />
                  </Field>
                </div>
                <Field label="Event">
                  <Input name="event_name" placeholder="Wedding reception" />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Date">
                    <Input type="date" name="start_date" required defaultValue={anchor} />
                  </Field>
                  <Field label="Space">
                    <Select name="space_id" defaultValue={spaceFilter ? String(spaceFilter) : ""}>
                      <option value="">Any space</option>
                      {spaces.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Start">
                    <Input type="time" name="start_time" defaultValue="09:00" />
                  </Field>
                  <Field label="End">
                    <Input type="time" name="end_time" defaultValue="17:00" />
                  </Field>
                </div>
                <Field label="Venue">
                  <Select name="venue_id" required defaultValue={String(venues[0]?.id ?? "")}>
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Notes">
                  <Input name="notes" placeholder="Flexible on the date" />
                </Field>
                <button type="submit" className={buttonClass("primary", "sm")}>
                  Add to waitlist
                </button>
              </form>
            </details>
          ) : null}
        </Card>
      </div>

      <p className="mt-4 text-[11px] text-ink-500">
        Booking cell colors follow the booking status. Today is {fmtDate(today)}. Business hours shown as 6:00 AM to
        11:00 PM. Contact: {settings.org_phone}.
      </p>
    </div>
  );
}
