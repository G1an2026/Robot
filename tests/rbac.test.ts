import { beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "@/lib/seed";
import { can, loadPersonCtx, type PersonCtx } from "@/lib/auth/rbac";

let p: Record<string, PersonCtx>;

beforeAll(async () => {
  await seedDatabase();
  p = {};
  for (const k of ["helena", "rafael", "camila", "diego", "paulo", "ana", "eduardo", "julia", "clara"]) {
    p[k] = (await loadPersonCtx(`person_${k}`))!;
  }
});

describe("segregação por cliente", () => {
  it("Camila só lê os clientes aos quais está alocada", () => {
    expect(can(p.camila, "matter.read", { clientId: "client_nordeste" })).toBe(true);
    expect(can(p.camila, "matter.read", { clientId: "client_vidaplena" })).toBe(false);
    expect(can(p.camila, "matter.read", { clientId: "client_rotasul" })).toBe(false);
  });

  it("só sócio e administração leem a carteira inteira", () => {
    expect(can(p.helena, "portfolio.read")).toBe(true);
    expect(can(p.eduardo, "portfolio.read")).toBe(true);
    expect(can(p.rafael, "portfolio.read")).toBe(false);
    expect(can(p.camila, "portfolio.read")).toBe(false);
  });

  it("Clara, de pessoas, não lê demanda de cliente", () => {
    expect(can(p.clara, "matter.read", { clientId: "client_aurora" })).toBe(false);
  });
});

describe("alçadas", () => {
  it("o advogado decide o que é do assento advogado, e não o que é do financeiro", () => {
    expect(can(p.rafael, "approval.decide", { requiredSeatCode: "advogado" })).toBe(true);
    expect(can(p.rafael, "approval.decide", { requiredSeatCode: "financeiro" })).toBe(false);
  });

  it("o financeiro emite cobrança até R$ 15.000; acima, só sócio", () => {
    expect(can(p.paulo, "approval.decide", { requiredSeatCode: "financeiro", approvalKind: "invoice", amountCents: 1_200_000 })).toBe(true);
    expect(can(p.paulo, "approval.decide", { requiredSeatCode: "financeiro", approvalKind: "invoice", amountCents: 4_180_000 })).toBe(false);
    expect(can(p.helena, "approval.decide", { requiredSeatCode: "financeiro", approvalKind: "invoice", amountCents: 4_180_000 })).toBe(true);
  });

  it("o substituto cobre o assento vago", () => {
    expect(p.camila.covers).toContain("ambiental");
    expect(can(p.camila, "approval.decide", { requiredSeatCode: "ambiental" })).toBe(true);
    expect(can(p.diego, "approval.decide", { requiredSeatCode: "ambiental" })).toBe(false);
  });

  it("mudar alçada e delegação é só de sócio ou administração do sistema", () => {
    expect(can(p.helena, "authority.change")).toBe(true);
    expect(can(p.eduardo, "delegation.change")).toBe(true);
    expect(can(p.rafael, "authority.change")).toBe(false);
    expect(can(p.julia, "delegation.change")).toBe(false);
  });

  it("publicar padrão na memória é só de sócio", () => {
    expect(can(p.helena, "knowledge.publish")).toBe(true);
    expect(can(p.rafael, "knowledge.publish")).toBe(false);
  });
});

describe("conversa e dado pessoal", () => {
  it("cada pessoa escreve só na própria conversa; supervisão só lê", () => {
    expect(can(p.rafael, "conversation.write", { conversationPersonId: p.rafael.id })).toBe(true);
    expect(can(p.helena, "conversation.write", { conversationPersonId: p.rafael.id })).toBe(false);
    expect(can(p.helena, "conversation.read", { conversationPersonId: p.rafael.id })).toBe(true);
    expect(can(p.diego, "conversation.read", { conversationPersonId: p.rafael.id })).toBe(false);
  });

  it("telefone é visível só para secretaria e administração", () => {
    expect(can(p.ana, "contact.phone.view")).toBe(true);
    expect(can(p.eduardo, "contact.phone.view")).toBe(true);
    expect(can(p.rafael, "contact.phone.view")).toBe(false);
  });
});
