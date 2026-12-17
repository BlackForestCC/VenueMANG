export type Role = "admin" | "staff" | "viewer";

export type BookingStatus =
  | "inquiry"
  | "pending"
  | "approved"
  | "confirmed"
  | "completed"
  | "canceled"
  | "declined";

export type RateType = "hourly" | "half_day" | "full_day";

export type DiscountType = "none" | "member" | "nonprofit" | "custom_percent" | "custom_amount";

export type PaymentKind =
  | "deposit"
  | "rental"
  | "other"
  | "security"
  | "refund"
  | "security_refund";
export type PaymentMethod = "card" | "cash" | "check" | "transfer" | "other";
export type PaymentStatus = "completed" | "pending" | "failed";

export interface User {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  role: Role;
  phone: string | null;
  active: number;
  created_at: string;
}

export interface SessionUser {
  id: number;
  name: string;
  email: string;
  role: Role;
}

export interface Venue {
  id: number;
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
  email: string;
  notes: string;
  active: number;
  created_at: string;
}

export interface Space {
  id: number;
  venue_id: number;
  name: string;
  description: string;
  capacity: number;
  hourly_rate: number;
  half_day_rate: number;
  full_day_rate: number;
  cleaning_fee: number;
  setup_minutes: number;
  active: number;
  sort_order: number;
}

export type CustomerType = "individual" | "business" | "nonprofit" | "member";

export interface Customer {
  id: number;
  name: string;
  company: string;
  type: CustomerType;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  billing_name: string;
  billing_email: string;
  billing_address: string;
  tax_exempt: number;
  notes: string;
  portal_token: string;
  created_at: string;
}

export interface ContractTemplate {
  id: number;
  name: string;
  body: string;
  active: number;
  is_default: number;
  created_at: string;
}

export interface Booking {
  id: number;
  code: string;
  venue_id: number;
  space_id: number;
  customer_id: number;
  event_name: string;
  event_type: string;
  description: string;
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  setup_minutes: number;
  cleanup_minutes: number;
  attendance: number;
  room_config: string;
  tables_qty: number;
  chairs_qty: number;
  kitchen: number;
  equipment: string;
  accommodations: string;
  requests: string;
  status: BookingStatus;
  rate_type: RateType;
  hours: number;
  base_amount: number;
  discount_type: DiscountType;
  discount_value: number;
  discount_amount: number;
  cleaning_fee: number;
  membership_fee: number;
  pavilion_hours: number;
  pavilion_rate: number;
  pavilion_amount: number;
  av_fee: number;
  addon_total: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  deposit_amount: number;
  coordinator_id: number | null;
  internal_notes: string;
  source: string;
  template_id: number | null;
  contract_id: number | null;
  created_at: string;
  updated_at: string;
  canceled_at: string | null;
  cancellation_reason: string;
  created_by: number | null;
}

export interface Contract {
  id: number;
  booking_id: number;
  template_id: number | null;
  body: string;
  status: "draft" | "sent" | "signed" | "void";
  sent_at: string | null;
  signed_name: string;
  signed_at: string | null;
  signed_ip: string;
  created_at: string;
}

export interface Payment {
  id: number;
  booking_id: number | null;
  customer_id: number | null;
  amount: number;
  kind: PaymentKind;
  method: PaymentMethod;
  status: PaymentStatus;
  reference: string;
  note: string;
  paid_at: string;
  receipt_no: string;
  stripe_session_id: string;
  created_at: string;
}

export interface Addon {
  id: number;
  name: string;
  price: number;
  unit: string;
  venue_id: number | null;
  active: number;
}

export interface BookingAddon {
  id: number;
  booking_id: number;
  addon_id: number | null;
  name: string;
  qty: number;
  unit_price: number;
}

export interface Block {
  id: number;
  venue_id: number;
  space_id: number | null;
  title: string;
  reason: string;
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  created_by: number | null;
  created_at: string;
}

export interface DocumentRow {
  id: number;
  customer_id: number | null;
  booking_id: number | null;
  kind: string;
  name: string;
  file_path: string;
  mime: string;
  size: number;
  note: string;
  uploaded_at: string;
}

export interface EmailTemplate {
  id: number;
  key: string;
  name: string;
  subject: string;
  body: string;
  active: number;
}

export interface Message {
  id: number;
  booking_id: number | null;
  customer_id: number | null;
  template_key: string;
  to_email: string;
  subject: string;
  body: string;
  status: "queued" | "sent" | "failed";
  error: string;
  sent_at: string | null;
  created_at: string;
}

export interface ActivityLog {
  id: number;
  user_id: number | null;
  user_name: string;
  action: string;
  entity: string;
  entity_id: string;
  detail: string;
  created_at: string;
}

export interface WaitlistEntry {
  id: number;
  venue_id: number;
  space_id: number | null;
  name: string;
  email: string;
  phone: string;
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  event_name: string;
  notes: string;
  status: string;
  created_at: string;
}

export interface ChangeRequest {
  id: number;
  booking_id: number;
  customer_id: number | null;
  message: string;
  status: "pending" | "approved" | "declined";
  response: string;
  created_at: string;
  resolved_at: string | null;
}

export interface Settings {
  org_name: string;
  org_email: string;
  org_phone: string;
  org_address: string;
  currency: string;
  tax_rate: number;
  tax_label: string;
  tax_enabled: number;
  member_discount: number;
  nonprofit_discount: number;
  auto_approve: number;
  min_lead_hours: number;
  cancellation_policy: string;
  default_template_id: number;
  booking_terms: string;
  email_from: string;
  payment_provider: string;
  deposit_percent: number;
  deposit_fixed: number;
  membership_fee: number;
  av_fee: number;
  pavilion_rate: number;
  pavilion_min_hours: number;
  portal_base_url: string;
  time_zone: string;
}
