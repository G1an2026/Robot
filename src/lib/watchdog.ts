import type { FollowUp } from "@prisma/client";
import { db } from "@/lib/db";
import { now, addHours, daysBetween } from "@/lib/clock";
import { audit, agentActor } from "@/lib/audit";
import { emit } from "@/lib/events/bus";
import { registerContinuation, requestApproval, resolveSeatPerson } from "@/lib/approvals";
import { deliver, drainQueue, resolveMessage } from "@/lib/conversation/outbox";
import { Toolbelt } from "@/lib/agents/tools";
import { agentName } from "@/lib/agents/definitions";
import { reassignActiveStep } from "@/lib/flow/runtime";
import { fmtDate, fmtTime } from "@/lib/format";
import type { Stage } from "@/lib/domain";

const STAGE_NOUN: Record<Stage, string> = { receber: "a entrada", triar: "a triagem", organizar: "a organização", pesquisar: "a pesquisa", produzir: "a produção", revisar: "a revisão", validar: "a validação" };
import { offerCollections } from "@/lib/scenarios/finance";
import { prepareMonthlyReport } from "@/lib/scenarios/report";

// Monitor contínuo (seção 6.7). Varre o estado e transforma o que encontrou em pedido de agente.
// Cada condição vira um FollowUp com chave única: nasce aberto, é auditado e fecha quando o humano
// trata ou quando a condição desaparece. As mensagens passam pelo outbox, com as regras de silêncio
// (um pedido por pessoa, horário do escritório, prioridade por risco e prazo).

type Kind = "prazo" | "lembrete" | "escala" | "sla" | "contrato" | "faturas" | "contato" | "padrao" | "relatorio";

interface Finding {
  key: string;
  kind: Kind;
  agentCode: string;
  targetPersonId: string;
  reason: string;
  detail: string;
  priority: "normal" | "alta";
  dueAt: Date;
  matterId?: string | null;
  /** Envia a mensagem e devolve o id da mensagem de conversa (ou null). */
  send: (fu: FollowUp) => Promise<string | null>;
}

async function personForSeat(code: string): Promise<string | null> {
  return (await resolveSeatPerson(code))?.personId ?? null;
}

async function ask(fu: FollowUp, input: { agent: string; seat: string; body: string; approve: string; reject?: string; open?: { label: string; href: string }; matterId?: string | null; risk?: "baixo" | "medio" | "alto"; title: string; effect: string; payload?: Record<string, unknown> }): Promise<string> {
  const actions: Array<{ label: string; intent: "approve" | "reject" | "open"; href?: string; primary?: boolean }> = [{ label: input.approve, intent: "approve", primary: true }];
  if (input.open) actions.push({ label: input.open.label, intent: "open", href: input.open.href });
  actions.push({ label: input.reject ?? "Agora não", intent: "reject" });
  const r = await requestApproval({
    kind: "generic",
    title: input.title,
    effect: input.effect,
    risk: input.risk ?? "medio",
    requiredSeatCode: input.seat,
    requestedByAgent: input.agent,
    matterId: input.matterId ?? null,
    continuation: "followup",
    payload: { followUpId: fu.id, ...(input.payload ?? {}) },
    toPersonId: fu.targetPersonId ?? undefined,
    message: { kind: "alerta", body: input.body, actions, priority: fu.priority as "normal" | "alta" },
  });
  return r.messageId;
}

// ───────── Condições ─────────

async function deadlines(at: Date): Promise<Finding[]> {
  const rows = await db.deadline.findMany({ where: { status: { not: "cumprido" }, dueAt: { gt: at, lte: addHours(at, 72) } }, orderBy: { dueAt: "asc" } });
  const marcos = await personForSeat("controladoria");
  if (!marcos) return [];
  const out: Finding[] = [];
  for (const d of rows) {
    const matter = await db.matter.findUnique({ where: { id: d.matterId } });
    if (!matter || matter.status === "concluida") continue;
    const seat = d.responsibleSeatId ?? matter.ownerSeatId;
    const responsible = await personForSeat(seat);
    const person = responsible ? await db.person.findUnique({ where: { id: responsible } }) : null;
    const days = Math.max(1, daysBetween(at, d.dueAt));
    out.push({
      key: `prazo:${d.id}`,
      kind: "prazo",
      agentCode: "controladoria",
      targetPersonId: marcos,
      reason: "Prazo em 72 horas",
      detail: `${d.title} · ${matter.code} · ${fmtDate(d.dueAt)}`,
      priority: d.criticality === "alta" ? "alta" : "normal",
      dueAt: d.dueAt,
      matterId: matter.id,
      send: (fu) =>
        ask(fu, {
          agent: "controladoria",
          seat: "controladoria",
          title: `Prazo em ${days} ${days === 1 ? "dia" : "dias"}: ${d.title}`,
          effect: `Cobra ${person?.name ?? "o responsável"} pelo prazo`,
          body: `O prazo "${d.title}" da ${matter.code} vence em ${days} ${days === 1 ? "dia" : "dias"}, em ${fmtDate(d.dueAt)}. Quer que eu cobre ${person ? person.name : "o responsável"}?`,
          approve: person ? `Cobrar ${first(person.name)}`.slice(0, 20) : "Cobrar",
          open: { label: "Ver prazos", href: `/demandas/${matter.id}?aba=prazos` },
          matterId: matter.id,
          risk: d.criticality === "alta" ? "alto" : "medio",
          payload: { deadlineId: d.id, personId: person?.id ?? null, seat },
        }),
    });
  }
  return out;
}

async function pendingRequests(at: Date): Promise<Finding[]> {
  const msgs = await db.conversationMessage.findMany({ where: { state: "pendente", approvalId: { not: null }, at: { lte: addHours(at, -2) } } });
  const out: Finding[] = [];
  for (const m of msgs) {
    const conv = await db.conversation.findUnique({ where: { id: m.conversationId } });
    const approval = await db.approval.findUnique({ where: { id: m.approvalId! } });
    if (!conv || !approval || approval.status !== "pendente") continue;
    const holder = await db.person.findUnique({ where: { id: conv.personId }, include: { seat: true } });
    if (!holder) continue;
    const hours = Math.floor((at.getTime() - m.at.getTime()) / 3_600_000);
    if (hours < 8) {
      out.push({
        key: `lembrete:${approval.id}`,
        kind: "lembrete",
        agentCode: "xerife",
        targetPersonId: holder.id,
        reason: "Liberação pendente há mais de 2 horas",
        detail: approval.title,
        priority: "normal",
        dueAt: addHours(m.at, 8),
        matterId: approval.matterId,
        send: async () => {
          const msg = await deliver({ personId: holder.id, kind: "relato", authorAgent: "xerife", body: `${capital(approval.title)} está com você desde as ${fmtTime(m.at)}. Sigo aguardando sua liberação; o pedido continua logo acima.`, matterId: approval.matterId });
          return msg.id;
        },
      });
      continue;
    }
    const subSeat = holder.seat.substituteSeatId ? await db.seat.findUnique({ where: { id: holder.seat.substituteSeatId } }) : null;
    const sub = subSeat ? await personForSeat(subSeat.code) : null;
    if (!sub || sub === holder.id) continue;
    out.push({
      key: `escala:${approval.id}`,
      kind: "escala",
      agentCode: "xerife",
      targetPersonId: sub,
      reason: "Liberação pendente há mais de 8 horas: substituto acionado",
      detail: `${approval.title} · com ${holder.name}`,
      priority: approval.riskLevel === "alto" ? "alta" : "normal",
      dueAt: at,
      matterId: approval.matterId,
      send: async () => {
        await new Toolbelt({ agentCode: "xerife", matterId: approval.matterId, reason: `Pedido parado há ${hours} horas com ${holder.name}` }).call("escalate", { toSeat: subSeat!.code, reason: `Liberação pendente há ${hours} horas: ${approval.title}` });
        const msg = await deliver({
          personId: sub,
          kind: "relato",
          authorAgent: "xerife",
          body: `${capital(approval.title)} está com ${holder.name} há ${hours} horas, sem resposta. Você cobre o assento: se puder, fale com ${first(holder.name)} ou decida pela supervisão.`,
          matterId: approval.matterId,
          priority: approval.riskLevel === "alto" ? "alta" : "normal",
        });
        return msg.id;
      },
    });
  }
  return out;
}

async function sla(at: Date): Promise<Finding[]> {
  const steps = await db.stepExecution.findMany({ where: { status: "trabalhando", startedAt: { not: null } } });
  const otavio = await personForSeat("coordenacao");
  if (!otavio) return [];
  const out: Finding[] = [];
  for (const s of steps) {
    const limit = addHours(s.startedAt!, s.slaHours);
    if (limit > at) continue;
    const matter = await db.matter.findUnique({ where: { id: s.matterId } });
    if (!matter) continue;
    const hours = Math.floor((at.getTime() - s.startedAt!.getTime()) / 3_600_000);
    const camila = await db.person.findFirst({ where: { seat: { code: "subsidios" } } });
    const toCamila = s.stage === "pesquisar" && s.agentCode !== "subsidios" && camila;
    out.push({
      key: `sla:${s.id}`,
      kind: "sla",
      agentCode: "coordenacao",
      targetPersonId: otavio,
      reason: "Etapa parada além do SLA",
      detail: `${matter.code} · etapa ${s.order} · ${hours} horas`,
      priority: matter.riskLevel === "alto" ? "alta" : "normal",
      dueAt: limit,
      matterId: matter.id,
      send: (fu) =>
        ask(fu, {
          agent: "coordenacao",
          seat: "coordenacao",
          title: `Etapa parada: ${matter.code}`,
          effect: toCamila ? "Redistribui a etapa para Camila Ferraz" : "Abre tarefa prioritária para destravar",
          body: `${capital(STAGE_NOUN[s.stage as Stage])} da ${matter.code} está parada há ${hours} horas, com ${agentName(s.agentCode)}. O SLA era de ${s.slaHours} horas. Quer que eu ${toCamila ? "redistribua para Camila Ferraz" : "abra uma tarefa prioritária"}?`,
          approve: toCamila ? "Redistribuir" : "Abrir tarefa",
          open: { label: "Ver demanda", href: `/demandas/${matter.id}` },
          matterId: matter.id,
          risk: matter.riskLevel as "alto",
          payload: { stepId: s.id, toPersonId: toCamila ? camila!.id : null },
        }),
    });
  }
  return out;
}

async function contracts(at: Date): Promise<Finding[]> {
  const rows = await db.contract.findMany({ where: { endAt: { gt: at } } });
  const due = rows
    .map((c) => ({ c, notice: new Date(c.endAt.getTime() - c.noticeDays * 86_400_000) }))
    .filter(({ notice }) => notice > at && notice.getTime() - at.getTime() <= 90 * 86_400_000)
    .sort((a, b) => a.notice.getTime() - b.notice.getTime());
  if (due.length === 0) return [];
  const helena = await personForSeat("gestao");
  if (!helena) return [];
  const clients = await db.client.findMany({ where: { id: { in: due.map((d) => d.c.clientId) } } });
  const name = (id: string) => clients.find((c) => c.id === id)?.name ?? "";
  const first = due[0];
  const list = due.map((d) => `${name(d.c.clientId)} (aviso em ${fmtDate(d.notice)})`).join(", ");
  return [
    {
      key: `contratos:${due.map((d) => d.c.id).join(",")}`,
      kind: "contrato",
      agentCode: "xerife",
      targetPersonId: helena,
      reason: "Contrato com aviso em 90 dias",
      detail: list,
      priority: "normal",
      dueAt: first.notice,
      send: (fu) =>
        ask(fu, {
          agent: "xerife",
          seat: "gestao",
          title: due.length === 1 ? `Aviso contratual: ${name(first.c.clientId)}` : `${due.length} contratos com aviso em 90 dias`,
          effect: "Abre a revisão dos contratos com tarefa para o advogado",
          body:
            due.length === 1
              ? `O contrato de ${name(first.c.clientId)} tem aviso em ${daysBetween(at, first.notice)} dias, em ${fmtDate(first.notice)}. Abro a revisão?`
              : `${due.length} contratos têm aviso nos próximos 90 dias: ${list}. O primeiro vence em ${daysBetween(at, first.notice)} dias. Abro as revisões?`,
          approve: due.length === 1 ? "Abrir revisão" : "Abrir revisões",
          open: { label: "Ver contratos", href: "/contratos" },
          payload: { contractIds: due.map((d) => d.c.id) },
        }),
    },
  ];
}

async function invoices(at: Date): Promise<Finding[]> {
  const rows = await db.invoice.findMany({ where: { status: "vencida", collectionStatus: { notIn: ["rascunho", "enviada"] } } });
  if (rows.length === 0) return [];
  const paulo = await personForSeat("financeiro");
  if (!paulo) return [];
  const day = fmtDate(at);
  return [
    {
      key: `faturas:${day}`,
      kind: "faturas",
      agentCode: "financeiro",
      targetPersonId: paulo,
      reason: "Fatura vencida",
      detail: `${rows.length} faturas vencidas sem cobrança`,
      priority: "normal",
      dueAt: at,
      send: async () => {
        const r = await offerCollections(paulo);
        return r.messageId ?? null;
      },
    },
  ];
}

async function silentClients(at: Date): Promise<Finding[]> {
  const rows = await db.client.findMany({ where: { lastContactAt: { lt: new Date(at.getTime() - 30 * 86_400_000) } } });
  const ana = await personForSeat("secretaria");
  if (!ana) return [];
  return rows.map((c) => {
    const days = daysBetween(c.lastContactAt!, at);
    return {
      key: `contato:${c.id}`,
      kind: "contato" as const,
      agentCode: "secretaria",
      targetPersonId: ana,
      reason: "Cliente sem contato há mais de 30 dias",
      detail: `${c.name} · ${days} dias`,
      priority: "normal" as const,
      dueAt: at,
      send: (fu: FollowUp) =>
        ask(fu, {
          agent: "secretaria",
          seat: "secretaria",
          title: `Check-in: ${c.name}`,
          effect: "Agenda um check-in e registra no CRM",
          body: `${c.name} não fala com a gente há ${days} dias. Quer que eu agende um check-in de 30 minutos para a próxima semana?`,
          approve: "Agendar check-in",
          open: { label: "Ver cliente", href: `/clientes/${c.id}` },
          payload: { clientId: c.id },
        }),
    };
  });
}

async function patterns(at: Date): Promise<Finding[]> {
  const rows = await db.knowledgeItem.findMany({ where: { status: "aprovado", approvedAt: { gte: new Date(at.getTime() - 48 * 3_600_000) } } });
  const beatriz = await personForSeat("revisao");
  if (!beatriz) return [];
  return rows.map((k) => ({
    key: `padrao:${k.id}`,
    kind: "padrao" as const,
    agentCode: "memoria",
    targetPersonId: beatriz,
    reason: "Padrão novo aprovado",
    detail: k.title,
    priority: "normal" as const,
    dueAt: at,
    send: (fu: FollowUp) =>
      ask(fu, {
        agent: "memoria",
        seat: "revisao",
        title: `Aplicar padrão: ${k.title}`,
        effect: "Passa a usar o padrão nas próximas revisões",
        body: `${k.title} foi aprovada${k.approvedBy ? ` por ${k.approvedBy}` : ""}. Aplico nas próximas revisões?`,
        approve: "Aplicar",
        open: { label: "Ver memória", href: "/memoria" },
        payload: { knowledgeId: k.id },
      }),
  }));
}

async function monthlyReports(at: Date): Promise<Finding[]> {
  const local = new Date(at.getTime() - 3 * 3_600_000);
  if (local.getUTCDate() !== 5) return [];
  const rafael = await personForSeat("advogado");
  if (!rafael) return [];
  const month = `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}`;
  return [
    {
      key: `relatorio:aurora:${month}`,
      kind: "relatorio",
      agentCode: "xerife",
      targetPersonId: rafael,
      reason: "Relatório mensal na data",
      detail: "Grupo Aurora",
      priority: "normal",
      dueAt: at,
      send: async () => {
        await prepareMonthlyReport("aurora", rafael);
        return null;
      },
    },
  ];
}

// ───────── Varredura ─────────

const g = globalThis as unknown as { __watchdogRunning?: boolean };

export async function scan(): Promise<{ created: number; closed: number }> {
  if (g.__watchdogRunning) return { created: 0, closed: 0 };
  g.__watchdogRunning = true;
  try {
    const at = await now();
    const findings = (
      await Promise.all([deadlines(at), pendingRequests(at), sla(at), contracts(at), invoices(at), silentClients(at), patterns(at), monthlyReports(at)])
    ).flat();
    const keys = new Set(findings.map((f) => f.key));

    // Condição desapareceu: o FollowUp fecha e o pedido, se ainda aberto, expira.
    let closed = 0;
    const open = await db.followUp.findMany({ where: { status: "aberto" } });
    for (const fu of open) {
      if (keys.has(fu.key)) continue;
      await closeFollowUp(fu, "resolvido", null, "A condição que gerou o acompanhamento desapareceu");
      closed += 1;
    }

    let created = 0;
    for (const f of findings) {
      const existing = await db.followUp.findFirst({ where: { key: f.key, status: { not: "resolvido" } } });
      if (existing) continue;
      const fu = await db.followUp.create({
        data: { key: f.key, matterId: f.matterId ?? null, reason: f.reason, detail: f.detail, agentCode: f.agentCode, targetPersonId: f.targetPersonId, priority: f.priority, dueAt: f.dueAt, status: "aberto" },
      });
      await audit({ actor: agentActor(f.agentCode, agentName(f.agentCode)), action: "followup.created", entity: "FollowUp", entityId: fu.id, matterId: f.matterId ?? null, after: { reason: f.reason, detail: f.detail, target: f.targetPersonId }, reason: `Monitor: ${f.reason.toLowerCase()}`, channel: "sistema" });
      await emit("followup.created", { actor: f.agentCode, matterId: f.matterId ?? null, payload: { followUpId: fu.id, kind: f.kind } });
      const messageId = await f.send(fu);
      if (messageId) await db.followUp.update({ where: { id: fu.id }, data: { messageId } });
      // Lembretes e escalas são avisos: fecham ao ser entregues; o pedido original segue aberto.
      if (f.kind === "lembrete" || f.kind === "escala" || f.kind === "relatorio") await closeFollowUp(await db.followUp.findUniqueOrThrow({ where: { id: fu.id } }), "tratado", null, "Aviso entregue");
      created += 1;
    }
    return { created, closed };
  } finally {
    g.__watchdogRunning = false;
  }
}

async function closeFollowUp(fu: FollowUp, status: "tratado" | "resolvido" | "dispensado", by: string | null, reason: string) {
  const at = await now();
  await db.followUp.update({ where: { id: fu.id }, data: { status, handledBy: by, handledAt: at } });
  if (status === "resolvido" && fu.messageId) {
    const msg = await db.conversationMessage.findUnique({ where: { id: fu.messageId } });
    if (msg?.approvalId) {
      await db.approval.updateMany({ where: { id: msg.approvalId, status: "pendente" }, data: { status: "expirada" } });
    }
    if (msg && (msg.state === "pendente" || msg.state === "aguardando_vez")) {
      await resolveMessage(msg.id, "expirada");
      if (msg.status === "fila" || msg.status === "retida") await db.conversationMessage.update({ where: { id: msg.id }, data: { status: "cancelada" } });
      await drainQueue(msg.conversationId);
    }
  }
  await audit({ actor: agentActor(fu.agentCode, agentName(fu.agentCode)), action: "followup.closed", entity: "FollowUp", entityId: fu.id, matterId: fu.matterId, before: { status: fu.status }, after: { status, handledBy: by }, reason, channel: "sistema" });
  await emit("followup.closed", { actor: by ?? fu.agentCode, matterId: fu.matterId, payload: { followUpId: fu.id, status } });
}

// ───────── Resposta do humano ao pedido do monitor ─────────

registerContinuation("followup", async ({ approval, decision, actor }) => {
  const p = approval.payload as Record<string, unknown> & { followUpId: string };
  const fu = await db.followUp.findUnique({ where: { id: p.followUpId } });
  if (!fu) return;
  if (decision !== "approve") {
    await closeFollowUp(fu, "dispensado", actor.id, `Dispensado por ${actor.name}`);
    await deliver({ personId: actor.id, kind: "confirmacao", authorAgent: fu.agentCode, body: "Combinado, deixo como está. Se a situação piorar, volto a avisar.", matterId: fu.matterId, continuation: true });
    return;
  }
  const at = await now();
  let confirm = "Feito. Registrei a sua decisão.";
  const key = fu.key.split(":")[0] as Kind;
  if (key === "prazo") {
    const d = await db.deadline.findUniqueOrThrow({ where: { id: String(p.deadlineId) } });
    const tools = new Toolbelt({ agentCode: "controladoria", matterId: d.matterId, reason: `Cobrança de prazo liberada por ${actor.name}` });
    await tools.call("notify.seat", { seatCode: String(p.seat), kind: "cobranca", body: `Prazo "${d.title}" vence em ${fmtDate(d.dueAt)}.` });
    if (p.personId && p.personId !== actor.id) {
      await deliver({ personId: String(p.personId), kind: "relato", authorAgent: "controladoria", body: `Lembrete da Controladoria: o prazo "${d.title}" vence em ${fmtDate(d.dueAt)}. Se precisar de ajuda para fechar, me diga aqui.`, matterId: d.matterId });
    }
    confirm = `Cobrei. O lembrete saiu às ${fmtTime(at)} e ficou na auditoria.`;
  } else if (key === "sla") {
    const step = await db.stepExecution.findUniqueOrThrow({ where: { id: String(p.stepId) } });
    if (p.toPersonId) {
      const r = await reassignActiveStep(step.matterId, String(p.toPersonId), { type: "humano", id: actor.id, name: actor.name });
      confirm = r ? `Redistribuí a etapa ${r.step.order} para ${r.agent}. Tarefas e auditoria atualizadas.` : "A etapa já não está ativa; nada a redistribuir.";
    } else {
      await new Toolbelt({ agentCode: "coordenacao", matterId: step.matterId, reason: `Destravar etapa, liberado por ${actor.name}` }).call("task.create", { title: `Destravar etapa ${step.order}: ${step.deliverable}`, seatCode: step.approverSeatCode, agentCode: step.agentCode, matterId: step.matterId, dueAt: addHours(at, 4).toISOString(), priority: "alta" });
      confirm = "Abri uma tarefa prioritária para destravar a etapa.";
    }
  } else if (key === "contrato") {
    const ids = (p.contractIds as string[]) ?? [];
    const tools = new Toolbelt({ agentCode: "xerife", reason: `Revisão de contrato aberta por ${actor.name}` });
    for (const id of ids) {
      const c = await db.contract.findUniqueOrThrow({ where: { id } });
      const notice = new Date(c.endAt.getTime() - c.noticeDays * 86_400_000);
      await tools.call("task.create", { title: `Revisar contrato ${c.title} antes do aviso de ${fmtDate(notice)}`, seatCode: "advogado", agentCode: "advogado", dueAt: addHours(notice, -24 * 14).toISOString(), priority: "alta" });
      await tools.call("panel.update", { kind: "contract", contractId: id, nextAction: `Revisão aberta por ${actor.name} em ${fmtDate(at)}; aviso em ${fmtDate(notice)}` });
    }
    confirm = `Abri ${ids.length === 1 ? "a revisão" : `${ids.length} revisões`} com tarefa para o advogado responsável. Os contratos no painel mostram a próxima ação.`;
  } else if (key === "contato") {
    const client = await db.client.findUniqueOrThrow({ where: { id: String(p.clientId) } });
    const when = nextBusinessMorning(at);
    const tools = new Toolbelt({ agentCode: "secretaria", reason: `Check-in liberado por ${actor.name}` });
    await tools.call("calendar.schedule", { title: `Check-in: ${client.name}`, at: when.toISOString(), clientId: client.id, seatCode: "advogado" });
    await tools.call("panel.update", { kind: "activity", type: "agenda", subject: `Check-in agendado com a ${client.name}`, body: `Agendado para ${fmtDate(when)} às ${fmtTime(when)}.`, clientId: client.id });
    confirm = `Agendei o check-in com ${client.name} para ${fmtDate(when)} às ${fmtTime(when)} e registrei no CRM.`;
  } else if (key === "padrao") {
    const k = await db.knowledgeItem.findUniqueOrThrow({ where: { id: String(p.knowledgeId) } });
    await new Toolbelt({ agentCode: "memoria", reason: `Padrão aplicado por decisão de ${actor.name}` }).call("panel.update", { kind: "digest", scope: "memoria", title: "Padrões em uso", body: `${k.title} passa a ser aplicada nas revisões a partir de ${fmtDate(at)}, por decisão de ${actor.name}.` });
    confirm = `Combinado. ${k.title} entra nas próximas revisões e ficou registrada na memória.`;
  }
  await closeFollowUp(fu, "tratado", actor.id, `Tratado por ${actor.name}`);
  await deliver({ personId: actor.id, kind: "confirmacao", authorAgent: fu.agentCode, body: confirm, matterId: fu.matterId, continuation: true });
});

function nextBusinessMorning(at: Date): Date {
  const local = new Date(at.getTime() - 3 * 3_600_000);
  let d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1, 13, 0, 0));
  while ([0, 6].includes(new Date(d.getTime() - 3 * 3_600_000).getUTCDay())) d = new Date(d.getTime() + 86_400_000);
  return d;
}

function first(name: string): string {
  return name.split(" ")[0];
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
