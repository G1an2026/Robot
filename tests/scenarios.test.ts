import { beforeEach, describe, expect, it } from "vitest";
import { seedDatabase } from "@/lib/seed";
import { resetClock, advance } from "@/lib/clock";
import { db } from "@/lib/db";
import { loadPersonCtx, type PersonCtx } from "@/lib/auth/rbac";
import { verifyChain } from "@/lib/audit";
import { decide } from "@/lib/approvals";
import { handleAction, handleText } from "@/lib/conversation/engine";
import { injectScenario, F_TEXT } from "@/lib/scenarios/inject";
import { scan } from "@/lib/watchdog";
import type { MessageAction } from "@/lib/domain";
import "@/lib/boot";

// Cenários B a F e o monitor contínuo, ponta a ponta, com o relógio congelado (DEMO_SPEED=0).

const people: Record<string, PersonCtx> = {};

async function person(key: string): Promise<PersonCtx> {
  people[key] ??= (await loadPersonCtx(`person_${key}`))!;
  return people[key];
}

async function pendingOf(key: string) {
  const conv = await db.conversation.findUniqueOrThrow({ where: { personId: `person_${key}` } });
  const m = await db.conversationMessage.findFirst({ where: { conversationId: conv.id, state: "pendente" }, orderBy: { at: "desc" } });
  return m ? { msg: m, actions: m.actions as unknown as MessageAction[] } : null;
}

async function tap(key: string, label: string, comment?: string) {
  const p = await pendingOf(key);
  expect(p, `${key} deveria ter um pedido pendente para "${label}"`).not.toBeNull();
  const a = p!.actions.find((x) => x.label === label);
  expect(a, `botão "${label}" em "${p!.msg.body.slice(0, 80)}"`).toBeDefined();
  const r = await handleAction(await person(key), { messageId: p!.msg.id, actionId: a!.id, comment });
  expect(r.ok).toBe(true);
  return p!.msg;
}

async function clearPending(key: string) {
  // Abre espaço na conversa: o monitor do seed pode ter deixado pedidos para a pessoa.
  for (let i = 0; i < 10; i++) {
    const p = await pendingOf(key);
    if (!p?.msg.approvalId) return;
    await decide({ approvalId: p.msg.approvalId, decision: "reject", actor: await person(key), comment: "teste" });
  }
}

beforeEach(async () => {
  await seedDatabase();
  await resetClock();
  for (const k of Object.keys(people)) delete people[k];
});

const demo = async () => {
  const h = await person("helena");
  return { type: "humano" as const, id: h.id, name: h.name };
};

describe("cenário B · notificação trabalhista", () => {
  it("risco alto confirmado, provisão, risco coletivo e envio com aprovação nominal", async () => {
    await clearPending("rafael");
    await injectScenario("B", await demo());
    const first = await pendingOf("rafael");
    expect(first?.msg.authorId).toBe("intake");
    expect(first?.msg.body).toContain("risco alto");
    expect(first?.actions.length).toBeLessThanOrEqual(3);

    await tap("rafael", "Confirmar risco");
    const provisao = await db.expense.findFirst({ where: { supplier: { contains: "EI-2026-0143" } } });
    expect(provisao?.amountCents).toBe(9_500_000);

    await tap("rafael", "Registrar e seguir");
    const risk = await db.complianceRisk.findFirst({ where: { title: { contains: "ação coletiva" } } });
    expect(risk?.level).toBe("alto");

    await tap("rafael", "Mandar para revisão");
    const draft = await db.message.findFirst({ where: { toAddr: "joana.ribeiro@correio.demo" } });
    expect(draft?.status).toBe("rascunho");

    await tap("rafael", "Aprovar e enviar");
    const sent = await db.message.findUniqueOrThrow({ where: { id: draft!.id } });
    expect(sent.status).toBe("enviado");
    const send = await db.auditEvent.findFirst({ where: { action: "mail.send", entityId: draft!.id } });
    expect((send?.after as { releasedBy?: string }).releasedBy).toBe("person_rafael");
    const matter = await db.matter.findUniqueOrThrow({ where: { code: "EI-2026-0143" } });
    expect(matter.status).toBe("concluida");
  });
});

describe("cenário D · LGPD com aprovação da sócia", () => {
  it("sinaliza a instrução embutida e só a Helena aprova o aditivo", async () => {
    await clearPending("rafael");
    await clearPending("helena");
    await injectScenario("D", await demo());
    const triagem = await pendingOf("rafael");
    expect(triagem?.msg.authorId).toBe("compliance");
    expect(triagem?.msg.body).toContain("ignorei e sinalizei");
    const flagged = await db.auditEvent.findFirst({ where: { action: "guardrail.injection_flagged" } });
    expect(flagged).not.toBeNull();

    await tap("rafael", "Confirmar risco");
    await tap("rafael", "Liberar redação");
    expect(await db.complianceRisk.findFirst({ where: { title: { contains: "sem DPA" } } })).not.toBeNull();
    expect(await db.deadline.findFirst({ where: { title: "Assinatura do aditivo de DPA" } })).not.toBeNull();

    // A aprovação final vai para a sócia; o advogado não tem alçada.
    const final = await pendingOf("helena");
    expect(final?.msg.body).toContain("aditivo");
    const approval = await db.approval.findUniqueOrThrow({ where: { id: final!.msg.approvalId! } });
    expect(approval.requiredSeatCode).toBe("gestao");
    await expect(decide({ approvalId: approval.id, decision: "approve", actor: await person("rafael") })).rejects.toThrow();

    await tap("helena", "Aprovar aditivo");
    const aditivo = await db.artifact.findFirst({ where: { lineage: "aditivo_EI-2026-0144" }, orderBy: { version: "desc" } });
    expect(aditivo?.status).toBe("aprovado");
    expect(aditivo?.approvedBy).toBe("Helena Prado");
  });
});

describe("cenário C · carteira e caixa", () => {
  it("três cobranças em tons diferentes, alçada de R$ 15 mil no código", async () => {
    await clearPending("paulo");
    await clearPending("helena");
    await injectScenario("C", await demo());
    const offer = await pendingOf("paulo");
    expect(offer?.msg.body).toContain("9 faturas vencidas");
    expect(offer?.msg.body).toContain("187.400");

    await tap("paulo", "Preparar cobranças");
    const approvals = await db.approval.findMany({ where: { continuation: "invoices.send" } });
    expect(approvals).toHaveLength(3);
    const tones = approvals.map((a) => (a.payload as { tone: string }).tone).sort();
    expect(tones).toEqual(["cordial", "firme", "formal"]);
    const above = approvals.filter((a) => (a.payload as { amountCents: number }).amountCents > 1_500_000);
    expect(above).toHaveLength(2);
    expect(above.every((a) => a.requiredSeatCode === "gestao")).toBe(true);

    // O Financeiro não aprova acima da alçada, mesmo que tente.
    await expect(decide({ approvalId: above[0].id, decision: "approve", actor: await person("paulo") })).rejects.toThrow();

    // A cobrança dentro da alçada sai com a aprovação do Paulo.
    await tap("paulo", "Aprovar e enviar");
    const sent = await db.invoice.findMany({ where: { collectionStatus: "enviada" } });
    expect(sent).toHaveLength(1);
    expect(sent[0].amountCents).toBeLessThanOrEqual(1_500_000);
    const tasks = await db.task.findMany({ where: { title: { startsWith: "Cobrança WU-" } } });
    expect(tasks).toHaveLength(3);
  });
});

describe("cenário E · relatório mensal", () => {
  it("só publica no portal depois da aprovação do advogado", async () => {
    await clearPending("rafael");
    await injectScenario("E", await demo());
    const req = await pendingOf("rafael");
    expect(req?.actions.map((a) => a.label)).toEqual(["Publicar no portal", "Ler relatório", "Ajustar"]);
    const art = await db.artifact.findUniqueOrThrow({ where: { id: (await db.approval.findUniqueOrThrow({ where: { id: req!.msg.approvalId! } })).artifactId! } });
    expect(art.status).toBe("rascunho");
    await tap("rafael", "Publicar no portal");
    const published = await db.artifact.findUniqueOrThrow({ where: { id: art.id } });
    expect(published.status).toBe("publicado");
    expect(published.approvedBy).toBe("Rafael Nogueira");
  });
});

describe("cenário F · mudança de prazo pela conversa", () => {
  it("a Helena fala com o agente e o painel muda porque o agente mudou", async () => {
    await clearPending("helena");
    const r = await injectScenario("F", await demo());
    expect(r.href).toContain("texto=");
    await handleText(await person("helena"), { text: F_TEXT });
    const ask = await pendingOf("helena");
    expect(ask?.msg.body).toContain("15/03/2027");
    await tap("helena", "Confirmar");
    const d = await db.deadline.findFirstOrThrow({ where: { matterId: "matter_EI-2026-0142", title: { startsWith: "Aviso prévio" } } });
    expect(d.dueAt.toISOString().slice(0, 10)).toBe("2027-03-15");
    const upd = await db.auditEvent.findFirst({ where: { action: "deadline.update", entityId: d.id } });
    expect((upd?.after as { releasedBy?: string }).releasedBy).toBe("person_helena");
    expect(await db.appointment.findFirst({ where: { title: { startsWith: "Prazo: Aviso" } } })).not.toBeNull();
  });
});

describe("monitor contínuo", () => {
  it("cria FollowUps auditados, respeita um pedido por pessoa e não repete", async () => {
    const first = await scan();
    expect(first.created).toBeGreaterThan(0);
    const fus = await db.followUp.findMany();
    const reasons = new Set(fus.map((f) => f.reason));
    expect(reasons).toContain("Fatura vencida");
    expect(reasons).toContain("Cliente sem contato há mais de 30 dias");
    expect(reasons).toContain("Contrato com aviso em 90 dias");
    expect(reasons).toContain("Etapa parada além do SLA");
    expect(await db.auditEvent.count({ where: { action: "followup.created" } })).toBe(first.created);

    // Um pedido pendente por pessoa: o resto espera a vez.
    const convs = await db.conversation.findMany();
    for (const c of convs) {
      expect(await db.conversationMessage.count({ where: { conversationId: c.id, state: "pendente" } })).toBeLessThanOrEqual(1);
    }
    const again = await scan();
    expect(again.created).toBe(0);
  });

  it("lembra depois de 2 horas e escala ao substituto depois de 8", async () => {
    await clearPending("rafael");
    await injectScenario("E", await demo());
    await advance(150);
    await scan();
    expect(await db.followUp.findFirst({ where: { key: { startsWith: "lembrete:" } } })).not.toBeNull();
    await advance(8 * 60);
    await scan();
    const esc = await db.followUp.findFirst({ where: { key: { startsWith: "escala:" }, detail: { contains: "Rafael" } } });
    expect(esc?.targetPersonId).toBe("person_helena");
  });

  it("fecha o acompanhamento quando a condição desaparece", async () => {
    await scan();
    const fu = await db.followUp.findFirstOrThrow({ where: { key: { startsWith: "contato:" }, status: "aberto" } });
    const client = fu.key.split(":")[1];
    await db.client.update({ where: { id: client }, data: { lastContactAt: new Date("2026-12-10T12:00:00-03:00") } });
    await scan();
    const closed = await db.followUp.findUniqueOrThrow({ where: { id: fu.id } });
    expect(closed.status).toBe("resolvido");
    expect((await verifyChain()).ok).toBe(true);
  });
});
