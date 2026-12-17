"use client";

import { useState } from "react";
import { buttonClass } from "./ui";

export default function CopyField({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div>
      {label ? <span className="mb-1 block text-xs font-medium text-ink-700">{label}</span> : null}
      <div className="flex items-stretch gap-2">
        <input
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-xs text-ink-600 outline-none"
        />
        <button type="button" onClick={copy} className={buttonClass("secondary", "sm")}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
