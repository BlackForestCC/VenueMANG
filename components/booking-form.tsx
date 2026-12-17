"use client";

import { useEffect, useMemo, useState } from "react";
import { useActionState } from "react";
import { createBooking, type FormState } from "@/lib/actions/bookings";
import { calcQuote } from "@/lib/pricing";
import { Badge, Card, CardHeader, Field, Input, Select, Textarea, buttonClass, cn } from "@/components/ui";
import type { CustomerType, DiscountType, RateType } from "@/lib/types";

interface SpaceOption {
  id: number;
  name: string;
  venue_id: number;
  venue_name: string;
  capacity: number;
  hourly_rate: number;
  half_day_rate: number;
  full_day_rate: number;
  cleaning_fee: number;
}

interface Props {
  customers: { id: number; name: string; company: string; email: string; type: string }[];
  spaces: SpaceOption[];
  addons: { id: number; name: string; price: number; unit: string }[];
  coordinators: { id: number; name: string }[];
  taxEnabled: boolean;
  taxRate: number;
  taxLabel: string;
  memberDiscount: number;
  nonprofitDiscount: number;
  depositPercent: number;
  depositFixed: number;
  membershipFee: number;
  avFee: number;
  pavilionRate: number;
  pavilionMinHours: number;
  defaults: { date?: string; spaceId?: string };
}

interface AvailabilityResult {
  available: boolean;
  conflicts: { code: string; event_name: string; start_date: string; start_time: string; end_time: string }[];
  blocks: { title: string; start_date: string; end_date: string }[];
}

const initial: FormState = {};

function money(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export default function BookingForm(props: Props) {
  const { customers, spaces, addons, coordinators, taxEnabled, taxRate, taxLabel, memberDiscount, nonprofitDiscount, depositPercent, depositFixed, membershipFee: membershipDefault, avFee: avDefault, pavilionRate, pavilionMinHours, defaults } = props;
  const [state, formAction, pending] = useActionState(createBooking, initial);

  const [customerMode, setCustomerMode] = useState(customers.length > 0 ? "existing" : "new");
  const [customerId, setCustomerId] = useState(customers[0]?.id ? String(customers[0].id) : "");
  const [newCustomerType, setNewCustomerType] = useState<CustomerType>("individual");
  const [spaceId, setSpaceId] = useState(defaults.spaceId ?? String(spaces[0]?.id ?? ""));
  const [startDate, setStartDate] = useState(defaults.date ?? new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(defaults.date ?? new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [setupMinutes, setSetupMinutes] = useState("30");
  const [cleanupMinutes, setCleanupMinutes] = useState("30");
  const [rateType, setRateType] = useState<RateType>("full_day");
  const [discountType, setDiscountType] = useState<DiscountType>("none");
  const [discountPercent, setDiscountPercent] = useState("0");
  const [discountAmount, setDiscountAmount] = useState("0");
  const [cleaningFee, setCleaningFee] = useState<number | null>(null);
  const [membershipFee, setMembershipFee] = useState(membershipDefault);
  const [avFee, setAvFee] = useState(avDefault);
  const [pavilionHours, setPavilionHours] = useState("");
  const [securityDeposit, setSecurityDeposit] = useState(depositFixed > 0 ? (depositFixed / 100).toFixed(2) : "");
  const [selectedAddons, setSelectedAddons] = useState<Record<number, number>>({});
  const [repeatWeeks, setRepeatWeeks] = useState("1");
  const [availability, setAvailability] = useState<AvailabilityResult | null>(null);
  const [checking, setChecking] = useState(false);

  const space = spaces.find((s) => String(s.id) === spaceId);
  const customerType = useMemo<CustomerType>(() => {
    if (customerMode === "new") return newCustomerType;
    const c = customers.find((x) => String(x.id) === customerId);
    return (c?.type as CustomerType) ?? "individual";
  }, [customerMode, customerId, customers, newCustomerType]);

  useEffect(() => {
    if (space) setCleaningFee(space.cleaning_fee);
  }, [space?.id]);

  useEffect(() => {
    if (!spaceId || !startDate || !endDate || endDate < startDate) {
      setAvailability(null);
      return;
    }
    let active = true;
    setChecking(true);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          spaceId,
          start_date: startDate,
          end_date: endDate || startDate,
          start_time: startTime,
          end_time: endTime,
        });
        const res = await fetch(`/api/availability?${params.toString()}`);
        const data = (await res.json()) as AvailabilityResult;
        if (active) setAvailability(data);
      } catch {
        if (active) setAvailability(null);
      } finally {
        if (active) setChecking(false);
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [spaceId, startDate, endDate, startTime, endTime]);

  const days = useMemo(() => {
    if (!startDate || !endDate) return 1;
    const diff = Math.round((new Date(endDate + "T12:00:00").getTime() - new Date(startDate + "T12:00:00").getTime()) / 86400000);
    return Math.max(1, diff + 1);
  }, [startDate, endDate]);

  const hours = useMemo(() => {
    const [sh, sm] = startTime.split(":").map(Number);
    const [eh, em] = endTime.split(":").map(Number);
    let mins = eh * 60 + em - (sh * 60 + sm);
    if (mins < 0) mins += 1440;
    return Math.round((mins / 60) * 100) / 100;
  }, [startTime, endTime]);

  const addonInputs = useMemo(
    () =>
      Object.entries(selectedAddons)
        .map(([id, qty]) => {
          const addon = addons.find((a) => a.id === Number(id));
          return addon ? { qty, unitPrice: addon.price } : null;
        })
        .filter((x): x is { qty: number; unitPrice: number } => x !== null),
    [selectedAddons, addons],
  );

  const quote = useMemo(() => {
    if (!space) return null;
    return calcQuote({
      rateType,
      hours,
      days,
      space,
      addons: addonInputs,
      discountType,
      discountValue: discountType === "custom_amount" ? Math.round(Number(discountAmount || 0) * 100) : Number(discountPercent || 0),
      taxRate,
      taxEnabled,
      customerType,
      memberDiscount,
      nonprofitDiscount,
      cleaningFee: cleaningFee ?? space.cleaning_fee,
      membershipFee,
      pavilionHours: Math.max(0, Number(pavilionHours || 0)),
      pavilionRate,
      pavilionMinHours,
      avFee,
      securityDeposit: securityDeposit ? Math.round(Number(securityDeposit) * 100) : undefined,
      depositPercent,
      depositFixed,
    });
  }, [space, rateType, hours, days, addonInputs, discountType, discountAmount, discountPercent, taxRate, taxEnabled, customerType, memberDiscount, nonprofitDiscount, cleaningFee, membershipFee, pavilionHours, pavilionRate, pavilionMinHours, avFee, securityDeposit, depositPercent, depositFixed]);

  return (
    <form action={formAction} className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <Card>
          <CardHeader title="Customer" subtitle="Pick a returning customer or add a new one. Details fill in automatically." />
          <div className="space-y-4 px-5 py-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCustomerMode("existing")}
                className={buttonClass(customerMode === "existing" ? "primary" : "secondary", "sm")}
              >
                Existing customer
              </button>
              <button
                type="button"
                onClick={() => setCustomerMode("new")}
                className={buttonClass(customerMode === "new" ? "primary" : "secondary", "sm")}
              >
                New customer
              </button>
            </div>

            {customerMode === "existing" ? (
              <Field label="Customer">
                <Select name="customer_id" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
                  <option value="">Choose a customer…</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.company ? ` — ${c.company}` : ""} ({c.type})
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input type="hidden" name="customer_id" value="" />
                <Field label="Full name">
                  <Input name="new_customer_name" required placeholder="Alicia Grant" />
                </Field>
                <Field label="Customer type">
                  <Select
                    name="new_customer_type"
                    value={newCustomerType}
                    onChange={(e) => setNewCustomerType(e.target.value as CustomerType)}
                  >
                    <option value="individual">Individual</option>
                    <option value="business">Business</option>
                    <option value="nonprofit">Nonprofit</option>
                    <option value="member">Member</option>
                  </Select>
                </Field>
                <Field label="Email">
                  <Input name="new_customer_email" type="email" placeholder="name@example.com" />
                </Field>
                <Field label="Phone">
                  <Input name="new_customer_phone" placeholder="(555) 000-0000" />
                </Field>
                <Field label="Organization" className="sm:col-span-2">
                  <Input name="new_customer_company" placeholder="Company or organization name" />
                </Field>
                <Field label="Street address" className="col-span-2 sm:col-span-2">
                  <Input name="new_customer_address" placeholder="12 Oak Street" />
                </Field>
                <Field label="City">
                  <Input name="new_customer_city" placeholder="Colorado Springs" />
                </Field>
                <Field label="State">
                  <Input name="new_customer_state" placeholder="CO" />
                </Field>
                <Field label="Zip" className="col-span-2 sm:col-span-2">
                  <Input name="new_customer_zip" placeholder="80908" />
                </Field>
              </div>
            )}
            <p className="text-[11px] text-ink-500">
              Member and nonprofit discounts come from Settings and apply to the rental rate only.
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader title="Event" subtitle="What is happening and who runs it" />
          <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
            <Field label="Event name">
              <Input name="event_name" required placeholder="Rotary Scholarship Dinner" />
            </Field>
            <Field label="Event type">
              <Input name="event_type" placeholder="Wedding, meeting, class…" list="event-types" />
              <datalist id="event-types">
                {["Wedding", "Corporate", "Meeting", "Fundraiser", "Party", "Class", "Community", "Memorial"].map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </Field>
            <Field label="Room or space">
              <Select name="space_id" value={spaceId} onChange={(e) => setSpaceId(e.target.value)} required>
                <option value="">Choose a space…</option>
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.venue_name} — {s.name} (up to {s.capacity})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Expected attendance">
              <Input name="attendance" type="number" min={0} placeholder="120" />
            </Field>
            <Field label="Description" className="sm:col-span-2">
              <Textarea name="description" rows={2} placeholder="Short note about the event." />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Schedule" subtitle="Setup and cleanup time is reserved around the event." />
          <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Start date">
              <Input
                name="start_date"
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (endDate < e.target.value) setEndDate(e.target.value);
                }}
              />
            </Field>
            <Field label="End date">
              <Input name="end_date" type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
            </Field>
            <Field label="Start time">
              <Input name="start_time" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </Field>
            <Field label="End time">
              <Input name="end_time" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </Field>
            <Field label="Setup (minutes)">
              <Input name="setup_minutes" type="number" min={0} step={5} value={setupMinutes} onChange={(e) => setSetupMinutes(e.target.value)} />
            </Field>
            <Field label="Cleanup (minutes)">
              <Input name="cleanup_minutes" type="number" min={0} step={5} value={cleanupMinutes} onChange={(e) => setCleanupMinutes(e.target.value)} />
            </Field>
            <Field label="Repeat" hint="Same weekday, weekly" className="sm:col-span-2">
              <Select name="repeat_weeks" value={repeatWeeks} onChange={(e) => setRepeatWeeks(e.target.value)}>
                <option value="1">One time only</option>
                {[2, 3, 4, 6, 8, 12, 16, 26].map((n) => (
                  <option key={n} value={n}>
                    Weekly for {n} weeks
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="px-5 pb-4">
            {endDate < startDate ? (
              <p className="text-xs text-rose-600">The end date is before the start date.</p>
            ) : checking ? (
              <p className="text-xs text-ink-500">Checking availability…</p>
            ) : availability ? (
              availability.available ? (
                <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 ring-1 ring-emerald-200">
                  This space is free for the selected window.
                </p>
              ) : (
                <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">
                  <p className="font-medium">This space is not available.</p>
                  <ul className="mt-1 space-y-0.5">
                    {availability.conflicts.map((c) => (
                      <li key={c.code}>
                        {c.code} — {c.event_name}, {c.start_date} {c.start_time} to {c.end_time}
                      </li>
                    ))}
                    {availability.blocks.map((b) => (
                      <li key={b.title + b.start_date}>
                        Blocked: {b.title}, {b.start_date}
                        {b.end_date !== b.start_date ? ` to ${b.end_date}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            ) : null}
          </div>
        </Card>

        <Card>
          <CardHeader title="Room setup and requests" subtitle="Everything the operations team needs on the day" />
          <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
            <Field label="Room configuration">
              <Input name="room_config" placeholder="Banquet rounds, theater, classroom…" />
            </Field>
            <Field label="Equipment">
              <Input name="equipment" placeholder="Projector, microphone, easels…" />
            </Field>
            <Field label="Tables">
              <Input name="tables_qty" type="number" min={0} placeholder="0" />
            </Field>
            <Field label="Chairs">
              <Input name="chairs_qty" type="number" min={0} placeholder="0" />
            </Field>
            <Field label="Special accommodations" className="sm:col-span-2">
              <Input name="accommodations" placeholder="Accessible entrance, quiet room, dietary needs…" />
            </Field>
            <Field label="Renter requests" className="sm:col-span-2">
              <Textarea name="requests" rows={2} placeholder="Anything else the renter asked for." />
            </Field>
            <label className="flex items-center gap-2 sm:col-span-2">
              <input type="checkbox" name="kitchen" className="h-4 w-4 rounded border-ink-300" />
              <span className="text-sm text-ink-700">Kitchen use requested</span>
            </label>
          </div>
        </Card>
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader title="Pricing" subtitle="Calculated from the space rates, fees and discounts" />
          <div className="space-y-3 px-5 py-4">
            <Field label="Rental rate">
              <Select name="rate_type" value={rateType} onChange={(e) => setRateType(e.target.value as RateType)}>
                <option value="hourly">Hourly</option>
                <option value="half_day">Half day</option>
                <option value="full_day">Full day</option>
              </Select>
            </Field>
            {space ? (
              <p className="text-[11px] text-ink-500">
                Rates for {space.name}: hourly {money(space.hourly_rate)} · half day {money(space.half_day_rate)} · full day{" "}
                {money(space.full_day_rate)}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <Field label="24 hour membership fee ($)">
                <Input
                  name="membership_fee"
                  type="number"
                  min={0}
                  step="0.01"
                  value={(membershipFee / 100).toFixed(2)}
                  onChange={(e) => setMembershipFee(Math.round(Number(e.target.value || 0) * 100))}
                />
              </Field>
              <Field label="Cleaning Fee ($)">
                <Input
                  name="cleaning_fee"
                  type="number"
                  min={0}
                  step="0.01"
                  value={cleaningFee === null ? "" : (cleaningFee / 100).toFixed(2)}
                  onChange={(e) => setCleaningFee(Math.round(Number(e.target.value || 0) * 100))}
                />
              </Field>
              <Field label="Pavilion rental (hours)" hint={`${money(pavilionRate)} per hour · ${pavilionMinHours} hour minimum`}>
                <Input
                  name="pavilion_hours"
                  type="number"
                  min={0}
                  step="0.5"
                  value={pavilionHours}
                  onChange={(e) => setPavilionHours(e.target.value)}
                  placeholder="0"
                />
              </Field>
              <Field label="Audio Visual ($)">
                <Input
                  name="av_fee"
                  type="number"
                  min={0}
                  step="0.01"
                  value={(avFee / 100).toFixed(2)}
                  onChange={(e) => setAvFee(Math.round(Number(e.target.value || 0) * 100))}
                />
              </Field>
              <Field label="Deposit (refundable) ($)" className="col-span-2" hint="Blank uses the default deposit from Settings">
                <Input
                  name="security_deposit"
                  type="number"
                  min={0}
                  step="0.01"
                  value={securityDeposit}
                  onChange={(e) => setSecurityDeposit(e.target.value)}
                  placeholder={quote ? (quote.deposit_amount / 100).toFixed(0) : ""}
                />
              </Field>
            </div>
            <Field label="Discount">
              <Select name="discount_type" value={discountType} onChange={(e) => setDiscountType(e.target.value as DiscountType)}>
                <option value="none">No discount</option>
                <option value="member">Member ({memberDiscount}%)</option>
                <option value="nonprofit">Nonprofit ({nonprofitDiscount}%)</option>
                <option value="custom_percent">Custom percent</option>
                <option value="custom_amount">Custom amount</option>
              </Select>
            </Field>
            {discountType === "custom_percent" ? (
              <Field label="Discount percent">
                <Input
                  name="discount_percent"
                  type="number"
                  min={0}
                  max={100}
                  value={discountPercent}
                  onChange={(e) => setDiscountPercent(e.target.value)}
                />
              </Field>
            ) : (
              <input type="hidden" name="discount_percent" value="0" />
            )}
            {discountType === "custom_amount" ? (
              <Field label="Discount amount ($)">
                <Input
                  name="discount_amount"
                  type="number"
                  min={0}
                  step="0.01"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                />
              </Field>
            ) : (
              <input type="hidden" name="discount_amount" value="0" />
            )}

            <div>
              <p className="mb-1.5 text-xs font-medium text-ink-700">Add-ons</p>
              <div className="space-y-1">
                {addons.map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-ink-100 px-2.5 py-1.5">
                    <label className="flex min-w-0 items-center gap-2 text-xs text-ink-700">
                      <input
                        type="checkbox"
                        name={`addon_${a.id}`}
                        checked={selectedAddons[a.id] !== undefined}
                        onChange={(e) =>
                          setSelectedAddons((prev) => {
                            const next = { ...prev };
                            if (e.target.checked) next[a.id] = 1;
                            else delete next[a.id];
                            return next;
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-ink-300"
                      />
                      <span className="truncate">{a.name}</span>
                    </label>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {selectedAddons[a.id] !== undefined ? (
                        <input
                          type="number"
                          name={`addon_qty_${a.id}`}
                          min={1}
                          value={selectedAddons[a.id]}
                          onChange={(e) =>
                            setSelectedAddons((prev) => ({ ...prev, [a.id]: Math.max(1, Number(e.target.value) || 1) }))
                          }
                          className="w-14 rounded-md border border-ink-200 px-1.5 py-0.5 text-xs"
                          aria-label={`Quantity for ${a.name}`}
                        />
                      ) : null}
                      <span className="text-[11px] text-ink-500">{money(a.price)}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Estimate" subtitle="This is what the renter will see on the contract" />
          <div className="space-y-1.5 px-5 py-4 text-sm">
            {quote && space ? (
              <>
                <div className="space-y-2">
                  {[
                    { label: "Base Rental", detail: rateType === "half_day" ? "Half day" : rateType === "full_day" ? "Full day" : "Hourly", cents: quote.base_amount },
                    { label: "24 hour membership fee", detail: null, cents: quote.membership_fee },
                    { label: "Cleaning Fee", detail: null, cents: quote.cleaning_fee },
                    {
                      label: "Pavilion rental",
                      detail:
                        quote.pavilion_hours > 0
                          ? `${Math.max(quote.pavilion_hours, pavilionMinHours)} hour${Math.max(quote.pavilion_hours, pavilionMinHours) === 1 ? "" : "s"} × ${money(pavilionRate)} per hour (${pavilionMinHours} hour minimum)`
                          : `Not added (${money(pavilionRate)} per hour, ${pavilionMinHours} hour minimum)`,
                      cents: quote.pavilion_amount,
                    },
                    { label: "Audio Visual", detail: null, cents: quote.av_fee },
                  ].map((row) => (
                    <div key={row.label} className="flex items-start justify-between gap-3">
                      <div>
                        <span className="font-medium text-ink-800">{row.label}</span>
                        {row.detail ? <span className="block text-[11px] text-ink-400">{row.detail}</span> : null}
                      </div>
                      <span className="shrink-0 tabular-nums text-ink-700">{money(row.cents)}</span>
                    </div>
                  ))}
                </div>
                {quote.discount_amount > 0 || quote.addon_total > 0 || quote.tax_amount > 0 ? (
                  <div className="space-y-1.5 border-t border-ink-100 pt-2">
                    {quote.addon_total > 0 ? (
                      <div className="flex justify-between text-ink-600">
                        <span>Other add-ons</span>
                        <span className="tabular-nums">{money(quote.addon_total)}</span>
                      </div>
                    ) : null}
                    {quote.discount_amount > 0 ? (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount</span>
                        <span className="tabular-nums">−{money(quote.discount_amount)}</span>
                      </div>
                    ) : null}
                    {quote.tax_amount > 0 ? (
                      <div className="flex justify-between text-ink-600">
                        <span>
                          {taxLabel} ({taxRate}%)
                        </span>
                        <span className="tabular-nums">{money(quote.tax_amount)}</span>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="mt-2 flex justify-between border-t border-ink-100 pt-2 text-base font-semibold text-ink-900">
                  <span>Total</span>
                  <span className="tabular-nums">{money(quote.total_amount)}</span>
                </div>
                <div className="flex justify-between border-t border-ink-100 pt-2 text-sm">
                  <span>
                    <span className="font-medium text-ink-800">Deposit (refundable)</span>
                    <span className="block text-[11px] text-ink-400">Held against damage or extra cleaning. Returned after the event.</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-ink-700">{money(quote.deposit_amount)}</span>
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-ink-500">
                  <span>
                    {hours} h per day · {days} day{days === 1 ? "" : "s"}
                  </span>
                  <Badge label={customerType} tone="draft" />
                </div>
              </>
            ) : (
              <p className="text-xs text-ink-500">Choose a space to see the price.</p>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Internal" subtitle="Only staff can see this" />
          <div className="space-y-3 px-5 py-4">
            <Field label="Event coordinator">
              <Select name="coordinator_id" defaultValue="">
                <option value="">Not assigned</option>
                {coordinators.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Internal notes">
              <Textarea name="internal_notes" rows={3} placeholder="Notes for staff only." />
            </Field>
          </div>
        </Card>

        {state.error ? (
          <div className="whitespace-pre-line rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">
            {state.error}
          </div>
        ) : null}

        <div className="sticky bottom-4 flex flex-col gap-2 rounded-xl border border-ink-200 bg-white/95 p-3 shadow-sm backdrop-blur">
          <button type="submit" disabled={pending || Boolean(availability && !availability.available)} className={cn(buttonClass("primary"), "w-full")}>
            {pending ? "Saving…" : "Create booking"}
          </button>
          <p className="text-center text-[11px] text-ink-500">
            The booking starts as {repeatWeeks === "1" ? "an inquiry" : "a weekly series of inquiries"} and sends a confirmation email.
          </p>
        </div>
      </div>
    </form>
  );
}
