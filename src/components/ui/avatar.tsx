import { cn } from "./cn";

export function Avatar({
  initials,
  kind = "humano",
  size = 40,
  className,
}: {
  initials: string;
  kind?: "humano" | "agente" | "vago";
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-wide",
        kind === "humano" && "bg-mint/15 text-mint ring-1 ring-mint/40",
        kind === "agente" && "bg-violet/15 text-violet ring-1 ring-violet/40",
        kind === "vago" && "border border-dashed border-muted/60 text-muted",
        className,
      )}
    >
      {initials}
    </span>
  );
}
