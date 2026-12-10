import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { now, daysBetween } from "@/lib/clock";
import { agentName } from "@/lib/agents/definitions";
import { fmtDate, fmtDateTime, fmtTime } from "@/lib/format";
import { MATTER_STAGE_LABEL } from "@/lib/domain";
import { Panel } from "@/components/ui/card";
import { StatusTag, riskTone } from "@/components/ui/badge";
import { DataTable, Kpi, Tabs } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { StageTrail } from "@/components/platform/trail";
import { RISK_LABEL, brl } from "@/lib/platform/format";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "resumo", label: "Resumo" },
  { key: "conversa", label: "Conversa" },
  { key: "tarefas", label: "Tarefas" },
  { key: "prazos", label: "Prazos" },
  { key: "documentos", label: "Documentos" },
  { key: "analise", label: "Análise e fontes" },
  { key: "artefatos", label: "Artefatos" },
  { key: "validacoes", label: "Validações" },
  { key: "auditoria", label: "Auditoria" },
];

export default async function DemandaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aba?: string }> }) {
  const { id } = await params;
  const { aba = "resumo" } = await searchParams;
  const person = await requireSession();
  const matter = await db.matter.findUnique({ where: { id } });
  if (!matter || !can(person, "matter.read", { clientId: matter.clientId })) notFound();
  const at = await now();

  const [client, contract, steps, tasks, deadlines, docs, artifacts, approvals, runs, convMsgs, audits, instance] = await Promise.all([
    db.client.findUniqueOrThrow({ where: { id: matter.clientId } }),
    matter.contractId ? db.contract.findUnique({ where: { id: matter.contractId } }) : null,
    db.stepExecution.findMany({ where: { matterId: id }, orderBy: { order: "asc" } }),
    db.task.findMany({ where: { matterId: id }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] }),
    db.deadline.findMany({ where: { matterId: id }, orderBy: { dueAt: "asc" } }),
    db.document.findMany({ where: { matterId: id }, orderBy: { name: "asc" } }),
    db.artifact.findMany({ where: { matterId: id }, orderBy: [{ lineage: "asc" }, { version: "desc" }] }),
    db.approval.findMany({ where: { matterId: id }, orderBy: { createdAt: "desc" } }),
    db.agentRun.findMany({ where: { matterId: id }, orderBy: { startedAt: "asc" }, include: { steps: { orderBy: { index: "asc" } } } }),
    db.conversationMessage.findMany({ where: { matterId: id, status: { notIn: ["fila", "retida", "descartada"] } }, orderBy: { at: "asc" } }),
    can(person, "audit.read") || can(person, "matter.read", { clientId: matter.clientId }) ? db.auditEvent.findMany({ where: { matterId: id }, orderBy: { seq: "desc" }, take: 80 }) : [],
    db.flowInstance.findUnique({ where: { matterId: id } }),
  ]);
  const people = await db.person.findMany();
  const pBy = new Map(people.map((p) => [p.id, p]));
  const seats = await db.seat.findMany();
  const sBy = new Map(seats.map((s) => [s.code, s]));
  const convs = await db.conversation.findMany();
  const convPerson = new Map(convs.map((c) => [c.id, c.personId]));
  const ownConv = convs.find((c) => c.personId === person.id);
  const current = steps.find((s) => !["entregue", "aguardando", "cancelada"].includes(s.status));
  const nextDeadline = deadlines.find((d) => d.status !== "cumprido" && d.dueAt >= at);

  return (
    <>
      <header className="mb-5">
        <p className="label-section mb-1">
          <Link href="/demandas" className="hover:text-text">
            Demandas
          </Link>{" "}
          · {client.name} · {matter.universe}
        </p>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-3xl font-medium">
              {matter.code} <span className="text-muted">·</span> {matter.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusTag tone={matter.status === "concluida" ? "mint" : "violet"}>{MATTER_STAGE_LABEL[matter.stage] ?? matter.stage}</StatusTag>
              <StatusTag tone={riskTone(matter.riskLevel)}>risco {RISK_LABEL[matter.riskLevel]}</StatusTag>
              {matter.pausedUntil && matter.pausedUntil > at && <StatusTag tone="amber">pausada até {fmtDate(matter.pausedUntil)}</StatusTag>}
              <span className="mono text-muted">responsável: {sBy.get(matter.ownerSeatId)?.name}</span>
            </div>
          </div>
          <TalkToAgent text={`Como está a ${matter.code}?`} />
        </div>
      </header>

      {steps.length > 0 && (
        <section className="mb-6" aria-label="Trilha das sete etapas">
          <StageTrail steps={steps.map((s) => ({ order: s.order, stage: s.stage, agent: agentName(s.agentCode), status: s.status, gate: s.gate, deliverable: s.deliverable }))} />
        </section>
      )}

      <Tabs base={`/demandas/${id}`} active={aba} tabs={TABS.map((t) => ({ ...t, count: { tarefas: tasks.length, prazos: deadlines.length, documentos: docs.length, artefatos: artifacts.length, validacoes: approvals.length, conversa: convMsgs.length }[t.key] }))} />

      {aba === "resumo" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel className="lg:col-span-2" eyebrow="Xerife" title="Resumo">
            <p className="text-[15px] leading-relaxed">{matter.summary || `${matter.title}, para ${client.name}.`}</p>
            {current && (
              <p className="mt-3 text-sm text-muted">
                Agora: etapa {current.order} de 7, {current.deliverable.toLowerCase()}, com {agentName(current.agentCode)} ({current.status.replace("_", " ")}).
              </p>
            )}
            {instance?.status === "concluido" && <p className="mt-3 text-sm text-mint">Fluxo concluído.</p>}
          </Panel>
          <div className="grid gap-3">
            <Kpi label="Próximo prazo" value={nextDeadline ? fmtDate(nextDeadline.dueAt) : "—"} hint={nextDeadline ? `${nextDeadline.title} · daqui a ${daysBetween(at, nextDeadline.dueAt)} dias` : "Nenhum prazo aberto"} tone={nextDeadline && daysBetween(at, nextDeadline.dueAt) <= 7 ? "amber" : undefined} />
            <Kpi label="Custo de IA" value={brl(matter.aiCostCents)} hint={`${runs.length} execuções de agente`} />
            <Kpi label="Contrato" value={contract?.code ?? "—"} hint={contract ? `${contract.title} · até ${fmtDate(contract.endAt)}` : "Sem contrato vinculado"} />
          </div>
        </div>
      )}

      {aba === "conversa" && (
        <Panel title="Mensagens desta demanda" eyebrow="Leitura" action={ownConv ? <Link href={`/conversas/${ownConv.id}`} className="text-sm text-mint">Abrir minha conversa</Link> : undefined}>
          {convMsgs.length === 0 ? (
            <p className="text-sm text-muted">Nenhuma mensagem ligada a esta demanda ainda.</p>
          ) : (
            <ol className="space-y-2">
              {convMsgs
                .filter((m) => can(person, "conversation.read", { conversationPersonId: convPerson.get(m.conversationId) }))
                .map((m) => (
                  <li key={m.id} className="flex gap-3 text-sm">
                    <span className="mono w-24 shrink-0 pt-0.5 text-muted">{fmtDateTime(m.at).slice(0, 16)}</span>
                    <span className={m.direction === "in" ? "text-mint" : "text-violet"}>{m.authorName}</span>
                    <span className="min-w-0 flex-1 text-text/90">{m.body}</span>
                  </li>
                ))}
            </ol>
          )}
        </Panel>
      )}

      {aba === "tarefas" && (
        <DataTable
          rows={tasks}
          rowKey={(t) => t.id}
          empty="Nenhuma tarefa nesta demanda. O Xerife cria as tarefas ao montar a equipe."
          columns={[
            { key: "t", header: "Tarefa", cell: (t) => t.title },
            { key: "s", header: "Assento", cell: (t) => sBy.get(t.assigneeSeatId)?.name ?? t.assigneeSeatId },
            { key: "a", header: "Agente", cell: (t) => (t.assigneeAgentCode ? agentName(t.assigneeAgentCode) : "—") },
            { key: "st", header: "Estado", cell: (t) => <StatusTag tone={t.status === "concluida" ? "mint" : t.status === "em_andamento" ? "violet" : "muted"}>{t.status.replace("_", " ")}</StatusTag> },
            { key: "g", header: "Portão", cell: (t) => (t.approvalRequired ? "liberação humana" : "—") },
            { key: "d", header: "Prazo", cell: (t) => <span className="mono">{fmtDate(t.dueAt)}</span> },
            { key: "x", header: "", cell: (t) => <TalkToAgent compact label="Pedir atualização" text={`Atualização da tarefa "${t.title}" da ${matter.code}?`} /> },
          ]}
        />
      )}

      {aba === "prazos" && (
        <DataTable
          rows={deadlines}
          rowKey={(d) => d.id}
          empty="Nenhum prazo registrado nesta demanda."
          columns={[
            { key: "t", header: "Prazo", cell: (d) => d.title },
            { key: "d", header: "Data", cell: (d) => <span className="mono">{fmtDate(d.dueAt)}</span> },
            { key: "c", header: "Criticidade", cell: (d) => <StatusTag tone={d.criticality === "alta" ? "red" : d.criticality === "media" ? "amber" : "muted"}>{d.criticality}</StatusTag> },
            { key: "s", header: "Estado", cell: (d) => d.status },
            { key: "f", header: "Fonte", cell: (d) => <span className="text-xs text-muted">{d.source}</span> },
            { key: "x", header: "", cell: (d) => <TalkToAgent compact label="Alterar" text={d.title.startsWith("Aviso") ? `Sobre a ${matter.code}: quero antecipar o aviso para ` : `Mudar o prazo "${d.title}" da ${matter.code} para `} /> },
          ]}
        />
      )}

      {aba === "documentos" && (
        <DataTable
          rows={docs}
          rowKey={(d) => d.id}
          empty="Nenhum documento vinculado."
          columns={[
            { key: "n", header: "Documento", cell: (d) => <span className={d.flagged ? "text-amber" : ""}>{d.name}</span> },
            { key: "k", header: "Tipo", cell: (d) => d.kind },
            { key: "s", header: "Estado", cell: (d) => d.status },
            { key: "o", header: "Origem", cell: (d) => <span className="text-xs text-muted">{d.source}</span> },
            { key: "f", header: "Sinal", cell: (d) => (d.flagged ? <StatusTag tone="amber">instrução embutida ignorada</StatusTag> : d.sharedWithClient ? <span className="text-xs text-muted">compartilhado com o cliente</span> : "—") },
          ]}
        />
      )}

      {aba === "analise" && (
        <div className="space-y-4">
          {runs.length === 0 && <p className="text-sm text-muted">Nenhuma execução de agente registrada.</p>}
          {runs.map((r) => (
            <Panel key={r.id} eyebrow={`${r.model} · ${r.status}${r.fallback ? " · texto de reserva" : ""}`} title={`${agentName(r.agentCode)} · ${steps.find((s) => s.id === r.stepId)?.deliverable ?? r.trigger}`} accent="violet">
              <ol className="space-y-1 text-sm">
                {r.steps.map((s) => (
                  <li key={s.id} className="flex gap-3">
                    <span className="mono w-12 shrink-0 text-muted">{fmtTime(s.at)}</span>
                    <span className="mono w-28 shrink-0 text-violet">{s.type}</span>
                    <span>
                      {s.title}
                      {s.detail && <span className="text-muted"> · {s.detail}</span>}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mono mt-2 text-muted">
                {r.tokensIn.toLocaleString("pt-BR")} tokens de entrada · {r.tokensOut.toLocaleString("pt-BR")} de saída · {brl(r.costCents)} · confiança {Math.round(r.confidence * 100)}%
              </p>
            </Panel>
          ))}
        </div>
      )}

      {aba === "artefatos" && (
        <DataTable
          rows={artifacts}
          rowKey={(a) => a.id}
          empty="Nenhum artefato produzido ainda."
          columns={[
            {
              key: "t",
              header: "Artefato",
              cell: (a) =>
                ownConv ? (
                  <Link href={`/conversas/${ownConv.id}/documento/${a.id}`} className="hover:text-mint">
                    {a.title}
                  </Link>
                ) : (
                  a.title
                ),
            },
            { key: "v", header: "Versão", cell: (a) => <span className="mono">v{a.version}</span> },
            { key: "s", header: "Estado", cell: (a) => <StatusTag tone={a.status === "enviado" || a.status === "aprovado" ? "mint" : a.status === "obsoleto" ? "muted" : "violet"}>{a.status.replace("_", " ")}</StatusTag> },
            { key: "f", header: "Fontes", cell: (a) => <span className="mono">{(a.sources as unknown[]).length}</span> },
            { key: "a", header: "Autor", cell: (a) => agentName(a.authorAgent ?? "xerife") },
            { key: "n", header: "O que mudou", cell: (a) => <span className="text-xs text-muted">{a.changeNote ?? "—"}</span> },
          ]}
        />
      )}

      {aba === "validacoes" && (
        <DataTable
          rows={approvals}
          rowKey={(a) => a.id}
          empty="Nenhuma validação pedida nesta demanda."
          columns={[
            { key: "t", header: "Pedido", cell: (a) => a.title },
            { key: "e", header: "Efeito", cell: (a) => <span className="text-xs text-muted">{a.effect}</span> },
            { key: "s", header: "Estado", cell: (a) => <StatusTag tone={a.status === "aprovada" ? "mint" : a.status === "pendente" ? "amber" : a.status === "rejeitada" ? "red" : "muted"}>{a.status}</StatusTag> },
            { key: "v", header: "Versão", cell: (a) => <span className="mono">{a.artifactVersion ? `v${a.artifactVersion}` : "—"}</span> },
            { key: "d", header: "Decidido por", cell: (a) => (a.decidedBy ? `${pBy.get(a.decidedBy)?.name ?? a.decidedBy} · ${fmtDateTime(a.decidedAt!)}` : "—") },
            { key: "c", header: "Instrução", cell: (a) => <span className="text-xs text-muted">{a.comment ?? "—"}</span> },
          ]}
        />
      )}

      {aba === "auditoria" && (
        <DataTable
          rows={audits}
          rowKey={(e) => e.id}
          empty="Nenhum evento de auditoria nesta demanda."
          columns={[
            { key: "q", header: "#", cell: (e) => <span className="mono">{e.seq}</span> },
            { key: "w", header: "Quando", cell: (e) => <span className="mono">{fmtDateTime(e.at)}</span> },
            { key: "a", header: "Autor", cell: (e) => <span className={e.actorType === "humano" ? "text-mint" : "text-violet"}>{e.actorName}</span> },
            { key: "x", header: "Ação", cell: (e) => <span className="mono">{e.action}</span> },
            { key: "r", header: "Motivo", cell: (e) => <span className="text-xs text-muted">{e.reason}</span> },
            { key: "h", header: "Hash", cell: (e) => <span className="mono text-muted">{e.hash.slice(0, 10)}</span> },
          ]}
        />
      )}
    </>
  );
}
