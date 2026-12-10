// Vocabulário do domínio. Os enums vivem aqui (SQLite guarda texto) e são a única fonte de verdade.

export const STAGES = ["receber", "triar", "organizar", "pesquisar", "produzir", "revisar", "validar"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  receber: "Receber",
  triar: "Triar",
  organizar: "Organizar",
  pesquisar: "Pesquisar",
  produzir: "Produzir",
  revisar: "Revisar",
  validar: "Validar",
};

export const STAGE_GERUND: Record<Stage, string> = {
  receber: "Recebendo",
  triar: "Triando",
  organizar: "Organizando",
  pesquisar: "Pesquisando",
  produzir: "Produzindo",
  revisar: "Revisando",
  validar: "Validando",
};

/** Estado exibido da demanda (coluna "Etapa" da plataforma). */
export const MATTER_STAGE_LABEL: Record<string, string> = {
  receber: "Recebida",
  triar: "Triada",
  organizar: "Organizada",
  pesquisar: "Pesquisando",
  produzir: "Produzindo",
  revisar: "Revisando",
  validar: "Validando",
  concluida: "Concluída",
};

export type MatterStatus = "ativa" | "pausada" | "concluida" | "arquivada" | "cancelada";
export type TaskStatus = "a_fazer" | "em_andamento" | "aguardando" | "concluida";
export type ApprovalStatus = "pendente" | "aprovada" | "ajustada" | "rejeitada" | "expirada";
export type RiskLevel = "baixo" | "medio" | "alto";
export type DelegationLevel = 0 | 1 | 2 | 3 | 4;
export type ArtifactStatus = "rascunho" | "em_revisao" | "aprovado" | "enviado" | "publicado" | "obsoleto";
export type RunStatus = "trabalhando" | "aguardando" | "concluido" | "falhou" | "pausado" | "cancelado";

export const STEP_STATUSES = [
  "aguardando",
  "trabalhando",
  "pedindo_liberacao",
  "liberada",
  "executando",
  "entregue",
  "devolvida",
  "bloqueada",
  "pausada",
  "cancelada",
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const STEP_STATUS_LABEL: Record<StepStatus, string> = {
  aguardando: "Aguardando",
  trabalhando: "Trabalhando",
  pedindo_liberacao: "Pedindo liberação",
  liberada: "Liberada",
  executando: "Executando",
  entregue: "Entregue",
  devolvida: "Devolvida",
  bloqueada: "Bloqueada",
  pausada: "Pausada",
  cancelada: "Cancelada",
};

export const MESSAGE_KINDS = [
  "pedido",
  "relato",
  "entrega",
  "alerta",
  "bastao",
  "confirmacao",
  "instrucao",
  "decisao",
  "documento",
] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export type Channel = "web" | "whatsapp" | "email" | "portal" | "sistema";

export type SeatClass =
  | "socio"
  | "advogado"
  | "especialista"
  | "especialista_senior"
  | "controladoria"
  | "estagiario"
  | "financeiro"
  | "compliance"
  | "secretaria"
  | "administracao"
  | "coordenacao"
  | "orquestracao"
  | "conhecimento";

export const SEAT_CLASS_LABEL: Record<SeatClass, string> = {
  socio: "Sócio",
  advogado: "Advogado",
  especialista: "Especialista",
  especialista_senior: "Especialista sênior",
  controladoria: "Controladoria",
  estagiario: "Estagiário",
  financeiro: "Financeiro",
  compliance: "Compliance",
  secretaria: "Secretaria",
  administracao: "Administração",
  coordenacao: "Coordenação",
  orquestracao: "Orquestração",
  conhecimento: "Conhecimento",
};

export const RISK_LABEL: Record<RiskLevel, string> = { baixo: "Risco baixo", medio: "Risco médio", alto: "Risco alto" };

export const DELEGATION_LABEL: Record<DelegationLevel, string> = {
  0: "L0 · Observador",
  1: "L1 · Assistente",
  2: "L2 · Executor com liberação",
  3: "L3 · Executor supervisionado",
  4: "L4 · Autônomo com limites",
};

/** Ação disponível em uma mensagem. Máximo de três por mensagem e rótulo de até 20 caracteres. */
export interface MessageAction {
  id: string;
  label: string;
  intent: ActionIntent;
  approvalId?: string;
  instruction?: string;
  href?: string;
  primary?: boolean;
}

export type ActionIntent =
  | "approve" // liberação ou aprovação nominal (decide)
  | "adjust" // pede ajuste: o agente pergunta o quê
  | "reject"
  | "instruct" // registra instrução e o agente retoma a etapa
  | "open" // navegação: abre documento, demanda ou mensagem
  | "retry"
  | "skip";

export type CardType = "liberacao" | "artefato" | "prazo" | "contexto" | "etapa";

export interface MessageCard {
  type: CardType;
  title: string;
  lines: string[];
  risk?: RiskLevel;
  href?: string;
  artifactId?: string;
  version?: number;
  sources?: number;
  badge?: string;
}

export const MAX_ACTIONS = 3;
export const MAX_ACTION_LABEL = 20;
export const MAX_MESSAGE_CHARS = 900;

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}
