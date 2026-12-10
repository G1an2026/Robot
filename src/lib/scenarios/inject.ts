import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { audit, agentActor, type Actor } from "@/lib/audit";
import { emit } from "@/lib/events/bus";
import { emitToConversation } from "@/lib/channels/web";
import { startFlow } from "@/lib/flow/runtime";
import { sanitizeUntrusted } from "@/lib/agents/tools";
import { SCENARIOS } from "./index";

// Injeção de cenários (seção 7). Cada cenário de fluxo começa por um evento externo simulado:
// um e-mail que chega. A demanda volta ao estado de recebida para a demonstração poder ser repetida.

const INBOUND: Record<string, { from: string; to: string; subject: string; body: string; clientKey: string }> = {
  A: {
    from: "mariana.lopes@nordestealimentos.com.br",
    to: "contratos@weunfold.demo",
    subject: "Minuta atualizada · cláusula 8.2",
    body:
      "Olá, Rafael. Segue a minuta v3 que recebemos do fornecedor. Peço atenção à cláusula 8.2, de renovação automática: o fornecedor quer manter o aviso de 90 dias e aceitar e-mail como forma de aviso. Consegue me dar um retorno até amanhã? Obrigada, Mariana.",
    clientKey: "nordeste",
  },
};

/** Volta a demanda ao começo: fluxo, artefatos, pedidos e conversa ligados a ela. Ato de demonstração, auditado. */
export async function resetMatter(matterId: string, actor: Actor): Promise<void> {
  const matter = await db.matter.findUniqueOrThrow({ where: { id: matterId } });
  const instance = await db.flowInstance.findUnique({ where: { matterId } });
  if (instance) {
    const stepIds = new Set((await db.stepExecution.findMany({ where: { flowInstanceId: instance.id }, select: { id: true } })).map((s) => s.id));
    const pending = await db.job.findMany({ where: { status: "pendente" } });
    const stale = pending.filter((j) => stepIds.has(String((j.payload as { stepId?: string }).stepId)));
    await db.job.updateMany({ where: { id: { in: stale.map((j) => j.id) } }, data: { status: "cancelado" } });
    await db.stepExecution.deleteMany({ where: { flowInstanceId: instance.id } });
    await db.flowInstance.delete({ where: { id: instance.id } });
  }
  const runs = await db.agentRun.findMany({ where: { matterId }, select: { id: true } });
  await db.agentStep.deleteMany({ where: { runId: { in: runs.map((r) => r.id) } } });
  await db.agentRun.deleteMany({ where: { matterId } });
  await db.approval.deleteMany({ where: { matterId } });
  await db.artifact.deleteMany({ where: { matterId } });
  await db.message.deleteMany({ where: { matterId } });
  await db.task.deleteMany({ where: { matterId } });
  await db.deadline.deleteMany({ where: { matterId, type: "contratual" } });
  const convs = await db.conversationMessage.findMany({ where: { matterId }, select: { conversationId: true }, distinct: ["conversationId"] });
  await db.conversationMessage.deleteMany({ where: { matterId } });
  await db.matter.update({ where: { id: matterId }, data: { stage: "receber", status: "ativa", closedAt: null, pausedUntil: null } });
  await audit({
    actor,
    action: "demo.matter_reset",
    entity: "Matter",
    entityId: matterId,
    matterId,
    before: { stage: matter.stage, status: matter.status },
    after: { stage: "receber", status: "ativa" },
    reason: "Demonstração: demanda reiniciada para repetir o cenário",
  });
  for (const c of convs) emitToConversation(c.conversationId, "conversation.reset", { matterId });
}

/** Cenário de fluxo: chega o e-mail, o Xerife abre a demanda e instancia o fluxo. */
export async function injectFlowScenario(code: string, actor: Actor): Promise<{ matterId: string }> {
  const script = SCENARIOS[code];
  const inbound = INBOUND[code];
  if (!script || !inbound) throw new Error(`Cenário ${code} não tem roteiro de fluxo.`);
  const matter = await db.matter.findUniqueOrThrow({ where: { code: script.matterCode } });
  await resetMatter(matter.id, actor);

  const at = await now();
  const clean = sanitizeUntrusted(inbound.body);
  const email = await db.message.create({
    data: {
      direction: "in",
      channel: "email",
      fromAddr: inbound.from,
      toAddr: inbound.to,
      subject: inbound.subject,
      body: clean.text,
      receivedAt: at,
      status: "recebido",
      urgency: "normal",
      matterId: matter.id,
      clientId: matter.clientId,
      flagged: clean.flagged,
      createdByAgent: "xerife",
    },
  });
  await audit({ actor: agentActor("xerife", "Xerife"), action: "mail.received", entity: "Message", entityId: email.id, matterId: matter.id, after: { from: inbound.from, subject: inbound.subject }, reason: "E-mail do cliente lido pelo Xerife", channel: "email" });
  await emit("matter.created", { actor: "xerife", matterId: matter.id, payload: { scenario: code, emailId: email.id } });

  const approver = await db.person.findUniqueOrThrow({ where: { id: `person_${script.approverKey}` } });
  await startFlow({ matterId: matter.id, flowCode: script.flowCode, scenario: code, approverPersonId: approver.id, vars: { emailId: email.id }, by: actor.id });
  return { matterId: matter.id };
}

/** Ponto único de injeção usado pela página de demonstração. */
export async function injectScenario(code: string, actor: Actor): Promise<{ matterId?: string; conversationId?: string }> {
  if (SCENARIOS[code]) {
    const r = await injectFlowScenario(code, actor);
    const script = SCENARIOS[code];
    const conv = await db.conversation.findUnique({ where: { personId: `person_${script.approverKey}` } });
    return { ...r, conversationId: conv?.id };
  }
  throw new Error(`O cenário ${code} ainda não está disponível.`);
}
