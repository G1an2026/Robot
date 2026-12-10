import { beforeEach, describe, expect, it } from "vitest";
import { seedDatabase } from "@/lib/seed";
import { advance, now, resetClock } from "@/lib/clock";
import { db } from "@/lib/db";
import { interpret } from "@/lib/conversation/intents";
import { deliver, drainQueue, MessageRuleError, releaseHeld, validateDraft } from "@/lib/conversation/outbox";
import type { MessageAction } from "@/lib/domain";
import "@/lib/boot";

// Motor de conversa: o texto livre vira intenção, a forma da mensagem tem limites e a pessoa recebe um pedido por vez.

const act = (label: string, i: number): MessageAction => ({ id: `a${i}`, label, intent: "approve" });

beforeEach(async () => {
  await seedDatabase();
  await resetClock();
});

describe("interpretação de texto livre", () => {
  const base = new Date("2026-12-10T17:00:00Z");
  const ctx = { pendingActions: [{ id: "x1", label: "Liberar redação" }], now: base };

  it("repetir o rótulo do botão vale como o toque", () => {
    expect(interpret("liberar redação", ctx)).toEqual({ type: "action", actionId: "x1" });
  });

  it("reconhece pausa, troca de prazo, cobranças e passagem de bastão", () => {
    expect(interpret("pausa essa demanda até segunda", ctx).type).toBe("pause");
    const d = interpret("Sobre a EI-2026-0142: quero antecipar o aviso para 15/03.", ctx);
    expect(d.type).toBe("deadline_change");
    expect(interpret("prepara as cobranças das faturas vencidas", ctx).type).toBe("invoices");
    expect(interpret("passa para Diego Salles", ctx).type).toBe("handoff");
  });

  it("o que não é ordem vira anotação, nunca ação", () => {
    expect(interpret("obrigado, bom trabalho", ctx).type).toBe("note");
  });
});

describe("forma da mensagem", () => {
  it("até 900 caracteres, três botões e rótulos de até 20 caracteres", () => {
    expect(() => validateDraft({ body: "x".repeat(901), actions: [] })).toThrow(MessageRuleError);
    expect(() => validateDraft({ body: "ok", actions: [act("A", 1), act("B", 2), act("C", 3), act("D", 4)] })).toThrow(MessageRuleError);
    expect(() => validateDraft({ body: "ok", actions: [act("Um rótulo comprido demais", 1)] })).toThrow(MessageRuleError);
    expect(() => validateDraft({ body: "ok", actions: [act("Aprovar", 1)] })).not.toThrow();
  });
});

describe("um pedido por vez", () => {
  it("o segundo pedido espera a vez e sobe quando o primeiro é respondido", async () => {
    const personId = "person_rafael";
    const conv = await db.conversation.findUniqueOrThrow({ where: { personId } });
    await db.conversationMessage.updateMany({ where: { conversationId: conv.id, state: { in: ["pendente", "aguardando_vez"] } }, data: { state: "respondida" } });

    const first = await deliver({ personId, kind: "pedido", body: "Primeiro pedido.", authorAgent: "xerife", actions: [act("Aprovar", 1)] });
    const second = await deliver({ personId, kind: "pedido", body: "Segundo pedido.", authorAgent: "xerife", actions: [act("Aprovar", 2)] });
    expect(first.state).toBe("pendente");
    expect(second.state).toBe("aguardando_vez");

    await db.conversationMessage.update({ where: { id: first.id }, data: { state: "respondida" } });
    await drainQueue(conv.id);
    expect((await db.conversationMessage.findUniqueOrThrow({ where: { id: second.id } })).state).toBe("pendente");
  });

  it("fora do horário a mensagem fica retida até as 8h, salvo prioridade alta", async () => {
    const at = await now();
    const hoursTo20 = 20 - ((at.getUTCHours() - 3 + 24) % 24);
    await advance(hoursTo20 * 60);
    const held = await deliver({ personId: "person_rafael", kind: "relato", body: "Resumo do dia.", authorAgent: "xerife" });
    expect(held.status).toBe("retida");
    const urgent = await deliver({ personId: "person_rafael", kind: "relato", body: "Prazo vence amanhã cedo.", authorAgent: "xerife", priority: "alta" });
    expect(urgent.status).not.toBe("retida");
    await advance(13 * 60);
    await releaseHeld();
    expect((await db.conversationMessage.findUniqueOrThrow({ where: { id: held.id } })).status).not.toBe("retida");
  });
});
