import Link from "next/link";
import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { fmtRelative, fmtTime } from "@/lib/format";
import { STAGE_GERUND, type Stage } from "@/lib/domain";
import { SEAT_CLASS_LABEL, DELEGATION_LABEL } from "@/lib/governance";
import { StatusTag } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Kpi, PageHeader, Tabs } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { AutoRefresh } from "@/components/platform/auto-refresh";
import { cn } from "@/components/ui/cn";

export const dynamic = "force-dynamic";

const CLASS_ORDER = ["socio", "coordenacao", "advogado", "especialista_senior", "especialista", "estagiario", "controladoria", "compliance", "financeiro", "secretaria", "administracao", "orquestracao", "conhecimento"];

export default async function AgentesPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  await requireSession();
  const { aba = "organograma" } = await searchParams;
  const at = await now();
  const [agents, seats, people, delegations, runs, steps, jobs, approvals] = await Promise.all([
    db.agentDefinition.findMany(),
    db.seat.findMany(),
    db.person.findMany(),
    db.delegationSetting.findMany(),
    db.agentRun.findMany({ orderBy: { startedAt: "desc" }, include: { steps: { orderBy: { index: "desc" }, take: 4 } } }),
    db.stepExecution.findMany({ where: { status: { in: ["trabalhando", "pedindo_liberacao", "executando", "aguardando"] } } }),
    db.job.count({ where: { status: "pendente" } }),
    db.approval.findMany({ where: { status: { not: "pendente" } }, select: { status: true } }),
  ]);
  const matters = await db.matter.findMany({ where: { id: { in: [...new Set(runs.map((r) => r.matterId).filter((x): x is string => Boolean(x)))] } }, select: { id: true, code: true, title: true } });
  const mBy = new Map(matters.map((m) => [m.id, m]));
  const aBy = new Map(agents.map((a) => [a.code, a]));
  const live = runs.filter((r) => r.status === "trabalhando" || r.status === "aguardando");
  const done = runs.filter((r) => r.status === "concluido" && r.finishedAt);
  // Tempo de trabalho do agente (soma dos passos), sem as esperas por liberação humana.
  const work = await db.agentStep.groupBy({ by: ["runId"], _sum: { durationMs: true }, where: { runId: { in: done.map((r) => r.id) } } });
  const avgSec = work.length ? Math.round(work.reduce((s, w) => s + (w._sum.durationMs ?? 0), 0) / work.length / 1000) : 0;
  const rework = approvals.length ? Math.round((approvals.filter((a) => a.status === "ajustada").length / approvals.length) * 100) : 0;
  const queued = steps.filter((s) => s.status === "aguardando").length + jobs;
  const active = agents.filter((a) => a.status === "ativo").length;

  const classes = CLASS_ORDER.filter((c) => seats.some((s) => s.class === c));

  return (
    <>
      <PageHeader title="Agentes" eyebrow="Quem ocupa cada assento e o que cada agente está fazendo agora">
        <TalkToAgent text="Xerife, o que os agentes estão fazendo agora e o que está travado?" label="Perguntar ao Xerife" />
      </PageHeader>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Agentes ativos" value={active} hint={`de ${agents.length} cadastrados`} tone="mint" />
        <Kpi label="Em execução" value={live.length} hint="execuções abertas agora" />
        <Kpi label="Na fila" value={queued} hint="etapas e trabalhos agendados" tone={queued > 8 ? "amber" : undefined} />
        <Kpi label="Tempo de trabalho" value={avgSec >= 120 ? `${Math.round(avgSec / 60)} min` : `${avgSec} s`} hint={`média de ${done.length} execuções, sem esperas`} />
        <Kpi label="Retrabalho" value={`${rework}%`} hint="liberações devolvidas com ajuste" tone={rework > 25 ? "amber" : undefined} />
      </div>
      <div className="flex items-center justify-between">
        <Tabs tabs={[{ key: "organograma", label: "Organograma", count: seats.length }, { key: "ao-vivo", label: "Ao vivo", count: live.length }]} active={aba} base="/agentes" />
      </div>

      {aba === "organograma" && (
        <div className="space-y-5">
          {classes.map((c) => (
            <section key={c}>
              <h2 className="label-section mb-2">{SEAT_CLASS_LABEL[c] ?? c}</h2>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {seats
                  .filter((s) => s.class === c)
                  .map((s) => {
                    const holder = people.find((p) => p.seatId === s.id);
                    const agent = agents.find((a) => a.seatCode === s.code);
                    const lvl = delegations.find((d) => d.agentCode === agent?.code)?.level ?? agent?.defaultDelegation;
                    const busy = agent ? live.some((r) => r.agentCode === agent.code) : false;
                    return (
                      <Link
                        key={s.id}
                        href={agent ? `/agentes/${agent.code}` : "/governanca?aba=alcadas"}
                        className={cn("block rounded-xl border bg-ink-900 px-4 py-3 hover:border-mint", s.status === "vago" ? "border-dashed border-amber/60" : "border-line")}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-medium">{s.name}</p>
                            <p className="text-xs text-muted">{agent ? `agente ${agent.name}` : "sem agente"}{lvl !== undefined && ` · ${DELEGATION_LABEL[lvl]}`}</p>
                          </div>
                          {busy ? <StatusTag tone="mint">trabalhando</StatusTag> : s.status === "vago" ? <StatusTag tone="amber">vago</StatusTag> : agent && agent.status !== "ativo" ? <StatusTag tone="amber">{agent.status}</StatusTag> : null}
                        </div>
                        <div className="mt-2 flex items-center gap-2 text-xs text-muted">
                          {holder ? (
                            <>
                              <Avatar initials={holder.initials} size={20} />
                              {holder.name}
                              {holder.status === "ausente" && <span className="text-amber">· ausente</span>}
                            </>
                          ) : s.status === "agente" ? (
                            "assento de agente, sem titular humano"
                          ) : (
                            `coberto por ${seats.find((x) => x.id === s.substituteSeatId)?.name ?? "substituto"}`
                          )}
                        </div>
                      </Link>
                    );
                  })}
              </div>
            </section>
          ))}
        </div>
      )}

      {aba === "ao-vivo" && (
        <>
          <div className="mb-3 flex justify-end">
            <AutoRefresh />
          </div>
          {live.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
              Nenhum agente trabalhando neste instante. Inicie um cenário em <Link href="/demo" className="text-mint">/demo</Link> para ver a execução passo a passo.
            </p>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {live.map((r) => {
                const agent = aBy.get(r.agentCode);
                const m = r.matterId ? mBy.get(r.matterId) : undefined;
                const step = steps.find((s) => s.id === r.stepId) ?? steps.find((s) => s.matterId === r.matterId && s.agentCode === r.agentCode);
                return (
                  <article key={r.id} className="rounded-xl border border-line bg-ink-900 px-4 py-3">
                    <header className="flex items-start justify-between gap-2">
                      <div>
                        <Link href={`/agentes/${r.agentCode}`} className="font-medium hover:text-mint">{agent?.name ?? r.agentCode}</Link>
                        <p className="text-xs text-muted">
                          {m ? <Link href={`/demandas/${m.id}`} className="hover:text-mint">{m.code} · {m.title}</Link> : r.trigger}
                        </p>
                      </div>
                      <StatusTag tone={r.status === "trabalhando" ? "mint" : "amber"}>{r.status === "trabalhando" ? (step ? STAGE_GERUND[step.stage as Stage] ?? "trabalhando" : "trabalhando") : "aguardando"}</StatusTag>
                    </header>
                    {step && <p className="mt-2 text-sm">{step.deliverable}<span className="text-xs text-muted"> · etapa {step.order} · SLA {step.slaHours} h</span></p>}
                    <ol className="mt-2 space-y-1 border-l border-line pl-3">
                      {r.steps.length === 0 ? (
                        <li className="text-xs text-muted">Começou {fmtRelative(r.startedAt, at)}; ainda sem passos registrados.</li>
                      ) : (
                        r.steps.map((s) => (
                          <li key={s.id} className="text-xs">
                            <span className="mono text-muted">{fmtTime(s.at)}</span> {s.title}
                            {s.detail && <span className="text-muted"> · {s.detail}</span>}
                          </li>
                        ))
                      )}
                    </ol>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </>
  );
}
