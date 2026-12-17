"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { get, run } from "@/lib/db";
import { createContract, getContract } from "@/lib/contracts";
import { getBooking } from "@/lib/queries";
import { getSettings } from "@/lib/settings";
import { sendTemplatedEmail, templateVars } from "@/lib/email";
import { nowISO } from "@/lib/utils";
import type { Booking, Contract, Customer, Space, Venue } from "@/lib/types";

export interface ContractActionState {
  error?: string;
  success?: string;
}

async function baseUrl(): Promise<string> {
  const settings = getSettings();
  if (settings.portal_base_url) return settings.portal_base_url.replace(/\/+$/, "");
  const store = await headers();
  const host = store.get("host") ?? "localhost:3000";
  const proto = store.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

async function sendContractEmail(
  contractId: number,
  templateKey: "contract_sent" | "contract_reminder",
): Promise<{ ok: boolean; error?: string }> {
  const contract = get<Contract>("SELECT * FROM contracts WHERE id = ?", contractId);
  if (!contract) return { ok: false, error: "Contract not found." };
  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", contract.booking_id);
  if (!booking) return { ok: false, error: "Booking not found." };
  const customer = get<Customer>("SELECT * FROM customers WHERE id = ?", booking.customer_id);
  if (!customer?.email) return { ok: false, error: "This customer has no email address." };
  const space = get<Space>("SELECT * FROM spaces WHERE id = ?", booking.space_id);
  const venue = get<Venue>("SELECT * FROM venues WHERE id = ?", booking.venue_id);
  if (!space || !venue) return { ok: false, error: "Space data is missing." };

  const base = await baseUrl();
  const portal = `${base}/portal/${customer.portal_token}`;
  try {
    await sendTemplatedEmail({
      templateKey,
      to: customer.email,
      bookingId: booking.id,
      customerId: customer.id,
      vars: templateVars({ ...booking }, customer, space, venue, {
        contract_url: `${portal}#contract-${contract.id}`,
        portal_url: portal,
        payment_url: portal,
      }),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Email failed." };
  }
}

function revalidateContract(bookingId: number, contractId?: number): void {
  revalidatePath("/contracts");
  revalidatePath("/dashboard");
  revalidatePath("/bookings");
  revalidatePath(`/bookings/${bookingId}`);
  if (contractId) revalidatePath(`/contracts/${contractId}`);
}

export async function generateContractAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") return;
  const bookingId = Number(formData.get("booking_id"));
  if (!bookingId) return;
  const booking = getBooking(bookingId);
  if (!booking) return;
  const templateId = Number(formData.get("template_id")) || null;
  const contractId = createContract(bookingId, templateId);
  logActivity(user, "create", "contract", String(contractId), `Contract generated for ${booking.code}`);
  revalidateContract(bookingId, contractId);
  redirect(`/contracts/${contractId}`);
}

export async function sendContractAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") return;
  const contractId = Number(formData.get("id"));
  const contract = getContract(contractId);
  if (!contract || contract.status === "void") return;
  const result = await sendContractEmail(contractId, "contract_sent");
  if (result.ok) {
    run(
      "UPDATE contracts SET status = CASE WHEN status = 'draft' THEN 'sent' ELSE status END, sent_at = COALESCE(sent_at, ?) WHERE id = ?",
      nowISO(),
      contractId,
    );
    logActivity(user, "send", "contract", String(contractId), "Contract sent for signature");
  }
  revalidateContract(contract.booking_id, contractId);
  redirect(`/contracts/${contractId}?${result.ok ? "sent=1" : "error=" + encodeURIComponent(result.error ?? "Send failed")}`);
}

export async function sendContractReminderAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") return;
  const contractId = Number(formData.get("id"));
  const contract = getContract(contractId);
  if (!contract || contract.status === "signed" || contract.status === "void") return;
  const result = await sendContractEmail(contractId, "contract_reminder");
  if (result.ok) {
    run(
      "UPDATE contracts SET status = CASE WHEN status = 'draft' THEN 'sent' ELSE status END, sent_at = COALESCE(sent_at, ?) WHERE id = ?",
      nowISO(),
      contractId,
    );
    logActivity(user, "remind", "contract", String(contractId), "Signature reminder sent");
  }
  revalidateContract(contract.booking_id, contractId);
  redirect(`/contracts/${contractId}?${result.ok ? "reminded=1" : "error=" + encodeURIComponent(result.error ?? "Send failed")}`);
}

export async function voidContractAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (user.role === "viewer") return;
  const contractId = Number(formData.get("id"));
  const contract = getContract(contractId);
  if (!contract) return;
  run("UPDATE contracts SET status = 'void' WHERE id = ?", contractId);
  logActivity(user, "void", "contract", String(contractId), "Contract voided");
  revalidateContract(contract.booking_id, contractId);
  redirect(`/contracts/${contractId}`);
}

export async function markSignedByStaffAction(
  _prev: ContractActionState,
  formData: FormData,
): Promise<ContractActionState> {
  const user = await requireUser();
  if (user.role === "viewer") return { error: "Your role cannot sign contracts." };
  const contractId = Number(formData.get("id"));
  const name = String(formData.get("signed_name") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();
  if (!name) return { error: "Enter the name of the person who signed." };

  const contract = getContract(contractId);
  if (!contract) return { error: "Contract not found." };
  if (contract.status === "void") return { error: "A void contract cannot be signed." };

  run(
    "UPDATE contracts SET status = 'signed', signed_name = ?, signed_at = ?, signed_ip = ? WHERE id = ?",
    name,
    nowISO(),
    "paper copy recorded by staff",
    contractId,
  );

  const booking = get<Booking>("SELECT * FROM bookings WHERE id = ?", contract.booking_id);
  if (booking && booking.status === "approved") {
    run("UPDATE bookings SET status = 'confirmed', updated_at = ? WHERE id = ?", nowISO(), booking.id);
  }

  logActivity(
    user,
    "sign",
    "contract",
    String(contractId),
    `Signed on paper by ${name}${note ? ` — ${note}` : ""}`,
  );
  revalidateContract(contract.booking_id, contractId);
  return { success: `Signature recorded for ${name}.` };
}
