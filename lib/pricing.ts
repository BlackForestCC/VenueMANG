import type { CustomerType, DiscountType, RateType, Space } from "./types";

export const HALF_DAY_HOURS = 5;

export interface AddonInput {
  qty: number;
  unitPrice: number;
}

export interface QuoteInput {
  rateType: RateType;
  hours: number;
  days: number;
  space: Pick<Space, "hourly_rate" | "half_day_rate" | "full_day_rate" | "cleaning_fee">;
  addons: AddonInput[];
  discountType: DiscountType;
  discountValue: number;
  taxRate: number;
  taxEnabled: boolean;
  customerType: CustomerType;
  memberDiscount: number;
  nonprofitDiscount: number;
  cleaningFee?: number;
  membershipFee?: number;
  pavilionHours?: number;
  pavilionRate?: number;
  pavilionMinHours?: number;
  avFee?: number;
  securityDeposit?: number;
  depositPercent?: number;
  depositFixed?: number;
}

export interface Quote {
  base_amount: number;
  discount_amount: number;
  cleaning_fee: number;
  membership_fee: number;
  pavilion_hours: number;
  pavilion_rate: number;
  pavilion_amount: number;
  av_fee: number;
  addon_total: number;
  tax_amount: number;
  total_amount: number;
  deposit_amount: number;
  hours: number;
  rate_label: string;
  applied_rate: number;
}

export function rateFor(rateType: RateType, hours: number, days: number, space: QuoteInput["space"]): { amount: number; label: string; rate: number } {
  const sessions = Math.max(1, Math.round(days));
  if (rateType === "hourly") {
    const billable = Math.max(1, Math.ceil(hours));
    return {
      amount: billable * space.hourly_rate,
      label: `${billable} hour${billable === 1 ? "" : "s"} × hourly rate`,
      rate: space.hourly_rate,
    };
  }
  if (rateType === "half_day") {
    return {
      amount: sessions * space.half_day_rate,
      label: `Half day${sessions > 1 ? ` × ${sessions} days` : ""} (up to ${HALF_DAY_HOURS} hours)`,
      rate: space.half_day_rate,
    };
  }
  return {
    amount: sessions * space.full_day_rate,
    label: `Full day${sessions > 1 ? ` × ${sessions} days` : ""}`,
    rate: space.full_day_rate,
  };
}

export function pavilionBillableHours(hours: number, minHours: number): number {
  if (!(hours > 0)) return 0;
  return Math.max(hours, minHours > 0 ? minHours : 0);
}

export function calcQuote(input: QuoteInput): Quote {
  const { amount: base, label, rate } = rateFor(input.rateType, input.hours, input.days, input.space);
  const addonTotal = input.addons.reduce((sum, a) => sum + Math.round(a.qty * a.unitPrice), 0);
  const cleaning = input.cleaningFee ?? input.space.cleaning_fee ?? 0;
  const membership = Math.max(0, Math.round(input.membershipFee ?? 0));
  const pavilionRate = Math.max(0, Math.round(input.pavilionRate ?? 0));
  const pavilionHoursRaw = Math.max(0, input.pavilionHours ?? 0);
  const pavilionHours = pavilionBillableHours(pavilionHoursRaw, input.pavilionMinHours ?? 2);
  const pavilionAmount = Math.round(pavilionHours * pavilionRate);
  const av = Math.max(0, Math.round(input.avFee ?? 0));

  let discountPercent = 0;
  let discountFlat = 0;
  if (input.discountType === "member") discountPercent = input.memberDiscount;
  else if (input.discountType === "nonprofit") discountPercent = input.nonprofitDiscount;
  else if (input.discountType === "custom_percent") discountPercent = input.discountValue;
  else if (input.discountType === "custom_amount") discountFlat = input.discountValue;

  let discount = Math.round((base * discountPercent) / 100) + discountFlat;
  discount = Math.max(0, Math.min(discount, base));

  const taxableBase = Math.max(0, base - discount + cleaning + membership + pavilionAmount + av + addonTotal);
  const tax = input.taxEnabled ? Math.round((taxableBase * input.taxRate) / 100) : 0;
  const total = taxableBase + tax;

  const deposit =
    input.securityDeposit && input.securityDeposit > 0
      ? Math.round(input.securityDeposit)
      : input.depositFixed && input.depositFixed > 0
        ? Math.round(input.depositFixed)
        : Math.round((total * (input.depositPercent ?? 25)) / 100);

  return {
    base_amount: base,
    discount_amount: discount,
    cleaning_fee: cleaning,
    membership_fee: membership,
    pavilion_hours: pavilionHoursRaw,
    pavilion_rate: pavilionRate,
    pavilion_amount: pavilionAmount,
    av_fee: av,
    addon_total: addonTotal,
    tax_amount: tax,
    total_amount: total,
    deposit_amount: deposit,
    hours: input.hours,
    rate_label: label,
    applied_rate: rate,
  };
}
