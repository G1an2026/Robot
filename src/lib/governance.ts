import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit, type Actor } from "@/lib/audit";
import { emit } from "@/lib/events/bus";
import { assertCan, type PersonCtx } from "@/lib/auth/rbac";
import { AGENT_BY_CODE } from "@/lib/agents/definitions";
import { RELEASE_REQUIRED, TOOL_NAMES, type ToolName } from "@/lib/agents/tool-names";

// Governança (seção 2, item 10): a única escrita humana direta do produto. Toda mudança exige
// permissão de governança, motivo escrito, auditoria com antes e depois e evento.

export class GovernanceError extends Error {}

const SEAT_CLASSES = ["estagiario", "controladoria", "especialista", "especialista_senior", "advogado", "coordenacao", "financeiro", "compliance", "secretaria", "administracao", "socio", "orquestracao", "conhecimento"] as const;
export type SeatClass = (typeof SEAT_CLASSES)[number];

export const SEAT_CLASS_LABEL: Record<string, string> = {
  estagiario: "Estagiário",
  controladoria: "Controladoria",
  especialista: "Especialista",
  especialista_senior: "Especialista sênior",
  advogado: "Advogado",
  coordenacao: "Coordenação",
  financeiro: "Financeiro",
  compliance: "Compliance",
  secretaria: "Secretaria",
  administracao: "Administração",
  socio: "Sócio",
  orquestracao: "Orquestração",
  conhecimento: "Conhecimento",
};

export const DELEGATION_LABEL: Record<number, string> = {
  0: "L0 · só observa",
  1: "L1 · sugere",
  2: "L2 · prepara e pede liberação",
  3: "L3 · executa no bastidor",
  4: "L4 · executa e relata",
};

function human(p: PersonCtx): Actor {
  return { type: "humano", id: p.id, name: p.name };
}

function requireReason(reason: string): string {
  const r = reason.trim();
  if (r.length < 8) throw new GovernanceError("Escreva o motivo da mudança (pelo menos 8 caracteres). Ele fica na auditoria.");
  return r.slice(0, 300);
}

/** Nível de delegação de um agente. Atos externos continuam atrás de portão em qualquer nível. */
export async function changeDelegation(actor: PersonCtx, agentCode: string, level: number, reason: string): Promise<void> {
  assertCan(actor, "delegation.change");
  const why = requireReason(reason);
  if (!Number.isInteger(level) || level < 0 || level > 4) throw new GovernanceError("O nível vai de L0 a L4.");
  const before = await db.delegationSetting.findFirst({ where: { agentCode } });
  if (!before) throw new GovernanceError("Agente sem configuração de delegação.");
  if (before.level === level) throw new GovernanceError("O agente já está nesse nível.");
  const row = await db.delegationSetting.update({ where: { id: before.id }, data: { level, updatedBy: actor.name, reason: why } });
  await audit({ actor: human(actor), action: "governance.delegation_changed", entity: "DelegationSetting", entityId: row.id, before: { agentCode, level: before.level }, after: { agentCode, level }, reason: why, channel: "web" });
  await emit("governance.changed", { actor: actor.id, payload: { kind: "delegation", agentCode, level } });
}

/** Regra da matriz de alçadas. A alçada de cobrança também atualiza o limite do assento financeiro, que o RBAC usa. */
export async function updateAuthorityRule(actor: PersonCtx, act: string, input: { limitCents: number | null; approverSeats: string[]; rule: string }, reason: string): Promise<void> {
  assertCan(actor, "authority.change");
  const why = requireReason(reason);
  const before = await db.authorityRule.findUnique({ where: { act } });
  if (!before) throw new GovernanceError("Regra de alçada desconhecida.");
  const seats = await db.seat.findMany({ where: { code: { in: input.approverSeats } } });
  if (seats.length === 0) throw new GovernanceError("Escolha pelo menos um assento que aprova.");
  if (input.limitCents !== null && (!Number.isFinite(input.limitCents) || input.limitCents < 0)) throw new GovernanceError("Limite inválido.");
  const row = await db.authorityRule.update({
    where: { act },
    data: { limitCents: input.limitCents, approverSeats: seats.map((s) => s.code) as Prisma.InputJsonValue, rule: input.rule.trim().slice(0, 120) || before.rule },
  });
  await audit({
    actor: human(actor),
    action: "governance.authority_changed",
    entity: "AuthorityRule",
    entityId: row.id,
    before: { approverSeats: before.approverSeats, limitCents: before.limitCents, rule: before.rule },
    after: { approverSeats: row.approverSeats, limitCents: row.limitCents, rule: row.rule },
    reason: why,
    channel: "web",
  });
  if (act === "invoice" && input.limitCents !== null) {
    const seat = await db.seat.findUniqueOrThrow({ where: { code: "financeiro" } });
    await db.seat.update({ where: { id: seat.id }, data: { approvalLimitCents: input.limitCents } });
    await audit({ actor: human(actor), action: "governance.seat_limit_changed", entity: "Seat", entityId: seat.id, before: { approvalLimitCents: seat.approvalLimitCents }, after: { approvalLimitCents: input.limitCents }, reason: `Acompanha a alçada de cobrança: ${why}`, channel: "web" });
  }
  await emit("governance.changed", { actor: actor.id, payload: { kind: "authority", act } });
}

export interface NewSeatInput {
  code: string;
  name: string;
  seatClass: string;
  substituteSeatCode: string;
  approvalLimitCents: number;
  templateAgent: string;
  agentName: string;
  mission: string;
  tools: string[];
  delegation: number;
  reason: string;
}

/** Assistente de três passos: assento, agente a partir de um modelo, limites. Nasce vago, em modo assistido. */
export async function createSeatAndAgent(actor: PersonCtx, input: NewSeatInput): Promise<{ seatCode: string }> {
  assertCan(actor, "governance.write");
  const why = requireReason(input.reason);
  const code = (input.code.trim() || input.name)
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  if (code.length < 3) throw new GovernanceError("O código do assento precisa de pelo menos 3 letras.");
  if (await db.seat.findUnique({ where: { code } })) throw new GovernanceError(`Já existe o assento ${code}.`);
  if (!SEAT_CLASSES.includes(input.seatClass as SeatClass)) throw new GovernanceError("Classe de assento desconhecida.");
  const name = input.name.trim();
  if (name.length < 3) throw new GovernanceError("Dê um nome ao assento.");
  const substitute = await db.seat.findUnique({ where: { code: input.substituteSeatCode } });
  if (!substitute) throw new GovernanceError("Escolha o assento que cobre este enquanto estiver vago.");
  const template = AGENT_BY_CODE[input.templateAgent];
  if (!template) throw new GovernanceError("Escolha um agente modelo.");
  // O novo agente só pode ter ferramentas que o modelo já tem: a governança não amplia o catálogo.
  const tools = input.tools.filter((t): t is ToolName => (TOOL_NAMES as readonly string[]).includes(t) && template.tools.includes(t as ToolName));
  if (tools.length === 0) throw new GovernanceError("Escolha pelo menos uma ferramenta do modelo.");
  const level = Math.min(4, Math.max(0, Math.round(input.delegation)));
  const mission = input.mission.trim() || template.mission;
  const agentName = input.agentName.trim() || name;

  const seat = await db.seat.create({
    data: { code, name, class: input.seatClass, delegationDefault: level, approvalLimitCents: Math.max(0, Math.round(input.approvalLimitCents)), substituteSeatId: substitute.id, status: "vago", createdBySeat: actor.seatCode },
  });
  const agent = await db.agentDefinition.create({
    data: {
      code,
      name: agentName,
      seatCode: code,
      mission,
      universes: template.universes,
      promptVersion: "v1.0",
      tools,
      guardrails: template.guardrails,
      speaksWhen: template.speaksWhen,
      escalatesTo: [substitute.code, ...template.escalatesTo.filter((s) => s !== substitute.code)].slice(0, 3),
      defaultDelegation: level,
      status: "modo assistido",
    },
  });
  await db.delegationSetting.create({ data: { seatCode: code, agentCode: code, level, updatedBy: actor.name, reason: why } });
  await audit({
    actor: human(actor),
    action: "governance.seat_created",
    entity: "Seat",
    entityId: seat.id,
    after: { code, name, class: input.seatClass, substitute: substitute.code, approvalLimitCents: seat.approvalLimitCents, status: "vago" },
    reason: why,
    channel: "web",
  });
  await audit({
    actor: human(actor),
    action: "governance.agent_created",
    entity: "AgentDefinition",
    entityId: agent.id,
    after: { code, name: agentName, template: template.code, tools, releaseRequired: tools.filter((t) => RELEASE_REQUIRED.has(t)), delegation: level },
    reason: why,
    channel: "web",
  });
  await emit("governance.changed", { actor: actor.id, payload: { kind: "seat", seatCode: code } });
  return { seatCode: code };
}
