import type { ReactNode } from "react";
import { cn } from "./cn";

export type Tone = "mint" | "violet" | "amber" | "red" | "muted";

const DOT: Record<Tone, string> = {
  mint: "bg-mint",
  violet: "bg-violet",
  amber: "bg-amber",
  red: "bg-red",
  muted: "bg-muted",
};

const TEXT: Record<Tone, string> = {
  mint: "text-mint",
  violet: "text-violet",
  amber: "text-amber",
  red: "text-red",
  muted: "text-muted",
};

/** Etiqueta de estado com ponto colorido. */
export function StatusTag({ tone = "muted", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line px-2 py-0.5 text-xs", className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", DOT[tone])} aria-hidden="true" />
      <span className={TEXT[tone] === "text-muted" ? "text-muted" : "text-text"}>{children}</span>
    </span>
  );
}

export function riskTone(risk: string | null | undefined): Tone {
  if (risk === "alto") return "red";
  if (risk === "medio") return "amber";
  return "mint";
}
