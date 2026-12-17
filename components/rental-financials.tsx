import { fmtMoney } from "@/lib/utils";

export interface RentalFinancialsData {
  rate_type: string;
  base_amount: number;
  membership_fee: number;
  cleaning_fee: number;
  pavilion_hours: number;
  pavilion_rate: number;
  pavilion_amount: number;
  av_fee: number;
  addon_total: number;
  discount_type?: string;
  discount_amount: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  deposit_amount: number;
}

function rateName(rateType: string): string {
  if (rateType === "half_day") return "Half day";
  if (rateType === "full_day") return "Full day";
  return "Hourly";
}

function line(label: string, detail: string | null, cents: number, boldLabel = false) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <span className={boldLabel ? "font-medium text-ink-800" : "text-ink-600"}>{label}</span>
        {detail ? <span className="block text-[11px] text-ink-400">{detail}</span> : null}
      </div>
      <span className="shrink-0 tabular-nums text-ink-700">{fmtMoney(cents)}</span>
    </div>
  );
}

/**
 * The six rental sections, each on its own row:
 * Base Rental, 24 hour membership fee, Cleaning Fee, Pavilion rental,
 * Audio Visual, and the refundable Deposit.
 */
export function RentalFinancials({
  data,
  pavilionMinHours = 2,
}: {
  data: RentalFinancialsData;
  pavilionMinHours?: number;
}) {
  const billablePavilionHours =
    data.pavilion_hours > 0 ? Math.max(data.pavilion_hours, pavilionMinHours) : 0;
  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-2">
        {line("Base Rental", rateName(data.rate_type), data.base_amount, true)}
        {line("24 hour membership fee", null, data.membership_fee, true)}
        {line("Cleaning Fee", null, data.cleaning_fee, true)}
        {line(
          "Pavilion rental",
          data.pavilion_hours > 0
            ? `${billablePavilionHours} hour${billablePavilionHours === 1 ? "" : "s"} × ${fmtMoney(data.pavilion_rate)} per hour (${pavilionMinHours} hour minimum)`
            : `Not added (${fmtMoney(data.pavilion_rate)} per hour, ${pavilionMinHours} hour minimum)`,
          data.pavilion_amount,
          true,
        )}
        {line("Audio Visual", null, data.av_fee, true)}
      </div>

      {data.addon_total > 0 || data.discount_amount > 0 || data.tax_amount > 0 || data.tax_rate > 0 ? (
        <div className="space-y-1.5 border-t border-ink-100 pt-2">
          {data.addon_total > 0 ? line("Other add-ons", null, data.addon_total) : null}
          {data.discount_amount > 0 ? (
            <div className="flex justify-between text-emerald-700">
              <span>Discount{data.discount_type && data.discount_type !== "none" ? ` (${data.discount_type.replace("_", " ")})` : ""}</span>
              <span className="tabular-nums">−{fmtMoney(data.discount_amount)}</span>
            </div>
          ) : null}
          {data.tax_amount > 0 ? line(`Tax (${data.tax_rate}%)`, null, data.tax_amount) : null}
        </div>
      ) : null}

      <div className="flex justify-between border-t border-ink-200 pt-2 text-base font-semibold text-ink-900">
        <span>Total</span>
        <span className="tabular-nums">{fmtMoney(data.total_amount)}</span>
      </div>

      <div className="border-t border-ink-100 pt-2">
        {line("Deposit (refundable)", "Held against damage or extra cleaning. Returned after the event.", data.deposit_amount, true)}
      </div>
    </div>
  );
}
