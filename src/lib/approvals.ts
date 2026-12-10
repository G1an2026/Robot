import type { Approval, Prisma } from "@prisma/client";
import { db } from "./db";
import { now } from "./clock";
import { audit, agentActor } from "./audit";
import { emit } from "./events/bus";
import { assertCan, type PersonCtx } from "./auth/rbac";
import { deliver, resolveByApproval, drainQueue } from "./conversation/outbox";
import { AGENT_BY_CODE } from "./agents/definitions";
import type { ActionIntent, MessageAction, MessageCard, MessageKind, RiskLevel } from "./domain";

// A liberação é o ato central (seção 3.5). Toda decisão humana passa por decide():
// confere alçada, confere a versão do artefato, registra autor, hora e canal, e só então retoma o trabalho.

export type Decision = "approve" | "reject" | "adjust" | "instruct";

export interface ContinuationArgs {
  approval: Approval;
  decision: Decision;
  actor: PersonCtx;
  comment: string | null;
  channel: string;
}

type ContinuationHandler = (args: ContinuationArgs) => Promise<void>;

const g = globalThis as unknown as { __continuations?: Map<string, ContinuationHandler> };
const continuations: Map<string, ContinuationHandler> = g.__continuations ?? new Map();
g.__continuations = continuations;

export function registerContinuation(name: string, handler: ContinuationHandler): void {
  continuations.set(name, handler);
}

export class DecisionError extends Error {
  constructor(
    message: string,
    readonly code: "already_decided" | "version_changed" | "not_found" | "forbidden",
  ) {
    super(message);
  }
}

export interface ApprovalRequest {
  kind: "release" | "approve" | "instruction" | "deadline" | "invoice" | "publish" | "knowledge" | "generic";
  title: string;
  effect: string;
  risk: RiskLevel;
  requiredSeatCode: string;
  requestedByAgent: string;
  matterId?: string | null;
  stepExecutionId?: string | null;
  artifactId?: string | null;
  artifactVersion?: number | null;
  continuation: string;
  payload?: Record<string, unknown>;
  message: {
    body: string;
    kind?: MessageKind;
    actions: Array<{ label: string; intent: ActionIntent; instruction?: string; href?: string; primary?: boolean }>;
    cards?: MessageCard[];
    priority?: "normal" | "alta";
  };
  /** Pessoa que recebe; por padrão, o titular do assento (ou o substituto, se vago ou ausente). */
  toPersonId?: string;
  continuation_for?: string | null;
  authorAgent?: string;
}

/** Titular presente do assento; se vago ou ausente, o substituto (modo assistido ou cobertura). */
export async function resolveSeatPerson(seatCode: string, depth = 0): Promise<{ personId: string; covering: boolean } | null> {
  const seat = await db.seat.findUnique({ where: { code: seatCode } });
  if (!seat || depth > 4) return null;
  const holder = await db.person.findFirst({ where: { seatId: seat.id } });
  if (holder && holder.status !== "ausente") return { personId: holder.id, covering: false };
  if (!seat.substituteSeatId) return holder ? { personId: holder.id, covering: false } : null;
  const sub = await db.seat.findUnique({ where: { id: seat.substituteSeatId } });
  if (!sub) return null;
  const r = await resolveSeatPerson(sub.code, depth + 1);
  return r ? { personId: r.personId, covering: true } : null;
}

export async function requestApproval(req: ApprovalRequest): Promise<{ approval: Approval; messageId: string; personId: string }> {
  const target = req.toPersonId ? { personId: req.toPersonId, covering: false } : await resolveSeatPerson(req.requiredSeatCode);
  if (!target) throw new Error(`Nenhuma pessoa para o assento ${req.requiredSeatCode}`);
  const delegation = await db.delegationSetting.findFirst({ where: { agentCode: req.requestedByAgent } });
  const approval = await db.approval.create({
    data: {
      kind: req.kind,
      title: req.title,
      effect: req.effect,
      riskLevel: req.risk,
      requiredSeatCode: req.requiredSeatCode,
      requestedByAgent: req.requestedByAgent,
      status: "pendente",
      matterId: req.matterId ?? null,
      stepExecutionId: req.stepExecutionId ?? null,
      artifactId: req.artifactId ?? null,
      artifactVersion: req.artifactVersion ?? null,
      continuation: req.continuation,
      payload: (req.payload ?? {}) as Prisma.InputJsonValue,
      delegationLevel: delegation?.level ?? 2,
      createdAt: await now(),
    },
  });
  const actions: MessageAction[] = req.message.actions.map((a, i) => ({
    id: `a${i + 1}`,
    label: a.label,
    intent: a.intent,
    instruction: a.instruction,
    href: a.href,
    primary: a.primary ?? i === 0,
    approvalId: a.intent === "open" ? undefined : approval.id,
  }));
  const agentCode = req.authorAgent ?? req.requestedByAgent;
  const msg = await deliver({
    personId: target.personId,
    kind: req.message.kind ?? "pedido",
    body: req.message.body,
    authorAgent: agentCode,
    actions,
    cards: req.message.cards,
    matterId: req.matterId,
    stepId: req.stepExecutionId,
    approvalId: approval.id,
    priority: req.message.priority ?? (req.risk === "alto" ? "alta" : "normal"),
    continuation: req.continuation_for === target.personId,
  });
  await audit({
    actor: agentActor(agentCode, AGENT_BY_CODE[agentCode]?.name),
    action: "approval.requested",
    entity: "Approval",
    entityId: approval.id,
    matterId: req.matterId,
    after: { title: req.title, kind: req.kind, requiredSeat: req.requiredSeatCode, artifactVersion: req.artifactVersion ?? null, messageStatus: msg.status },
    reason: target.covering ? "Pedido ao substituto do assento (modo assistido ou cobertura)" : "Pedido de liberação ao assento responsável",
    channel: "whatsapp",
    delegationLevel: approval.delegationLevel,
  });
  await emit("approval.requested", { actor: agentCode, matterId: req.matterId, stepId: req.stepExecutionId, payload: { approvalId: approval.id, kind: req.kind } });
  return { approval, messageId: msg.id, personId: target.personId };
}

const STATUS_BY_DECISION: Record<Decision, string> = { approve: "aprovada", reject: "rejeitada", adjust: "ajustada", instruct: "instruida" };
const EVENT_BY_DECISION = { approve: "approval.granted", reject: "approval.rejected", adjust: "approval.adjusted", instruct: "approval.adjusted" } as const;

export async function decide(input: { approvalId: string; decision: Decision; actor: PersonCtx; comment?: string | null; channel?: string }): Promise<Approval> {
  const approval = await db.approval.findUnique({ where: { id: input.approvalId } });
  if (!approval) throw new DecisionError("Este pedido não existe mais.", "not_found");
  if (approval.status !== "pendente") throw new DecisionError("Este pedido já foi decidido. A decisão anterior está registrada na auditoria.", "already_decided");

  const payload = (approval.payload ?? {}) as { amountCents?: number };
  assertCan(input.actor, "approval.decide", { requiredSeatCode: approval.requiredSeatCode, approvalKind: approval.kind, amountCents: payload.amountCents });

  // A aprovação vale para a versão apresentada. Versão nova exige nova validação.
  if (approval.artifactId && input.decision === "approve") {
    const art = await db.artifact.findUnique({ where: { id: approval.artifactId } });
    const latest = art ? await db.artifact.findFirst({ where: { lineage: art.lineage }, orderBy: { version: "desc" } }) : null;
    if (!art || !latest || latest.version !== approval.artifactVersion) {
      await db.approval.update({ where: { id: approval.id }, data: { status: "expirada" } });
      throw new DecisionError(`A versão mudou desde o pedido (era a ${approval.artifactVersion}). Peço nova validação da versão atual.`, "version_changed");
    }
  }

  const at = await now();
  const channel = input.channel ?? "web";
  const updated = await db.approval.update({
    where: { id: approval.id },
    data: { status: STATUS_BY_DECISION[input.decision], decision: input.decision, comment: input.comment ?? null, decidedBy: input.actor.id, decidedAt: at },
  });
  await audit({
    actor: { type: "humano", id: input.actor.id, name: input.actor.name },
    action: EVENT_BY_DECISION[input.decision],
    entity: "Approval",
    entityId: approval.id,
    matterId: approval.matterId,
    before: { status: approval.status },
    after: { status: updated.status, decision: input.decision, comment: input.comment ?? null, artifactVersion: approval.artifactVersion, seat: input.actor.seatCode },
    reason: input.comment ? `Instrução: ${input.comment}` : `Decisão nominal de ${input.actor.name}`,
    channel,
    delegationLevel: approval.delegationLevel,
  });
  await emit(EVENT_BY_DECISION[input.decision], { actor: input.actor.id, matterId: approval.matterId, stepId: approval.stepExecutionId, payload: { approvalId: approval.id, decision: input.decision } });

  await resolveByApproval(approval.id);
  const handler = continuations.get(approval.continuation);
  if (handler) {
    await handler({ approval: updated, decision: input.decision, actor: input.actor, comment: input.comment ?? null, channel });
  }
  const conv = await db.conversation.findUnique({ where: { personId: input.actor.id } });
  if (conv) await drainQueue(conv.id);
  return updated;
}

/** Passa um pedido pendente para outra pessoa ("Passa para a Camila"). */
export async function handoffApproval(approvalId: string, toPersonId: string, actor: PersonCtx): Promise<void> {
  const approval = await db.approval.findUniqueOrThrow({ where: { id: approvalId } });
  const target = await db.person.findUniqueOrThrow({ where: { id: toPersonId }, include: { seat: true } });
  const original = await db.conversationMessage.findFirst({ where: { approvalId, state: "pendente" } });
  await db.approval.update({ where: { id: approvalId }, data: { requiredSeatCode: target.seat.code } });
  await audit({
    actor: { type: "humano", id: actor.id, name: actor.name },
    action: "handoff.assigned",
    entity: "Approval",
    entityId: approvalId,
    matterId: approval.matterId,
    before: { requiredSeatCode: approval.requiredSeatCode },
    after: { requiredSeatCode: target.seat.code, to: target.name },
    reason: `${actor.name} passou o pedido para ${target.name}`,
    channel: "whatsapp",
  });
  await emit("handoff.assigned", { actor: actor.id, matterId: approval.matterId, payload: { approvalId, to: target.id } });
  if (original) {
    await db.conversationMessage.update({ where: { id: original.id }, data: { state: "respondida", respondedAt: await now() } });
    await deliver({
      personId: target.id,
      kind: "pedido",
      authorAgent: original.authorId,
      body: `${actor.name} passou este pedido para você. ${original.body}`.slice(0, 900),
      actions: original.actions as unknown as MessageAction[],
      cards: original.cards as unknown as MessageCard[],
      matterId: original.matterId,
      stepId: original.stepId,
      approvalId,
    });
  }
}
