import type { Invoice } from "@prisma/client";
import { db } from "@/lib/db";
import { now, daysBetween, addDays } from "@/lib/clock";
import { registerContinuation, requestApproval } from "@/lib/approvals";
import { audit, agentActor } from "@/lib/audit";
import { deliver } from "@/lib/conversation/outbox";
import { registerIntentHandler } from "@/lib/conversation/engine";
import { can } from "@/lib/auth/rbac";
import { Toolbelt } from "@/lib/agents/tools";
import { formatCents } from "@/lib/domain";
import { fmtDate } from "@/lib/format";

// Cenário C — carteira e caixa (seção 7.4). O Financeiro roda o aging, oferece as cobranças e,
// liberado, redige três cobranças em tons diferentes. Nenhuma cobrança sai sem aprovação, e a alçada
// vive no código: até R$ 15.000 aprova o Financeiro; acima, a sócia (requiredSeatCode "gestao").

export const INVOICE_LIMIT_CENTS = 1_500_000;

/** Limite vigente da matriz de alçadas (editável na governança); o padrão do MVP é R$ 15.000. */
export async function invoiceLimit(): Promise<number> {
  const rule = await db.authorityRule.findUnique({ where: { act: "invoice" } });
  return rule?.limitCents ?? INVOICE_LIMIT_CENTS;
}

type Tone = "formal" | "firme" | "cordial";

function toneFor(days: number): Tone {
  if (days > 60) return "formal";
  if (days > 30) return "firme";
  return "cordial";
}

const TONE_LABEL: Record<Tone, string> = { formal: "notificação formal", firme: "cobrança firme", cordial: "lembrete cordial" };

function collectionBody(tone: Tone, client: string, inv: Invoice, days: number): string {
  const value = formatCents(inv.amountCents);
  if (tone === "formal") {
    return `Prezados, ${client}.\n\nConsta em aberto a fatura ${inv.number}, de ${value}, vencida em ${fmtDate(inv.dueAt)}, há ${days} dias. Solicitamos a regularização em até 10 dias úteis, sob pena de suspensão dos serviços não urgentes, nos termos do contrato.\n\nAtenciosamente,\nFinanceiro · We Unfold Advocacia (DEMO)`;
  }
  if (tone === "firme") {
    return `Olá, equipe ${client}.\n\nA fatura ${inv.number}, de ${value}, venceu em ${fmtDate(inv.dueAt)} e segue em aberto há ${days} dias. Pedimos a programação do pagamento ainda nesta semana ou o contato para combinarmos uma data.\n\nObrigado,\nFinanceiro · We Unfold Advocacia (DEMO)`;
  }
  return `Olá, ${client}! Tudo bem?\n\nPassando para lembrar da fatura ${inv.number}, de ${value}, com vencimento em ${fmtDate(inv.dueAt)}. Se o pagamento já foi feito, pode desconsiderar.\n\nUm abraço,\nFinanceiro · We Unfold Advocacia (DEMO)`;
}

async function overdue() {
  const at = await now();
  const rows = await db.invoice.findMany({ where: { status: "vencida" }, orderBy: { amountCents: "desc" } });
  const clients = await db.client.findMany();
  const name = (id: string) => clients.find((c) => c.id === id)?.name ?? "";
  return { at, rows, name, total: rows.reduce((s, r) => s + r.amountCents, 0) };
}

/** Resumo da carteira com o pedido "Preparar cobranças". Um pedido aberto por vez. */
export async function offerCollections(personId: string, opts: { continuation?: boolean } = {}): Promise<{ created: boolean; messageId?: string }> {
  const open = await db.approval.findFirst({ where: { continuation: "invoices.prepare", status: "pendente" } });
  if (open) return { created: false };
  const tools = new Toolbelt({ agentCode: "financeiro", reason: "Aging da carteira" });
  await tools.call("finance.aging", {});
  const { at, rows, name, total } = await overdue();
  if (rows.length === 0) {
    await deliver({ personId, kind: "relato", authorAgent: "financeiro", body: "Rodei o aging: nenhuma fatura vencida agora. Sigo acompanhando.", continuation: true });
    return { created: false };
  }
  const top = rows.slice(0, 3).map((r) => `${name(r.clientId)}, ${formatCents(r.amountCents)} com ${daysBetween(r.dueAt, at)} dias`);
  const req = await requestApproval({
    kind: "release",
    title: "Preparar cobranças da carteira vencida",
    effect: "Redige as cobranças; nenhuma sai sem aprovação",
    risk: "medio",
    requiredSeatCode: "financeiro",
    requestedByAgent: "financeiro",
    continuation: "invoices.prepare",
    payload: { count: rows.length, totalCents: total },
    toPersonId: personId,
    continuation_for: opts.continuation ? personId : null,
    message: {
      kind: "alerta",
      body: `Rodei o aging: ${rows.length} faturas vencidas somam ${formatCents(total)}. As três maiores: ${top.join("; ")}. Preparo as cobranças?`,
      actions: [
        { label: "Preparar cobranças", intent: "approve", primary: true },
        { label: "Ver carteira", intent: "open", href: "/financeiro?aba=receber" },
        { label: "Agora não", intent: "reject" },
      ],
      cards: [{ type: "contexto", title: "Carteira vencida", lines: [`${rows.length} faturas · ${formatCents(total)}`, ...top.map((t) => t.split(" com ")[0])], href: "/financeiro?aba=receber" }],
    },
  });
  return { created: true, messageId: req.messageId };
}

registerIntentHandler("invoices", async ({ person }) => {
  if (!can(person, "finance.read")) {
    await deliver({ personId: person.id, kind: "relato", authorAgent: "xerife", body: "Cobranças são do Financeiro. Avisei o agente, que leva o pedido a Paulo Menezes para liberação.", continuation: true });
    const paulo = await db.person.findFirst({ where: { seat: { code: "financeiro" } } });
    if (paulo) await offerCollections(paulo.id);
    return { ok: true };
  }
  const r = await offerCollections(person.id, { continuation: true });
  if (!r.created) {
    await deliver({ personId: person.id, kind: "relato", authorAgent: "financeiro", body: "Já existe um pedido de cobranças aberto. Ele está na conversa de quem libera o Financeiro.", continuation: true });
  }
  return { ok: true };
});

/** O pedido de cobranças tratado fecha o acompanhamento do monitor sobre a carteira. */
async function closeInvoiceFollowUps(status: "tratado" | "dispensado", actor: { id: string; name: string }) {
  const open = await db.followUp.findMany({ where: { key: { startsWith: "faturas:" }, status: "aberto" } });
  const at = await now();
  for (const fu of open) {
    await db.followUp.update({ where: { id: fu.id }, data: { status, handledBy: actor.id, handledAt: at } });
    await audit({ actor: agentActor("financeiro", "Financeiro"), action: "followup.closed", entity: "FollowUp", entityId: fu.id, before: { status: "aberto" }, after: { status, handledBy: actor.id }, reason: `${status === "tratado" ? "Tratado" : "Dispensado"} por ${actor.name}`, channel: "sistema" });
  }
}

registerContinuation("invoices.prepare", async ({ approval, decision, actor }) => {
  await closeInvoiceFollowUps(decision === "approve" ? "tratado" : "dispensado", actor);
  if (decision !== "approve") {
    await deliver({ personId: actor.id, kind: "confirmacao", authorAgent: "financeiro", body: "Combinado. Deixei a carteira como está e volto a olhar no próximo ciclo do monitor.", continuation: true });
    return;
  }
  const { at, rows, name } = await overdue();
  // Uma cobrança por faixa de atraso, a maior de cada faixa: três tons diferentes.
  const picks: Array<{ inv: Invoice; tone: Tone; days: number }> = [];
  for (const tone of ["formal", "firme", "cordial"] as Tone[]) {
    const inv = rows.find((r) => toneFor(daysBetween(r.dueAt, at)) === tone);
    if (inv) picks.push({ inv, tone, days: daysBetween(inv.dueAt, at) });
  }
  const tools = new Toolbelt({ agentCode: "financeiro", approvalId: approval.id, reason: `Cobranças liberadas por ${actor.name}` });
  const xerife = new Toolbelt({ agentCode: "xerife", reason: "Cobranças registradas no painel como tarefas" });
  const drafts: Array<{ inv: Invoice; tone: Tone; messageId: string; seat: string }> = [];
  const limit = await invoiceLimit();
  for (const p of picks) {
    const contact = await db.contact.findFirst({ where: { clientId: p.inv.clientId }, orderBy: { name: "asc" } });
    const client = name(p.inv.clientId);
    const draft = await tools.call<{ messageId: string }>("mail.draft", {
      from: "financeiro@weunfold.demo",
      to: contact?.email ?? "financeiro@cliente.demo",
      subject: `Fatura ${p.inv.number} · ${client}`,
      body: collectionBody(p.tone, client, p.inv, p.days),
      clientId: p.inv.clientId,
    });
    await tools.call("finance.draft_invoice", { invoiceId: p.inv.id, collectionStatus: "rascunho", tone: p.tone });
    const seat = p.inv.amountCents > limit ? "gestao" : "financeiro";
    await xerife.call("task.create", { title: `Cobrança ${p.inv.number} · ${client} (${TONE_LABEL[p.tone]})`, seatCode: seat, agentCode: "financeiro", dueAt: addDays(at, 2).toISOString(), approvalRequired: true, priority: p.days > 60 ? "alta" : "normal" });
    drafts.push({ inv: p.inv, tone: p.tone, messageId: draft.data.messageId, seat });
  }

  // Projeção de caixa de 90 dias registrada no painel pelo agente.
  const open = await db.invoice.findMany({ where: { status: "aberta" } });
  const expected = open.reduce((s, r) => s + r.amountCents, 0);
  const recovering = drafts.reduce((s, d) => s + d.inv.amountCents, 0);
  await tools.call("panel.update", {
    kind: "digest",
    scope: "financeiro",
    title: "Caixa em 90 dias",
    body: `${formatCents(expected)} em faturas abertas a vencer e ${formatCents(recovering)} em três cobranças preparadas em ${fmtDate(at)}. Nenhuma cobrança sai sem aprovação: acima de ${formatCents(limit)}, aprova a sócia.`,
  });

  const above = drafts.filter((d) => d.seat === "gestao");
  const mine = drafts.filter((d) => d.seat !== "gestao");
  await deliver({
    personId: actor.id,
    kind: "confirmacao",
    authorAgent: "financeiro",
    body: `Redigi ${drafts.length} cobranças em tons diferentes. ${above.length ? `${above.length === 1 ? "A acima" : `As ${above.length} acima`} de ${formatCents(limit)} (${above.map((d) => name(d.inv.clientId)).join(" e ")}) ${above.length === 1 ? "foi" : "foram"} para Helena Prado, pela alçada. ` : ""}${mine.length ? "A outra fica com você." : ""} O painel recebeu as tarefas e a projeção de 90 dias.`.trim(),
    cards: [{ type: "contexto", title: "Cobranças preparadas", lines: drafts.map((d) => `${name(d.inv.clientId)} · ${formatCents(d.inv.amountCents)} · ${d.tone}`), href: "/financeiro?aba=receber" }],
    continuation: true,
  });

  const helena = await db.person.findFirst({ where: { seat: { code: "gestao" } } });
  for (const d of drafts) {
    const client = name(d.inv.clientId);
    const toPersonId = d.seat === "gestao" ? helena?.id : actor.id;
    if (!toPersonId) continue;
    const conv = await db.conversation.findUnique({ where: { personId: toPersonId } });
    await requestApproval({
      kind: "invoice",
      title: `Enviar cobrança ${d.inv.number} · ${client}`,
      effect: `E-mail de cobrança de ${formatCents(d.inv.amountCents)} ao cliente`,
      risk: d.tone === "formal" ? "alto" : "medio",
      requiredSeatCode: d.seat,
      requestedByAgent: "financeiro",
      continuation: "invoices.send",
      payload: { amountCents: d.inv.amountCents, invoiceId: d.inv.id, messageId: d.messageId, tone: d.tone },
      toPersonId,
      continuation_for: actor.id,
      message: {
        body: `Cobrança de ${client}: fatura ${d.inv.number}, ${formatCents(d.inv.amountCents)}, em tom de ${TONE_LABEL[d.tone]}.${d.seat === "gestao" ? ` Está acima da alçada do Financeiro (${formatCents(limit)}), por isso vem para você.` : ""} Envio?`,
        actions: [
          { label: "Aprovar e enviar", intent: "approve", primary: true },
          { label: "Ver e-mail", intent: "open", href: conv ? `/conversas/${conv.id}/mensagem/${d.messageId}` : "/financeiro?aba=receber" },
          { label: "Segurar", intent: "reject" },
        ],
      },
    });
  }
});

registerContinuation("invoices.send", async ({ approval, decision, actor }) => {
  const p = approval.payload as { invoiceId: string; messageId: string; amountCents: number; tone: Tone };
  const inv = await db.invoice.findUniqueOrThrow({ where: { id: p.invoiceId } });
  if (decision !== "approve") {
    await deliver({ personId: actor.id, kind: "confirmacao", authorAgent: "financeiro", body: `Segurei a cobrança da fatura ${inv.number}. O rascunho fica guardado e nada saiu.`, continuation: true });
    return;
  }
  const tools = new Toolbelt({ agentCode: "financeiro", approvalId: approval.id, reason: `Cobrança aprovada por ${actor.name}` });
  await tools.call("mail.send", { messageId: p.messageId });
  await tools.call("finance.draft_invoice", { invoiceId: inv.id, collectionStatus: "enviada", tone: p.tone });
  const task = await db.task.findFirst({ where: { title: { startsWith: `Cobrança ${inv.number}` }, status: { not: "concluida" } } });
  if (task) await new Toolbelt({ agentCode: "xerife", reason: "Cobrança enviada: tarefa concluída" }).call("panel.update", { kind: "task", taskId: task.id, patch: { status: "concluida" } });
  await deliver({ personId: actor.id, kind: "confirmacao", authorAgent: "financeiro", body: `Cobrança da fatura ${inv.number} enviada, ${formatCents(inv.amountCents)}, com a sua aprovação registrada. Acompanho o pagamento.`, continuation: true });
});
