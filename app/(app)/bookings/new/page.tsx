import { redirect } from "next/navigation";
import BookingForm from "@/components/booking-form";
import { PageHeader, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { listCustomers, listSpaces, listVenues } from "@/lib/queries";
import { getSettings } from "@/lib/settings";
import type { Addon } from "@/lib/types";
import { todayISO } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function NewBookingPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; spaceId?: string }>;
}) {
  const user = await requireUser();
  if (user.role === "viewer") redirect("/bookings?error=viewer");

  const { date, spaceId } = await searchParams;
  const settings = getSettings();
  const spaces = listSpaces();
  const venues = listVenues();
  const venueName = new Map(venues.map((v) => [v.id, v.name]));
  const customers = listCustomers();
  const addons = all<Addon>("SELECT * FROM addons WHERE active = 1 ORDER BY name");
  const coordinators = all<{ id: number; name: string }>("SELECT id, name FROM users WHERE active = 1 ORDER BY name");

  return (
    <div>
      <PageHeader
        title="New booking"
        subtitle="Check availability, set the details and let the system calculate the price."
        actions={
          <a href="/bookings" className={buttonClass("secondary")}>
            Back to bookings
          </a>
        }
      />
      <BookingForm
        customers={customers.map((c) => ({ id: c.id, name: c.name, company: c.company, email: c.email, type: c.type }))}
        spaces={spaces.map((s) => ({
          id: s.id,
          name: s.name,
          venue_id: s.venue_id,
          venue_name: venueName.get(s.venue_id) ?? "",
          capacity: s.capacity,
          hourly_rate: s.hourly_rate,
          half_day_rate: s.half_day_rate,
          full_day_rate: s.full_day_rate,
          cleaning_fee: s.cleaning_fee,
        }))}
        addons={addons.map((a) => ({ id: a.id, name: a.name, price: a.price, unit: a.unit }))}
        coordinators={coordinators}
        taxEnabled={settings.tax_enabled === 1}
        taxRate={settings.tax_rate}
        taxLabel={settings.tax_label}
        memberDiscount={settings.member_discount}
        nonprofitDiscount={settings.nonprofit_discount}
        depositPercent={settings.deposit_percent}
        depositFixed={settings.deposit_fixed}
        membershipFee={settings.membership_fee}
        avFee={settings.av_fee}
        pavilionRate={settings.pavilion_rate}
        pavilionMinHours={settings.pavilion_min_hours}
        defaults={{ date: date ?? todayISO(), spaceId }}
      />
    </div>
  );
}
