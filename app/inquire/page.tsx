import { all } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import type { Space, Venue } from "@/lib/types";
import InquiryForm from "@/components/inquiry-form";
import { todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Request a space rental",
  description: "Send a rental request for a room or event space and check availability.",
};

export default async function InquirePage() {
  const settings = getSettings();
  const venues = all<Venue>("SELECT * FROM venues WHERE active = 1 ORDER BY name");
  const spaces = all<Space & { venue_name: string }>(
    `SELECT s.*, v.name AS venue_name FROM spaces s
     JOIN venues v ON v.id = s.venue_id
     WHERE s.active = 1 AND v.active = 1
     ORDER BY v.name, s.sort_order, s.name`,
  );

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink-900 text-sm font-bold text-white">
              {settings.org_name.slice(0, 1)}
            </span>
            <div>
              <p className="text-sm font-semibold text-ink-900">{settings.org_name}</p>
              <p className="text-[11px] text-ink-500">{settings.org_address}</p>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs text-ink-500">
            <a href={`tel:${settings.org_phone.replace(/[^0-9+]/g, "")}`} className="hover:text-ink-900">
              {settings.org_phone}
            </a>
            <a href="/login" className="font-medium text-brand-700 hover:underline">
              Staff sign in
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-10">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Rental inquiry</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink-900">Request a room or event space</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-600">
            Tell us what you need. We check availability as you type, then a coordinator reviews the request and
            replies within one business day. A request is not a confirmed booking until you receive an approval and
            sign the rental agreement.
          </p>
        </div>

        <div className="mt-8">
          <InquiryForm
            today={todayISO()}
            venues={venues.map((v) => ({ id: v.id, name: v.name, address: v.address, city: v.city }))}
            spaces={spaces.map((s) => ({
              id: s.id,
              venueId: s.venue_id,
              venueName: s.venue_name,
              name: s.name,
              description: s.description,
              capacity: s.capacity,
              hourly: (s.hourly_rate / 100).toFixed(0),
              halfDay: (s.half_day_rate / 100).toFixed(0),
              fullDay: (s.full_day_rate / 100).toFixed(0),
            }))}
            org={{
              name: settings.org_name,
              email: settings.org_email,
              phone: settings.org_phone,
              leadHours: settings.min_lead_hours,
            }}
          />
        </div>

        <p className="mt-8 text-xs text-ink-500">
          {settings.org_name} · {settings.org_address} · {settings.org_phone} · {settings.org_email}
        </p>
      </main>
    </div>
  );
}
