import { Badge, Card, CardHeader, EmptyState, Field, Input, PageHeader, Select, Table, Tabs, Td, Textarea, Th, buttonClass, inputClass } from "@/components/ui";
import { all, get } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { DEFAULT_TEMPLATES } from "@/lib/email";
import { fmtDateTime, fmtTime } from "@/lib/utils";
import { saveEmailTemplate, restoreDefaultTemplate, resendMessage, sendManualMessage } from "@/lib/actions/messages";
import type { Customer, EmailTemplate, Message } from "@/lib/types";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "templates", label: "Email templates" },
  { key: "outbox", label: "Outbox" },
];

const PLACEHOLDERS = [
  "customer_name", "customer_email", "event_name", "event_type", "booking_code", "event_date",
  "start_time", "end_time", "event_date_long", "start_time_long", "end_time_long",
  "space_name", "venue_name", "venue_address", "total", "balance", "paid",
  "amount", "deposit", "receipt_no", "contract_url", "payment_url", "portal_url",
  "attendance", "room_config", "setup_minutes", "cleanup_minutes", "tables_qty", "chairs_qty", "kitchen",
  "equipment", "accommodations", "requests", "booking_terms", "cancellation_policy",
  "days_until", "when_text", "balance_message", "insurance_message",
  "org_name", "org_email", "org_phone", "org_address",
];

export default async function CommunicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; ok?: string; err?: string }>;
}) {
  await requireUser();
  const params = await searchParams;
  const tab = params.tab === "outbox" ? "outbox" : "templates";
  const settings = getSettings();
  const providerOn = Boolean(process.env.RESEND_API_KEY);

  return (
    <div>
      <PageHeader
        title="Communications"
        subtitle="Templates for every automatic message, and a record of everything the venue sent."
        actions={
          <span className="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-xs text-ink-600">
            Sending through: <span className="font-medium text-ink-900">{providerOn ? "Resend" : "outbox only"}</span>
          </span>
        }
      />

      {params.ok ? (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 ring-1 ring-emerald-200">{params.ok}</p>
      ) : null}
      {params.err ? (
        <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200">{params.err}</p>
      ) : null}

      {!providerOn ? (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <span className="font-semibold">No email provider is connected.</span> Messages are written to the outbox and marked
          <span className="font-medium"> queued</span>. Set <code className="rounded bg-amber-100 px-1 py-0.5">RESEND_API_KEY</code> in the
          server environment to send them. Every template below works without changes once a key exists.
          <span className="mt-1 block text-amber-800">Outbox messages still count as prepared notices. Customers do not receive them yet.</span>
        </div>
      ) : null}

      <Tabs tabs={TABS} active={tab} basePath="/communications" />

      {tab === "templates" ? <TemplatesTab /> : <OutboxTab providerOn={providerOn} emailFrom={settings.email_from} />}
    </div>
  );
}

function TemplatesTab() {
  const templates = all<EmailTemplate>("SELECT * FROM email_templates ORDER BY id");
  const byKey = new Map(templates.map((t) => [t.key, t]));
  const missing = DEFAULT_TEMPLATES.filter((t) => !byKey.has(t.key));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Automatic reminders"
          subtitle="The app checks bookings every hour and prepares two reminders. Each booking gets each reminder one time."
        />
        <div className="space-y-2 px-5 py-4 text-xs leading-relaxed text-ink-600">
          <p>
            <span className="font-medium text-ink-800">30 days before the event:</span> uses the "30-day reminder"
            template. It shows the balance due and asks for proof of Event insurance when it is not on file.
          </p>
          <p>
            <span className="font-medium text-ink-800">7 days before the event:</span> uses the "7-day reminder and
            welcome letter" template. It shows an unpaid balance, asks for proof of Event insurance when it is still
            missing, and includes the welcome letter with the event details.
          </p>
          <p className="text-[11px] text-ink-500">
            Reminders go to approved and confirmed bookings with a customer email. See the Outbox tab for prepared
            messages. If a customer sends a document or pays after a reminder, the next reminder shows the new status.
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="How templates work"
          subtitle="Each automatic message uses one template. Placeholders fill in from the booking when the message is sent."
          action={
            <form action={restoreDefaultTemplate}>
              <button type="submit" className={buttonClass("secondary", "sm")}>
                Restore missing defaults
              </button>
            </form>
          }
        />
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-ink-700">Placeholders</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PLACEHOLDERS.map((p) => (
              <code key={p} className="rounded bg-ink-100 px-1.5 py-0.5 text-[11px] text-ink-700">{`{{${p}}}`}</code>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-ink-500">
            {templates.length} templates in use.
            {missing.length > 0 ? ` ${missing.length} default template${missing.length === 1 ? " is" : "s are"} missing and can be restored.` : " All defaults are present."}
          </p>
        </div>
      </Card>

      {templates.map((template) => (
        <Card key={template.id}>
          <details>
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-sm">
              <span className="flex flex-wrap items-center gap-2 font-medium text-ink-900">
                {template.name}
                <code className="rounded bg-ink-100 px-1.5 py-0.5 text-[11px] font-normal text-ink-600">{template.key}</code>
              </span>
              <span className="max-w-md truncate text-xs text-ink-500">{template.subject}</span>
            </summary>
            <form action={saveEmailTemplate} className="space-y-3 border-t border-ink-100 px-5 py-4">
              <input type="hidden" name="id" value={template.id} />
              <Field label="Template name">
                <Input name="name" defaultValue={template.name} required />
              </Field>
              <Field label="Subject line">
                <Input name="subject" defaultValue={template.subject} required />
              </Field>
              <Field label="Body" hint="Plain text. Line breaks are kept.">
                <Textarea name="body" rows={14} defaultValue={template.body} className="font-mono text-xs" required />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className={buttonClass("primary")}>
                  Save template
                </button>
                <span className="text-[11px] text-ink-500">Sent to customers with this key.</span>
              </div>
            </form>
            <form action={restoreDefaultTemplate} className="border-t border-ink-100 px-5 py-2">
              <input type="hidden" name="key" value={template.key} />
              <button type="submit" className={buttonClass("ghost", "sm")}>
                Replace with the default text
              </button>
            </form>
          </details>
        </Card>
      ))}
    </div>
  );
}

function OutboxTab({ providerOn, emailFrom }: { providerOn: boolean; emailFrom: string }) {
  const messages = all<Message>("SELECT * FROM messages ORDER BY created_at DESC, id DESC LIMIT 100");
  const customers = all<Pick<Customer, "id" | "name" | "email">>(
    "SELECT id, name, email FROM customers WHERE email <> '' ORDER BY name",
  );
  const counts = {
    queued: messages.filter((m) => m.status === "queued").length,
    sent: messages.filter((m) => m.status === "sent").length,
    failed: messages.filter((m) => m.status === "failed").length,
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-ink-500">Queued</p>
          <p className="mt-1 text-2xl font-semibold text-amber-700">{counts.queued}</p>
          <p className="text-[11px] text-ink-500">Written but not sent</p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-ink-500">Sent</p>
          <p className="mt-1 text-2xl font-semibold text-emerald-700">{counts.sent}</p>
          <p className="text-[11px] text-ink-500">Handed to the email provider</p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-ink-500">Failed</p>
          <p className="mt-1 text-2xl font-semibold text-rose-700">{counts.failed}</p>
          <p className="text-[11px] text-ink-500">Provider rejected the message</p>
        </Card>
      </div>

      <Card>
        <CardHeader title="Send a message" subtitle={`Manual notice from ${emailFrom}.`} />
        <form action={sendManualMessage} className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
          <Field label="Customer">
            <Select name="customer_id" required>
              <option value="">Choose a customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.email}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Subject">
            <Input name="subject" required placeholder="Your rental on 14 March" />
          </Field>
          <Field label="Message" className="sm:col-span-2" hint="Placeholders such as {{customer_name}} and {{org_phone}} also work here.">
            <Textarea name="body" rows={5} required defaultValue={"Hi {{customer_name}},\n\n\n\n{{org_name}}\n{{org_phone}}"} />
          </Field>
          <div className="sm:col-span-2">
            <button type="submit" className={buttonClass("primary")}>
              {providerOn ? "Send message" : "Add to outbox"}
            </button>
          </div>
        </form>
      </Card>

      <Card>
        <CardHeader title="Outbox" subtitle="Newest 100 messages. Open a row to read the full text or send it again." />
        {messages.length === 0 ? (
          <EmptyState title="No messages yet" hint="Messages appear here when the venue sends a notice or a receipt." />
        ) : (
          <div className="divide-y divide-ink-100">
            {messages.map((m) => (
              <details key={m.id} className="group">
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-ink-50/60">
                  <span className="flex min-w-0 items-center gap-2">
                    <Badge label={m.status} />
                    <span className="truncate font-medium text-ink-800">{m.subject}</span>
                  </span>
                  <span className="flex items-center gap-3 text-[11px] text-ink-500">
                    <span className="truncate">{m.to_email}</span>
                    <span className="hidden sm:inline">{m.template_key || "manual"}</span>
                    <span className="whitespace-nowrap">{fmtDateTime(m.created_at)}</span>
                  </span>
                </summary>
                <div className="border-t border-ink-100 bg-ink-50/40 px-5 py-4">
                  <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-500">
                    <span>
                      Template: <span className="text-ink-700">{m.template_key || "manual"}</span>
                    </span>
                    <span>
                      Created: <span className="text-ink-700">{fmtDateTime(m.created_at)}</span>
                    </span>
                    <span>
                      Sent: <span className="text-ink-700">{m.sent_at ? `${fmtDateTime(m.sent_at)} at ${fmtTime(m.sent_at.slice(11, 16))}` : "not sent"}</span>
                    </span>
                  </div>
                  {m.error ? (
                    <p className="mb-2 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-800 ring-1 ring-amber-200">{m.error}</p>
                  ) : null}
                  <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-ink-200 bg-white p-3 font-sans text-xs leading-relaxed text-ink-700">
                    {m.body}
                  </pre>
                  <form action={resendMessage} className="mt-3 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={m.id} />
                    <button type="submit" className={buttonClass("secondary", "sm")}>
                      Send again
                    </button>
                    <span className="text-[11px] text-ink-500">
                      {providerOn ? `Sends a copy to ${m.to_email}.` : "Adds another copy to the outbox until a provider is connected."}
                    </span>
                  </form>
                </div>
              </details>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
