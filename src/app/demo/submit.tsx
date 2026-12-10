"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

export function Submit({ children, variant = "outline", pendingLabel, className }: { children: ReactNode; variant?: "primary" | "outline"; pendingLabel?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors duration-150 disabled:cursor-wait disabled:opacity-60",
        variant === "primary" ? "border border-mint bg-mint text-ink-950 hover:brightness-110" : "border border-line text-text hover:border-mint/70 hover:text-mint",
        className,
      )}
    >
      {pending ? (pendingLabel ?? "Aguarde…") : children}
    </button>
  );
}
