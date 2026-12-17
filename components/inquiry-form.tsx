"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { Field, Input, Select, Textarea, buttonClass, cn } from "@/components/ui";
import { checkSlot, submitInquiry, submitWaitlist } from "@/lib/actions/public";
import type { InquiryState, SlotCheck } from "@/lib/inquiry-types";
import { fmtDate, fmtTime } from "@/lib/utils";

interface SpaceOption {
  id: number;
  venueId: number;
  venueName: string;
  name: string;
  description: string;
  capacity: number;
  hourly: string;
  halfDay: string;
  fullDay: string;
}

interface VenueOption {
  id: number;
  name: string;
  address: string;
  city: string;
}

const EMPTY: InquiryState = {};

const EVENT_TYPES = [
  "Wedding",
  "Corporate event",
  "Party",
  "Meeting",
  "Class or workshop",
  "Fundraiser",
  "Community event",
  "Memorial",
  "Other",
];

export default function InquiryForm({
  spaces,
  venues,
  org,
  today,
}: {
  spaces: SpaceOption[];
  venues: VenueOption[];
  org: { name: string; email: string; phone: string; leadHours: number };
  today: string;
}) {
  const [spaceId, setSpaceId] = useState(String(spaces[0]?.id ?? ""));
  const [date, setDate] = useState(today);
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("17:00");
  const [availability, setAvailability] = useState<SlotCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const [request, submitRequest, submitting] = useActionState(submitInquiry, EMPTY);
  const [waitRequest, submitWait, waiting] = useActionState(submitWaitlist, EMPTY);

  const state = request.ok ? request : waitRequest.ok ? waitRequest : request.error ? request : waitRequest;
  const selected = useMemo(() => spaces.find((s) => String(s.id) === spaceId), [spaces, spaceId]);
  const selectedVenue = useMemo(() => venues.find((v) => v.id === selected?.venueId), [venues, selected]);
  const groups = useMemo(() => {
    const map = new Map<string, SpaceOption[]>();
    for (const s of spaces) {
      const list = map.get(s.venueName) ?? [];
      list.push(s);
      map.set(s.venueName, list);
    }
    return [...map.entries()];
  }, [spaces]);

  useEffect(() => {
    if (!spaceId || !date || !start || !end) return;
    let alive = true;
    setChecking(true);
    setCheckFailed(false);
    const timer = setTimeout(async () => {
      try {
        const result = await checkSlot({
          spaceId: Number(spaceId),
          start_date: date,
          end_date: date,
          start_time: start,
          end_time: end,
          suggest: 21,
        });
        if (alive) setAvailability(result);
      } catch {
        if (alive) {
          setAvailability(null);
          setCheckFailed(true);
        }
      } finally {
        if (alive) setChecking(false);
      }
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [spaceId, date, start, end]);

  if (state.ok) {
    const waitlisted = Boolean(state.waitlisted);
    return (
      <div className="rounded-xl border border-ink-200 bg-white p-6 shadow-sm sm:p-8">
        <div
          className={cn(
            "flex h-11 w-11 items-center justify-center rounded-full",
            waitlisted ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700",
          )}
        >
          <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path d="m5 13 4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <h2 className="mt-4 text-xl font-semibold text-ink-900">
          {waitlisted ? "You are on the waitlist" : "Your request is with us"}
        </h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-600">
          {waitlisted
            ? `Those times are taken, so we added you to the waitlist for ${state.spaceName ?? "the space"} on ${fmtDate(state.eventDate ?? date)}. We call or email you when the date opens.`
            : `Thank you, ${state.spaceName ?? "your request"} is being reviewed. A coordinator replies within one business day.`}
        </p>

        <dl className="mt-6 grid grid-cols-1 gap-4 rounded-lg bg-ink-50 px-4 py-3 text-sm sm:grid-cols-3">
          {!waitlisted && state.code ? (
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-ink-500">Reference</dt>
              <dd className="font-semibold text-ink-900">{state.code}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-ink-500">Date</dt>
            <dd className="font-medium text-ink-900">{fmtDate(state.eventDate ?? date)}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-ink-500">Time</dt>
            <dd className="font-medium text-ink-900">
              {fmtTime(start)} – {fmtTime(end)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-ink-500">Space</dt>
            <dd className="font-medium text-ink-900">{state.spaceName ?? selected?.name}</dd>
          </div>
        </dl>

        <div className="mt-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">What happens next</p>
          <ol className="mt-2 space-y-1.5 text-sm text-ink-600">
            <li>1. A coordinator reviews the request and checks the room setup.</li>
            <li>2. We send you the rental agreement and a payment link by email.</li>
            <li>3. Your booking is confirmed after you sign and pay the deposit.</li>
          </ol>
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          <a href="/inquire" className={buttonClass("secondary")}>
            Send another request
          </a>
          <a href={`mailto:${org.email}`} className={buttonClass("ghost")}>
            Email {org.email}
          </a>
        </div>
      </div>
    );
  }

  const unavailable = availability ? !availability.available : false;

  return (
    <form action={submitRequest} className="rounded-xl border border-ink-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Space" className="sm:col-span-2">
          <Select name="space_id" value={spaceId} onChange={(e) => setSpaceId(e.target.value)} required>
            {groups.map(([venueName, list]) => (
              <optgroup key={venueName} label={venueName}>
                {list.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — up to {s.capacity} people — full day ${s.fullDay}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>

        {selected ? (
          <div className="sm:col-span-2 -mt-1 rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">
            <span className="font-medium text-ink-800">{selected.name}</span> at {selected.venueName}
            {selectedVenue ? `, ${selectedVenue.address}, ${selectedVenue.city}` : ""} · {selected.description}
            <span className="mt-1 block text-ink-500">
              Rates: ${selected.hourly}/hour · ${selected.halfDay}/half day · ${selected.fullDay}/full day. Cleaning
              fee and security deposit are confirmed in your quote.
            </span>
          </div>
        ) : null}

        <Field label="Event name" className="sm:col-span-2">
          <Input name="event_name" required placeholder="Mercer wedding reception" maxLength={120} />
        </Field>

        <Field label="Event type">
          <Select name="event_type" defaultValue="Wedding">
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Expected attendance">
          <Input type="number" name="attendance" min={1} max={2000} defaultValue={40} />
        </Field>

        <Field label="Event date">
          <Input
            type="date"
            name="date"
            min={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Start time">
            <Input type="time" name="start_time" value={start} onChange={(e) => setStart(e.target.value)} required />
          </Field>
          <Field label="End time">
            <Input type="time" name="end_time" value={end} onChange={(e) => setEnd(e.target.value)} required />
          </Field>
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-ink-200 px-3 py-2.5 text-xs">
        {checking ? (
          <span className="text-ink-500">Checking availability…</span>
        ) : checkFailed ? (
          <span className="text-ink-500">
            The live check did not answer. Submit the form and we confirm the date by email.
          </span>
        ) : availability?.available ? (
          <span className="font-medium text-emerald-700">
            Available: {fmtDate(date)}, {fmtTime(start)} to {fmtTime(end)}. We hold nothing until a coordinator
            approves the request.
          </span>
        ) : availability ? (
          <div>
            <p className="font-medium text-amber-800">These times are not available for {selected?.name}.</p>
            <ul className="mt-1 space-y-0.5 text-ink-600">
              {availability.blocks.map((b, i) => (
                <li key={`blk-${i}`}>
                  Blocked: {b.title} ({fmtDate(b.start_date)}
                  {b.end_date !== b.start_date ? ` – ${fmtDate(b.end_date)}` : ""})
                </li>
              ))}
              {availability.conflicts.map((c) => (
                <li key={c.code}>
                  Taken by {c.event_name} on {fmtDate(c.start_date)}, {fmtTime(c.start_time)} to {fmtTime(c.end_time)}
                </li>
              ))}
            </ul>
            {availability.alternatives.length > 0 ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-ink-500">Open dates with the same times:</span>
                {availability.alternatives.map((a) => (
                  <button
                    key={a.date}
                    type="button"
                    onClick={() => setDate(a.date)}
                    className="rounded-full border border-ink-200 px-2.5 py-1 text-[11px] font-medium text-brand-700 hover:bg-brand-50"
                  >
                    {fmtDate(a.date)}
                  </button>
                ))}
              </div>
            ) : null}
            <p className="mt-2 text-ink-500">
              You can still send the request. If you do, we add you to the waitlist and contact you when the date
              opens.
            </p>
          </div>
        ) : null}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Setup or equipment needs" className="sm:col-span-2">
          <Textarea
            name="setup_needs"
            rows={2}
            placeholder="Kitchen use, projector, 12 round tables, stage lighting"
          />
        </Field>
        <Field label="Tell us about the event" className="sm:col-span-2">
          <Textarea name="description" rows={2} placeholder="A seated dinner for 120 guests with a small band." />
        </Field>
        <Field label="Special requests" className="sm:col-span-2">
          <Textarea name="requests" rows={2} placeholder="Early access for the caterer at 2:00 PM." />
        </Field>
      </div>

      <div className="mt-6 border-t border-ink-100 pt-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Your details</p>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <Input name="name" required autoComplete="name" />
          </Field>
          <Field label="Email">
            <Input type="email" name="email" required autoComplete="email" />
          </Field>
          <Field label="Phone">
            <Input name="phone" autoComplete="tel" />
          </Field>
          <Field label="Business or organization (optional)">
            <Input name="company" autoComplete="organization" />
          </Field>
          <Field label="Renter type" hint="Nonprofit and member rates apply on approval.">
            <Select name="customer_type" defaultValue="individual">
              <option value="individual">Individual</option>
              <option value="business">Business</option>
              <option value="nonprofit">Nonprofit</option>
              <option value="member">Member</option>
            </Select>
          </Field>
        </div>
      </div>

      {state.error ? (
        <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">{state.error}</p>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={submitting || waiting} className={buttonClass("primary")}>
          {submitting ? "Sending…" : "Send rental request"}
        </button>
        {unavailable ? (
          <button
            type="submit"
            formAction={submitWait}
            disabled={submitting || waiting}
            className={buttonClass("secondary")}
          >
            {waiting ? "Adding…" : "Join the waitlist instead"}
          </button>
        ) : null}
        <p className="text-[11px] text-ink-500">
          We use your details only for this rental. Need help? Call {org.phone}.
          {org.leadHours > 0 ? ` Requests need ${org.leadHours} hours of notice.` : ""}
        </p>
      </div>
    </form>
  );
}
