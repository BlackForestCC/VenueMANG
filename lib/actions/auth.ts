"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { get } from "@/lib/db";
import { clearSessionCookie, setSessionCookie, verifyPassword } from "@/lib/auth";
import { clearAttempts, minutesUntilReset, recordAttempt, tooManyAttempts } from "@/lib/rate-limit";
import type { User } from "@/lib/types";

export interface LoginState {
  error?: string;
}

const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60 * 1000;

async function clientIp(): Promise<string> {
  const store = await headers();
  const forwarded = store.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return store.get("x-real-ip") || "local";
}

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) {
    return { error: "Enter your email and password." };
  }

  const key = `login:${await clientIp()}:${email}`;
  if (tooManyAttempts(key, MAX_FAILS)) {
    return {
      error: `Too many failed sign-in tries. Wait ${minutesUntilReset(key)} minutes and try again.`,
    };
  }

  const user = get<User>("SELECT * FROM users WHERE lower(email) = ? AND active = 1", email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    recordAttempt(key, WINDOW_MS);
    return { error: "Email or password is not correct." };
  }
  clearAttempts(key);
  await setSessionCookie(user.id);
  redirect("/dashboard");
}

export async function logoutAction(): Promise<void> {
  await clearSessionCookie();
  redirect("/login");
}
