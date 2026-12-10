import type { ReactNode } from "react";
import { cn } from "./cn";
import type { Tone } from "./badge";

const ACCENT: Record<Tone, string> = {
  mint: "before:bg-mint",
  violet: "before:bg-violet",
  amber: "before:bg-amber",
  red: "before:bg-red",
  muted: "before:bg-line",
};

/** Cartão do painel com barra de acento à esquerda. */
export function Panel({
  title,
  eyebrow,
  accent = "violet",
  action,
  children,
  className,
}: {
  title?: ReactNode;
  eyebrow?: ReactNode;
  accent?: Tone;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-2xl border border-line bg-ink-900 p-5 before:absolute before:inset-y-0 before:left-0 before:w-[3px]",
        ACCENT[accent],
        className,
      )}
    >
      {(title || action || eyebrow) && (
        <header className="mb-3 flex items-start justify-between gap-3">
          <div>
            {eyebrow && <p className="label-section mb-1">{eyebrow}</p>}
            {title && <h2 className="font-serif text-lg font-medium">{title}</h2>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{children}</p>;
}
