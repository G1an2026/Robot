// Catálogo fechado de ferramentas. Não existem "sign", "file" (protocolar) nem "decide": a ausência é intencional.
export const TOOL_NAMES = [
  "mail.search",
  "mail.draft",
  "mail.send",
  "docs.find",
  "docs.read",
  "docs.link",
  "deadline.create",
  "deadline.update",
  "task.create",
  "task.assign",
  "knowledge.search",
  "knowledge.propose",
  "legal.research",
  "client.report.build",
  "client.report.publish",
  "client.system.push",
  "finance.aging",
  "finance.draft_invoice",
  "calendar.schedule",
  "panel.update",
  "notify.seat",
  "escalate",
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

/** Ferramentas que só rodam com liberação humana registrada na etapa ou na aprovação. */
export const RELEASE_REQUIRED: ReadonlySet<ToolName> = new Set<ToolName>([
  "mail.send",
  "deadline.update",
  "knowledge.propose",
  "client.report.publish",
  "client.system.push",
  "finance.draft_invoice",
]);

export const TOOL_DESCRIPTION: Record<ToolName, string> = {
  "mail.search": "Busca na caixa simulada",
  "mail.draft": "Cria rascunho",
  "mail.send": "Move para a caixa de saída",
  "docs.find": "Localiza documento",
  "docs.read": "Lê documento",
  "docs.link": "Vincula documento à demanda",
  "deadline.create": "Cria prazo com fonte",
  "deadline.update": "Altera prazo com fonte",
  "task.create": "Cria tarefa",
  "task.assign": "Distribui tarefa",
  "knowledge.search": "Consulta a memória",
  "knowledge.propose": "Propõe padrão",
  "legal.research": "Pesquisa no corpus local",
  "client.report.build": "Monta relatório",
  "client.report.publish": "Publica no portal",
  "client.system.push": "Atualiza sistema do cliente",
  "finance.aging": "Calcula aging",
  "finance.draft_invoice": "Prepara cobrança",
  "calendar.schedule": "Agenda compromisso",
  "panel.update": "Atualiza o painel",
  "notify.seat": "Manda mensagem a um assento",
  escalate: "Sobe a decisão",
};

/** Atos que nunca são delegados. Aparecem na documentação de todo agente. */
export const NEVER_DELEGATED = ["assinar", "protocolar", "decidir o mérito", "dispensar cliente", "alterar alçada"];
