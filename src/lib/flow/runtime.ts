import type { Approval, FlowInstance, Matter, Prisma, StepExecution } from "@prisma/client";
import { db } from "@/lib/db";
import { now, advance, realDelayMs, daysBetween } from "@/lib/clock";
import { audit, agentActor, type Actor } from "@/lib/audit";
import { emit } from "@/lib/events/bus";
import { emitToConversation } from "@/lib/channels/web";
import { deliver } from "@/lib/conversation/outbox";
import { registerContinuation, requestApproval, resolveSeatPerson, type ContinuationArgs } from "@/lib/approvals";
import { registerJob, enqueue } from "@/lib/jobs";
import { Toolbelt } from "@/lib/agents/tools";
import { AGENT_BY_CODE, agentName } from "@/lib/agents/definitions";
import { composeAgentMessage, estimateCostCents, MODEL, llmMode } from "@/lib/agents/llm";
import { FLOW_BY_CODE, type FlowStep } from "./definitions";
import { STAGE_GERUND, STAGE_LABEL, type MessageAction, type MessageCard, type Stage, type StepStatus } from "@/lib/domain";
import { fmtDate } from "@/lib/format";
import { SCENARIOS } from "@/lib/scenarios";
import type { PhaseScript, ScenarioScript, ScriptAction, ScriptCtx, StepScript, Text } from "@/lib/scenarios/types";

// Runtime do fluxo (seções 6.1 e 6.2). A transição para "liberada" é a única que exige ator humano,
// e "executando" só é alcançável a partir de "liberada". Nenhum caminho alternativo chega à execução.

const TRANSITIONS: Record<StepStatus, StepStatus[]> = {
  aguardando: ["trabalhando", "cancelada"],
  trabalhando: ["pedindo_liberacao", "entregue", "bloqueada", "pausada", "cancelada"],
  pedindo_liberacao: ["liberada", "devolvida", "bloqueada", "pausada", "cancelada"],
  liberada: ["executando"],
  executando: ["entregue", "bloqueada"],
  devolvida: ["trabalhando"],
  bloqueada: ["trabalhando", "cancelada"],
  pausada: ["trabalhando", "pedindo_liberacao", "cancelada"],
  entregue: [],
  cancelada: [],
};

export class TransitionError extends Error {}

export function flowStepDef(definitionCode: string, order: number): FlowStep | undefined {
  return FLOW_BY_CODE[definitionCode]?.steps.find((s) => s.order === order);
}

/** Portão efetivo: etapas de triagem sem portão passam a exigir liberação em risco alto. */
export function effectiveGate(step: StepExecution, matter: Matter, definitionCode: string): "none" | "release" | "approve" {
  const def = flowStepDef(definitionCode, step.order);
  if (step.gate === "none" && def?.gateOnHighRisk && matter.riskLevel === "alto") return "release";
  return step.gate as "none" | "release" | "approve";
}

export async function transitionStep(
  stepId: string,
  to: StepStatus,
  actor: Actor,
  patch: Prisma.StepExecutionUpdateInput = {},
  reason?: string,
): Promise<StepExecution> {
  const step = await db.stepExecution.findUniqueOrThrow({ where: { id: stepId } });
  const from = step.status as StepStatus;
  if (!TRANSITIONS[from]?.includes(to)) {
    throw new TransitionError(`Transição proibida: ${from} → ${to}`);
  }
  if (to === "liberada") {
    if (actor.type !== "humano") throw new TransitionError("A liberação exige um ato humano registrado.");
    const person = await db.person.findUnique({ where: { id: actor.id } });
    if (!person) throw new TransitionError("A liberação exige uma pessoa do escritório.");
  }
  if (to === "executando" && !step.releasedBy) {
    throw new TransitionError("A etapa só executa depois de liberada por uma pessoa.");
  }
  if (to === "entregue" && from === "trabalhando") {
    const instance = await db.flowInstance.findUniqueOrThrow({ where: { id: step.flowInstanceId } });
    const matter = await db.matter.findUniqueOrThrow({ where: { id: step.matterId } });
    if (effectiveGate(step, matter, instance.definitionCode) !== "none") {
      throw new TransitionError("Etapa com portão não pode ser entregue sem liberação.");
    }
  }
  const at = await now();
  const updated = await db.stepExecution.update({
    where: { id: stepId },
    data: {
      ...patch,
      status: to,
      ...(to === "liberada" ? { releasedBy: actor.id, releasedAt: at } : {}),
      ...(to === "trabalhando" && !step.startedAt ? { startedAt: at } : {}),
      ...(to === "entregue" ? { completedAt: at } : {}),
    },
  });
  await audit({
    actor,
    action: `flow.step.${to}`,
    entity: "StepExecution",
    entityId: stepId,
    matterId: step.matterId,
    before: { status: from },
    after: { status: to, releasedBy: updated.releasedBy, instruction: updated.instruction },
    reason: reason ?? `Etapa ${step.order} (${step.stage}): ${from} → ${to}`,
    channel: actor.type === "humano" ? "whatsapp" : "sistema",
  });
  const eventType = (
    {
      trabalhando: "flow.step.started",
      pedindo_liberacao: "flow.step.awaiting",
      liberada: "flow.step.released",
      entregue: "flow.step.completed",
      devolvida: "flow.step.returned",
      bloqueada: "flow.step.blocked",
      pausada: "run.paused",
    } as Partial<Record<StepStatus, Parameters<typeof emit>[0]>>
  )[to];
  if (eventType) await emit(eventType, { actor: actor.id, matterId: step.matterId, stepId, payload: { from, to } });
  emitFlowUpdate(step.matterId);
  return updated;
}

function emitFlowUpdate(matterId: string) {
  void (async () => {
    const convs = await approverConversations(matterId);
    for (const c of convs) emitToConversation(c, "flow.updated", { matterId });
  })();
}

async function approverConversations(matterId: string): Promise<string[]> {
  const msgs = await db.conversationMessage.findMany({ where: { matterId }, select: { conversationId: true }, distinct: ["conversationId"] });
  return msgs.map((m) => m.conversationId);
}

// ───────── Roteiros ─────────

function scriptFor(instance: FlowInstance): ScenarioScript | null {
  return instance.scenario ? SCENARIOS[instance.scenario] ?? null : null;
}

function genericStep(step: StepExecution): StepScript {
  return {
    phases: [
      {
        workMinutes: 3,
        gate: step.gate === "approve" ? "approve" : "release",
        message: `Etapa ${step.order} de 7: ${step.deliverable.toLowerCase()}. Está pronta para a sua liberação. Posso seguir?`,
        actions: [
          { label: "Pode seguir", intent: "approve", primary: true },
          { label: "Ajustar", intent: "adjust" },
        ],
      },
    ],
    internal: { workMinutes: 2 },
  };
}

function stepScript(instance: FlowInstance, step: StepExecution): StepScript {
  return scriptFor(instance)?.steps[step.order] ?? genericStep(step);
}

function resolveText(t: Text, c: ScriptCtx): string {
  return typeof t === "function" ? t(c) : t;
}

async function buildCtx(step: StepExecution, instruction?: string | null): Promise<ScriptCtx> {
  const instance = await db.flowInstance.findUniqueOrThrow({ where: { id: step.flowInstanceId } });
  const matter = await db.matter.findUniqueOrThrow({ where: { id: step.matterId } });
  const approver = await approverFor(step);
  const conv = await db.conversation.findUniqueOrThrow({ where: { personId: approver.id } });
  const vars = { ...((instance.vars as Record<string, unknown>) ?? {}) };
  const run = await db.agentRun.findFirst({ where: { stepId: step.id }, orderBy: { startedAt: "desc" } });
  const tools = new Toolbelt({ agentCode: step.agentCode, matterId: matter.id, stepId: step.id, runId: run?.id ?? null, reason: `Etapa ${step.order} (${STAGE_LABEL[step.stage as Stage]}) de ${matter.code}` });
  const ctx: ScriptCtx = {
    matter,
    step,
    now: await now(),
    conversationId: conv.id,
    approverPersonId: approver.id,
    approverName: approver.name,
    vars,
    tools,
    instruction: instruction ?? step.instruction,
    setVar: (k, v) => {
      vars[k] = v;
    },
    artifact: async (input) => {
      const last = await db.artifact.findFirst({ where: { lineage: input.lineage }, orderBy: { version: "desc" } });
      const version = (last?.version ?? 0) + 1;
      if (last && last.status !== "enviado" && last.status !== "aprovado") {
        await db.artifact.update({ where: { id: last.id }, data: { status: "obsoleto" } });
      }
      const row = await db.artifact.create({
        data: {
          lineage: input.lineage,
          type: input.type,
          title: input.title,
          content: input.content,
          summary: input.summary,
          version,
          status: input.status ?? "rascunho",
          sources: input.sources as unknown as Prisma.InputJsonValue,
          matterId: matter.id,
          clientId: matter.clientId,
          authorAgent: step.agentCode,
          changeNote: input.changeNote ?? null,
          createdByAgent: step.agentCode,
        },
      });
      await audit({
        actor: agentActor(step.agentCode, agentName(step.agentCode)),
        action: version === 1 ? "artifact.created" : "artifact.revised",
        entity: "Artifact",
        entityId: row.id,
        matterId: matter.id,
        before: last ? { version: last.version, content: last.content } : null,
        after: { version, content: input.content, sources: input.sources.length },
        reason: input.changeNote ?? `${input.title} v${version}`,
      });
      await emit(version === 1 ? "artifact.created" : "artifact.revised", { actor: step.agentCode, matterId: matter.id, stepId: step.id, payload: { artifactId: row.id, version } });
      return { id: row.id, version };
    },
  };
  return ctx;
}

async function saveVars(step: StepExecution, ctx: ScriptCtx) {
  await db.flowInstance.update({ where: { id: step.flowInstanceId }, data: { vars: ctx.vars as Prisma.InputJsonValue } });
}

async function approverFor(step: StepExecution): Promise<{ id: string; name: string }> {
  if (step.assignedPersonId) {
    const p = await db.person.findUnique({ where: { id: step.assignedPersonId } });
    if (p) return { id: p.id, name: p.name };
  }
  const instance = await db.flowInstance.findUniqueOrThrow({ where: { id: step.flowInstanceId } });
  if (instance.approverPersonId && step.approverSeatCode === "advogado") {
    const p = await db.person.findUnique({ where: { id: instance.approverPersonId } });
    if (p) return { id: p.id, name: p.name };
  }
  const r = await resolveSeatPerson(step.approverSeatCode);
  const p = await db.person.findUniqueOrThrow({ where: { id: r!.personId } });
  return { id: p.id, name: p.name };
}

function hrefFor(a: ScriptAction, c: ScriptCtx): string | undefined {
  if (!a.href) return undefined;
  if (a.href.startsWith("@artifact:")) {
    const id = c.vars[a.href.slice(10)];
    return id ? `/conversas/${c.conversationId}/documento/${id}` : undefined;
  }
  if (a.href.startsWith("@email:")) {
    const id = c.vars[a.href.slice(7)];
    return id ? `/conversas/${c.conversationId}/mensagem/${id}` : undefined;
  }
  if (a.href === "@matter") return `/demandas/${c.matter.id}`;
  return a.href;
}

// ───────── Ciclo da etapa ─────────

export async function startFlow(input: {
  matterId: string;
  flowCode: string;
  scenario?: string | null;
  approverPersonId?: string | null;
  vars?: Record<string, unknown>;
  by: string;
}): Promise<FlowInstance> {
  const def = FLOW_BY_CODE[input.flowCode];
  const existing = await db.flowInstance.findUnique({ where: { matterId: input.matterId } });
  if (existing) {
    await db.stepExecution.deleteMany({ where: { flowInstanceId: existing.id } });
    await db.flowInstance.delete({ where: { id: existing.id } });
  }
  const instance = await db.flowInstance.create({
    data: {
      matterId: input.matterId,
      definitionCode: def.code,
      scenario: input.scenario ?? null,
      approverPersonId: input.approverPersonId ?? null,
      vars: (input.vars ?? {}) as Prisma.InputJsonValue,
      currentStep: 1,
      status: "ativo",
    },
  });
  for (const s of def.steps) {
    await db.stepExecution.create({
      data: {
        flowInstanceId: instance.id,
        matterId: input.matterId,
        order: s.order,
        stage: s.stage,
        agentCode: s.agentCode,
        deliverable: s.deliverable,
        gate: s.gate,
        approverSeatCode: s.approverSeat,
        status: "aguardando",
        slaHours: s.slaHours,
      },
    });
  }
  await emit("flow.instantiated", { actor: input.by, matterId: input.matterId, payload: { flowCode: def.code, scenario: input.scenario } });
  await audit({ actor: agentActor("xerife", "Xerife"), action: "flow.instantiated", entity: "FlowInstance", entityId: instance.id, matterId: input.matterId, after: { flow: def.code, steps: def.steps.length }, reason: "O Xerife instanciou o fluxo e montou a equipe" });
  const first = await db.stepExecution.findFirstOrThrow({ where: { flowInstanceId: instance.id, order: 1 } });
  await startStep(first.id, null);
  return instance;
}

export async function startStep(stepId: string, continuationFor: string | null): Promise<void> {
  const step = await db.stepExecution.findUniqueOrThrow({ where: { id: stepId } });
  const at = await now();
  await transitionStep(stepId, "trabalhando", agentActor("xerife", "Xerife"), { phase: 0 }, `O Xerife acionou ${agentName(step.agentCode)}`);
  await db.flowInstance.update({ where: { id: step.flowInstanceId }, data: { currentStep: step.order } });
  const matter = await db.matter.findUniqueOrThrow({ where: { id: step.matterId } });
  if (matter.stage !== step.stage) {
    await new Toolbelt({ agentCode: "xerife", matterId: matter.id, reason: "Passagem de bastão: etapa atual da demanda" }).call("panel.update", { kind: "matter", matterId: matter.id, patch: { stage: step.stage } });
  }
  const run = await db.agentRun.create({
    data: { agentCode: step.agentCode, matterId: step.matterId, stepId, trigger: "flow", status: "trabalhando", startedAt: at, requestedBy: "xerife", model: llmMode() === "anthropic" ? MODEL : "fixture" },
  });
  await db.agentStep.create({ data: { runId: run.id, index: 0, type: "plan", title: "Planejar a etapa", detail: step.deliverable, payload: {}, durationMs: 900, at } });
  await emit("run.started", { actor: step.agentCode, matterId: step.matterId, stepId, payload: { runId: run.id } });
  await scheduleWork(step, 0, continuationFor);
}

async function scheduleWork(step: StepExecution, phase: number, continuationFor: string | null, kind: "step.work" | "step.adjust" = "step.work", instruction?: string) {
  const instance = await db.flowInstance.findUniqueOrThrow({ where: { id: step.flowInstanceId } });
  const matter = await db.matter.findUniqueOrThrow({ where: { id: step.matterId } });
  const script = stepScript(instance, step);
  const gate = effectiveGate(step, matter, instance.definitionCode);
  const minutes = gate === "none" && script.internal ? script.internal.workMinutes : script.phases[Math.min(phase, script.phases.length - 1)]?.workMinutes ?? 2;
  const approver = await approverFor(step);
  const conv = await db.conversation.findUnique({ where: { personId: approver.id } });
  if (conv && gate !== "none") emitToConversation(conv.id, "typing.started", { agent: agentName(step.agentCode) });
  await enqueue(kind, { stepId: step.id, phase, continuationFor, minutes, instruction: instruction ?? null }, await realDelayMs(minutes));
}

registerJob("step.work", async (p) => {
  const step = await db.stepExecution.findUnique({ where: { id: String(p.stepId) } });
  if (!step || step.status !== "trabalhando") return; // pausada, cancelada ou já tratada
  await advance(Number(p.minutes ?? 0));
  const instance = await db.flowInstance.findUniqueOrThrow({ where: { id: step.flowInstanceId } });
  const matter = await db.matter.findUniqueOrThrow({ where: { id: step.matterId } });
  const script = stepScript(instance, step);
  const gate = effectiveGate(step, matter, instance.definitionCode);
  const ctx = await buildCtx(step);
  const continuationFor = (p.continuationFor as string | null) ?? null;

  if (gate === "none") {
    await script.internal?.work?.(ctx);
    await saveVars(step, ctx);
    if (script.internal?.relato) {
      await deliver({ personId: ctx.approverPersonId, kind: "relato", authorAgent: step.agentCode, body: resolveText(script.internal.relato, ctx), matterId: step.matterId, stepId: step.id, continuation: true });
    }
    await completeStep(step.id, continuationFor);
    return;
  }

  const phase = script.phases[Math.min(Number(p.phase ?? 0), script.phases.length - 1)];
  await phase.work?.(ctx);
  await saveVars(step, ctx);
  await askHuman(step, phase, ctx, continuationFor);
});

registerJob("step.adjust", async (p) => {
  const step = await db.stepExecution.findUnique({ where: { id: String(p.stepId) } });
  if (!step || step.status !== "trabalhando") return;
  await advance(Number(p.minutes ?? 0));
  const instance = await db.flowInstance.findUniqueOrThrow({ where: { id: step.flowInstanceId } });
  const script = stepScript(instance, step);
  const instruction = String(p.instruction ?? step.instruction ?? "");
  const ctx = await buildCtx(step, instruction);
  ctx.setVar("lastAdjust", instruction);
  if (script.onAdjust) await script.onAdjust(ctx, instruction);
  await saveVars(step, ctx);
  const phase = script.phases[Math.min(step.phase, script.phases.length - 1)];
  await askHuman(step, phase, ctx, (p.continuationFor as string | null) ?? null, true);
});

async function askHuman(step: StepExecution, phase: PhaseScript, ctx: ScriptCtx, continuationFor: string | null, adjusted = false) {
  const speaker = phase.speaker ?? step.agentCode;
  let body = resolveText(phase.message, ctx);
  if (adjusted && ctx.vars.lastAdjust) body = `Ajustei conforme pediu ("${String(ctx.vars.lastAdjust).slice(0, 80)}"). ${body}`.slice(0, 900);
  const composed = await composeAgentMessage(agentName(speaker), body, `${ctx.matter.code} · ${ctx.matter.title}`);
  const actionsSrc = typeof phase.actions === "function" ? phase.actions(ctx) : phase.actions;
  const artifact = phase.approvalArtifact?.(ctx) ?? null;
  const kind = phase.gate === "instruction" ? "instruction" : phase.gate === "approve" ? "approve" : "release";
  const { approval } = await requestApproval({
    kind,
    title: phase.title ? resolveText(phase.title, ctx) : `${step.deliverable} · ${ctx.matter.code}`,
    effect: phase.effect ? resolveText(phase.effect, ctx) : step.deliverable,
    risk: phase.risk ?? (ctx.matter.riskLevel as "baixo" | "medio" | "alto"),
    requiredSeatCode: step.approverSeatCode,
    requestedByAgent: step.agentCode,
    authorAgent: speaker,
    matterId: step.matterId,
    stepExecutionId: step.id,
    artifactId: artifact?.id ?? null,
    artifactVersion: artifact?.version ?? null,
    continuation: "flow.step",
    payload: { phase: step.phase },
    toPersonId: ctx.approverPersonId,
    continuation_for: continuationFor,
    message: {
      body: composed.data.message,
      actions: actionsSrc.map((a) => ({ label: a.label, intent: a.intent, instruction: a.instruction, href: hrefFor(a, ctx), primary: a.primary })),
      cards: phase.cards?.(ctx),
    },
  });
  if (composed.fallback) await db.conversationMessage.updateMany({ where: { approvalId: approval.id }, data: { fallback: true } });
  await transitionStep(step.id, "pedindo_liberacao", agentActor(step.agentCode, agentName(step.agentCode)), { approvalId: approval.id }, "O agente parou e pediu decisão humana");
  const run = await db.agentRun.findFirst({ where: { stepId: step.id }, orderBy: { startedAt: "desc" } });
  if (run) {
    const count = await db.agentStep.count({ where: { runId: run.id } });
    await db.agentStep.create({ data: { runId: run.id, index: count, type: "approval_request", title: "Pedir decisão humana", detail: composed.data.message.slice(0, 200), payload: { approvalId: approval.id }, durationMs: 0, at: await now() } });
    await db.agentRun.update({
      where: { id: run.id },
      data: {
        status: "aguardando",
        tokensIn: { increment: composed.tokensIn },
        tokensOut: { increment: composed.tokensOut },
        costCents: { increment: estimateCostCents(composed.tokensIn, composed.tokensOut) },
        fallback: composed.fallback,
        summary: composed.data.message.slice(0, 240),
      },
    });
    await db.matter.update({ where: { id: step.matterId }, data: { aiCostCents: { increment: estimateCostCents(composed.tokensIn, composed.tokensOut) } } });
  }
}

/** Retomada do run suspenso pela decisão humana (resumeRun). */
async function onFlowDecision({ approval, decision, actor, comment }: ContinuationArgs): Promise<void> {
  if (!approval.stepExecutionId) return;
  let step = await db.stepExecution.findUniqueOrThrow({ where: { id: approval.stepExecutionId } });
  const human: Actor = { type: "humano", id: actor.id, name: actor.name };
  if (step.status === "pausada") {
    await db.matter.update({ where: { id: step.matterId }, data: { pausedUntil: null } });
    step = await transitionStep(step.id, "pedindo_liberacao", human, {}, "Retomada pela decisão humana");
  }
  const run = await db.agentRun.findFirst({ where: { stepId: step.id }, orderBy: { startedAt: "desc" } });
  if (run) await db.agentRun.update({ where: { id: run.id }, data: { status: "trabalhando" } });

  if (approval.kind === "instruction" || decision === "instruct") {
    await transitionStep(step.id, "devolvida", human, { instruction: comment }, `Instrução: ${comment}`);
    const next = await transitionStep(step.id, "trabalhando", agentActor(step.agentCode, agentName(step.agentCode)), { phase: step.phase + 1 });
    await scheduleWork(next, next.phase, actor.id);
    return;
  }
  if (decision === "adjust") {
    await transitionStep(step.id, "devolvida", human, { instruction: comment }, `Ajuste pedido: ${comment}`);
    const next = await transitionStep(step.id, "trabalhando", agentActor(step.agentCode, agentName(step.agentCode)));
    await scheduleWork(next, next.phase, actor.id, "step.adjust", comment ?? "");
    return;
  }
  if (decision === "reject") {
    await transitionStep(step.id, "bloqueada", human, { instruction: comment }, `Recusada por ${actor.name}`);
    await deliver({ personId: actor.id, kind: "confirmacao", authorAgent: "xerife", body: `Entendido. Parei a etapa ${step.order} e registrei a recusa. A Coordenação vai olhar o que destrava.`, matterId: step.matterId, stepId: step.id, continuation: true });
    return;
  }

  // Liberação nominal: liberada → executando → entregue.
  const latestVersion = approval.artifactId ? (await db.artifact.findUnique({ where: { id: approval.artifactId } }))?.version ?? null : null;
  await transitionStep(step.id, "liberada", human, { releasedVersion: latestVersion }, `Liberada por ${actor.name}${latestVersion ? `, versão ${latestVersion}` : ""}`);
  step = await transitionStep(step.id, "executando", agentActor(step.agentCode, agentName(step.agentCode)));
  const instance = await db.flowInstance.findUniqueOrThrow({ where: { id: step.flowInstanceId } });
  const script = stepScript(instance, step);
  if (script.onRelease) {
    const ctx = await buildCtx(step);
    ctx.tools = ctx.tools.with({ approvalId: approval.id });
    await script.onRelease(ctx);
    await saveVars(step, ctx);
  }
  await completeStep(step.id, actor.id);
}

registerContinuation("flow.step", onFlowDecision);

async function completeStep(stepId: string, continuationFor: string | null): Promise<void> {
  const step = await transitionStep(stepId, "entregue", agentActor("xerife", "Xerife"), {}, "O Xerife fechou a etapa com artefato, fontes e custo");
  const at = await now();
  const run = await db.agentRun.findFirst({ where: { stepId }, orderBy: { startedAt: "desc" } });
  if (run) {
    const base = 5200 + step.order * 700;
    const out = 1300 + step.order * 160;
    const cost = estimateCostCents(base, out);
    await db.agentRun.update({ where: { id: run.id }, data: { status: "concluido", finishedAt: at, tokensIn: { increment: base }, tokensOut: { increment: out }, costCents: { increment: cost }, confidence: 0.86 } });
    await db.matter.update({ where: { id: step.matterId }, data: { aiCostCents: { increment: cost } } });
    const count = await db.agentStep.count({ where: { runId: run.id } });
    await db.agentStep.create({ data: { runId: run.id, index: count, type: "deliver", title: "Entregar e registrar no painel", detail: step.deliverable, payload: {}, durationMs: 600, at } });
  }
  const instance = await db.flowInstance.findUniqueOrThrow({ where: { id: step.flowInstanceId } });
  const next = await db.stepExecution.findFirst({ where: { flowInstanceId: instance.id, order: step.order + 1 } });
  const script = stepScript(instance, step);
  const ctx = await buildCtx(step);

  // Mensagem de bastão em uma linha: onde a demanda está.
  const line = next ? `Etapa ${next.order} de 7 · ${STAGE_GERUND[next.stage as Stage]}` : "Etapa 7 de 7 · Concluída";
  const detail = next ? `${agentName(step.agentCode)} entregou · ${agentName(next.agentCode)} trabalhando` : `${agentName(step.agentCode)} entregou · fluxo encerrado`;
  await deliver({
    personId: ctx.approverPersonId,
    kind: "bastao",
    authorAgent: "xerife",
    body: line,
    cards: [{ type: "etapa", title: line, lines: [String(next?.order ?? 8), detail], href: `/demandas/${step.matterId}` }],
    matterId: step.matterId,
    stepId,
    continuation: true,
  });
  if (script.bastao) {
    await deliver({ personId: ctx.approverPersonId, kind: "relato", authorAgent: "xerife", body: resolveText(script.bastao, ctx), matterId: step.matterId, stepId, continuation: true });
  }

  if (next) {
    if (next.approverSeatCode !== step.approverSeatCode) {
      const nextApprover = await approverFor(next);
      if (nextApprover.id !== ctx.approverPersonId) {
        await deliver({
          personId: nextApprover.id,
          kind: "relato",
          authorAgent: "xerife",
          body: `A demanda ${ctx.matter.code} (${ctx.matter.title}) chegou até a etapa de ${STAGE_LABEL[next.stage as Stage].toLowerCase()}. ${agentName(next.agentCode)} está trabalhando e a liberação será sua.`,
          matterId: step.matterId,
          continuation: false,
        });
      }
    }
    await startStep(next.id, continuationFor);
    return;
  }
  await completeFlow(instance, ctx, continuationFor);
}

async function completeFlow(instance: FlowInstance, ctx: ScriptCtx, continuationFor: string | null) {
  const script = scriptFor(instance);
  await db.flowInstance.update({ where: { id: instance.id }, data: { status: "concluido" } });
  await new Toolbelt({ agentCode: "xerife", matterId: ctx.matter.id, reason: "Fluxo concluído: demanda fechada no painel" }).call("panel.update", {
    kind: "matter",
    matterId: ctx.matter.id,
    patch: { stage: "concluida", status: "concluida", closedAt: await now() },
  });
  await emit("flow.completed", { actor: "xerife", matterId: ctx.matter.id, payload: { flowInstanceId: instance.id } });
  if (script) {
    const c = await buildCtx(await db.stepExecution.findFirstOrThrow({ where: { flowInstanceId: instance.id, order: 7 } }));
    c.tools = new Toolbelt({ agentCode: "xerife", matterId: ctx.matter.id, reason: "Pós-entrega da demanda" });
    await script.completion.work?.(c);
    await saveVars(c.step, c);
    const actions: MessageAction[] = (script.completion.actions ?? []).map((a, i) => ({ id: `a${i + 1}`, label: a.label, intent: a.intent, href: hrefFor(a, c), primary: i === 0 }));
    await deliver({ personId: c.approverPersonId, kind: "confirmacao", authorAgent: "xerife", body: resolveText(script.completion.message, c), actions, matterId: ctx.matter.id, continuation: continuationFor === c.approverPersonId });
  }
}

// ───────── Comandos do humano sobre o fluxo ─────────

export async function activeStep(matterId: string): Promise<StepExecution | null> {
  return db.stepExecution.findFirst({
    where: { matterId, status: { in: ["trabalhando", "pedindo_liberacao", "liberada", "executando", "devolvida", "bloqueada", "pausada"] } },
    orderBy: { order: "asc" },
  });
}

export async function pauseMatter(matterId: string, until: Date, actor: Actor): Promise<void> {
  const before = await db.matter.findUniqueOrThrow({ where: { id: matterId } });
  await db.matter.update({ where: { id: matterId }, data: { pausedUntil: until } });
  await audit({ actor, action: "matter.paused", entity: "Matter", entityId: matterId, matterId, before: { pausedUntil: before.pausedUntil }, after: { pausedUntil: until }, reason: `Pausa até ${fmtDate(until)}`, channel: "whatsapp" });
  const step = await activeStep(matterId);
  if (step && (step.status === "trabalhando" || step.status === "pedindo_liberacao")) {
    await db.flowInstance.update({ where: { id: step.flowInstanceId }, data: { vars: { ...((await db.flowInstance.findUniqueOrThrow({ where: { id: step.flowInstanceId } })).vars as object), pausedFrom: step.status } } });
    await transitionStep(step.id, "pausada", actor, { pausedUntil: until }, `Pausada por ${actor.name}`);
    await db.agentRun.updateMany({ where: { stepId: step.id, status: { in: ["trabalhando", "aguardando"] } }, data: { status: "pausado" } });
  }
}

export async function resumeDuePauses(): Promise<number> {
  const at = await now();
  const steps = await db.stepExecution.findMany({ where: { status: "pausada", pausedUntil: { lte: at } } });
  for (const s of steps) {
    const instance = await db.flowInstance.findUniqueOrThrow({ where: { id: s.flowInstanceId } });
    const from = (((instance.vars ?? {}) as Record<string, unknown>).pausedFrom as StepStatus) ?? "trabalhando";
    await db.matter.update({ where: { id: s.matterId }, data: { pausedUntil: null } });
    const resumed = await transitionStep(s.id, from === "pedindo_liberacao" ? "pedindo_liberacao" : "trabalhando", agentActor("xerife", "Xerife"), { pausedUntil: null }, "Fim da pausa");
    await db.agentRun.updateMany({ where: { stepId: s.id, status: "pausado" }, data: { status: from === "pedindo_liberacao" ? "aguardando" : "trabalhando" } });
    if (resumed.status === "trabalhando") await scheduleWork(resumed, resumed.phase, null);
  }
  return steps.length;
}

export async function cancelActiveStep(matterId: string, actor: Actor, reason: string): Promise<StepExecution | null> {
  const step = await activeStep(matterId);
  if (!step) return null;
  if (step.approvalId) {
    await db.approval.updateMany({ where: { id: step.approvalId, status: "pendente" }, data: { status: "rejeitada", decision: "cancel", comment: reason, decidedBy: actor.id, decidedAt: await now() } });
    await db.conversationMessage.updateMany({ where: { approvalId: step.approvalId, state: "pendente" }, data: { state: "cancelada" } });
  }
  const cancelled = await transitionStep(step.id, step.status === "liberada" || step.status === "executando" || step.status === "devolvida" ? "bloqueada" : "cancelada", actor, { instruction: reason }, `Cancelada por ${actor.name}: ${reason}`);
  if (cancelled.status === "bloqueada") await transitionStep(step.id, "cancelada", actor, {}, reason);
  await db.agentRun.updateMany({ where: { stepId: step.id, status: { notIn: ["concluido"] } }, data: { status: "cancelado", finishedAt: await now() } });
  await db.flowInstance.update({ where: { id: step.flowInstanceId }, data: { status: "interrompido" } });
  return cancelled;
}

export async function reassignActiveStep(matterId: string, toPersonId: string, actor: Actor): Promise<{ step: StepExecution; agent: string } | null> {
  const step = await activeStep(matterId);
  if (!step) return null;
  const person = await db.person.findUniqueOrThrow({ where: { id: toPersonId }, include: { seat: true } });
  const agentCode = AGENT_BY_CODE[person.seat.code] ? person.seat.code : step.agentCode;
  const updated = await db.stepExecution.update({ where: { id: step.id }, data: { agentCode } });
  await db.task.updateMany({ where: { matterId, assigneeAgentCode: step.agentCode, status: { not: "concluida" } }, data: { assigneeSeatId: person.seat.code, assigneeAgentCode: agentCode } });
  await audit({ actor, action: "handoff.assigned", entity: "StepExecution", entityId: step.id, matterId, before: { agentCode: step.agentCode }, after: { agentCode, person: person.name }, reason: `Etapa redistribuída para ${person.name}`, channel: "whatsapp" });
  await emit("handoff.assigned", { actor: actor.id, matterId, stepId: step.id, payload: { to: person.id, agentCode } });
  return { step: updated, agent: agentName(agentCode) };
}

export async function matterStatusText(matterId: string): Promise<string> {
  const matter = await db.matter.findUniqueOrThrow({ where: { id: matterId } });
  const client = await db.client.findUniqueOrThrow({ where: { id: matter.clientId } });
  const step = await activeStep(matterId);
  const lastDone = await db.stepExecution.findFirst({ where: { matterId, status: "entregue" }, orderBy: { order: "desc" } });
  const deadline = await db.deadline.findFirst({ where: { matterId, status: { not: "cumprido" } }, orderBy: { dueAt: "asc" } });
  const at = await now();
  const parts = [`${matter.code}, ${client.name}: ${matter.title}.`];
  if (matter.status === "concluida") parts.push("Fluxo concluído.");
  else if (step) parts.push(`Etapa ${step.order} de 7, ${STAGE_LABEL[step.stage as Stage].toLowerCase()}, com ${agentName(step.agentCode)} (${step.status.replace("_", " ")}).`);
  if (lastDone) parts.push(`Último passo: ${lastDone.deliverable.toLowerCase()}.`);
  if (deadline) parts.push(`Próximo prazo: ${deadline.title.toLowerCase()} em ${fmtDate(deadline.dueAt)}, daqui a ${daysBetween(at, deadline.dueAt)} dias.`);
  if (matter.pausedUntil && matter.pausedUntil > at) parts.push(`Pausada até ${fmtDate(matter.pausedUntil)}.`);
  return parts.join(" ").slice(0, 900);
}

export async function explainText(matterId: string): Promise<{ body: string; cards: MessageCard[] }> {
  const run = await db.agentRun.findFirst({ where: { matterId }, orderBy: { startedAt: "desc" }, include: { steps: { orderBy: { index: "asc" } } } });
  const art = await db.artifact.findFirst({ where: { matterId }, orderBy: { createdAt: "desc" } });
  if (!run) return { body: "Ainda não há trabalho de agente registrado nesta demanda.", cards: [] };
  const steps = run.steps.slice(0, 5).map((s, i) => `${i + 1}) ${s.title}${s.detail ? ` (${s.detail.slice(0, 50)})` : ""}`);
  const sources = (art?.sources as Array<{ label: string }> | undefined)?.map((s) => s.label).slice(0, 4) ?? [];
  const body = [`${agentName(run.agentCode)} chegou a isso em ${run.steps.length} passos: ${steps.join("; ")}.`, sources.length ? `Fontes: ${sources.join("; ")}.` : "", run.summary ? `Trecho do raciocínio registrado: "${run.summary.slice(0, 180)}"` : ""]
    .filter(Boolean)
    .join(" ")
    .slice(0, 900);
  return { body, cards: [{ type: "contexto", title: "Passos e fontes", lines: [`Run ${run.id.slice(-6)} · ${run.model}`, `${run.steps.length} passos registrados`, `${sources.length} fontes`, `Custo estimado R$ ${(run.costCents / 100).toFixed(2).replace(".", ",")}`], href: `/demandas/${matterId}?aba=analise` }] };
}

export type { Approval };
