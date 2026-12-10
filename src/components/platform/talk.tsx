import Link from "next/link";
import { MessageSquare } from "lucide-react";
import { cn } from "@/components/ui/cn";

/** A única ação de escrita da plataforma: abre a conversa com a ordem preenchida. */
export function TalkToAgent({ text, label = "Falar com o agente", className, compact }: { text: string; label?: string; className?: string; compact?: boolean }) {
  return (
    <Link
      href={`/falar?texto=${encodeURIComponent(text)}`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line text-xs font-medium text-text hover:border-mint hover:text-mint",
        compact ? "min-h-8 px-2.5" : "min-h-9 px-3",
        className,
      )}
    >
      <MessageSquare size={14} aria-hidden="true" />
      {label}
    </Link>
  );
}
