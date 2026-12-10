import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { registerContinuation, requestApproval } from "@/lib/approvals";
import { deliver } from "@/lib/conversation/outbox";
import { Toolbelt } from "@/lib/agents/tools";
import { fmtTime } from "@/lib/format";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

function monthLabel(at: Date): string {
  const local = new Date(at.getTime() - 3 * 3_600_000);
  return `${MONTHS[local.getUTCMonth()]} de ${local.getUTCFullYear()}`;
}

// Cenário E — relatório mensal do cliente (seção 7.6). O Xerife monta o relatório do Grupo Aurora
// com o que está no painel e pede a aprovação do advogado. Publicar no portal exige liberação humana
// (client.report.publish está em RELEASE_REQUIRED). O cliente só vê o que foi aprovado.

async function reportContent(clientId: string, at: Date): Promise<{ title: string; summary: string; content: string; lineage: string }> {
  const client = await db.client.findUniqueOrThrow({ where: { id: clientId } });
  const matters = await db.matter.findMany({ where: { clientId } });
  const ids = matters.map((m) => m.id);
  const minutes = (await db.timeEntry.findMany({ where: { matterId: { in: ids } } })).reduce((s, t) => s + t.minutes, 0);
  const pending = await db.approval.count({ where: { matterId: { in: ids }, status: "pendente" } });
  const risks = await db.complianceRisk.count({ where: { clientId, status: "aberto" } });
  const hours = Math.max(1, Math.round(minutes / 60));
  const month = monthLabel(at);
  const summary = `${matters.length} ${matters.length === 1 ? "demanda" : "demandas"}, ${hours} ${hours === 1 ? "hora" : "horas"}, ${pending} ${pending === 1 ? "validação pendente" : "validações pendentes"} e ${risks} ${risks === 1 ? "risco aberto" : "riscos abertos"}.`;
  const content = [
    `RELATÓRIO MENSAL · ${client.name} · ${month}`,
    "Conteúdo fictício · demonstração",
    "",
    `Resumo: ${summary}`,
    "",
    "Demandas acompanhadas:",
    ...matters.map((m) => `• ${m.code} · ${m.title} (${m.status === "concluida" ? "concluída" : "em andamento"})`),
    "",
    `Horas registradas no mês: ${hours}.`,
    pending ? `Validações pendentes do escritório: ${pending}.` : "Nenhuma validação pendente.",
    risks ? `Riscos abertos: ${risks}, acompanhados pela área de compliance.` : "Nenhum risco aberto.",
    "",
    "Próximos passos: concluir o relatório parcial da due diligence Solaris e o check-in mensal de 17/12.",
  ].join("\n");
  const key = `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;
  return { title: `Relatório mensal · ${month}`, summary, content, lineage: `report_${client.key}_${key}` };
}

/** Monta o relatório e pede a aprovação do advogado responsável. */
export async function prepareMonthlyReport(clientKey: string, approverPersonId: string): Promise<{ artifactId: string }> {
  const client = await db.client.findUniqueOrThrow({ where: { key: clientKey } });
  const at = await now();
  const r = await reportContent(client.id, at);
  const tools = new Toolbelt({ agentCode: "xerife", reason: `Relatório mensal do ${client.name}` });
  const built = await tools.call<{ artifactId: string; version: number }>("client.report.build", { clientId: client.id, lineage: r.lineage, title: r.title, summary: r.summary, content: r.content });
  await requestPublish(client.id, built.data.artifactId, built.data.version, approverPersonId, null);
  return { artifactId: built.data.artifactId };
}

async function requestPublish(clientId: string, artifactId: string, version: number, approverPersonId: string, continuationFor: string | null) {
  const client = await db.client.findUniqueOrThrow({ where: { id: clientId } });
  const art = await db.artifact.findUniqueOrThrow({ where: { id: artifactId } });
  const conv = await db.conversation.findUniqueOrThrow({ where: { personId: approverPersonId } });
  const href = `/conversas/${conv.id}/documento/${artifactId}`;
  await requestApproval({
    kind: "publish",
    title: `Publicar ${art.title.toLowerCase()} do ${client.name}`,
    effect: "Publica o relatório no portal do cliente",
    risk: "baixo",
    requiredSeatCode: "advogado",
    requestedByAgent: "xerife",
    artifactId,
    artifactVersion: version,
    continuation: "report.publish",
    payload: { clientId },
    toPersonId: approverPersonId,
    continuation_for: continuationFor,
    message: {
      kind: "entrega",
      body: `O relatório do ${client.name} está pronto para a sua revisão: ${art.summary} Aprovar publica no portal do cliente, que vê apenas o que foi aprovado.`,
      actions: [
        { label: "Publicar no portal", intent: "approve", primary: true },
        { label: "Ler relatório", intent: "open", href },
        { label: "Ajustar", intent: "adjust" },
      ],
      cards: [{ type: "artefato", title: art.title, lines: [art.summary], version, artifactId, href, badge: "não publicado" }],
    },
  });
}

registerContinuation("report.publish", async ({ approval, decision, actor, comment }) => {
  const { clientId } = approval.payload as { clientId: string };
  const client = await db.client.findUniqueOrThrow({ where: { id: clientId } });
  if (decision === "reject") {
    await deliver({ personId: actor.id, kind: "confirmacao", authorAgent: "xerife", body: "Não publiquei. O relatório fica em rascunho e o portal continua com a versão anterior.", continuation: true });
    return;
  }
  if (decision === "adjust" || decision === "instruct") {
    const art = await db.artifact.findUniqueOrThrow({ where: { id: approval.artifactId! } });
    const tools = new Toolbelt({ agentCode: "xerife", reason: `Ajuste pedido por ${actor.name} no relatório` });
    const built = await tools.call<{ artifactId: string; version: number }>("client.report.build", {
      clientId,
      lineage: art.lineage,
      title: art.title,
      summary: art.summary,
      content: `${art.content}\n\nNota do advogado: ${comment ?? ""}`.trim(),
    });
    await requestPublish(clientId, built.data.artifactId, built.data.version, actor.id, actor.id);
    return;
  }
  const tools = new Toolbelt({ agentCode: "xerife", approvalId: approval.id, reason: `Publicação aprovada por ${actor.name}` });
  await tools.call("client.report.publish", { artifactId: approval.artifactId });
  await tools.call("panel.update", { kind: "activity", type: "relatório", subject: "Relatório mensal publicado no portal", body: `Publicado com aprovação de ${actor.name}.`, clientId });
  const at = await now();
  await deliver({
    personId: actor.id,
    kind: "confirmacao",
    authorAgent: "xerife",
    body: `Publicado no portal do ${client.name} às ${fmtTime(at)}, versão ${approval.artifactVersion ?? 1}, com a sua aprovação registrada. O painel recebeu a entrega.`,
    actions: [{ id: "a1", label: "Ver no portal", intent: "open", href: `/portal/${client.portalToken}`, primary: true }],
    continuation: true,
  });
});
