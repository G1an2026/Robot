import type { ConversationMessage, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { audit, agentActor, type Actor } from "@/lib/audit";
import { emit } from "@/lib/events/bus";
import { emitToConversation } from "@/lib/channels/web";
import { assertCan, loadPersonCtx, type PersonCtx } from "@/lib/auth/rbac";
import { decide, DecisionError, handoffApproval, registerContinuation, requestApproval, type Decision } from "@/lib/approvals";
import { Toolbelt } from "@/lib/agents/tools";
import { classifyIntent, llmMode } from "@/lib/agents/llm";
import { cancelActiveStep, explainText, matterStatusText, pauseMatter, reassignActiveStep } from "@/lib/flow/runtime";
import { fmtDate } from "@/lib/format";
import { daysBetween } from "@/lib/clock";
import { deliver, serializeMessage, markRead, type ChatMessage } from "./outbox";
import { extractMatterRef, interpret, normalize, type Intent } from "./intents";
import type { MessageAction, MessageCard } from "@/lib/domain";

// Motor de conversa (seção 4). Botão e texto livre chegam aqui e viram a mesma coisa:
// uma decisão registrada por decide() ou uma ordem tratada por ferramenta auditada.

export interface EngineResult {
  ok: boolean;
  /** Para ações "open": para onde a interface navega. */
  href?: string;
  notice?: string;
  messages?: ChatMessage[];
}

type IntentHandler = (input: { person: PersonCtx; text: string; matterId: string | null }) => Promise<EngineResult>;
const g = globalThis as unknown as { __intentHandlers?: Map<string, IntentHandler> };
const intentHandlers: Map<string, IntentHandler> = g.__intentHandlers ?? new Map();
g.__intentHandlers = intentHandlers;

/** Cenários que nascem do texto (cobranças, por exemplo) registram aqui o seu tratamento. */
export function registerIntentHandler(intent: Intent["type"], handler: IntentHandler): void {
  intentHandlers.set(intent, handler);
}

interface AwaitingInput {
  approvalId: string;
  mode: "adjust" | "instruct";
}

function human(p: PersonCtx): Actor {
  return { type: "humano", id: p.id, name: p.name };
}

async function conversationOf(person: PersonCtx) {
  return db.conversation.findUniqueOrThrow({ where: { personId: person.id } });
}

/** Registra a fala do humano (texto ou toque em botão) na conversa. */
async function recordInbound(person: PersonCtx, body: string, kind: "instrucao" | "decisao", channel: string, meta: Record<string, unknown> = {}, externalId?: string): Promise<ConversationMessage> {
  const conv = await conversationOf(person);
  const at = await now();
  const msg = await db.conversationMessage.create({
    data: {
      conversationId: conv.id,
      direction: "in",
      authorType: "humano",
      authorId: person.id,
      authorName: person.name,
      authorRole: person.seatName,
      kind,
      body: body.slice(0, 900),
      actions: [],
      cards: [],
      status: "lida",
      at,
      externalId: externalId ?? null,
      matterId: (meta.matterId as string) ?? null,
      meta: { channel, ...meta } as Prisma.InputJsonValue,
    },
  });
  await db.conversation.update({ where: { id: conv.id }, data: { lastInboundAt: at, lastMessageAt: at } });
  emitToConversation(conv.id, "message.created", serializeMessage(msg));
  await emit("message.received", { actor: person.id, matterId: msg.matterId, payload: { messageId: msg.id, channel } });
  await markRead(conv.id);
  return msg;
}

async function reply(person: PersonCtx, body: string, opts: { matterId?: string | null; agent?: string; cards?: MessageCard[]; actions?: MessageAction[]; kind?: "relato" | "confirmacao" | "alerta" } = {}) {
  return deliver({ personId: person.id, kind: opts.kind ?? "relato", authorAgent: opts.agent ?? "xerife", body: body.slice(0, 900), matterId: opts.matterId ?? null, cards: opts.cards, actions: opts.actions, continuation: true });
}

async function pendingMessage(conversationId: string): Promise<ConversationMessage | null> {
  return db.conversationMessage.findFirst({ where: { conversationId, state: "pendente" }, orderBy: { at: "desc" } });
}

async function setAwaiting(conversationId: string, value: AwaitingInput | null) {
  await db.conversation.update({ where: { id: conversationId }, data: { awaitingInput: value ? JSON.stringify(value) : null } });
  emitToConversation(conversationId, "composer.mode", value ?? { mode: null });
}

function readAwaiting(raw: string | null): AwaitingInput | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AwaitingInput;
  } catch {
    return null;
  }
}

async function runDecision(person: PersonCtx, approvalId: string, decision: Decision, comment: string | null, channel: string): Promise<EngineResult> {
  try {
    await decide({ approvalId, decision, actor: person, comment, channel });
    return { ok: true };
  } catch (err) {
    if (err instanceof DecisionError) {
      if (err.code === "version_changed") {
        await reply(person, err.message, { kind: "alerta" });
        await reRequestCurrentVersion(person, approvalId);
      } else {
        await reply(person, err.message, { kind: "alerta" });
      }
      return { ok: false, notice: err.message };
    }
    if (err instanceof Error && err.name === "ForbiddenError") {
      await reply(person, `${err.message} Passei o pedido para quem tem a alçada.`, { kind: "alerta" });
      return { ok: false, notice: err.message };
    }
    throw err;
  }
}

/** A versão mudou: o pedido volta a sair, agora apontando a versão atual. */
async function reRequestCurrentVersion(person: PersonCtx, approvalId: string) {
  const old = await db.approval.findUniqueOrThrow({ where: { id: approvalId } });
  if (!old.artifactId) return;
  const art = await db.artifact.findUniqueOrThrow({ where: { id: old.artifactId } });
  const latest = await db.artifact.findFirstOrThrow({ where: { lineage: art.lineage }, orderBy: { version: "desc" } });
  const original = await db.conversationMessage.findFirst({ where: { approvalId }, orderBy: { at: "desc" } });
  const { approval } = await requestApproval({
    kind: old.kind as "approve",
    title: old.title,
    effect: old.effect,
    risk: old.riskLevel as "medio",
    requiredSeatCode: old.requiredSeatCode,
    requestedByAgent: old.requestedByAgent,
    matterId: old.matterId,
    stepExecutionId: old.stepExecutionId,
    artifactId: latest.id,
    artifactVersion: latest.version,
    continuation: old.continuation,
    payload: old.payload as Record<string, unknown>,
    toPersonId: person.id,
    continuation_for: person.id,
    message: {
      body: `Nova validação, versão ${latest.version}: ${latest.summary}`.slice(0, 900),
      actions: ((original?.actions ?? []) as unknown as MessageAction[]).map((a) => ({ label: a.label, intent: a.intent, instruction: a.instruction, href: a.href?.replace(art.id, latest.id), primary: a.primary })),
      cards: ((original?.cards ?? []) as unknown as MessageCard[]).map((c) => ({ ...c, version: latest.version, artifactId: latest.id, href: c.href?.replace(art.id, latest.id) })),
    },
  });
  if (old.stepExecutionId) await db.stepExecution.update({ where: { id: old.stepExecutionId }, data: { approvalId: approval.id } });
}

// ───────── Botões ─────────

export async function handleAction(person: PersonCtx, input: { messageId: string; actionId: string; comment?: string | null; channel?: string; externalId?: string }): Promise<EngineResult> {
  const channel = input.channel ?? "web";
  const msg = await db.conversationMessage.findUnique({ where: { id: input.messageId } });
  if (!msg) return { ok: false, notice: "Mensagem não encontrada." };
  const conv = await db.conversation.findUniqueOrThrow({ where: { id: msg.conversationId } });
  assertCan(person, "conversation.write", { conversationPersonId: conv.personId });
  const action = ((msg.actions ?? []) as unknown as MessageAction[]).find((a) => a.id === input.actionId);
  if (!action) return { ok: false, notice: "Botão não encontrado." };

  if (action.intent === "open") return { ok: true, href: action.href };

  if (msg.state !== "pendente" && msg.state !== null) {
    const notice = msg.state === "respondida" ? "Este pedido já foi decidido. A decisão está na auditoria." : "Este pedido não está mais aberto.";
    return { ok: false, notice };
  }

  await recordInbound(person, action.label, "decisao", channel, { matterId: msg.matterId, replyTo: msg.id, actionId: action.id }, input.externalId);
  if (!action.approvalId) return { ok: true };

  if (action.intent === "approve") return runDecision(person, action.approvalId, "approve", input.comment ?? null, channel);
  if (action.intent === "reject") return runDecision(person, action.approvalId, "reject", input.comment ?? "Recusado pela pessoa responsável", channel);
  if (action.intent === "instruct") return runDecision(person, action.approvalId, "instruct", action.instruction ?? action.label, channel);
  if (action.intent === "adjust") {
    if (input.comment) return runDecision(person, action.approvalId, "adjust", input.comment, channel);
    await setAwaiting(conv.id, { approvalId: action.approvalId, mode: "adjust" });
    await reply(person, "O que ajusto? Escreva em uma frase, por exemplo \"mais formal\" ou \"corrige a data para 15/03\".", { matterId: msg.matterId, agent: msg.authorId });
    return { ok: true };
  }
  return { ok: true };
}

// ───────── Texto livre ─────────

async function matterFor(text: string, conversationId: string, pending: ConversationMessage | null): Promise<string | null> {
  const ref = extractMatterRef(text);
  if (ref.code) {
    const m = await db.matter.findUnique({ where: { code: ref.code } });
    if (m) return m.id;
  }
  if (ref.clientHint) {
    const clients = await db.client.findMany();
    const c = clients.find((x) => normalize(x.name).includes(ref.clientHint!));
    if (c) {
      const m = await db.matter.findFirst({ where: { clientId: c.id }, orderBy: { updatedAt: "desc" } });
      if (m) return m.id;
    }
  }
  if (pending?.matterId) return pending.matterId;
  const last = await db.conversationMessage.findFirst({ where: { conversationId, matterId: { not: null } }, orderBy: { at: "desc" } });
  return last?.matterId ?? null;
}

async function findPersonByName(name: string) {
  const people = await db.person.findMany({ include: { seat: true } });
  const n = normalize(name);
  return people.find((p) => normalize(p.name).split(" ")[0] === n) ?? people.find((p) => normalize(p.name).includes(n)) ?? null;
}

export async function handleText(person: PersonCtx, input: { text: string; channel?: string; externalId?: string; conversationId?: string }): Promise<EngineResult> {
  const channel = input.channel ?? "web";
  const text = input.text.trim();
  if (!text) return { ok: false, notice: "Mensagem vazia." };
  const conv = await conversationOf(person);
  if (input.conversationId && input.conversationId !== conv.id) {
    assertCan(person, "conversation.write", { conversationPersonId: (await db.conversation.findUniqueOrThrow({ where: { id: input.conversationId } })).personId });
  }
  const pending = await pendingMessage(conv.id);
  const awaiting = readAwaiting(conv.awaitingInput);
  const matterId = await matterFor(text, conv.id, pending);
  await recordInbound(person, text, "instrucao", channel, { matterId }, input.externalId);

  // Modo de ajuste: a próxima frase é a instrução do ajuste pedido pelo botão.
  if (awaiting) {
    await setAwaiting(conv.id, null);
    const approval = await db.approval.findUnique({ where: { id: awaiting.approvalId } });
    if (approval?.status === "pendente") {
      return runDecision(person, awaiting.approvalId, approval.kind === "instruction" ? "instruct" : "adjust", text, channel);
    }
  }

  const pendingActions = ((pending?.actions ?? []) as unknown as MessageAction[]).filter((a) => a.intent !== "open");
  let intent = interpret(text, { pendingActions, now: await now() });

  if (intent.type === "note" && llmMode() === "anthropic") {
    const c = await classifyIntent(text);
    if (!c.fallback && c.data.intent !== "note") {
      const i = c.data.intent;
      if (i === "release" || i === "approve" || i === "why" || i === "cancel") intent = { type: i };
      else if (i === "adjust" || i === "instruct") intent = { type: i, instruction: c.data.instruction || text };
      else if (i === "status") intent = { type: "status", query: text };
    }
  }

  return dispatch(person, intent, { text, channel, pending, matterId, conversationId: conv.id });
}

async function dispatch(
  person: PersonCtx,
  intent: Intent,
  c: { text: string; channel: string; pending: ConversationMessage | null; matterId: string | null; conversationId: string },
): Promise<EngineResult> {
  const pendingApproval = c.pending?.approvalId ? await db.approval.findUnique({ where: { id: c.pending.approvalId } }) : null;
  const custom = intentHandlers.get(intent.type);
  if (custom && intent.type !== "release" && intent.type !== "approve") return custom({ person, text: c.text, matterId: c.matterId });

  switch (intent.type) {
    case "action":
      return handleAction(person, { messageId: c.pending!.id, actionId: intent.actionId, channel: c.channel, externalId: undefined }).then((r) => r);
    case "release":
    case "approve": {
      if (!pendingApproval || pendingApproval.status !== "pendente") {
        await reply(person, "Não há pedido aberto para liberar agora. Quando um agente pedir, a liberação aparece aqui.");
        return { ok: true };
      }
      if (pendingApproval.kind === "instruction") return runDecision(person, pendingApproval.id, "instruct", c.text, c.channel);
      return runDecision(person, pendingApproval.id, "approve", null, c.channel);
    }
    case "adjust":
    case "instruct": {
      if (pendingApproval?.status === "pendente") {
        return runDecision(person, pendingApproval.id, pendingApproval.kind === "instruction" ? "instruct" : "adjust", intent.instruction, c.channel);
      }
      return note(person, c.text, c.matterId);
    }
    case "status": {
      if (!c.matterId) {
        const open = await db.approval.count({ where: { status: "pendente", requiredSeatCode: person.seatCode } });
        await reply(person, `Você tem ${open} ${open === 1 ? "pedido aberto" : "pedidos abertos"}. Para o andamento de uma demanda, cite o código (EI-2026-0142) ou o cliente.`);
        return { ok: true };
      }
      await reply(person, await matterStatusText(c.matterId), { matterId: c.matterId, cards: [{ type: "contexto", title: "Ver a demanda no painel", lines: [], href: `/demandas/${c.matterId}` }] });
      return { ok: true };
    }
    case "why": {
      if (!c.matterId) {
        await reply(person, "Sobre qual demanda? Cite o código ou o cliente e eu mostro os passos e as fontes.");
        return { ok: true };
      }
      const e = await explainText(c.matterId);
      await reply(person, e.body, { matterId: c.matterId, cards: e.cards });
      return { ok: true };
    }
    case "handoff": {
      const target = await findPersonByName(intent.personName);
      if (!target) {
        await reply(person, `Não encontrei "${intent.personName}" na equipe. Diga o primeiro nome de quem deve receber.`);
        return { ok: true };
      }
      if (pendingApproval?.status === "pendente") {
        await handoffApproval(pendingApproval.id, target.id, person);
        await reply(person, `Passei para ${target.name.split(" ")[0]}. O pedido saiu da sua fila e a troca ficou registrada.`, { kind: "confirmacao", matterId: c.matterId });
        return { ok: true };
      }
      return reassign(person, target.id, target.name, c.matterId);
    }
    case "reassign": {
      const target = await findPersonByName(intent.personName);
      if (!target) {
        await reply(person, `Não encontrei "${intent.personName}" na equipe.`);
        return { ok: true };
      }
      return reassign(person, target.id, target.name, c.matterId);
    }
    case "pause": {
      if (!c.matterId) {
        await reply(person, "Qual demanda pauso? Cite o código ou o cliente.");
        return { ok: true };
      }
      await pauseMatter(c.matterId, intent.until, human(person));
      await reply(person, `Pausei até ${fmtDate(intent.until)}. Nada sai sobre esta demanda até lá, exceto alerta de prazo crítico.`, { kind: "confirmacao", matterId: c.matterId });
      return { ok: true };
    }
    case "cancel": {
      if (!c.matterId) {
        await reply(person, "Qual etapa cancelo? Cite o código da demanda.");
        return { ok: true };
      }
      const step = await cancelActiveStep(c.matterId, human(person), c.text);
      await reply(person, step ? `Cancelei a etapa ${step.order} e parei o agente. O motivo ficou registrado.` : "Não há etapa ativa nessa demanda.", { kind: "confirmacao", matterId: c.matterId });
      return { ok: true };
    }
    case "deadline_change":
      return proposeDeadlineChange(person, intent.date, c.text, c.matterId);
    case "invoices":
      await reply(person, "Quem cuida das cobranças é o agente Financeiro, com o Paulo. Abra o painel financeiro ou peça a ele.", { cards: [{ type: "contexto", title: "Financeiro", lines: [], href: "/financeiro" }] });
      return { ok: true };
    case "note":
      return note(person, c.text, c.matterId);
  }
}

async function reassign(person: PersonCtx, targetId: string, targetName: string, matterId: string | null): Promise<EngineResult> {
  if (!matterId) {
    await reply(person, "Qual demanda redistribuo? Cite o código ou o cliente.");
    return { ok: true };
  }
  const r = await reassignActiveStep(matterId, targetId, human(person));
  await reply(person, r ? `Feito. A etapa ${r.step.order} passou para ${targetName.split(" ")[0]}, com ${r.agent}. Tarefas e auditoria atualizadas.` : "Não há etapa ativa nessa demanda.", { kind: "confirmacao", matterId });
  return { ok: true };
}

async function note(person: PersonCtx, text: string, matterId: string | null): Promise<EngineResult> {
  const matter = matterId ? await db.matter.findUnique({ where: { id: matterId } }) : null;
  const file = text.match(/^Arquivo recebido: ([^\s(]+)/)?.[1];
  if (file) return receiveFile(person, file, matter);
  await audit({ actor: human(person), action: "conversation.note", entity: matter ? "Matter" : "Conversation", entityId: matter?.id ?? person.id, matterId: matter?.id ?? null, after: { text }, reason: "Anotação feita na conversa", channel: "whatsapp" });
  if (matter) {
    await new Toolbelt({ agentCode: "xerife", matterId: matter.id, reason: `Anotação de ${person.name} na conversa` }).call("panel.update", { kind: "activity", type: "nota", subject: `Nota de ${person.name.split(" ")[0]}`, body: text, clientId: matter.clientId });
  }
  await reply(
    person,
    matter
      ? `Anotei na ${matter.code}. Se for uma ordem, use uma frase direta: "pode seguir", "ajusta o tom", "passa para a Camila", "pausa até segunda" ou "como está".`
      : `Anotei. Para dar uma ordem, use uma frase direta: "pode seguir", "como está a Nordeste", "passa para a Camila" ou "pausa até segunda".`,
    { matterId },
  );
  return { ok: true };
}

/** Mídia recebida pela conversa (simulada): o Intake registra o arquivo e vincula à demanda em foco. */
async function receiveFile(person: PersonCtx, file: string, matter: { id: string; code: string; clientId: string } | null): Promise<EngineResult> {
  const kind = file.endsWith(".pdf") ? "contrato" : file.endsWith(".xlsx") ? "planilha" : "imagem";
  const doc = await db.document.create({
    data: { name: file, kind, status: "recebido", source: `Enviado por ${person.name} na conversa`, contentText: "Arquivo simulado de demonstração.", matterId: matter?.id ?? null, clientId: matter?.clientId ?? null, createdByAgent: "intake" },
  });
  await audit({ actor: agentActor("intake", "Intake"), action: "document.received", entity: "Document", entityId: doc.id, matterId: matter?.id ?? null, after: { name: file, kind }, reason: `Arquivo recebido de ${person.name} pela conversa`, channel: "whatsapp" });
  await reply(person, matter ? `Recebi ${file}. Classifiquei como ${kind} e vinculei à ${matter.code}. Fica disponível para a equipe da demanda.` : `Recebi ${file}. Diga a qual demanda ele pertence e eu vinculo.`, { agent: "intake", matterId: matter?.id ?? null, kind: "confirmacao" });
  return { ok: true };
}

// ───────── Cenário F: mudança de prazo pela conversa ─────────

async function proposeDeadlineChange(person: PersonCtx, date: Date, text: string, matterId: string | null): Promise<EngineResult> {
  const wantsAviso = /aviso/i.test(text);
  const named = matterId && wantsAviso ? await db.deadline.findFirst({ where: { matterId, status: { not: "cumprido" }, title: { contains: "viso" } }, orderBy: { dueAt: "asc" } }) : null;
  const deadline =
    named ??
    (matterId ? await db.deadline.findFirst({ where: { matterId, status: { not: "cumprido" } }, orderBy: [{ criticality: "asc" }, { dueAt: "asc" }] }) : null);
  if (!deadline) {
    await reply(person, "Não encontrei o prazo. Cite a demanda ou o cliente, por exemplo: \"antecipar o aviso da Nordeste para 15/03\".");
    return { ok: true };
  }
  const at = await now();
  await requestApproval({
    kind: "deadline",
    title: `Alterar prazo: ${deadline.title}`,
    effect: `Prazo de ${fmtDate(deadline.dueAt)} para ${fmtDate(date)}`,
    risk: deadline.criticality === "alta" ? "alto" : "medio",
    requiredSeatCode: person.seatCode,
    requestedByAgent: "controladoria",
    matterId: deadline.matterId,
    continuation: "deadline.change",
    payload: { deadlineId: deadline.id, dueAt: date.toISOString(), oldDueAt: deadline.dueAt.toISOString(), requestText: text },
    toPersonId: person.id,
    continuation_for: person.id,
    message: {
      body: `Vou mudar o prazo "${deadline.title}" de ${fmtDate(deadline.dueAt)} para ${fmtDate(date)}, daqui a ${daysBetween(at, date)} dias. Os lembretes e o painel acompanham a nova data. Confirma?`,
      actions: [
        { label: "Confirmar", intent: "approve", primary: true },
        { label: "Cancelar", intent: "reject" },
      ],
      cards: [{ type: "prazo", title: deadline.title, lines: [`De ${fmtDate(deadline.dueAt)} para ${fmtDate(date)}`, `Criticidade ${deadline.criticality}`, `Fonte atual: ${deadline.source}`] }],
    },
  });
  return { ok: true };
}

registerContinuation("deadline.change", async ({ approval, decision, actor }) => {
  const p = approval.payload as { deadlineId: string; dueAt: string; oldDueAt: string; requestText: string };
  if (decision !== "approve") {
    await deliver({ personId: actor.id, kind: "confirmacao", authorAgent: "controladoria", body: "Mantive o prazo como estava. Nada mudou.", matterId: approval.matterId, continuation: true });
    return;
  }
  const at = await now();
  const tools = new Toolbelt({ agentCode: "controladoria", matterId: approval.matterId, approvalId: approval.id, reason: `Alteração de prazo confirmada por ${actor.name}`, channel: "whatsapp" });
  await tools.call("deadline.update", { deadlineId: p.deadlineId, dueAt: p.dueAt, source: `Alterado por ${actor.name} na conversa em ${fmtDate(at)}: "${p.requestText.slice(0, 80)}"` });
  // Tarefa de preparo e lembrete na agenda acompanham a nova data.
  const deadline = await db.deadline.findUniqueOrThrow({ where: { id: p.deadlineId } });
  const due = new Date(p.dueAt);
  await tools.call("task.create", { title: `Preparar: ${deadline.title}`, seatCode: deadline.responsibleSeatId ?? "advogado", agentCode: "controladoria", matterId: approval.matterId, dueAt: new Date(due.getTime() - 7 * 86_400_000).toISOString(), priority: "alta" });
  await new Toolbelt({ agentCode: "secretaria", matterId: approval.matterId, reason: `Agenda acompanha o prazo alterado por ${actor.name}` }).call("calendar.schedule", { title: `Prazo: ${deadline.title}`, at: due.toISOString(), matterId: approval.matterId, seatCode: deadline.responsibleSeatId ?? "advogado" });
  await deliver({
    personId: actor.id,
    kind: "confirmacao",
    authorAgent: "controladoria",
    body: `Prazo alterado para ${fmtDate(new Date(p.dueAt))}. Atualizei a tarefa de preparo e a agenda. A data anterior, ${fmtDate(new Date(p.oldDueAt))}, ficou na auditoria com a sua confirmação.`,
    matterId: approval.matterId,
    cards: [{ type: "contexto", title: "Ver prazos da demanda", lines: [], href: approval.matterId ? `/demandas/${approval.matterId}?aba=prazos` : undefined }],
    continuation: true,
  });
});

// ───────── Pedidos assistidos do seed (assentos vagos) ─────────

registerContinuation("generic", async ({ approval, decision, actor, comment }) => {
  const p = approval.payload as { confirm?: string; task?: { title: string; seat: string; agent: string } | null; deadline?: { title: string; dueAt: string; source: string } | null };
  if (decision === "reject") {
    await deliver({ personId: actor.id, kind: "confirmacao", authorAgent: approval.requestedByAgent, body: "Registrei a recusa. Nada foi feito e a Coordenação foi avisada.", matterId: approval.matterId, continuation: true });
    return;
  }
  if (decision === "adjust" || decision === "instruct") {
    await requestApproval({
      kind: "release",
      title: approval.title,
      effect: approval.effect,
      risk: approval.riskLevel as "medio",
      requiredSeatCode: approval.requiredSeatCode,
      requestedByAgent: approval.requestedByAgent,
      matterId: approval.matterId,
      continuation: "generic",
      payload: { ...p, adjusted: comment },
      toPersonId: actor.id,
      continuation_for: actor.id,
      message: {
        body: `Ajustei conforme pediu ("${(comment ?? "").slice(0, 80)}"). ${approval.effect}. Posso seguir?`.slice(0, 900),
        actions: [
          { label: "Liberar", intent: "approve", primary: true },
          { label: "Ajustar", intent: "adjust" },
        ],
      },
    });
    return;
  }
  const tools = new Toolbelt({ agentCode: "xerife", matterId: approval.matterId, approvalId: approval.id, reason: `Liberado por ${actor.name}: ${approval.title}`, channel: "whatsapp" });
  if (p.task) {
    await tools.call("task.create", { title: p.task.title, seatCode: p.task.seat, agentCode: p.task.agent, matterId: approval.matterId, dueAt: new Date((await now()).getTime() + 2 * 86_400_000).toISOString() });
  }
  if (p.deadline && approval.matterId) {
    await new Toolbelt({ agentCode: "controladoria", matterId: approval.matterId, reason: `Prazo confirmado por ${actor.name}` }).call("deadline.create", {
      matterId: approval.matterId,
      title: p.deadline.title,
      type: "regulatorio",
      dueAt: new Date(`${p.deadline.dueAt}T18:00:00-03:00`).toISOString(),
      status: "confirmado",
      source: p.deadline.source,
      criticality: "alta",
      seatCode: "controladoria",
    });
  }
  await deliver({ personId: actor.id, kind: "confirmacao", authorAgent: approval.requestedByAgent, body: p.confirm ?? "Feito. Registrei a sua liberação.", matterId: approval.matterId, continuation: true });
});

/** Uso pelo webhook: a pessoa dona do telefone. */
export async function personByPhone(phone: string): Promise<PersonCtx | null> {
  const digits = phone.replace(/\D/g, "");
  const people = await db.person.findMany();
  const p = people.find((x) => x.phone.replace(/\D/g, "").endsWith(digits.slice(-9)));
  return p ? loadPersonCtx(p.id) : null;
}

export { agentActor };
