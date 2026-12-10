import type { ConversationMessage, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { localHour } from "@/lib/format";
import { emit } from "@/lib/events/bus";
import { emitToConversation } from "@/lib/channels/web";
import { sendWhatsApp } from "@/lib/channels/whatsapp";
import { AGENT_BY_CODE } from "@/lib/agents/definitions";
import {
  MAX_ACTION_LABEL,
  MAX_ACTIONS,
  MAX_MESSAGE_CHARS,
  type MessageAction,
  type MessageCard,
  type MessageKind,
} from "@/lib/domain";

// Saída de mensagens com as regras de silêncio (seção 5.7):
// um pedido pendente por pessoa (os demais esperam na fila, por prioridade e prazo),
// horário do escritório (8h às 19h) exceto prioridade alta, e pausa por demanda.

export interface OutboundDraft {
  personId: string;
  kind: MessageKind;
  body: string;
  authorAgent: string;
  actions?: MessageAction[];
  cards?: MessageCard[];
  matterId?: string | null;
  stepId?: string | null;
  approvalId?: string | null;
  priority?: "normal" | "alta";
  /** Pedido que nasce como consequência direta de um ato desta pessoa: não entra na fila. */
  continuation?: boolean;
  fallback?: boolean;
  meta?: Record<string, unknown>;
}

export class MessageRuleError extends Error {}

/** Regras da forma da mensagem: até 900 caracteres, até três botões de até 20 caracteres, um pedido por vez. */
export function validateDraft(d: Pick<OutboundDraft, "body" | "actions">): void {
  if (d.body.length > MAX_MESSAGE_CHARS) throw new MessageRuleError(`Mensagem com ${d.body.length} caracteres; o limite é ${MAX_MESSAGE_CHARS}.`);
  const actions = d.actions ?? [];
  if (actions.length > MAX_ACTIONS) throw new MessageRuleError(`Mensagem com ${actions.length} botões; o limite é ${MAX_ACTIONS}.`);
  for (const a of actions) {
    if (a.label.length > MAX_ACTION_LABEL) throw new MessageRuleError(`Botão "${a.label}" passa de ${MAX_ACTION_LABEL} caracteres.`);
  }
}

const OFFICE_OPEN = 8;
const OFFICE_CLOSE = 19;

function nextOpening(at: Date): Date {
  // Próximas 8h em São Paulo (UTC-3, sem horário de verão desde 2019).
  const local = new Date(at.getTime() - 3 * 3_600_000);
  const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), OFFICE_OPEN + 3, 0, 0));
  return localHour(at) >= OFFICE_CLOSE ? new Date(day.getTime() + 86_400_000) : day;
}

function needsDecision(kind: MessageKind, actions: MessageAction[]): boolean {
  return (kind === "pedido" || kind === "entrega" || kind === "alerta") && actions.some((a) => a.intent !== "open");
}

async function hasPending(conversationId: string): Promise<boolean> {
  const n = await db.conversationMessage.count({ where: { conversationId, state: "pendente" } });
  return n > 0;
}

export async function deliver(draft: OutboundDraft): Promise<ConversationMessage> {
  validateDraft(draft);
  const conv = await db.conversation.findUnique({ where: { personId: draft.personId } });
  if (!conv) throw new Error(`Conversa não encontrada para ${draft.personId}`);
  const at = await now();
  const actions = draft.actions ?? [];
  const decision = needsDecision(draft.kind, actions);
  const priority = draft.priority ?? "normal";

  let status = "enviada";
  let deliverAt: Date | null = null;
  let holdReason: string | null = null;

  if (!draft.continuation) {
    const matter = draft.matterId ? await db.matter.findUnique({ where: { id: draft.matterId } }) : null;
    const hour = localHour(at);
    if (matter?.pausedUntil && matter.pausedUntil > at && priority !== "alta") {
      status = "retida";
      deliverAt = matter.pausedUntil;
      holdReason = "pausa";
    } else if ((hour < OFFICE_OPEN || hour >= OFFICE_CLOSE) && priority !== "alta") {
      status = "retida";
      deliverAt = nextOpening(at);
      holdReason = "fora do horário";
    } else if (decision && (await hasPending(conv.id))) {
      status = "fila";
      holdReason = "um pedido por vez";
    }
  }

  const agent = AGENT_BY_CODE[draft.authorAgent];
  const msg = await db.conversationMessage.create({
    data: {
      conversationId: conv.id,
      direction: "out",
      authorType: draft.authorAgent === "sistema" ? "sistema" : "agente",
      authorId: draft.authorAgent,
      authorName: agent?.name ?? "Sistema",
      authorRole: agent?.seatCode ?? "",
      kind: draft.kind,
      body: draft.body,
      actions: actions as unknown as Prisma.InputJsonValue,
      cards: (draft.cards ?? []) as unknown as Prisma.InputJsonValue,
      status,
      state: decision ? (status === "enviada" ? "pendente" : "aguardando_vez") : null,
      priority,
      matterId: draft.matterId ?? null,
      stepId: draft.stepId ?? null,
      approvalId: draft.approvalId ?? null,
      at,
      deliverAt,
      fallback: draft.fallback ?? false,
      meta: { ...(draft.meta ?? {}), holdReason } as Prisma.InputJsonValue,
    },
  });

  if (status === "enviada") return transmit(msg.id);
  emitToConversation(conv.id, "queue.updated", { queued: await queuedCount(conv.id) });
  return msg;
}

export async function queuedCount(conversationId: string): Promise<number> {
  return db.conversationMessage.count({ where: { conversationId, status: { in: ["fila", "retida"] } } });
}

/** Entrega pelo canal: o web emite SSE; o WhatsApp envia (ou registra no modo simulado). */
async function transmit(messageId: string): Promise<ConversationMessage> {
  const msg = await db.conversationMessage.findUniqueOrThrow({ where: { id: messageId } });
  const conv = await db.conversation.findUniqueOrThrow({ where: { id: msg.conversationId } });
  const person = await db.person.findUniqueOrThrow({ where: { id: conv.personId } });
  const at = await now();
  const result = await sendWhatsApp({
    conversationMessageId: msg.id,
    to: person.phone,
    body: msg.body,
    actions: msg.actions as unknown as MessageAction[],
    lastInboundAt: conv.lastInboundAt,
    now: at,
  });
  const updated = await db.conversationMessage.update({
    where: { id: msg.id },
    data: {
      status: result.status === "entregue" ? "entregue" : "falhou",
      externalId: result.externalId,
      at,
      meta: { ...((msg.meta as object) ?? {}), template: result.template ?? null, windowClosed: result.windowClosed } as Prisma.InputJsonValue,
    },
  });
  await db.conversation.update({
    where: { id: conv.id },
    data: { lastMessageAt: at, unreadCount: { increment: 1 } },
  });
  emitToConversation(conv.id, "typing.stopped", {});
  emitToConversation(conv.id, "message.created", serializeMessage(updated));
  await emit(result.status === "entregue" ? "message.delivered" : "message.failed", {
    actor: msg.authorId,
    matterId: msg.matterId,
    stepId: msg.stepId,
    payload: { messageId: msg.id, kind: msg.kind },
  });
  return updated;
}

/** Depois que um pedido é tratado, o próximo da fila entra, por prioridade e ordem de chegada. */
export async function drainQueue(conversationId: string): Promise<void> {
  if (await hasPending(conversationId)) return;
  const next = await db.conversationMessage.findFirst({
    where: { conversationId, status: "fila" },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
  });
  // "alta" vem antes de "normal" na ordem alfabética; a ordenação acima já prioriza.
  if (!next) return;
  await db.conversationMessage.update({ where: { id: next.id }, data: { status: "enviada", state: next.state === "aguardando_vez" ? "pendente" : next.state } });
  await transmit(next.id);
  emitToConversation(conversationId, "queue.updated", { queued: await queuedCount(conversationId) });
}

/** Libera mensagens retidas por horário ou pausa quando chega a hora. Chamado pelo monitor. */
export async function releaseHeld(): Promise<number> {
  const at = await now();
  const held = await db.conversationMessage.findMany({ where: { status: "retida", deliverAt: { lte: at } }, orderBy: { createdAt: "asc" } });
  for (const m of held) {
    const pending = m.state === "aguardando_vez" && (await hasPending(m.conversationId));
    await db.conversationMessage.update({ where: { id: m.id }, data: { status: pending ? "fila" : "enviada", state: pending ? m.state : m.state === "aguardando_vez" ? "pendente" : m.state } });
    if (!pending) await transmit(m.id);
  }
  return held.length;
}

export async function resolveMessage(messageId: string, state: "respondida" | "expirada" | "cancelada"): Promise<void> {
  const at = await now();
  const msg = await db.conversationMessage.update({ where: { id: messageId }, data: { state, respondedAt: at } });
  await db.conversation.update({ where: { id: msg.conversationId }, data: { unreadCount: 0 } });
  emitToConversation(msg.conversationId, "message.updated", serializeMessage(msg));
}

/** Resolve todo pedido pendente ligado a uma aprovação (por botão, texto ou leitura de documento). */
export async function resolveByApproval(approvalId: string): Promise<void> {
  const msgs = await db.conversationMessage.findMany({ where: { approvalId, state: { in: ["pendente", "aguardando_vez"] } } });
  for (const m of msgs) {
    if (m.state === "aguardando_vez") {
      await db.conversationMessage.update({ where: { id: m.id }, data: { state: "cancelada", status: "descartada" } });
    } else {
      await resolveMessage(m.id, "respondida");
    }
  }
}

export interface ChatMessage {
  id: string;
  direction: string;
  authorType: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  kind: string;
  body: string;
  actions: MessageAction[];
  cards: MessageCard[];
  status: string;
  state: string | null;
  at: string;
  matterId: string | null;
  approvalId: string | null;
  fallback: boolean;
  template: string | null;
}

export function serializeMessage(m: ConversationMessage): ChatMessage {
  const meta = (m.meta ?? {}) as { template?: string | null };
  return {
    id: m.id,
    direction: m.direction,
    authorType: m.authorType,
    authorId: m.authorId,
    authorName: m.authorName,
    authorRole: m.authorRole,
    kind: m.kind,
    body: m.body,
    actions: (m.actions ?? []) as unknown as MessageAction[],
    cards: (m.cards ?? []) as unknown as MessageCard[],
    status: m.status,
    state: m.state,
    at: m.at.toISOString(),
    matterId: m.matterId,
    approvalId: m.approvalId,
    fallback: m.fallback,
    template: meta.template ?? null,
  };
}

export async function markRead(conversationId: string): Promise<void> {
  const at = await now();
  const unread = await db.conversationMessage.findMany({ where: { conversationId, direction: "out", status: "entregue" } });
  if (unread.length === 0) return;
  await db.conversationMessage.updateMany({ where: { id: { in: unread.map((m) => m.id) } }, data: { status: "lida", readAt: at } });
  await db.conversation.update({ where: { id: conversationId }, data: { unreadCount: 0 } });
  for (const m of unread) emitToConversation(conversationId, "message.updated", { ...serializeMessage(m), status: "lida" });
}

