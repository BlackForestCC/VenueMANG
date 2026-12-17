"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { get, run } from "@/lib/db";
import { hashPassword, requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { nowISO } from "@/lib/utils";
import type { Role, User } from "@/lib/types";

const ROLES: Role[] = ["admin", "staff", "viewer"];

function back(key: "ok" | "err", message: string): never {
  redirect(`/settings?tab=users&${key}=${encodeURIComponent(message)}`);
}

async function adminUser() {
  const user = await requireUser();
  if (user.role !== "admin") back("err", "Only an administrator can manage users.");
  return user;
}

function countActiveAdmins(excludeId?: number): number {
  const row = excludeId
    ? get<{ c: number }>("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1 AND id <> ?", excludeId)
    : get<{ c: number }>("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1");
  return row?.c ?? 0;
}

function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function createUser(formData: FormData): Promise<void> {
  const actor = await adminUser();
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "staff") as Role;
  const phone = String(formData.get("phone") ?? "").trim();

  if (!name) back("err", "Enter the user's name.");
  if (!validEmail(email)) back("err", "Enter a valid email address.");
  if (password.length < 8) back("err", "Use a password with at least 8 characters.");
  if (!ROLES.includes(role)) back("err", "Pick a valid role.");
  if (get<User>("SELECT id FROM users WHERE lower(email) = ?", email)) {
    back("err", "That email already belongs to a user.");
  }

  const info = run(
    "INSERT INTO users (name, email, password_hash, role, phone, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
    name,
    email,
    hashPassword(password),
    role,
    phone,
    nowISO(),
  );
  logActivity(actor, "create", "user", String(info.lastInsertRowid), `${name} (${role}) added`);
  revalidatePath("/settings");
  back("ok", `${name} can now sign in. Share the password through a secure channel.`);
}

export async function updateUserRole(formData: FormData): Promise<void> {
  const actor = await adminUser();
  const id = Number(formData.get("id"));
  const role = String(formData.get("role") ?? "") as Role;
  const user = get<User>("SELECT * FROM users WHERE id = ?", id);
  if (!user) back("err", "That user does not exist.");
  if (!ROLES.includes(role)) back("err", "Pick a valid role.");
  if (user.role === "admin" && role !== "admin" && countActiveAdmins(id) === 0) {
    back("err", "This is the last active administrator. Give another user the admin role first.");
  }
  run("UPDATE users SET role = ? WHERE id = ?", role, id);
  logActivity(actor, "update", "user", id, `${user.name} role changed from ${user.role} to ${role}`);
  revalidatePath("/settings");
  back("ok", `${user.name} is now ${role === "admin" ? "an administrator" : `a ${role}`}.`);
}

export async function resetUserPassword(formData: FormData): Promise<void> {
  const actor = await adminUser();
  const id = Number(formData.get("id"));
  const password = String(formData.get("password") ?? "");
  const user = get<User>("SELECT * FROM users WHERE id = ?", id);
  if (!user) back("err", "That user does not exist.");
  if (password.length < 8) back("err", "Use a password with at least 8 characters.");
  run("UPDATE users SET password_hash = ? WHERE id = ?", hashPassword(password), id);
  logActivity(actor, "update", "user", id, `Password reset for ${user.name}`);
  revalidatePath("/settings");
  back("ok", `Password changed for ${user.name}. Existing sessions stay valid until they expire.`);
}

export async function toggleUserActive(formData: FormData): Promise<void> {
  const actor = await adminUser();
  const id = Number(formData.get("id"));
  const user = get<User>("SELECT * FROM users WHERE id = ?", id);
  if (!user) back("err", "That user does not exist.");
  if (id === actor.id) back("err", "You cannot deactivate your own account.");
  if (user.active && user.role === "admin" && countActiveAdmins(id) === 0) {
    back("err", "This is the last active administrator. Promote another user first.");
  }
  run("UPDATE users SET active = ? WHERE id = ?", user.active ? 0 : 1, id);
  logActivity(actor, "update", "user", id, `${user.name} ${user.active ? "deactivated" : "reactivated"}`);
  revalidatePath("/settings");
  back("ok", `${user.name} is ${user.active ? "deactivated" : "active again"}.`);
}
