import { beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "@/lib/seed";
import { resetClock } from "@/lib/clock";
import { db } from "@/lib/db";
import { loadPersonCtx, type PersonCtx } from "@/lib/auth/rbac";
import { verifyChain } from "@/lib/audit";
import { handleAction, handleText } from "@/lib/conversation/engine";
import { injectScenario } from "@/lib/scenarios/inject";
import type { MessageAction } from "@/lib/domain";
import "@/lib/boot";

// Cenário A ponta a ponta: e-mail da Mariana até a resposta enviada com a aprovação nominal do Rafael.

let rafael: PersonCtx;
let convId: string;

async function pending() {
  const m = await db.conversationMessage.findFirst({ where: { conversationId: convId, state: "pendente" }, orderBy: { at: "desc" } });
  expect(m, "deveria haver um pedido pendente").not.toBeNull();
  return { msg: m!, actions: m!.actions as unknown as MessageAction[] };
}

async function tap(label: string, comment?: string) {
  const { msg, actions } = await pending();
  const a = actions.find((x) => x.label === label);
  expect(a, `botão "${label}" em "${msg.body.slice(0, 60)}"`).toBeDefined();
  const r = await handleAction(rafael, { messageId: msg.id, actionId: a!.id, comment });
  expect(r.ok).toBe(true);
  return msg;
}

async function stepStatus(order: number) {
  const s = await db.stepExecution.findFirstOrThrow({ where: { matterId: "matter_EI-2026-0142", order } });
  return s.status;
}

beforeAll(async () => {
  await seedDatabase();
  await resetClock();
  rafael = (await loadPersonCtx("person_rafael"))!;
  const helena = (await loadPersonCtx("person_helena"))!;
  const r = await injectScenario("A", { type: "humano", id: helena.id, name: helena.name });
  convId = r.conversationId!;
});

describe("cenário A · revisão da cláusula 8.2", () => {
  it("o Xerife enquadra e pede para seguir, com no máximo três botões", async () => {
    const { msg, actions } = await pending();
    expect(msg.authorId).toBe("xerife");
    expect(msg.body).toContain("cláusula 8.2");
    expect(actions.map((a) => a.label)).toEqual(["Pode seguir", "Ver mensagem", "Ajustar"]);
    expect(actions.find((a) => a.label === "Ver mensagem")?.href).toMatch(/\/mensagem\//);
    expect(await stepStatus(1)).toBe("pedindo_liberacao");
  });

  it("nenhuma etapa executa sem liberação humana", async () => {
    const steps = await db.stepExecution.findMany({ where: { matterId: "matter_EI-2026-0142", status: { in: ["executando", "entregue"] } } });
    expect(steps).toHaveLength(0);
  });

  it("Pode seguir passa pela triagem e chega na Controladoria com o prazo", async () => {
    await tap("Pode seguir");
    expect(await stepStatus(1)).toBe("entregue");
    expect(await stepStatus(2)).toBe("entregue");
    const { msg } = await pending();
    expect(msg.authorId).toBe("controladoria");
    expect(msg.body).toContain("01/04/2027");
    expect(await db.task.count({ where: { matterId: "matter_EI-2026-0142" } })).toBe(3);
  });

  it("texto livre corrige a data e o confirmar registra o prazo", async () => {
    await tap("Corrigir");
    const conv = await db.conversation.findUniqueOrThrow({ where: { id: convId } });
    expect(conv.awaitingInput).not.toBeNull();
    await handleText(rafael, { text: "corrige para 25/03/2027" });
    const { msg } = await pending();
    expect(msg.body).toContain("25/03/2027");
    await tap("Confirmar");
    const d = await db.deadline.findFirstOrThrow({ where: { matterId: "matter_EI-2026-0142", type: "contratual" } });
    expect(d.status).toBe("confirmado");
    expect(d.dueAt.toISOString().slice(0, 10)).toBe("2027-03-25");
  });

  it("Subsídios pede o foco e depois entrega o dossiê com quatro fontes", async () => {
    const { msg } = await pending();
    expect(msg.authorId).toBe("subsidios");
    await tap("Focar no aviso");
    const dossie = await pending();
    expect(dossie.msg.body).toContain("4 fontes");
    const art = await db.artifact.findFirstOrThrow({ where: { lineage: "dossie_EI-2026-0142" } });
    expect((art.sources as unknown[]).length).toBe(4);
    await tap("Mandar para o Diego");
  });

  it("Produção e Revisão geram a nota v2 sem o parecer obsoleto", async () => {
    await tap("Mandar para revisão");
    const rev = await pending();
    expect(rev.msg.body).toContain("Parecer 12/2025");
    const nota = await db.artifact.findFirstOrThrow({ where: { lineage: "nota_EI-2026-0142" }, orderBy: { version: "desc" } });
    expect(nota.version).toBe(2);
    expect(nota.content).toContain("Checklist de Renovação v2");
    expect(nota.content).not.toContain("Parecer 12/2025");
    await tap("Enviar à validação");
  });

  it("a validação final aponta a versão; um ajuste cria versão nova e exige nova aprovação", async () => {
    const before = await pending();
    expect(before.msg.authorId).toBe("xerife");
    const approval = await db.approval.findUniqueOrThrow({ where: { id: before.msg.approvalId! } });
    expect(approval.artifactVersion).toBe(2);
    await tap("Ajustar texto", "mais formal");
    const after = await pending();
    const a2 = await db.approval.findUniqueOrThrow({ where: { id: after.msg.approvalId! } });
    expect(a2.artifactVersion).toBe(3);
    const draft = await db.message.findFirstOrThrow({ where: { matterId: "matter_EI-2026-0142", direction: "out" } });
    expect(draft.status).toBe("rascunho");
  });

  it("Aprovar e enviar envia a versão aprovada e fecha a demanda", async () => {
    await tap("Aprovar e enviar");
    const sent = await db.message.findFirstOrThrow({ where: { matterId: "matter_EI-2026-0142", direction: "out" } });
    expect(sent.status).toBe("enviado");
    expect(sent.body).toContain("Atenciosamente");
    const matter = await db.matter.findUniqueOrThrow({ where: { id: "matter_EI-2026-0142" } });
    expect(matter.status).toBe("concluida");
    const last = await db.conversationMessage.findFirstOrThrow({ where: { conversationId: convId, direction: "out" }, orderBy: [{ at: "desc" }, { createdAt: "desc" }] });
    expect(last.body).toMatch(/Resposta enviada às \d\d:\d\d, versão 3/);
    const audit = await db.auditEvent.findFirstOrThrow({ where: { action: "mail.send" } });
    expect((audit.after as { releasedBy: string }).releasedBy).toBe("person_rafael");
  });

  it("a trilha de auditoria continua íntegra", async () => {
    const chain = await verifyChain();
    expect(chain.ok).toBe(true);
  });
});
