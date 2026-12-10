import Link from "next/link";
import { requireSession } from "@/lib/auth/session";
import { clientScope } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { fmtDate, fmtMonth } from "@/lib/format";
import { agentName } from "@/lib/agents/definitions";
import { Lock } from "lucide-react";
import { PageHeader, Tabs } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { cn } from "@/components/ui/cn";

export const dynamic = "force-dynamic";

const COLUMNS = [
  ["a_fazer", "A fazer"],
  ["em_andamento", "Em andamento"],
  ["aguardando", "Aguardando"],
  ["concluida", "Concluída"],
] as const;

export default async function TarefasPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const { aba = "quadro" } = await searchParams;
  const person = await requireSession();
  const scope = clientScope(person);
  const matters = await db.matter.findMany({ where: scope ? { clientId: scope } : {} });
  const mBy = new Map(matters.map((m) => [m.id, m]));
  const tasks = await db.task.findMany({ where: scope ? { OR: [{ matterId: { in: matters.map((m) => m.id) } }, { matterId: null, assigneeSeatId: person.seatCode }] } : {}, orderBy: [{ dueAt: "asc" }] });
  const seats = await db.seat.findMany();
  const sBy = new Map(seats.map((s) => [s.code, s.name]));
  const at = await now();
  const local = new Date(at.getTime() - 3 * 3_600_000);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const first = new Date(Date.UTC(year, month, 1));
  const daysIn = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = first.getUTCDay();
  const dayKey = (d: Date) => new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);

  const card = (t: (typeof tasks)[number]) => {
    const m = t.matterId ? mBy.get(t.matterId) : null;
    return (
      <li key={t.id} className="rounded-lg border border-line bg-ink-850 p-3">
        <p className="flex items-start justify-between gap-2 text-sm font-medium">
          {t.title}
          {t.approvalRequired && <Lock size={12} className="mt-1 shrink-0 text-muted" aria-label="exige liberação humana" />}
        </p>
        <p className="mt-1 text-xs text-muted">
          {sBy.get(t.assigneeSeatId) ?? t.assigneeSeatId}
          {t.assigneeAgentCode ? ` · ${agentName(t.assigneeAgentCode)}` : ""}
        </p>
        <p className="mt-1 flex justify-between text-xs">
          {m ? (
            <Link href={`/demandas/${m.id}?aba=tarefas`} className="text-violet hover:text-mint">
              {m.code}
            </Link>
          ) : (
            <span className="text-muted">interna</span>
          )}
          <span className={cn("mono", t.dueAt && t.dueAt < at && t.status !== "concluida" ? "text-red" : "text-muted")}>{fmtDate(t.dueAt)}</span>
        </p>
        <div className="mt-2">
          <TalkToAgent compact label="Pedir atualização" text={`Atualização da tarefa "${t.title}"${m ? ` da ${m.code}` : ""}?`} />
        </div>
      </li>
    );
  };

  return (
    <>
      <PageHeader title="Tarefas" eyebrow={`${tasks.filter((t) => t.status !== "concluida").length} abertas · criadas e movidas pelos agentes`}>
        <TalkToAgent text="Coordenação, o que está atrasado na equipe?" />
      </PageHeader>
      <Tabs base="/tarefas" active={aba} tabs={[{ key: "quadro", label: "Quadro" }, { key: "calendario", label: "Calendário" }]} />
      {aba === "quadro" ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map(([key, label]) => {
            const list = tasks.filter((t) => t.status === key);
            return (
              <section key={key} className="rounded-xl border border-line bg-ink-900 p-2.5" aria-label={label}>
                <h2 className="label-section mb-2 flex justify-between px-1">
                  {label} <span className="mono">{list.length}</span>
                </h2>
                {list.length === 0 ? <p className="px-1 py-3 text-xs text-muted">Nada aqui.</p> : <ul className="space-y-2">{list.map(card)}</ul>}
              </section>
            );
          })}
        </div>
      ) : (
        <section aria-label={`Calendário de ${fmtMonth(first)}`}>
          <h2 className="mb-3 font-serif text-xl capitalize">{fmtMonth(first)}</h2>
          <div className="grid grid-cols-7 gap-1 text-xs">
            {["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((d) => (
              <div key={d} className="label-section px-1 py-1">
                {d}
              </div>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <div key={`l${i}`} />
            ))}
            {Array.from({ length: daysIn }, (_, i) => {
              const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
              const items = tasks.filter((t) => t.dueAt && dayKey(t.dueAt) === key);
              const today = key === dayKey(at);
              return (
                <div key={key} className={cn("min-h-24 rounded-lg border p-1.5", today ? "border-mint/60" : "border-line")}>
                  <p className={cn("mono mb-1", today ? "text-mint" : "text-muted")}>{i + 1}</p>
                  {items.slice(0, 3).map((t) => (
                    <p key={t.id} className={cn("mb-0.5 truncate rounded px-1 py-0.5", t.status === "concluida" ? "bg-mint/10 text-muted line-through" : "bg-violet/15")} title={t.title}>
                      {t.title}
                    </p>
                  ))}
                  {items.length > 3 && <p className="text-muted">+{items.length - 3}</p>}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}
