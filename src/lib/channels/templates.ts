// Modelos aprovados para mensagens fora da janela de 24 horas do WhatsApp.
// O conteúdo sensível nunca vai no modelo: a pessoa abre a conversa para ver o pedido.

export interface ApprovedTemplate {
  name: string;
  language: "pt_BR";
  body: string;
}

export const TEMPLATES: Record<string, ApprovedTemplate> = {
  novo_pedido: { name: "novo_pedido", language: "pt_BR", body: "Você tem um novo pedido do Xerife. Abra a conversa para ver e decidir." },
  lembrete_pedido: { name: "lembrete_pedido", language: "pt_BR", body: "Há um pedido esperando a sua decisão no Escritório Inteligente." },
  atualizacao: { name: "atualizacao", language: "pt_BR", body: "Há uma atualização em uma demanda sua. Abra a conversa para ver." },
};

export const WINDOW_HOURS = 24;

/** Notificação push mostra só o essencial, sem conteúdo sensível (seção 12.3). */
export function pushPreview(authorName: string, kind: string): string {
  return kind === "pedido" ? `Novo pedido do ${authorName}` : `Nova mensagem do ${authorName}`;
}
