"use client";

import { cn, buttonClass } from "@/components/ui";

export function PrintButton({ label = "Print", className }: { label?: string; className?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={cn(buttonClass("primary", "sm"), className)}>
      {label}
    </button>
  );
}
