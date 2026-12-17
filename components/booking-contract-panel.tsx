import { Badge, Card, CardHeader, buttonClass } from "@/components/ui";
import { generateContractAction, sendContractAction, sendContractReminderAction, voidContractAction } from "@/lib/actions/contracts";
import { contractsForBooking, getContract } from "@/lib/contracts";
import { getBooking } from "@/lib/queries";
import { all, get } from "@/lib/db";
import { fmtDateTime } from "@/lib/utils";
import type { ContractTemplate } from "@/lib/types";

export async function BookingContractPanel({ bookingId }: { bookingId: number }) {
  const booking = getBooking(bookingId);
  if (!booking) return null;

  const versions = contractsForBooking(bookingId);
  const contract = getContract(booking.contract_id) ?? versions[0];
  const templates = all<ContractTemplate>("SELECT * FROM contract_templates WHERE active = 1 ORDER BY is_default DESC, name");
  const templateName = contract?.template_id
    ? get<{ name: string }>("SELECT name FROM contract_templates WHERE id = ?", contract.template_id)?.name
    : null;

  return (
    <Card>
      <CardHeader
        title="Contract"
        subtitle={templateName ? `Template: ${templateName}` : "Rental agreement and signature"}
        action={contract ? <Badge label={contract.status} /> : <Badge label="none" tone="draft" />}
      />

      {!contract ? (
        <div className="space-y-3 px-5 py-4">
          <p className="text-xs text-ink-500">
            Generate the rental agreement from the booking details. The customer signs it in their portal.
          </p>
          <form action={generateContractAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="booking_id" value={bookingId} />
            <label className="min-w-48 flex-1">
              <span className="mb-1 block text-[11px] font-medium text-ink-700">Template</span>
              <select
                name="template_id"
                defaultValue={booking.template_id ?? ""}
                className="w-full rounded-lg border border-ink-200 px-3 py-2 text-sm"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.is_default ? " (default)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={buttonClass("primary", "sm")}>
              Generate contract
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-3 px-5 py-4">
          <dl className="grid grid-cols-2 gap-y-2 text-xs">
            <dt className="text-ink-500">Contract</dt>
            <dd className="text-right font-medium text-ink-800">#{contract.id}</dd>
            <dt className="text-ink-500">Sent</dt>
            <dd className="text-right text-ink-700">{contract.sent_at ? fmtDateTime(contract.sent_at) : "Not sent"}</dd>
            <dt className="text-ink-500">Signed</dt>
            <dd className="text-right text-ink-700">
              {contract.signed_at ? `${contract.signed_name} · ${fmtDateTime(contract.signed_at)}` : "Awaiting signature"}
            </dd>
            {versions.length > 1 ? (
              <>
                <dt className="text-ink-500">Versions</dt>
                <dd className="text-right text-ink-700">{versions.length}</dd>
              </>
            ) : null}
          </dl>

          <div className="flex flex-wrap gap-2">
            <a href={`/contracts/${contract.id}`} className={buttonClass("secondary", "sm")}>
              Open contract
            </a>
            <a href={`/print/contract/${contract.id}`} target="_blank" className={buttonClass("secondary", "sm")}>
              Print / PDF
            </a>
            {contract.status !== "signed" && contract.status !== "void" ? (
              <>
                <form action={sendContractAction}>
                  <input type="hidden" name="id" value={contract.id} />
                  <button className={buttonClass("primary", "sm")}>
                    {contract.status === "draft" ? "Send for signature" : "Resend"}
                  </button>
                </form>
                {contract.status === "sent" ? (
                  <form action={sendContractReminderAction}>
                    <input type="hidden" name="id" value={contract.id} />
                    <button className={buttonClass("ghost", "sm")}>Send reminder</button>
                  </form>
                ) : null}
              </>
            ) : null}
            {contract.status !== "void" ? (
              <form action={voidContractAction}>
                <input type="hidden" name="id" value={contract.id} />
                <button className={buttonClass("danger", "sm")}>Void</button>
              </form>
            ) : null}
          </div>

          {booking.status === "approved" && contract.status !== "signed" ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800 ring-1 ring-amber-200">
              This booking stays approved until the customer signs the contract.
            </p>
          ) : null}
          {contract.status === "signed" ? (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800 ring-1 ring-emerald-200">
              Signed by {contract.signed_name} on {fmtDateTime(contract.signed_at)}.
            </p>
          ) : null}
        </div>
      )}
    </Card>
  );
}
