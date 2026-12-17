"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "@/lib/actions/auth";
import { buttonClass, inputClass } from "@/components/ui";

const initial: LoginState = {};

export default function LoginPage() {
  const [state, formAction, pending] = useActionState(loginAction, initial);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <div className="flex flex-col justify-between bg-ink-900 px-8 py-10 text-white lg:w-1/2 lg:px-16">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-500 text-sm font-bold">V</span>
          <span className="text-sm font-semibold">VenueFlow</span>
        </div>
        <div className="my-10 max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            One place for every rental, contract and payment.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-300">
            Take inquiries, check availability, generate contracts, collect payments and see how each space
            performs. Built for staff who manage one venue or many.
          </p>
          <ul className="mt-8 space-y-2.5 text-sm text-slate-300">
            {[
              "Live availability with double-booking protection",
              "Automatic pricing, fees, taxes and discounts",
              "Contracts with e-signature and payment links",
              "Revenue, utilization and export reporting",
            ].map((line) => (
              <li key={line} className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                {line}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-slate-500">© {new Date().getFullYear()} VenueFlow. Your data stays yours.</p>
      </div>

      <div className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <h2 className="text-xl font-semibold text-ink-900">Sign in</h2>
          <p className="mt-1 text-sm text-ink-500">Use your staff account to continue.</p>

          <form action={formAction} className="mt-6 space-y-4">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-700">Email</span>
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-700">Password</span>
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className={inputClass}
              />
            </label>
            {state.error ? (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">
                {state.error}
              </p>
            ) : null}
            <button type="submit" disabled={pending} className={`${buttonClass("primary")} w-full`}>
              {pending ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
