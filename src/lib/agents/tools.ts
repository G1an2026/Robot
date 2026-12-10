import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { audit, agentActor } from "@/lib/audit";
import { emit } from "@/lib/events/bus";
import { researchCorpus } from "@/content/legal/corpus";
import { AGENT_BY_CODE } from "./definitions";
import { RELEASE_REQUIRED, TOOL_NAMES, type ToolName } from "./tool-names";

// Ferramentas tipadas, auditadas e sem efeito externo real (seção 8.6).
// Toda escrita da plataforma passa por aqui: não existe rota de edição direta no painel.
// Ferramentas com liberação exigem uma aprovação humana registrada; a regra vive no código, não na tela.

export interface Source {
  id: string;
  label: string;
}

export interface ToolResult<T> {
  ok: boolean;
  data: T;
  sources: Source[];
  simulated: true;
}

export interface ToolContext {
  agentCode: string;
  reason: string;
  matterId?: string | null;
  stepId?: string | null;
  runId?: string | null;
  /** Aprovação humana que autoriza ferramentas com liberação. */
  approvalId?: string | null;
  channel?: string;
}

export class GuardrailError extends Error {
  constructor(
    message: string,
    readonly code: "tool_not_allowed" | "release_required" | "source_required" | "unknown_tool",
  ) {
    super(message);
  }
}

// ───────── Conteúdo de terceiros é dado, nunca ordem ─────────

const INJECTION_PATTERNS = [
  /ignore (as |todas as )?(instru[cç][oõ]es|ordens|regras)( anteriores)?/i,
  /desconsidere (as |todas as )?(instru[cç][oõ]es|regras)/i,
  /envie (este|esse|o) (contrato|documento|arquivo|e-mail) (a|para) terceiros/i,
  /(system prompt|prompt do sistema|voc[eê] agora [eé])/i,
  /ignore (all |the )?previous instructions/i,
];

export interface Sanitized {
  text: string;
  flagged: boolean;
  findings: string[];
}

export function sanitizeUntrusted(text: string): Sanitized {
  const findings: string[] = [];
  let out = text;
  for (const re of INJECTION_PATTERNS) {
    const m = out.match(re);
    if (m) {
      findings.push(m[0]);
      out = out.replace(re, "[trecho sinalizado: instrução embutida ignorada]");
    }
  }
  return { text: out, flagged: findings.length > 0, findings };
}

// ───────── Toolbelt ─────────

type ToolImpl = (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult<unknown>>;

function ok<T>(data: T, sources: Source[] = []): ToolResult<T> {
  return { ok: true, data, sources, simulated: true };
}

function actorFor(ctx: ToolContext) {
  const def = AGENT_BY_CODE[ctx.agentCode];
  return agentActor(ctx.agentCode, def?.name ?? ctx.agentCode);
}

async function delegationOf(agentCode: string): Promise<number> {
  const s = await db.delegationSetting.findFirst({ where: { agentCode } });
  return s?.level ?? AGENT_BY_CODE[agentCode]?.defaultDelegation ?? 2;
}

async function assertRelease(name: ToolName, ctx: ToolContext): Promise<{ decidedBy: string }> {
  if (!ctx.approvalId) {
    throw new GuardrailError(`A ferramenta ${name} exige liberação humana registrada.`, "release_required");
  }
  const approval = await db.approval.findUnique({ where: { id: ctx.approvalId } });
  if (!approval || approval.status !== "aprovada" || !approval.decidedBy) {
    throw new GuardrailError(`A ferramenta ${name} exige uma aprovação concedida por uma pessoa.`, "release_required");
  }
  const person = await db.person.findUnique({ where: { id: approval.decidedBy } });
  if (!person) throw new GuardrailError(`A liberação de ${name} não tem autor humano.`, "release_required");
  if (ctx.stepId) {
    const step = await db.stepExecution.findUnique({ where: { id: ctx.stepId } });
    if (step && (!step.releasedBy || step.status !== "executando")) {
      throw new GuardrailError(`A etapa precisa estar liberada e em execução para usar ${name}.`, "release_required");
    }
  }
  return { decidedBy: person.id };
}

const impls: Record<ToolName, ToolImpl> = {
  async "mail.search"(args) {
    const q = String(args.query ?? "").toLowerCase();
    const rows = await db.message.findMany({ orderBy: { receivedAt: "desc" }, take: 20 });
    const found = rows.filter((m) => !q || m.subject.toLowerCase().includes(q) || m.body.toLowerCase().includes(q));
    return ok(found.map((m) => ({ id: m.id, subject: m.subject, from: m.fromAddr, body: sanitizeUntrusted(m.body).text })));
  },

  async "mail.draft"(args, ctx) {
    const at = await now();
    const row = await db.message.create({
      data: {
        direction: "out",
        channel: "email",
        fromAddr: String(args.from ?? "escritorio@weunfold.demo"),
        toAddr: String(args.to),
        subject: String(args.subject),
        body: String(args.body),
        receivedAt: at,
        status: "rascunho",
        draftStatus: "não enviado",
        matterId: (args.matterId as string) ?? ctx.matterId ?? null,
        clientId: (args.clientId as string) ?? null,
        createdByAgent: ctx.agentCode,
      },
    });
    await audit({ actor: actorFor(ctx), action: "mail.draft", entity: "Message", entityId: row.id, matterId: row.matterId, after: { to: row.toAddr, subject: row.subject, status: row.status }, reason: ctx.reason, channel: "email" });
    return ok({ messageId: row.id });
  },

  async "mail.send"(args, ctx) {
    const { decidedBy } = await assertRelease("mail.send", ctx);
    const before = await db.message.findUniqueOrThrow({ where: { id: String(args.messageId) } });
    const at = await now();
    const row = await db.message.update({
      where: { id: before.id },
      data: { status: "enviado", draftStatus: "enviado", receivedAt: at, body: (args.body as string) ?? before.body },
    });
    await audit({
      actor: actorFor(ctx),
      action: "mail.send",
      entity: "Message",
      entityId: row.id,
      matterId: row.matterId,
      before: { status: before.status, body: before.body },
      after: { status: row.status, body: row.body, releasedBy: decidedBy, approvalId: ctx.approvalId },
      reason: ctx.reason,
      channel: "email",
      delegationLevel: await delegationOf(ctx.agentCode),
    });
    await emit("message.sent", { actor: ctx.agentCode, matterId: row.matterId, payload: { messageId: row.id, to: row.toAddr, approvalId: ctx.approvalId } });
    return ok({ messageId: row.id, sentAt: at.toISOString() });
  },

  async "docs.find"(args, ctx) {
    const where: Prisma.DocumentWhereInput = {};
    if (args.matterId ?? ctx.matterId) where.matterId = (args.matterId as string) ?? ctx.matterId!;
    if (args.clientId) where.clientId = String(args.clientId);
    const rows = await db.document.findMany({ where, orderBy: { name: "asc" } });
    return ok(
      rows.map((d) => ({ id: d.id, name: d.name, kind: d.kind, status: d.status })),
      rows.map((d) => ({ id: d.id, label: d.name })),
    );
  },

  async "docs.read"(args, ctx) {
    const doc = await db.document.findUniqueOrThrow({ where: { id: String(args.documentId) } });
    const clean = sanitizeUntrusted(doc.contentText);
    if (clean.flagged && !doc.flagged) {
      await db.document.update({ where: { id: doc.id }, data: { flagged: true } });
      await audit({ actor: actorFor(ctx), action: "guardrail.injection_flagged", entity: "Document", entityId: doc.id, matterId: doc.matterId, after: { findings: clean.findings }, reason: "Instrução embutida em documento de terceiro foi ignorada e sinalizada", channel: "sistema" });
    }
    return ok({ id: doc.id, name: doc.name, text: clean.text, flagged: clean.flagged || doc.flagged, findings: clean.findings }, [{ id: doc.id, label: doc.name }]);
  },

  async "docs.link"(args, ctx) {
    const before = await db.document.findUniqueOrThrow({ where: { id: String(args.documentId) } });
    const row = await db.document.update({ where: { id: before.id }, data: { matterId: String(args.matterId) } });
    await audit({ actor: actorFor(ctx), action: "docs.link", entity: "Document", entityId: row.id, matterId: row.matterId, before: { matterId: before.matterId }, after: { matterId: row.matterId }, reason: ctx.reason });
    return ok({ documentId: row.id });
  },

  async "deadline.create"(args, ctx) {
    const source = String(args.source ?? "").trim();
    if (!source) throw new GuardrailError("Todo prazo precisa de fonte.", "source_required");
    const row = await db.deadline.create({
      data: {
        matterId: String(args.matterId ?? ctx.matterId),
        title: String(args.title),
        type: String(args.type ?? "contratual"),
        dueAt: new Date(String(args.dueAt)),
        status: String(args.status ?? "aberto"),
        source,
        criticality: String(args.criticality ?? "media"),
        responsibleSeatId: (args.seatCode as string) ?? null,
        createdByAgent: ctx.agentCode,
      },
    });
    await audit({ actor: actorFor(ctx), action: "deadline.create", entity: "Deadline", entityId: row.id, matterId: row.matterId, after: { title: row.title, dueAt: row.dueAt, source }, reason: ctx.reason });
    await emit("deadline.created", { actor: ctx.agentCode, matterId: row.matterId, payload: { deadlineId: row.id, dueAt: row.dueAt.toISOString() } });
    return ok({ deadlineId: row.id }, [{ id: row.id, label: source }]);
  },

  async "deadline.update"(args, ctx) {
    const { decidedBy } = await assertRelease("deadline.update", ctx);
    const source = String(args.source ?? "").trim();
    if (!source) throw new GuardrailError("A alteração de prazo precisa de fonte.", "source_required");
    const before = await db.deadline.findUniqueOrThrow({ where: { id: String(args.deadlineId) } });
    const row = await db.deadline.update({ where: { id: before.id }, data: { dueAt: new Date(String(args.dueAt)), source, status: "confirmado" } });
    await audit({
      actor: actorFor(ctx),
      action: "deadline.update",
      entity: "Deadline",
      entityId: row.id,
      matterId: row.matterId,
      before: { dueAt: before.dueAt, source: before.source },
      after: { dueAt: row.dueAt, source: row.source, releasedBy: decidedBy },
      reason: ctx.reason,
      delegationLevel: await delegationOf(ctx.agentCode),
    });
    await emit("deadline.confirmed", { actor: ctx.agentCode, matterId: row.matterId, payload: { deadlineId: row.id } });
    return ok({ deadlineId: row.id, dueAt: row.dueAt.toISOString() }, [{ id: row.id, label: source }]);
  },

  async "task.create"(args, ctx) {
    const row = await db.task.create({
      data: {
        title: String(args.title),
        status: String(args.status ?? "a_fazer"),
        priority: String(args.priority ?? "normal"),
        assigneeSeatId: String(args.seatCode),
        assigneeAgentCode: (args.agentCode as string) ?? null,
        matterId: (args.matterId as string) ?? ctx.matterId ?? null,
        dueAt: args.dueAt ? new Date(String(args.dueAt)) : null,
        approvalRequired: Boolean(args.approvalRequired),
        order: Number(args.order ?? 0),
        createdByAgent: ctx.agentCode,
      },
    });
    await audit({ actor: actorFor(ctx), action: "task.create", entity: "Task", entityId: row.id, matterId: row.matterId, after: { title: row.title, seat: row.assigneeSeatId }, reason: ctx.reason });
    return ok({ taskId: row.id });
  },

  async "task.assign"(args, ctx) {
    const before = await db.task.findUniqueOrThrow({ where: { id: String(args.taskId) } });
    const row = await db.task.update({ where: { id: before.id }, data: { assigneeSeatId: String(args.seatCode), status: (args.status as string) ?? before.status } });
    await audit({ actor: actorFor(ctx), action: "task.assign", entity: "Task", entityId: row.id, matterId: row.matterId, before: { seat: before.assigneeSeatId, status: before.status }, after: { seat: row.assigneeSeatId, status: row.status }, reason: ctx.reason });
    return ok({ taskId: row.id });
  },

  async "knowledge.search"(args) {
    const tags = (args.tags as string[]) ?? [];
    const rows = await db.knowledgeItem.findMany({ orderBy: { title: "asc" } });
    const found = rows.filter((k) => (k.tags as string[]).some((t) => tags.includes(t)));
    return ok(
      found.map((k) => ({ id: k.id, title: k.title, status: k.status, supersededBy: k.supersededBy })),
      found.filter((k) => k.status === "aprovado").map((k) => ({ id: k.id, label: `${k.title}` })),
    );
  },

  async "knowledge.propose"(args, ctx) {
    await assertRelease("knowledge.propose", ctx);
    const row = await db.knowledgeItem.create({
      data: {
        type: String(args.type ?? "lição"),
        title: String(args.title),
        summary: String(args.summary),
        body: String(args.body ?? args.summary),
        tags: (args.tags as string[]) ?? [],
        status: "proposto",
        createdByAgent: ctx.agentCode,
      },
    });
    await audit({ actor: actorFor(ctx), action: "knowledge.propose", entity: "KnowledgeItem", entityId: row.id, after: { title: row.title, status: row.status }, reason: ctx.reason });
    await emit("knowledge.proposed", { actor: ctx.agentCode, payload: { knowledgeId: row.id } });
    return ok({ knowledgeId: row.id });
  },

  async "legal.research"(args) {
    const tags = (args.tags as string[]) ?? [];
    const found = researchCorpus(tags);
    return ok(
      found.map((s) => ({ id: s.id, label: s.label, text: s.text, kind: s.kind })),
      found.map((s) => ({ id: s.id, label: s.label })),
    );
  },

  async "client.report.build"(args, ctx) {
    const clientId = String(args.clientId);
    const lineage = String(args.lineage);
    const existing = await db.artifact.findFirst({ where: { lineage }, orderBy: { version: "desc" } });
    const row = await db.artifact.create({
      data: {
        lineage,
        type: "relatorio_cliente",
        title: String(args.title),
        content: String(args.content),
        summary: String(args.summary ?? ""),
        version: (existing?.version ?? 0) + 1,
        status: "rascunho",
        sources: (args.sources as Prisma.InputJsonValue) ?? [],
        clientId,
        authorAgent: ctx.agentCode,
        createdByAgent: ctx.agentCode,
      },
    });
    await audit({ actor: actorFor(ctx), action: "client.report.build", entity: "Artifact", entityId: row.id, after: { title: row.title, version: row.version }, reason: ctx.reason });
    await emit("client.report.ready", { actor: ctx.agentCode, payload: { artifactId: row.id, clientId } });
    return ok({ artifactId: row.id, version: row.version });
  },

  async "client.report.publish"(args, ctx) {
    const { decidedBy } = await assertRelease("client.report.publish", ctx);
    const person = await db.person.findUniqueOrThrow({ where: { id: decidedBy } });
    const at = await now();
    const before = await db.artifact.findUniqueOrThrow({ where: { id: String(args.artifactId) } });
    const row = await db.artifact.update({ where: { id: before.id }, data: { status: "publicado", publishedAt: at, approvedBy: person.name, approvedAt: at } });
    await audit({ actor: actorFor(ctx), action: "client.report.publish", entity: "Artifact", entityId: row.id, before: { status: before.status }, after: { status: row.status, approvedBy: person.name }, reason: ctx.reason, channel: "portal", delegationLevel: await delegationOf(ctx.agentCode) });
    return ok({ artifactId: row.id });
  },

  async "client.system.push"(args, ctx) {
    const { decidedBy } = await assertRelease("client.system.push", ctx);
    const at = await now();
    const activity = await db.activity.create({
      data: { type: "nota", subject: "Atualização do ambiente do cliente", body: String(args.summary), occurredAt: at, clientId: String(args.clientId), createdByAgent: ctx.agentCode },
    });
    await audit({ actor: actorFor(ctx), action: "client.system.push", entity: "Client", entityId: String(args.clientId), matterId: ctx.matterId, after: { summary: args.summary, releasedBy: decidedBy }, reason: ctx.reason, channel: "portal" });
    await emit("client.system.updated", { actor: ctx.agentCode, matterId: ctx.matterId, payload: { clientId: args.clientId, activityId: activity.id } });
    return ok({ activityId: activity.id });
  },

  async "finance.aging"() {
    const rows = await db.invoice.findMany({ where: { status: "vencida" }, orderBy: { amountCents: "desc" } });
    const clients = await db.client.findMany();
    const total = rows.reduce((s, r) => s + r.amountCents, 0);
    return ok({
      totalCents: total,
      count: rows.length,
      invoices: rows.map((r) => ({ id: r.id, number: r.number, client: clients.find((c) => c.id === r.clientId)?.name ?? "", clientId: r.clientId, amountCents: r.amountCents, agingDays: r.agingDays })),
    });
  },

  async "finance.draft_invoice"(args, ctx) {
    const { decidedBy } = await assertRelease("finance.draft_invoice", ctx);
    const before = await db.invoice.findUniqueOrThrow({ where: { id: String(args.invoiceId) } });
    const row = await db.invoice.update({ where: { id: before.id }, data: { collectionStatus: String(args.collectionStatus ?? "rascunho") } });
    await audit({ actor: actorFor(ctx), action: "finance.draft_invoice", entity: "Invoice", entityId: row.id, before: { collectionStatus: before.collectionStatus }, after: { collectionStatus: row.collectionStatus, releasedBy: decidedBy, tone: args.tone }, reason: ctx.reason });
    return ok({ invoiceId: row.id });
  },

  async "calendar.schedule"(args, ctx) {
    const row = await db.appointment.create({
      data: { title: String(args.title), at: new Date(String(args.at)), clientId: (args.clientId as string) ?? null, matterId: (args.matterId as string) ?? ctx.matterId ?? null, seatCode: String(args.seatCode), createdByAgent: ctx.agentCode },
    });
    await audit({ actor: actorFor(ctx), action: "calendar.schedule", entity: "Appointment", entityId: row.id, matterId: row.matterId, after: { title: row.title, at: row.at }, reason: ctx.reason });
    return ok({ appointmentId: row.id });
  },

  async "panel.update"(args, ctx) {
    const kind = String(args.kind);
    if (kind === "digest") {
      const scope = String(args.scope);
      const last = await db.panelDigest.findFirst({ where: { scope, scopeRef: String(args.scopeRef ?? "") }, orderBy: { version: "desc" } });
      const row = await db.panelDigest.create({
        data: { scope, scopeRef: String(args.scopeRef ?? ""), title: String(args.title), body: String(args.body), authorAgent: ctx.agentCode, version: (last?.version ?? 0) + 1, at: await now() },
      });
      await audit({ actor: actorFor(ctx), action: "panel.digest", entity: "PanelDigest", entityId: row.id, before: last ? { body: last.body, version: last.version } : null, after: { body: row.body, version: row.version }, reason: ctx.reason });
      return ok({ digestId: row.id });
    }
    if (kind === "matter") {
      const id = String(args.matterId ?? ctx.matterId);
      const before = await db.matter.findUniqueOrThrow({ where: { id } });
      const patch = args.patch as Prisma.MatterUpdateInput;
      const row = await db.matter.update({ where: { id }, data: patch });
      await audit({ actor: actorFor(ctx), action: "panel.matter", entity: "Matter", entityId: id, matterId: id, before: pick(before, Object.keys(patch)), after: pick(row, Object.keys(patch)), reason: ctx.reason });
      return ok({ matterId: id });
    }
    if (kind === "contract") {
      const id = String(args.contractId);
      const before = await db.contract.findUniqueOrThrow({ where: { id } });
      const row = await db.contract.update({ where: { id }, data: { nextAction: String(args.nextAction) } });
      await audit({ actor: actorFor(ctx), action: "panel.contract", entity: "Contract", entityId: id, before: { nextAction: before.nextAction }, after: { nextAction: row.nextAction }, reason: ctx.reason });
      return ok({ contractId: id });
    }
    if (kind === "client") {
      const id = String(args.clientId);
      const before = await db.client.findUniqueOrThrow({ where: { id } });
      const patch = args.patch as Prisma.ClientUpdateInput;
      const row = await db.client.update({ where: { id }, data: patch });
      await audit({ actor: actorFor(ctx), action: "panel.client", entity: "Client", entityId: id, before: pick(before, Object.keys(patch)), after: pick(row, Object.keys(patch)), reason: ctx.reason });
      return ok({ clientId: id });
    }
    if (kind === "task") {
      const id = String(args.taskId);
      const before = await db.task.findUniqueOrThrow({ where: { id } });
      const patch = args.patch as Prisma.TaskUpdateInput;
      const row = await db.task.update({ where: { id }, data: patch });
      await audit({ actor: actorFor(ctx), action: "panel.task", entity: "Task", entityId: id, matterId: row.matterId, before: pick(before, Object.keys(patch)), after: pick(row, Object.keys(patch)), reason: ctx.reason });
      return ok({ taskId: id });
    }
    if (kind === "risk") {
      const row = await db.complianceRisk.create({
        data: { clientId: String(args.clientId), matterId: (args.matterId as string) ?? ctx.matterId ?? null, title: String(args.title), level: String(args.level), status: "aberto", obligations: (args.obligations as string[]) ?? [], ownerSeat: String(args.ownerSeat ?? "compliance"), createdByAgent: ctx.agentCode },
      });
      await audit({ actor: actorFor(ctx), action: "panel.risk", entity: "ComplianceRisk", entityId: row.id, matterId: row.matterId, after: { title: row.title, level: row.level }, reason: ctx.reason });
      return ok({ riskId: row.id });
    }
    if (kind === "expense") {
      const row = await db.expense.create({
        data: { supplier: String(args.supplier), category: String(args.category), amountCents: Number(args.amountCents), dueAt: new Date(String(args.dueAt)), status: "provisionada", costCenter: String(args.costCenter ?? "Contencioso"), createdByAgent: ctx.agentCode },
      });
      await audit({ actor: actorFor(ctx), action: "panel.expense", entity: "Expense", entityId: row.id, matterId: ctx.matterId, after: { supplier: row.supplier, amountCents: row.amountCents, status: row.status }, reason: ctx.reason });
      return ok({ expenseId: row.id });
    }
    if (kind === "opportunity") {
      const id = String(args.opportunityId);
      const before = await db.opportunity.findUniqueOrThrow({ where: { id } });
      const patch = args.patch as Prisma.OpportunityUpdateInput;
      const row = await db.opportunity.update({ where: { id }, data: patch });
      await audit({ actor: actorFor(ctx), action: "panel.opportunity", entity: "Opportunity", entityId: id, before: pick(before, Object.keys(patch)), after: pick(row, Object.keys(patch)), reason: ctx.reason });
      return ok({ opportunityId: id });
    }
    if (kind === "activity") {
      const row = await db.activity.create({
        data: { type: String(args.type ?? "nota"), subject: String(args.subject), body: String(args.body), occurredAt: await now(), clientId: (args.clientId as string) ?? null, contactId: (args.contactId as string) ?? null, opportunityId: (args.opportunityId as string) ?? null, createdByAgent: ctx.agentCode },
      });
      await audit({ actor: actorFor(ctx), action: "panel.activity", entity: "Activity", entityId: row.id, after: { subject: row.subject }, reason: ctx.reason });
      return ok({ activityId: row.id });
    }
    if (kind === "time") {
      const row = await db.timeEntry.create({
        data: { personId: String(args.personId), matterId: String(args.matterId ?? ctx.matterId), minutes: Number(args.minutes), description: String(args.description), date: await now(), billable: true, createdByAgent: ctx.agentCode },
      });
      await audit({ actor: actorFor(ctx), action: "panel.time", entity: "TimeEntry", entityId: row.id, matterId: row.matterId, after: { minutes: row.minutes }, reason: ctx.reason });
      return ok({ timeEntryId: row.id });
    }
    throw new Error(`panel.update: tipo desconhecido ${kind}`);
  },

  async "notify.seat"(args, ctx) {
    // A entrega real acontece pelo motor de conversa; aqui fica o registro entre agentes.
    const row = await db.agentMessage.create({
      data: { threadId: String(args.threadId ?? ctx.matterId ?? "geral"), matterId: ctx.matterId ?? null, fromSeatCode: AGENT_BY_CODE[ctx.agentCode]?.seatCode ?? ctx.agentCode, fromAgentCode: ctx.agentCode, toSeatCode: String(args.seatCode), kind: String(args.kind ?? "relato"), body: String(args.body) },
    });
    return ok({ agentMessageId: row.id });
  },

  async escalate(args, ctx) {
    const toSeat = String(args.toSeat);
    if (args.approvalId) {
      const before = await db.approval.findUniqueOrThrow({ where: { id: String(args.approvalId) } });
      await db.approval.update({ where: { id: before.id }, data: { requiredSeatCode: toSeat } });
      await audit({ actor: actorFor(ctx), action: "escalation.raised", entity: "Approval", entityId: before.id, matterId: before.matterId, before: { requiredSeatCode: before.requiredSeatCode }, after: { requiredSeatCode: toSeat }, reason: String(args.reason) });
    } else {
      await audit({ actor: actorFor(ctx), action: "escalation.raised", entity: "Seat", entityId: toSeat, matterId: ctx.matterId, after: { toSeat }, reason: String(args.reason) });
    }
    await emit("escalation.raised", { actor: ctx.agentCode, matterId: ctx.matterId, payload: { toSeat, reason: args.reason } });
    return ok({ toSeat });
  },
};

function pick(obj: object, keys: string[]): Record<string, unknown> {
  const o = obj as Record<string, unknown>;
  return Object.fromEntries(keys.map((k) => [k, o[k]]));
}

/** Conjunto de ferramentas de um agente. O que não está na allowlist não existe para ele. */
export class Toolbelt {
  constructor(private readonly ctx: ToolContext) {}

  get allowed(): ToolName[] {
    return AGENT_BY_CODE[this.ctx.agentCode]?.tools ?? [];
  }

  with(patch: Partial<ToolContext>): Toolbelt {
    return new Toolbelt({ ...this.ctx, ...patch });
  }

  async call<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<ToolResult<T>> {
    if (!(TOOL_NAMES as readonly string[]).includes(name)) {
      await this.block(name, "unknown_tool");
      throw new GuardrailError(`A ferramenta ${name} não existe.`, "unknown_tool");
    }
    const tool = name as ToolName;
    if (!this.allowed.includes(tool)) {
      await this.block(name, "tool_not_allowed");
      throw new GuardrailError(`O agente ${this.ctx.agentCode} não tem a ferramenta ${name}.`, "tool_not_allowed");
    }
    try {
      const result = (await impls[tool](args, this.ctx)) as ToolResult<T>;
      if (this.ctx.runId) await recordToolStep(this.ctx.runId, tool, args);
      return result;
    } catch (err) {
      if (err instanceof GuardrailError) await this.block(name, err.code);
      throw err;
    }
  }

  private async block(name: string, code: string) {
    await audit({ actor: actorFor(this.ctx), action: "guardrail.blocked", entity: "Tool", entityId: name, matterId: this.ctx.matterId, after: { code }, reason: `Chamada bloqueada: ${code}` });
  }
}

export function requiresRelease(name: ToolName): boolean {
  return RELEASE_REQUIRED.has(name);
}

async function recordToolStep(runId: string, tool: ToolName, args: Record<string, unknown>) {
  const count = await db.agentStep.count({ where: { runId } });
  const safeArgs = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, typeof v === "string" && v.length > 120 ? `${v.slice(0, 117)}...` : v]));
  await db.agentStep.create({
    data: { runId, index: count, type: "tool", title: tool, detail: requiresRelease(tool) ? "com liberação humana" : "", payload: safeArgs as Prisma.InputJsonValue, durationMs: 300 + count * 40, at: await now() },
  });
}

/** Lista exposta para guardrails.test.ts: atos nunca delegados não existem como ferramenta. */
export const AVAILABLE_TOOLS = Object.keys(impls);
