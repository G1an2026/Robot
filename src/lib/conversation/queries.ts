import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { can, type PersonCtx } from "@/lib/auth/rbac";
import { STAGE_GERUND, type Stage } from "@/lib/domain";
import { agentName } from "@/lib/agents/definitions";

// Leituras da conversa para a interface. Nenhuma escrita aqui.

export interface ConversationRow {
  id: string;
  personId: string;
  personName: string;
  personInitials: string;
  seatName: string;
  own: boolean;
  preview: string;
  previewAuthor: string;
  lastAt: string | null;
  unread: number;
  pending: number;
  queued: number;
  state: "aguardando" | "trabalhando" | "pausado" | "em dia";
  section: "aguardando" | "andamento" | "concluidas";
}

export async function listConversations(person: PersonCtx): Promise<{ rows: ConversationRow[]; pendingTotal: number; runningMatters: number }> {
  const convRows = await db.conversation.findMany({ orderBy: { lastMessageAt: "desc" } });
  const people = await db.person.findMany({ include: { seat: true } });
  const byId = new Map(people.map((p) => [p.id, p]));
  const convs = convRows.filter((c) => byId.has(c.personId)).map((c) => ({ ...c, person: byId.get(c.personId)! }));
  const visible = convs.filter((c) => can(person, "conversation.read", { conversationPersonId: c.personId }));
  const at = await now();
  const startOfDay = new Date(at.getTime() - ((at.getTime() - 3 * 3_600_000) % 86_400_000));
  const rows: ConversationRow[] = [];
  for (const c of visible) {
    const last = await db.conversationMessage.findFirst({ where: { conversationId: c.id, status: { notIn: ["fila", "retida", "descartada"] } }, orderBy: [{ at: "desc" }, { createdAt: "desc" }] });
    const pending = await db.conversationMessage.count({ where: { conversationId: c.id, state: "pendente" } });
    const queued = await db.conversationMessage.count({ where: { conversationId: c.id, status: { in: ["fila", "retida"] } } });
    const matterIds = (await db.conversationMessage.findMany({ where: { conversationId: c.id, matterId: { not: null } }, select: { matterId: true }, distinct: ["matterId"] })).map((m) => m.matterId!);
    const working = await db.agentRun.count({ where: { matterId: { in: matterIds }, status: "trabalhando" } });
    const paused = c.pausedUntil && c.pausedUntil > at;
    const state: ConversationRow["state"] = pending > 0 ? "aguardando" : paused ? "pausado" : working > 0 ? "trabalhando" : "em dia";
    const section: ConversationRow["section"] = pending > 0 ? "aguardando" : last && last.at >= startOfDay && working === 0 ? "concluidas" : "andamento";
    rows.push({
      id: c.id,
      personId: c.personId,
      personName: c.person.name,
      personInitials: c.person.initials,
      seatName: c.person.seat.name,
      own: c.personId === person.id,
      preview: last ? last.body.slice(0, 110) : "Nenhuma mensagem ainda.",
      previewAuthor: last ? (last.direction === "in" ? (c.personId === person.id ? "Você" : c.person.name.split(" ")[0]) : last.authorName) : "",
      lastAt: last ? last.at.toISOString() : null,
      unread: c.personId === person.id ? c.unreadCount : 0,
      pending,
      queued,
      state,
      section,
    });
  }
  rows.sort((a, b) => Number(b.own) - Number(a.own));
  const pendingTotal = rows.find((r) => r.own)?.pending ?? 0;
  const runningMatters = await db.flowInstance.count({ where: { status: "ativo" } });
  return { rows, pendingTotal: pendingTotal + (rows.find((r) => r.own)?.queued ?? 0), runningMatters };
}

export interface ConversationHeader {
  id: string;
  ownerName: string;
  ownerFirst: string;
  own: boolean;
  agentsWorking: string[];
  awaiting: boolean;
  queued: number;
  stage: { label: string; order: number; matterId: string; matterCode: string } | null;
  focusMatter: { id: string; code: string; title: string } | null;
  awaitingInput: { approvalId: string; mode: string; title: string } | null;
  windowOpen: boolean;
  pausedUntil: string | null;
}

export async function conversationHeader(conversationId: string, viewer: PersonCtx): Promise<ConversationHeader> {
  const conv = await db.conversation.findUniqueOrThrow({ where: { id: conversationId } });
  const c = { ...conv, person: await db.person.findUniqueOrThrow({ where: { id: conv.personId } }) };
  const at = await now();
  const recent = await db.conversationMessage.findMany({ where: { conversationId, matterId: { not: null } }, orderBy: { at: "desc" }, take: 30, select: { matterId: true } });
  const matterIds = [...new Set(recent.map((m) => m.matterId!))];
  const runs = await db.agentRun.findMany({ where: { matterId: { in: matterIds }, status: { in: ["trabalhando", "aguardando"] } }, select: { agentCode: true, status: true } });
  const working = [...new Set(runs.filter((r) => r.status === "trabalhando").map((r) => agentName(r.agentCode)))];
  const coordinating = [...new Set(runs.map((r) => agentName(r.agentCode)))];
  const pending = await db.conversationMessage.count({ where: { conversationId, state: "pendente" } });
  const queued = await db.conversationMessage.count({ where: { conversationId, status: { in: ["fila", "retida"] } } });
  const focusId = matterIds[0] ?? null;
  const focus = focusId ? await db.matter.findUnique({ where: { id: focusId } }) : null;
  const step = focus ? await db.stepExecution.findFirst({ where: { matterId: focus.id, status: { notIn: ["entregue", "aguardando", "cancelada"] } }, orderBy: { order: "asc" } }) : null;
  let awaitingInput: ConversationHeader["awaitingInput"] = null;
  if (c.awaitingInput) {
    try {
      const a = JSON.parse(c.awaitingInput) as { approvalId: string; mode: string };
      const ap = await db.approval.findUnique({ where: { id: a.approvalId } });
      if (ap?.status === "pendente") awaitingInput = { ...a, title: ap.title };
    } catch {
      awaitingInput = null;
    }
  }
  return {
    id: c.id,
    ownerName: c.person.name,
    ownerFirst: c.person.name.split(" ")[0],
    own: c.personId === viewer.id,
    agentsWorking: working.length ? working : coordinating,
    awaiting: pending > 0,
    queued,
    stage: step && focus ? { label: `Etapa ${step.order} de 7 · ${STAGE_GERUND[step.stage as Stage]}`, order: step.order, matterId: focus.id, matterCode: focus.code } : null,
    focusMatter: focus ? { id: focus.id, code: focus.code, title: focus.title } : null,
    awaitingInput,
    windowOpen: !c.lastInboundAt || at.getTime() - c.lastInboundAt.getTime() < 24 * 3_600_000,
    pausedUntil: c.pausedUntil && c.pausedUntil > at ? c.pausedUntil.toISOString() : null,
  };
}

export async function matterCodes(conversationId: string): Promise<Record<string, string>> {
  const ids = (await db.conversationMessage.findMany({ where: { conversationId, matterId: { not: null } }, select: { matterId: true }, distinct: ["matterId"] })).map((m) => m.matterId!);
  const matters = await db.matter.findMany({ where: { id: { in: ids } }, select: { id: true, code: true } });
  return Object.fromEntries(matters.map((m) => [m.id, m.code]));
}
