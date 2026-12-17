import type { Metadata } from "next";
import { Badge, Card, CardHeader, EmptyState, PageHeader, Table, Td, Th, buttonClass, inputClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { createCustomer } from "@/lib/actions/customers";
import { listCustomers } from "@/lib/queries";
import { fmtDate, initials } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Customers — VenueFlow" };

const TYPE_LABEL: Record<string, string> = {
  individual: "Individual",
  business: "Business",
  nonprofit: "Nonprofit",
  member: "Member",
};

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string; new?: string; error?: string }>;
}) {
  const user = await requireUser();
  const { q, type, new: isNew, error } = await searchParams;
  const rows = listCustomers(q);
  const filtered = type && TYPE_LABEL[type] ? rows.filter((r) => r.type === type) : rows;
  const totalOutstanding = rows.reduce((s, r) => s + r.outstanding, 0);
  const repeat = rows.filter((r) => r.booking_count > 1).length;
  const duplicates = all<{ email: string; c: number }>(
    "SELECT lower(email) AS email, COUNT(*) AS c FROM customers WHERE email <> '' GROUP BY lower(email) HAVING c > 1",
  );

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle={`${rows.length} renter records · ${repeat} returning · ${(totalOutstanding / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })} outstanding`}
        actions={
          <>
            <a href="/customers?new=1" className={buttonClass("primary")}>
              New customer
            </a>
          </>
        }
      />

      {error ? (
        <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 ring-1 ring-rose-200">
          {error === "readonly"
            ? "Your role cannot change customer records."
            : error === "file"
              ? "Choose a file before you upload."
              : error === "toolarge"
                ? "The file is larger than 10 MB."
                : error === "noemail"
                  ? "This customer has no email address."
                  : "Enter a customer name."}
        </p>
      ) : null}
      {duplicates.length > 0 ? (
        <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
          Possible duplicate records share an email address: {duplicates.map((d) => d.email).join(", ")}. Check
          before you add a new record.
        </p>
      ) : null}

      {isNew === "1" ? (
        <Card className="mb-4">
          <CardHeader
            title="New customer"
            subtitle="Returning renters are recognized by email. Add only the fields you have now."
            action={
              <a href="/customers" className="text-xs text-ink-500 hover:text-ink-800">
                Close
              </a>
            }
          />
          <form action={createCustomer} className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-700">Name *</span>
              <input name="name" required className={inputClass} placeholder="Alicia Grant" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-700">Business or organization</span>
              <input name="company" className={inputClass} placeholder="Fairview Rotary Club" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-700">Type</span>
              <select name="type" className={inputClass} defaultValue="individual">
                <option value="individual">Individual</option>
                <option value="business">Business</option>
                <option value="nonprofit">Nonprofit</option>
                <option value="member">Member</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-700">Email</span>
              <input name="email" type="email" className={inputClass} placeholder="name@example.com" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-700">Phone</span>
              <input name="phone" className={inputClass} placeholder="(555) 000-0000" />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs font-medium text-ink-700">Street address</span>
              <input name="address" className={inputClass} placeholder="12 Oak Street" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-700">Internal note</span>
              <input name="notes" className={inputClass} placeholder="Books the hall twice a year" />
            </label>
            <div className="flex items-end sm:col-span-2 lg:col-span-4">
              <button type="submit" disabled={user.role === "viewer"} className={buttonClass("primary")}>
                Create customer
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-5 py-3">
          <form action="/customers" className="flex flex-1 flex-wrap items-center gap-2">
            <input
              type="search"
              name="q"
              defaultValue={q ?? ""}
              placeholder="Search name, company or email"
              className={`${inputClass} max-w-xs`}
            />
            <select name="type" defaultValue={type ?? ""} className={`${inputClass} max-w-[10rem]`}>
              <option value="">All types</option>
              {Object.entries(TYPE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button type="submit" className={buttonClass("secondary", "sm")}>
              Filter
            </button>
            {q || type ? (
              <a href="/customers" className="text-xs text-ink-500 hover:text-ink-800">
                Clear
              </a>
            ) : null}
          </form>
          <span className="text-xs text-ink-500">{filtered.length} shown</span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title="No customers match"
            hint="Change the search or add a new customer record."
            action={
              <a href="/customers?new=1" className={buttonClass("primary", "sm")}>
                New customer
              </a>
            }
          />
        ) : (
          <Table
            head={
              <tr>
                <Th>Customer</Th>
                <Th>Type</Th>
                <Th>Contact</Th>
                <Th className="text-right">Bookings</Th>
                <Th className="text-right">Paid</Th>
                <Th className="text-right">Outstanding</Th>
                <Th>Last event</Th>
                <Th />
              </tr>
            }
          >
            {filtered.map((c) => {
              const archived = c.notes.startsWith("[Archived");
              return (
                <tr key={c.id} className="hover:bg-ink-50/60">
                  <Td>
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-semibold text-brand-700">
                        {initials(c.name)}
                      </span>
                      <span className="min-w-0">
                        <a href={`/customers/${c.id}`} className="block truncate font-medium text-ink-900 hover:text-brand-700">
                          {c.name}
                        </a>
                        <span className="block truncate text-xs text-ink-500">{c.company || "—"}</span>
                      </span>
                      {archived ? <Badge label="Archived" tone="draft" /> : null}
                    </div>
                  </Td>
                  <Td>
                    <Badge label={TYPE_LABEL[c.type] ?? c.type} tone={c.type === "nonprofit" ? "approved" : c.type === "member" ? "sent" : "draft"} />
                  </Td>
                  <Td className="text-xs">
                    <span className="block">{c.email || "—"}</span>
                    <span className="block text-ink-500">{c.phone || "—"}</span>
                  </Td>
                  <Td className="text-right tabular-nums">{c.booking_count}</Td>
                  <Td className="text-right tabular-nums">{(c.total_spend / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}</Td>
                  <Td className="text-right tabular-nums">
                    {c.outstanding > 0 ? (
                      <span className="font-medium text-rose-700">
                        {(c.outstanding / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}
                      </span>
                    ) : (
                      <span className="text-ink-400">—</span>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap text-xs">{c.last_event ? fmtDate(c.last_event) : "New"}</Td>
                  <Td className="text-right">
                    <a href={`/portal/${c.portal_token}`} target="_blank" className="text-xs text-brand-700 hover:underline">
                      Portal ↗
                    </a>
                  </Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>

      <p className="mt-3 text-[11px] text-ink-500">
        A customer record holds contact, billing, documents and history. Each record has a private portal link. A
        portal link gives access to that customer only.
      </p>
    </div>
  );
}
