import Link from "next/link";
import { notFound } from "next/navigation";
import { Lock, Wrench } from "lucide-react";
import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { fmtDateTime, fmtRelative } from "@/lib/format";
import { DELEGATION_LABEL } from "@/lib/governance";
import { RELEASE_REQUIRED, TOOL_DESCRIPTION, type ToolName } from "@/lib/agents/tool-names";
import { Panel } from "@/components/ui/card";
import { StatusTag } from "@/components/ui/badge";
import { DataTable, Kpi, PageHeader } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { brl } from "@/lib/platform/format";

export const dynamic = "force-dynamic";

export default async function AgentePage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ ok?: string }> }) {
  await requireSession();
  const { code } = await params;
  const { ok } = await searchParams;
  const agent = await db.agentDefinition.findUnique({ where: { code } });
  if (!agent) notFound();
  const at = await now();
  const [seat, delegation, runs, approvals, events] = await Promise.all([
    db.seat.findUnique({ where: { code: agent.seatCode } }),
    db.delegationSetting.findFirst({ where: { agentCode: code } }),
    db.agentRun.findMany({ where: { agentCode: code }, orderBy: { startedAt: "desc" }, take: 30 }),
    db.approval.findMany({ where: { requestedByAgent: code, status: { not: "pendente" } }, select: { status: true } }),
    db.auditEvent.findMany({ where: { actorType: "agente", actorId: code }, orderBy: { seq: "desc" }, take: 15 }),
  ]);
  const recentSteps = events.length ? [] : await db.agentStep.findMany({ where: { runId: { in: runs.map((r) => r.id) } }, orderBy: { at: "desc" }, take: 12 });
  const holder = seat ? await db.person.findFirst({ where: { seatId: seat.id } }) : null;
  const matters = await db.matter.findMany({ where: { id: { in: runs.map((r) => r.matterId).filter((x): x is string => Boolean(x)) } }, select: { id: true, code: true } });
  const mCode = new Map(matters.map((m) => [m.id, m]));
  const tools = (agent.tools as ToolName[]) ?? [];
  const guardrails = (agent.guardrails as string[]) ?? [];
  const universes = (agent.universes as string[]) ?? [];
  const done = runs.filter((r) => r.finishedAt);
  const work = await db.agentStep.groupBy({ by: ["runId"], _sum: { durationMs: true }, where: { runId: { in: done.map((r) => r.id) } } });
  const avgSec = work.length ? Math.round(work.reduce((s, w) => s + (w._sum.durationMs ?? 0), 0) / work.length / 1000) : 0;
  const cost = runs.reduce((s, r) => s + r.costCents, 0);
  const rework = approvals.length ? Math.round((approvals.filter((a) => a.status === "ajustada").length / approvals.length) * 100) : 0;
  const level = delegation?.level ?? agent.defaultDelegation;

  return (
    <>
      <PageHeader title={agent.name} eyebrow={`Agente · assento ${seat?.name ?? agent.seatCode} · prompt ${agent.promptVersion}`}>
        <TalkToAgent text={`${agent.name}, em que você está trabalhando e o que está esperando de alguém?`} label={`Falar com ${agent.name}`} />
      </PageHeader>
      {ok === "criado" && (
        <p role="status" className="mb-4 rounded-xl border border-mint/40 bg-mint/10 px-4 py-2.5 text-sm">
          Assento e agente criados em modo assistido. A criação está na auditoria, com o seu motivo.
        </p>
      )}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Execuções" value={runs.length} hint={`${runs.filter((r) => r.status === "trabalhando").length} em andamento`} />
        <Kpi label="Tempo de trabalho" value={avgSec >= 120 ? `${Math.round(avgSec / 60)} min` : `${avgSec} s`} hint={`média de ${done.length} concluídas, sem esperas`} />
        <Kpi label="Retrabalho" value={`${rework}%`} hint={`${approvals.length} liberações decididas`} tone={rework > 25 ? "amber" : undefined} />
        <Kpi label="Custo estimado" value={brl(cost)} hint="tokens das execuções" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel eyebrow="Definição" title="Missão" accent="violet">
          <p className="text-sm">{agent.mission}</p>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted">Estado</dt>
            <dd><StatusTag tone={agent.status === "ativo" ? "mint" : "amber"}>{agent.status}</StatusTag></dd>
            <dt className="text-muted">Delegação</dt>
            <dd>{DELEGATION_LABEL[level]}{delegation && <span className="text-xs text-muted"> · {delegation.reason}</span>}</dd>
            <dt className="text-muted">Titular</dt>
            <dd>{holder ? holder.name : seat?.status === "agente" ? "assento de agente" : "vago, coberto pelo substituto"}</dd>
            <dt className="text-muted">Universos</dt>
            <dd>{universes.join(", ")}</dd>
            <dt className="text-muted">Escala para</dt>
            <dd>{((agent.escalatesTo as string[]) ?? []).join(", ") || "—"}</dd>
          </dl>
        </Panel>
        <Panel eyebrow="Limites" title="Ferramentas e salvaguardas" accent="amber">
          <ul className="mb-3 grid gap-1 text-sm sm:grid-cols-2">
            {tools.map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                {RELEASE_REQUIRED.has(t) ? <Lock size={12} className="text-amber" aria-label="exige liberação humana" /> : <Wrench size={12} className="text-muted" aria-hidden="true" />}
                <span className="mono text-xs">{t}</span>
                <span className="truncate text-xs text-muted">{TOOL_DESCRIPTION[t]}</span>
              </li>
            ))}
          </ul>
          <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted">
            {guardrails.map((g) => <li key={g}>{g}</li>)}
          </ul>
        </Panel>
      </div>
      <h2 className="label-section mb-2 mt-6">Desempenho · últimas execuções</h2>
      <DataTable
        rows={runs}
        rowKey={(r) => r.id}
        empty={agent.status === "modo assistido" ? "Agente novo, em modo assistido: ainda sem execuções. Ele entra nos fluxos quando um assento o chamar." : "Nenhuma execução registrada."}
        columns={[
          { key: "d", header: "Demanda", cell: (r) => (r.matterId && mCode.get(r.matterId) ? <Link href={`/demandas/${r.matterId}`} className="mono hover:text-mint">{mCode.get(r.matterId)!.code}</Link> : <span className="text-xs text-muted">{r.trigger}</span>) },
          { key: "s", header: "Resumo", cell: (r) => <span className="text-xs">{r.summary || "—"}</span> },
          { key: "e", header: "Estado", cell: (r) => <StatusTag tone={r.status === "concluido" ? "mint" : r.status === "trabalhando" ? "violet" : "amber"}>{r.status}</StatusTag> },
          { key: "m", header: "Modelo", cell: (r) => <span className="text-xs text-muted">{r.model}{r.fallback ? " · fallback" : ""}</span> },
          { key: "w", header: "Início", cell: (r) => <span className="text-xs text-muted">{fmtRelative(r.startedAt, at)}</span> },
        ]}
      />
      <h2 className="label-section mb-2 mt-6">Atividade na trilha</h2>
      {events.length === 0 && recentSteps.length > 0 ? (
        <ol className="space-y-1 text-sm">
          {recentSteps.map((s) => (
            <li key={s.id} className="flex flex-wrap gap-x-3 border-b border-line py-1.5">
              <span className="mono text-xs text-muted">{fmtDateTime(s.at)}</span>
              <span>{s.title}</span>
              {s.detail && <span className="text-muted">{s.detail}</span>}
            </li>
          ))}
        </ol>
      ) : events.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Nenhum ato deste agente na auditoria ainda. Os atos aparecem aqui assim que ele usar uma ferramenta.</p>
      ) : (
        <ol className="space-y-1 text-sm">
          {events.map((e) => (
            <li key={e.id} className="flex flex-wrap gap-x-3 border-b border-line py-1.5">
              <span className="mono text-xs text-muted">#{e.seq} · {fmtDateTime(e.at)}</span>
              <span className="mono text-xs">{e.action}</span>
              <span className="text-muted">{e.reason}</span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
