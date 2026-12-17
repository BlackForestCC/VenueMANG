import { Badge, Card, CardHeader, EmptyState, Field, Input, PageHeader, Select, Table, Tabs, Td, Textarea, Th, buttonClass, inputClass } from "@/components/ui";
import { all, get } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getSettings, TIME_ZONES } from "@/lib/settings";
import { fmtDate, fmtDateTime, fmtMoney, nowISO } from "@/lib/utils";
import { saveOrgSettings, saveRentalFees, createVenue, saveVenue, toggleVenue, createSpace, saveSpace, toggleSpace, createAddon, saveAddon, toggleAddon, updateSpaceRatesBulk, createContractTemplate, saveContractTemplate, setDefaultTemplate, deleteContractTemplate } from "@/lib/actions/settings";
import { createUser, updateUserRole, resetUserPassword, toggleUserActive } from "@/lib/actions/users";
import type { Addon, ActivityLog, ContractTemplate, Space, User, Venue } from "@/lib/types";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "organisation", label: "Organisation" },
  { key: "pricing", label: "Pricing and spaces" },
  { key: "venues", label: "Venues" },
  { key: "users", label: "Users and roles" },
  { key: "contracts", label: "Contract templates" },
  { key: "activity", label: "Activity log" },
  { key: "data", label: "Data and backups" },
];

const CONTRACT_PLACEHOLDERS = [
  "org_name", "org_email", "org_phone", "org_address",
  "customer_name", "customer_company", "customer_email",
  "event_name", "event_type", "booking_code", "space_name", "venue_name",
  "event_date", "start_time", "end_time", "attendance",
  "subtotal", "base_rental", "membership_fee", "cleaning_fee", "pavilion", "audio_visual", "addons", "discount", "tax", "total", "deposit", "balance",
  "cancellation_policy", "booking_terms", "signed_name", "signed_date",
];

const EMAIL_PLACEHOLDERS = [
  "customer_name", "customer_email", "event_name", "event_type", "booking_code", "event_date",
  "start_time", "end_time", "event_date_long", "start_time_long", "end_time_long",
  "space_name", "venue_name", "venue_address", "total", "balance", "paid",
  "amount", "deposit", "receipt_no", "contract_url", "payment_url", "portal_url",
  "attendance", "room_config", "setup_minutes", "cleanup_minutes", "tables_qty", "chairs_qty", "kitchen",
  "equipment", "accommodations", "requests", "booking_terms", "cancellation_policy",
  "days_until", "when_text", "balance_message", "insurance_message",
  "org_name", "org_email", "org_phone", "org_address",
];

function Banner({ ok, err }: { ok?: string; err?: string }) {
  if (!ok && !err) return null;
  return (
    <div
      className={
        err
          ? "mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200"
          : "mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 ring-1 ring-emerald-200"
      }
    >
      {err || ok}
    </div>
  );
}

function SaveButton({ label = "Save changes" }: { label?: string }) {
  return (
    <div className="flex justify-end border-t border-ink-100 px-5 py-3">
      <button type="submit" className={buttonClass("primary")}>
        {label}
      </button>
    </div>
  );
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; ok?: string; err?: string; page?: string; user?: string; entity?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const tab = TABS.some((t) => t.key === params.tab) ? (params.tab as string) : "organisation";
  const settings = getSettings();

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Change how the venue works without touching code. Rates, taxes, contracts and access all live here."
      />
      <Banner ok={params.ok} err={params.err} />
      <Tabs tabs={TABS} active={tab} basePath="/settings" />

      {tab === "organisation" ? <OrganisationTab /> : null}
      {tab === "pricing" ? <PricingTab /> : null}
      {tab === "venues" ? <VenuesTab /> : null}
      {tab === "users" ? <UsersTab me={user} /> : null}
      {tab === "contracts" ? <ContractsTab settings={settings} /> : null}
      {tab === "activity" ? <ActivityTab params={params} /> : null}
      {tab === "data" ? <DataTab me={user} /> : null}
    </div>
  );
}

function OrganisationTab() {
  const settings = getSettings();
  return (
    <form action={saveOrgSettings} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Venue identity" subtitle="Shown on contracts, emails, receipts and the public inquiry page." />
          <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
            <Field label="Organisation name" className="sm:col-span-2">
              <Input name="org_name" defaultValue={settings.org_name} required />
            </Field>
            <Field label="Main email">
              <Input name="org_email" type="email" defaultValue={settings.org_email} />
            </Field>
            <Field label="Phone">
              <Input name="org_phone" defaultValue={settings.org_phone} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Input name="org_address" defaultValue={settings.org_address} />
            </Field>
            <Field label="Currency">
              <Select name="currency" defaultValue={settings.currency}>
                {["USD", "CAD", "GBP", "EUR", "AUD", "NZD"].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Time zone" hint="Sets what the app calls today, in the header and in date checks.">
              <Select name="time_zone" defaultValue={settings.time_zone}>
                {TIME_ZONES.map((z) => (
                  <option key={z.value} value={z.value}>
                    {z.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Email sender" hint="The name and address customers see in the from field.">
              <Input name="email_from" defaultValue={settings.email_from} />
            </Field>
            <Field label="Customer portal address" hint="Optional public base address, for example https://events.example.org. Used in email links." className="sm:col-span-2">
              <Input name="portal_base_url" defaultValue={settings.portal_base_url} placeholder="https://" />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Booking rules" subtitle="These rules apply to new inquiries and bookings." />
          <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
            <Field label="Minimum notice (hours)" hint="Inquiries closer than this need staff review.">
              <Input name="min_lead_hours" type="number" min={0} step={1} defaultValue={settings.min_lead_hours} />
            </Field>
            <Field label="Security deposit (%)" hint="Used only when the fixed deposit in Pricing and spaces is 0.">
              <Input name="deposit_percent" type="number" min={0} max={100} step={0.5} defaultValue={settings.deposit_percent} />
            </Field>
            <Field label="Payment provider">
              <Select name="payment_provider" defaultValue={settings.payment_provider}>
                <option value="manual">Manual records only</option>
                <option value="stripe">Stripe (when a key is set)</option>
              </Select>
            </Field>
            <div className="flex flex-col justify-center gap-2 pt-4">
              <label className="flex items-start gap-2 text-xs text-ink-700">
                <input type="checkbox" name="auto_approve" defaultChecked={settings.auto_approve === 1} className="mt-0.5" />
                <span>
                  Approve online inquiries automatically
                  <span className="block text-[11px] text-ink-500">Signed contracts are still required before confirmation.</span>
                </span>
              </label>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Tax and discounts" subtitle="Applied by the automatic price calculation." />
          <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-xs text-ink-700">
                <input type="checkbox" name="tax_enabled" defaultChecked={settings.tax_enabled === 1} />
                Charge tax on rentals
              </label>
            </div>
            <Field label="Tax label">
              <Input name="tax_label" defaultValue={settings.tax_label} />
            </Field>
            <Field label="Tax rate (%)">
              <Input name="tax_rate" type="number" min={0} max={100} step={0.01} defaultValue={settings.tax_rate} />
            </Field>
            <Field label="Member discount (%)">
              <Input name="member_discount" type="number" min={0} max={100} step={1} defaultValue={settings.member_discount} />
            </Field>
            <Field label="Nonprofit discount (%)">
              <Input name="nonprofit_discount" type="number" min={0} max={100} step={1} defaultValue={settings.nonprofit_discount} />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Policies in contracts" subtitle="These paragraphs fill {{cancellation_policy}} and {{booking_terms}}." />
          <div className="space-y-3 px-5 py-4">
            <Field label="Cancellation policy">
              <Textarea name="cancellation_policy" rows={4} defaultValue={settings.cancellation_policy} />
            </Field>
            <Field label="Renter rules">
              <Textarea name="booking_terms" rows={4} defaultValue={settings.booking_terms} />
            </Field>
          </div>
        </Card>
      </div>
      <Card>
        <SaveButton label="Save organisation settings" />
      </Card>
    </form>
  );
}

function PricingTab() {
  const settings = getSettings();
  const venues = all<Venue>("SELECT * FROM venues ORDER BY name");
  const spaces = all<Space>("SELECT * FROM spaces ORDER BY venue_id, sort_order, name");
  const addons = all<Addon>("SELECT * FROM addons ORDER BY active DESC, name");
  const venueName = (id: number) => venues.find((v) => v.id === id)?.name ?? "Unassigned";

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="How pricing works"
          subtitle="A rental has six sections: Base Rental, 24 hour membership fee, Cleaning Fee, Pavilion rental, Audio Visual and Deposit. The total is the first five plus other add-ons, minus discounts, plus tax. The Deposit is refundable and never counts as revenue."
        />
        <div className="grid grid-cols-1 gap-3 px-5 py-4 text-xs text-ink-600 sm:grid-cols-3">
          <p>
            <span className="font-medium text-ink-800">Hourly</span> — hours used, rounded up to the next full hour,
            times the hourly rate.
          </p>
          <p>
            <span className="font-medium text-ink-800">Half day</span> — up to 5 hours at the half-day rate. A longer
            event should use a full day.
          </p>
          <p>
            <span className="font-medium text-ink-800">Full day</span> — one flat rate per rental day, including setup
            and cleanup time.
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Rental fee defaults"
          subtitle="These values fill in for each new booking. Staff can change them on each booking. The Cleaning Fee comes from the space."
        />
        <form action={saveRentalFees} className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-3">
          <Field label="24 hour membership fee ($)">
            <Input name="membership_fee" type="number" min={0} step="0.01" defaultValue={(settings.membership_fee / 100).toFixed(2)} />
          </Field>
          <Field label="Audio Visual ($)">
            <Input name="av_fee" type="number" min={0} step="0.01" defaultValue={(settings.av_fee / 100).toFixed(2)} />
          </Field>
          <Field label="Deposit (refundable) ($)" hint="Set 0 to use the percent in Organisation.">
            <Input name="deposit_fixed" type="number" min={0} step="0.01" defaultValue={(settings.deposit_fixed / 100).toFixed(2)} />
          </Field>
          <Field label="Pavilion rental rate ($ per hour)">
            <Input name="pavilion_rate" type="number" min={0} step="0.01" defaultValue={(settings.pavilion_rate / 100).toFixed(2)} />
          </Field>
          <Field label="Pavilion minimum hours" hint="A shorter pavilion rental is charged as this many hours.">
            <Input name="pavilion_min_hours" type="number" min={0} step={1} defaultValue={settings.pavilion_min_hours} />
          </Field>
          <div className="flex items-end">
            <button type="submit" className={buttonClass("primary")}>
              Save rental fees
            </button>
          </div>
          <p className="text-[11px] text-ink-500 sm:col-span-3">
            The Cleaning Fee is set on each space below. The Deposit is refundable and does not count in the total.
          </p>
        </form>
      </Card>

      <Card>
        <CardHeader title="Rate adjustment" subtitle="Increase every rate at one venue by a percentage. Use 0 to skip." />
        <form action={updateSpaceRatesBulk} className="flex flex-wrap items-end gap-3 px-5 py-4">
          <Field label="Venue" className="min-w-48">
            <Select name="venue_id">
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Increase (%)" className="w-32">
            <Input name="increase" type="number" min={0} max={100} step={0.5} placeholder="3" />
          </Field>
          <button type="submit" className={buttonClass("secondary")}>
            Apply increase
          </button>
          <p className="text-[11px] text-ink-500">Existing bookings keep the price they were booked at.</p>
        </form>
      </Card>

      {venues.map((venue) => {
        const venueSpaces = spaces.filter((s) => s.venue_id === venue.id);
        return (
          <Card key={venue.id}>
            <CardHeader title={venue.name} subtitle={`${venueSpaces.length} rental space${venueSpaces.length === 1 ? "" : "s"}`} />
            <div className="space-y-2 px-5 py-4">
              {venueSpaces.length === 0 ? (
                <p className="text-xs text-ink-500">No spaces yet.</p>
              ) : (
                venueSpaces.map((space) => (
                  <details key={space.id} className="rounded-lg border border-ink-200 bg-ink-50/40">
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                      <span className="flex items-center gap-2 font-medium text-ink-800">
                        {space.name}
                        {!space.active ? <Badge label="archived" tone="draft" /> : null}
                      </span>
                      <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-ink-600">
                        <span>Hourly {fmtMoney(space.hourly_rate)}</span>
                        <span>Half day {fmtMoney(space.half_day_rate)}</span>
                        <span>Full day {fmtMoney(space.full_day_rate)}</span>
                        <span>Cleaning {fmtMoney(space.cleaning_fee)}</span>
                        <span className="text-ink-400">Seats {space.capacity}</span>
                      </span>
                    </summary>
                    <form action={saveSpace} className="grid grid-cols-1 gap-3 border-t border-ink-200 px-4 py-3 sm:grid-cols-3">
                      <input type="hidden" name="id" value={space.id} />
                      <Field label="Space name" className="sm:col-span-2">
                        <Input name="name" defaultValue={space.name} required />
                      </Field>
                      <Field label="Venue">
                        <Select name="venue_id" defaultValue={space.venue_id}>
                          {venues.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Description" className="sm:col-span-3">
                        <Input name="description" defaultValue={space.description} />
                      </Field>
                      <Field label="Seats">
                        <Input name="capacity" type="number" min={0} defaultValue={space.capacity} />
                      </Field>
                      <Field label="Setup minutes">
                        <Input name="setup_minutes" type="number" min={0} defaultValue={space.setup_minutes} />
                      </Field>
                      <Field label="Sort order">
                        <Input name="sort_order" type="number" min={0} defaultValue={space.sort_order} />
                      </Field>
                      <Field label="Hourly rate ($)">
                        <Input name="hourly_rate" type="number" min={0} step="0.01" defaultValue={(space.hourly_rate / 100).toFixed(2)} />
                      </Field>
                      <Field label="Half-day rate ($)">
                        <Input name="half_day_rate" type="number" min={0} step="0.01" defaultValue={(space.half_day_rate / 100).toFixed(2)} />
                      </Field>
                      <Field label="Full-day rate ($)">
                        <Input name="full_day_rate" type="number" min={0} step="0.01" defaultValue={(space.full_day_rate / 100).toFixed(2)} />
                      </Field>
                      <Field label="Cleaning Fee ($)">
                        <Input name="cleaning_fee" type="number" min={0} step="0.01" defaultValue={(space.cleaning_fee / 100).toFixed(2)} />
                      </Field>
                      <div className="flex items-end gap-2 sm:col-span-2">
                        <button type="submit" className={buttonClass("primary", "sm")}>
                          Save space
                        </button>
                      </div>
                    </form>
                    <form action={toggleSpace} className="border-t border-ink-200 px-4 py-2">
                      <input type="hidden" name="id" value={space.id} />
                      <button type="submit" className={buttonClass("ghost", "sm")}>
                        {space.active ? "Archive this space" : "Restore this space"}
                      </button>
                    </form>
                  </details>
                ))
              )}
            </div>
          </Card>
        );
      })}

      <Card>
        <details>
          <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-ink-900">Add a rental space</summary>
          <form action={createSpace} className="grid grid-cols-1 gap-3 border-t border-ink-100 px-5 py-4 sm:grid-cols-3">
            <Field label="Space name" className="sm:col-span-2">
              <Input name="name" required placeholder="Garden Room" />
            </Field>
            <Field label="Venue">
              <Select name="venue_id">
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Description" className="sm:col-span-3">
              <Input name="description" placeholder="What is in the room and who it suits" />
            </Field>
            <Field label="Seats">
              <Input name="capacity" type="number" min={0} defaultValue={40} />
            </Field>
            <Field label="Hourly rate ($)">
              <Input name="hourly_rate" type="number" min={0} step="0.01" defaultValue="50" />
            </Field>
            <Field label="Half-day rate ($)">
              <Input name="half_day_rate" type="number" min={0} step="0.01" defaultValue="180" />
            </Field>
            <Field label="Full-day rate ($)">
              <Input name="full_day_rate" type="number" min={0} step="0.01" defaultValue="300" />
            </Field>
            <Field label="Cleaning Fee ($)">
              <Input name="cleaning_fee" type="number" min={0} step="0.01" defaultValue="300" />
            </Field>
            <Field label="Setup minutes">
              <Input name="setup_minutes" type="number" min={0} defaultValue={30} />
            </Field>
            <input type="hidden" name="active" value="1" />
            <div className="flex items-end sm:col-span-3">
              <button type="submit" className={buttonClass("primary")}>
                Add space
              </button>
            </div>
          </form>
        </details>
      </Card>

      <Card>
        <CardHeader title="Add-ons and extra fees" subtitle="Optional services staff can attach to a booking." />
        <div className="grid grid-cols-1 gap-3 px-5 py-4 md:grid-cols-2">
          {addons.map((addon) => (
            <div key={addon.id} className="rounded-lg border border-ink-200 p-3">
              <form action={saveAddon} className="space-y-2">
                <input type="hidden" name="id" value={addon.id} />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink-800">{addon.name}</span>
                  {!addon.active ? <Badge label="archived" tone="draft" /> : null}
                </div>
                <div className="grid grid-cols-[1fr_90px_100px] gap-2">
                  <Input name="name" defaultValue={addon.name} aria-label="Add-on name" />
                  <Input name="price" type="number" min={0} step="0.01" defaultValue={(addon.price / 100).toFixed(2)} aria-label="Price" />
                  <Input name="unit" defaultValue={addon.unit} aria-label="Unit" />
                </div>
                <div className="flex gap-2">
                  <button type="submit" className={buttonClass("secondary", "sm")}>
                    Save
                  </button>
                  <span className="text-[11px] text-ink-500">Price in dollars. Unit, for example each or table.</span>
                </div>
              </form>
              <form action={toggleAddon} className="mt-1">
                <input type="hidden" name="id" value={addon.id} />
                <button type="submit" className={buttonClass("ghost", "sm")}>
                  {addon.active ? "Archive" : "Restore"}
                </button>
              </form>
            </div>
          ))}
        </div>
        <form action={createAddon} className="grid grid-cols-1 gap-3 border-t border-ink-100 px-5 py-4 sm:grid-cols-4">
          <Field label="New add-on">
            <Input name="name" required placeholder="Portable heater" />
          </Field>
          <Field label="Price ($)">
            <Input name="price" type="number" min={0} step="0.01" defaultValue="25" />
          </Field>
          <Field label="Unit">
            <Input name="unit" defaultValue="each" />
          </Field>
          <div className="flex items-end">
            <button type="submit" className={buttonClass("primary")}>
              Add
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}

function VenuesTab() {
  const venues = all<Venue>("SELECT * FROM venues ORDER BY name");
  const spaceCount = (id: number) => get<{ c: number }>("SELECT COUNT(*) AS c FROM spaces WHERE venue_id = ?", id)?.c ?? 0;
  const bookingCount = (id: number) => get<{ c: number }>("SELECT COUNT(*) AS c FROM bookings WHERE venue_id = ?", id)?.c ?? 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Venues"
          subtitle="One account can run several venues. Each venue holds its own spaces, calendar and reports."
          action={<span className="text-xs text-ink-500">{venues.length} total</span>}
        />
      </Card>

      {venues.map((venue) => (
        <Card key={venue.id}>
          <details>
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-sm">
              <span className="flex items-center gap-2 font-semibold text-ink-900">
                {venue.name}
                {venue.active ? <Badge label="active" tone="confirmed" /> : <Badge label="archived" tone="draft" />}
              </span>
              <span className="text-xs text-ink-500">
                {spaceCount(venue.id)} spaces · {bookingCount(venue.id)} bookings
              </span>
            </summary>
            <form action={saveVenue} className="grid grid-cols-1 gap-3 border-t border-ink-100 px-5 py-4 sm:grid-cols-2">
              <input type="hidden" name="id" value={venue.id} />
              <Field label="Name" className="sm:col-span-2">
                <Input name="name" defaultValue={venue.name} required />
              </Field>
              <Field label="Street address">
                <Input name="address" defaultValue={venue.address} />
              </Field>
              <Field label="City">
                <Input name="city" defaultValue={venue.city} />
              </Field>
              <Field label="State">
                <Input name="state" defaultValue={venue.state} />
              </Field>
              <Field label="ZIP">
                <Input name="zip" defaultValue={venue.zip} />
              </Field>
              <Field label="Phone">
                <Input name="phone" defaultValue={venue.phone} />
              </Field>
              <Field label="Email">
                <Input name="email" type="email" defaultValue={venue.email} />
              </Field>
              <Field label="Internal notes" className="sm:col-span-2">
                <Input name="notes" defaultValue={venue.notes} />
              </Field>
              <div className="sm:col-span-2">
                <label className="flex items-center gap-2 text-xs text-ink-700">
                  <input type="checkbox" name="active" defaultChecked={venue.active === 1} />
                  Active and bookable
                </label>
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <button type="submit" className={buttonClass("primary")}>
                  Save venue
                </button>
              </div>
            </form>
            <form action={toggleVenue} className="border-t border-ink-100 px-5 py-2">
              <input type="hidden" name="id" value={venue.id} />
              <button type="submit" className={buttonClass("ghost", "sm")}>
                {venue.active ? "Archive venue" : "Restore venue"}
              </button>
            </form>
          </details>
        </Card>
      ))}

      <Card>
        <details>
          <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-ink-900">Add a venue</summary>
          <form action={createVenue} className="grid grid-cols-1 gap-3 border-t border-ink-100 px-5 py-4 sm:grid-cols-2">
            <Field label="Name" className="sm:col-span-2">
              <Input name="name" required placeholder="Harborview Hall" />
            </Field>
            <Field label="Street address">
              <Input name="address" />
            </Field>
            <Field label="City">
              <Input name="city" />
            </Field>
            <Field label="State">
              <Input name="state" />
            </Field>
            <Field label="ZIP">
              <Input name="zip" />
            </Field>
            <Field label="Phone">
              <Input name="phone" />
            </Field>
            <Field label="Email">
              <Input name="email" type="email" />
            </Field>
            <Field label="Internal notes" className="sm:col-span-2">
              <Input name="notes" />
            </Field>
            <input type="hidden" name="active" value="1" />
            <div className="sm:col-span-2">
              <button type="submit" className={buttonClass("primary")}>
                Add venue
              </button>
            </div>
          </form>
        </details>
      </Card>
    </div>
  );
}

function UsersTab({ me }: { me: { id: number; role: string } }) {
  const users = all<Pick<User, "id" | "name" | "email" | "role" | "phone" | "active" | "created_at">>(
    "SELECT id, name, email, role, phone, active, created_at FROM users ORDER BY active DESC, name",
  );

  if (me.role !== "admin") {
    return (
      <Card>
        <EmptyState
          title="Administrators only"
          hint="Only an administrator can add users or change roles. Ask an administrator if you need access."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Staff accounts"
          subtitle="Administrators change every setting. Staff manage bookings, customers and money. Viewers can read only."
        />
        <Table
          head={
            <tr>
              <Th>User</Th>
              <Th>Role</Th>
              <Th>Status</Th>
              <Th>Created</Th>
              <Th>Actions</Th>
            </tr>
          }
        >
          {users.map((u) => (
            <tr key={u.id} className={u.active ? "" : "bg-ink-50/60"}>
              <Td>
                <p className="font-medium text-ink-900">{u.name}</p>
                <p className="text-xs text-ink-500">{u.email}</p>
              </Td>
              <Td>
                <form action={updateUserRole} className="flex items-center gap-2">
                  <input type="hidden" name="id" value={u.id} />
                  <Select name="role" defaultValue={u.role} className="w-32 py-1 text-xs">
                    <option value="admin">Admin</option>
                    <option value="staff">Staff</option>
                    <option value="viewer">Viewer</option>
                  </Select>
                  <button type="submit" className={buttonClass("secondary", "sm")}>
                    Set
                  </button>
                </form>
              </Td>
              <Td>
                {u.active ? <Badge label="active" tone="confirmed" /> : <Badge label="inactive" tone="draft" />}
                {u.id === me.id ? <span className="ml-2 text-[11px] text-ink-400">you</span> : null}
              </Td>
              <Td className="whitespace-nowrap text-xs">{fmtDate(u.created_at)}</Td>
              <Td>
                <details>
                  <summary className="cursor-pointer text-xs text-brand-700">Reset password</summary>
                  <form action={resetUserPassword} className="mt-2 flex items-center gap-2">
                    <input type="hidden" name="id" value={u.id} />
                    <input
                      name="password"
                      type="password"
                      minLength={8}
                      required
                      placeholder="New password"
                      className={`${inputClass} w-40 py-1 text-xs`}
                    />
                    <button type="submit" className={buttonClass("secondary", "sm")}>
                      Save
                    </button>
                  </form>
                </details>
                {u.id === me.id ? (
                  <span className="mt-1 block text-[11px] text-ink-400">You cannot deactivate yourself.</span>
                ) : (
                  <form action={toggleUserActive} className="mt-1">
                    <input type="hidden" name="id" value={u.id} />
                    <button type="submit" className={buttonClass("ghost", "sm")}>
                      {u.active ? "Deactivate" : "Reactivate"}
                    </button>
                  </form>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card>
        <CardHeader title="Add a user" subtitle="Share the first password through a secure channel, then change it." />
        <form action={createUser} className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
          <Field label="Full name">
            <Input name="name" required placeholder="Sam Rivera" />
          </Field>
          <Field label="Email">
            <Input name="email" type="email" required placeholder="sam@example.org" />
          </Field>
          <Field label="First password" hint="At least 8 characters.">
            <Input name="password" type="password" minLength={8} required />
          </Field>
          <Field label="Role">
            <Select name="role" defaultValue="staff">
              <option value="staff">Staff</option>
              <option value="admin">Administrator</option>
              <option value="viewer">Viewer</option>
            </Select>
          </Field>
          <Field label="Phone (optional)">
            <Input name="phone" />
          </Field>
          <div className="flex items-end">
            <button type="submit" className={buttonClass("primary")}>
              Create user
            </button>
          </div>
        </form>
      </Card>

      <Card>
        <CardHeader title="What each role can do" />
        <div className="grid grid-cols-1 gap-4 px-5 py-4 text-xs text-ink-600 sm:grid-cols-3">
          <div>
            <p className="font-semibold text-ink-800">Administrator</p>
            <p className="mt-1">All settings, users, data export, contract templates, plus every booking and payment action.</p>
          </div>
          <div>
            <p className="font-semibold text-ink-800">Staff</p>
            <p className="mt-1">Bookings, customers, contracts, payments, reports and most settings. No user management or full backup.</p>
          </div>
          <div>
            <p className="font-semibold text-ink-800">Viewer</p>
            <p className="mt-1">Read-only access to bookings, customers, reports and the outbox. No changes, no sends.</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function ContractsTab({ settings }: { settings: { default_template_id: number } }) {
  const templates = all<ContractTemplate>("SELECT * FROM contract_templates ORDER BY is_default DESC, id");
  const usage = (id: number) => get<{ c: number }>("SELECT COUNT(*) AS c FROM bookings WHERE template_id = ?", id)?.c ?? 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Contract templates"
          subtitle="Placeholders fill in from the booking. A signed contract keeps the text it was signed with."
        />
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-ink-700">Available placeholders</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {CONTRACT_PLACEHOLDERS.map((p) => (
              <code key={p} className="rounded bg-ink-100 px-1.5 py-0.5 text-[11px] text-ink-700">{`{{${p}}}`}</code>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-ink-500">
            The default template is used when staff generate a contract. Current default: template ID {settings.default_template_id}.
          </p>
        </div>
      </Card>

      {templates.map((template) => (
        <Card key={template.id}>
          <details>
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-sm">
              <span className="flex items-center gap-2 font-medium text-ink-900">
                {template.name}
                {template.is_default ? <Badge label="default" tone="confirmed" /> : null}
                {!template.active ? <Badge label="archived" tone="draft" /> : null}
              </span>
              <span className="text-xs text-ink-500">Used by {usage(template.id)} bookings</span>
            </summary>
            <form action={saveContractTemplate} className="space-y-3 border-t border-ink-100 px-5 py-4">
              <input type="hidden" name="id" value={template.id} />
              <Field label="Template name">
                <Input name="name" defaultValue={template.name} required />
              </Field>
              <Field label="Contract text">
                <Textarea name="body" rows={18} defaultValue={template.body} className="font-mono text-xs" required />
              </Field>
              <label className="flex items-center gap-2 text-xs text-ink-700">
                <input type="checkbox" name="active" defaultChecked={template.active === 1} />
                Active (can be chosen when generating a contract)
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={buttonClass("primary")}>
                  Save template
                </button>
              </div>
            </form>
            <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 px-5 py-2">
              {template.is_default ? (
                <span className="text-[11px] text-ink-500">This is the default template.</span>
              ) : (
                <form action={setDefaultTemplate}>
                  <input type="hidden" name="id" value={template.id} />
                  <button type="submit" className={buttonClass("secondary", "sm")}>
                    Make default
                  </button>
                </form>
              )}
              <details>
                <summary className="cursor-pointer text-[11px] text-rose-700">Delete template</summary>
                <form action={deleteContractTemplate} className="mt-2 flex items-center gap-2">
                  <input type="hidden" name="id" value={template.id} />
                  <button type="submit" className={buttonClass("danger", "sm")}>
                    Confirm delete
                  </button>
                  <span className="text-[11px] text-ink-500">
                    {usage(template.id) > 0 ? "In use: the template is archived instead." : "This cannot be undone."}
                  </span>
                </form>
              </details>
            </div>
          </details>
        </Card>
      ))}

      <Card>
        <details>
          <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-ink-900">Add a contract template</summary>
          <form action={createContractTemplate} className="space-y-3 border-t border-ink-100 px-5 py-4">
            <Field label="Template name">
              <Input name="name" required placeholder="Wedding package agreement" />
            </Field>
            <Field label="Contract text" hint="Use the placeholders shown above. Keep the signature section at the end.">
              <Textarea name="body" rows={16} className="font-mono text-xs" required defaultValue={"FACILITY RENTAL AGREEMENT\n\nVenue: {{org_name}}\nRenter: {{customer_name}}\nEvent: {{event_name}}\nDate: {{event_date}}, {{start_time}} to {{end_time}}\nSpace: {{space_name}}\nTotal: {{total}}\n\nThis agreement is between {{org_name}} and the Renter. The Renter follows the venue rules and pays all fees before the event.\n\nSigned: {{signed_name}}\nDate: {{signed_date}}\n"} />
            </Field>
            <button type="submit" className={buttonClass("primary")}>
              Create template
            </button>
          </form>
        </details>
      </Card>
    </div>
  );
}

function ActivityTab({ params }: { params: { page?: string; user?: string; entity?: string } }) {
  const settings = getSettings();
  const page = Math.max(1, Number(params.page) || 1);
  const perPage = 30;
  const where: string[] = [];
  const args: unknown[] = [];
  if (params.user) {
    where.push("user_id = ?");
    args.push(Number(params.user));
  }
  if (params.entity) {
    where.push("entity = ?");
    args.push(params.entity);
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = get<{ c: number }>(`SELECT COUNT(*) AS c FROM activity_logs ${clause}`, ...args)?.c ?? 0;
  const logs = all<ActivityLog>(
    `SELECT * FROM activity_logs ${clause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    ...args,
    perPage,
    (page - 1) * perPage,
  );
  const users = all<Pick<User, "id" | "name">>("SELECT id, name FROM users ORDER BY name");
  const entities = all<{ entity: string }>("SELECT DISTINCT entity FROM activity_logs ORDER BY entity");
  const pages = Math.max(1, Math.ceil(total / perPage));
  const filterQuery = (extra: Record<string, string | number> = {}) => {
    const qp = new URLSearchParams({ tab: "activity" });
    if (params.user) qp.set("user", params.user);
    if (params.entity) qp.set("entity", params.entity);
    for (const [k, v] of Object.entries(extra)) qp.set(k, String(v));
    return `/settings?${qp.toString()}`;
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Who changed what"
          subtitle={`${total} recorded action${total === 1 ? "" : "s"}. Every booking, payment, contract and setting change is logged.`}
          action={
            <a href="/api/export/activity.csv" className={buttonClass("secondary", "sm")}>
              Download CSV
            </a>
          }
        />
        <form method="GET" action="/settings" className="flex flex-wrap items-end gap-3 border-b border-ink-100 px-5 py-3">
          <input type="hidden" name="tab" value="activity" />
          <Field label="User" className="w-48">
            <Select name="user" defaultValue={params.user ?? ""}>
              <option value="">All users</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Entity" className="w-44">
            <Select name="entity" defaultValue={params.entity ?? ""}>
              <option value="">All types</option>
              {entities.map((e) => (
                <option key={e.entity} value={e.entity}>
                  {e.entity}
                </option>
              ))}
            </Select>
          </Field>
          <button type="submit" className={buttonClass("secondary")}>
            Filter
          </button>
          <a href="/settings?tab=activity" className="text-xs text-ink-500 hover:underline">
            Clear
          </a>
          <span className="ml-auto text-[11px] text-ink-500">{settings.org_name}</span>
        </form>

        {logs.length === 0 ? (
          <EmptyState title="No activity matches this filter" />
        ) : (
          <Table
            head={
              <tr>
                <Th>Time</Th>
                <Th>User</Th>
                <Th>Action</Th>
                <Th>Entity</Th>
                <Th>Detail</Th>
              </tr>
            }
          >
            {logs.map((log) => (
              <tr key={log.id}>
                <Td className="whitespace-nowrap text-xs text-ink-500">{fmtDateTime(log.created_at)}</Td>
                <Td className="whitespace-nowrap text-xs">{log.user_name || "System"}</Td>
                <Td>
                  <Badge label={log.action} tone={log.action === "delete" ? "failed" : log.action === "create" ? "confirmed" : "draft"} />
                </Td>
                <Td className="whitespace-nowrap text-xs">
                  {log.entity}
                  {log.entity_id ? <span className="text-ink-400"> #{log.entity_id}</span> : null}
                </Td>
                <Td className="text-xs">{log.detail}</Td>
              </tr>
            ))}
          </Table>
        )}

        {pages > 1 ? (
          <div className="flex items-center justify-between border-t border-ink-100 px-5 py-3 text-xs text-ink-500">
            <span>
              Page {page} of {pages}
            </span>
            <div className="flex gap-2">
              {page > 1 ? (
                <a href={filterQuery({ page: page - 1 })} className={buttonClass("secondary", "sm")}>
                  Previous
                </a>
              ) : null}
              {page < pages ? (
                <a href={filterQuery({ page: page + 1 })} className={buttonClass("secondary", "sm")}>
                  Next
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function DataTab({ me }: { me: { role: string } }) {
  const counts = {
    bookings: get<{ c: number }>("SELECT COUNT(*) AS c FROM bookings")?.c ?? 0,
    customers: get<{ c: number }>("SELECT COUNT(*) AS c FROM customers")?.c ?? 0,
    payments: get<{ c: number }>("SELECT COUNT(*) AS c FROM payments")?.c ?? 0,
    contracts: get<{ c: number }>("SELECT COUNT(*) AS c FROM contracts")?.c ?? 0,
    messages: get<{ c: number }>("SELECT COUNT(*) AS c FROM messages")?.c ?? 0,
  };
  const exports = [
    { href: "/api/export/full", label: "Full data backup (JSON)", hint: "Every table in one file. Keep it somewhere safe." },
    { href: "/api/export/bookings.csv", label: "Bookings (CSV)", hint: `${counts.bookings} rows with customer address and the full rental breakout.` },
    { href: "/api/export/customers.csv", label: "Customers (CSV)", hint: `${counts.customers} rows.` },
    { href: "/api/export/payments.csv", label: "Payments (CSV)", hint: `${counts.payments} rows including receipts and refunds.` },
    { href: "/api/export/contracts.csv", label: "Contracts (CSV)", hint: `${counts.contracts} rows with signature status.` },
    { href: "/api/export/activity.csv", label: "Activity log (CSV)", hint: "Full audit trail." },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Your data"
          subtitle="You own all of it. Take a copy at any time, with no lock-in and no per-booking fee."
        />
        <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
          {exports.map((e) => (
            <a key={e.href} href={e.href} className="rounded-lg border border-ink-200 p-3 transition hover:border-brand-300 hover:bg-brand-50/40">
              <span className="block text-sm font-medium text-ink-800">{e.label}</span>
              <span className="mt-0.5 block text-[11px] text-ink-500">{e.hint}</span>
            </a>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title="Backups and recovery" subtitle="How the database is kept safe." />
        <div className="space-y-3 px-5 py-4 text-xs leading-relaxed text-ink-600">
          <p>
            The database is one SQLite file in the data folder: <code className="rounded bg-ink-100 px-1 py-0.5">data/venueflow.db</code> by
            default, or the folder you set with <code className="rounded bg-ink-100 px-1 py-0.5">DATA_DIR</code>. It runs in write-ahead log
            mode, so the <code className="rounded bg-ink-100 px-1 py-0.5">-wal</code> file next to it holds the newest writes. Copy both
            files, or use the JSON backup above, which always holds a consistent snapshot.
          </p>
          <p>
            <span className="font-medium text-ink-800">Recovery:</span> stop the app, put the backup file back as
            <code className="mx-1 rounded bg-ink-100 px-1 py-0.5">venueflow.db</code> in the data folder, remove the old
            <code className="mx-1 rounded bg-ink-100 px-1 py-0.5">-wal</code> and <code className="rounded bg-ink-100 px-1 py-0.5">-shm</code> files,
            then start the app again.
          </p>
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800 ring-1 ring-emerald-200">
            The app writes a copy of the database to the backups folder once a day and keeps the newest 14. Change the count with
            <code className="mx-1 rounded bg-white px-1 py-0.5">BACKUP_KEEP</code>, or stop the job with
            <code className="mx-1 rounded bg-white px-1 py-0.5">BACKUP_DISABLED=1</code>. The job runs only while the app is running.
          </p>
          <p>
            Uploaded insurance documents live in the uploads folder inside the data folder. Include that folder in every backup.
          </p>
          <p className="text-[11px] text-ink-500">
            {counts.messages} outbox messages. Snapshot prepared {fmtDateTime(nowISO())}.
          </p>
        </div>
        <div className="border-t border-ink-100 px-5 py-3 text-[11px] text-ink-500">
          Exports need a signed-in account. A backup holds personal and payment data, so share it only with people who may see that
          data.
          {me.role !== "admin" ? " Ask an administrator before you download the full backup." : ""}
        </div>
      </Card>
    </div>
  );
}
