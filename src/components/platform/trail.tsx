import { Lock } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { STAGE_LABEL, type Stage } from "@/lib/domain";

export interface TrailStep {
  order: number;
  stage: string;
  agent: string;
  status: string;
  gate: string;
  deliverable: string;
  releasedBy?: string | null;
}

const DONE = new Set(["entregue"]);
const ACTIVE = new Set(["trabalhando", "pedindo_liberacao", "liberada", "executando", "devolvida", "pausada", "bloqueada"]);

/** Trilha das sete etapas, com o portão humano marcado por cadeado. */
export function StageTrail({ steps, compact }: { steps: TrailStep[]; compact?: boolean }) {
  return (
    <ol className={cn("grid gap-1.5", compact ? "grid-cols-7" : "grid-cols-2 sm:grid-cols-4 lg:grid-cols-7")}>
      {steps.map((s) => {
        const done = DONE.has(s.status);
        const active = ACTIVE.has(s.status);
        return (
          <li key={s.order} className={cn("rounded-lg border px-2.5 py-2", done ? "border-mint/40 bg-mint/5" : active ? "border-violet/70 bg-violet/10" : "border-line bg-ink-900")} title={`${s.deliverable} · ${s.status}`}>
            <div className="flex items-center justify-between gap-1">
              <span className="mono text-muted">{s.order}</span>
              {s.gate !== "none" && <Lock size={11} className="text-muted" aria-label="portão humano" />}
            </div>
            {!compact && (
              <>
                <p className="mt-0.5 text-sm font-medium">{STAGE_LABEL[s.stage as Stage] ?? s.stage}</p>
                <p className="truncate text-xs text-muted">{s.agent}</p>
                <p className={cn("mono mt-1", done ? "text-mint" : active ? "text-violet" : "text-muted")}>{s.status.replace("_", " ")}</p>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}
