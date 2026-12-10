import type { Stage } from "@/lib/domain";

// O fluxo é dado, não código espalhado (seção 3.6 e 8.4).
// gate: "none" roda em L3 e chega pronto; "release" exige liberação; "approve" exige aprovação nominal da saída.

export interface FlowStep {
  order: number;
  stage: Stage;
  agentCode: string;
  deliverable: string;
  gate: "none" | "release" | "approve";
  /** Em risco alto, a etapa sem portão passa a exigir liberação (triagem). */
  gateOnHighRisk?: boolean;
  approverSeat: string;
  slaHours: number;
  next?: number;
}

export interface FlowDefinition {
  code: string;
  name: string;
  universe: string;
  steps: FlowStep[];
}

export const FLOWS: FlowDefinition[] = [
  {
    code: "contratos.revisao",
    name: "Revisão contratual",
    universe: "contratos",
    steps: [
      { order: 1, stage: "receber", agentCode: "xerife", deliverable: "Demanda criada, cliente e assunto identificados", gate: "release", approverSeat: "advogado", slaHours: 2 },
      { order: 2, stage: "triar", agentCode: "intake", deliverable: "Urgência, risco, universo e responsável", gate: "none", gateOnHighRisk: true, approverSeat: "advogado", slaHours: 4 },
      { order: 3, stage: "organizar", agentCode: "controladoria", deliverable: "Acervo, prazos, tarefas e responsograma", gate: "release", approverSeat: "advogado", slaHours: 8 },
      { order: 4, stage: "pesquisar", agentCode: "subsidios", deliverable: "Dossiê com fontes, fatos e riscos", gate: "release", approverSeat: "advogado", slaHours: 24 },
      { order: 5, stage: "produzir", agentCode: "producao", deliverable: "Nota técnica e resposta ao cliente", gate: "release", approverSeat: "advogado", slaHours: 24 },
      { order: 6, stage: "revisar", agentCode: "revisao", deliverable: "Versão revisada e apontamentos", gate: "release", approverSeat: "advogado", slaHours: 12 },
      { order: 7, stage: "validar", agentCode: "advogado", deliverable: "Ato aprovado e registrado", gate: "approve", approverSeat: "advogado", slaHours: 24 },
    ],
  },
  {
    code: "trabalhista.notificacao",
    name: "Resposta a notificação trabalhista",
    universe: "trabalhista",
    steps: [
      { order: 1, stage: "receber", agentCode: "intake", deliverable: "Notificação registrada e vinculada ao cliente", gate: "none", approverSeat: "advogado", slaHours: 2 },
      { order: 2, stage: "triar", agentCode: "intake", deliverable: "Risco, valor estimado e prazo de resposta", gate: "none", gateOnHighRisk: true, approverSeat: "advogado", slaHours: 4 },
      { order: 3, stage: "organizar", agentCode: "controladoria", deliverable: "Prazo, tarefas e provisão", gate: "none", approverSeat: "advogado", slaHours: 8 },
      { order: 4, stage: "pesquisar", agentCode: "compliance", deliverable: "Exposição, riscos coletivos e obrigações", gate: "release", approverSeat: "advogado", slaHours: 24 },
      { order: 5, stage: "produzir", agentCode: "producao", deliverable: "Resposta e estratégia de acordo", gate: "release", approverSeat: "advogado", slaHours: 24 },
      { order: 6, stage: "revisar", agentCode: "revisao", deliverable: "Resposta revisada", gate: "none", approverSeat: "advogado", slaHours: 12 },
      { order: 7, stage: "validar", agentCode: "advogado", deliverable: "Resposta aprovada e enviada", gate: "approve", approverSeat: "advogado", slaHours: 24 },
    ],
  },
  {
    code: "contratos.lgpd",
    name: "Contrato de tecnologia e LGPD",
    universe: "contratos e LGPD",
    steps: [
      { order: 1, stage: "receber", agentCode: "xerife", deliverable: "Contrato recebido e vinculado", gate: "none", approverSeat: "advogado", slaHours: 2 },
      { order: 2, stage: "triar", agentCode: "compliance", deliverable: "Classificação de risco de dados", gate: "none", gateOnHighRisk: true, approverSeat: "advogado", slaHours: 4 },
      { order: 3, stage: "organizar", agentCode: "controladoria", deliverable: "Prazo do aditivo e tarefas", gate: "none", approverSeat: "advogado", slaHours: 8 },
      { order: 4, stage: "pesquisar", agentCode: "compliance", deliverable: "Cruzamento com a LGPD e obrigações", gate: "release", approverSeat: "advogado", slaHours: 24 },
      { order: 5, stage: "produzir", agentCode: "producao", deliverable: "Minuta de aditivo e DPA", gate: "none", approverSeat: "advogado", slaHours: 24 },
      { order: 6, stage: "revisar", agentCode: "revisao", deliverable: "Aditivo revisado", gate: "none", approverSeat: "advogado", slaHours: 12 },
      { order: 7, stage: "validar", agentCode: "gestao", deliverable: "Aditivo aprovado por sócio", gate: "approve", approverSeat: "gestao", slaHours: 24 },
    ],
  },
  {
    code: "civel.cobranca",
    name: "Ação de cobrança",
    universe: "cível",
    steps: [
      { order: 1, stage: "receber", agentCode: "intake", deliverable: "Pedido registrado", gate: "none", approverSeat: "advogado", slaHours: 2 },
      { order: 2, stage: "triar", agentCode: "intake", deliverable: "Risco e valor da causa", gate: "none", gateOnHighRisk: true, approverSeat: "advogado", slaHours: 4 },
      { order: 3, stage: "organizar", agentCode: "controladoria", deliverable: "Documentos e prazos", gate: "release", approverSeat: "advogado", slaHours: 8 },
      { order: 4, stage: "pesquisar", agentCode: "subsidios", deliverable: "Provas e jurisprudência", gate: "release", approverSeat: "advogado", slaHours: 24 },
      { order: 5, stage: "produzir", agentCode: "producao", deliverable: "Petição inicial", gate: "release", approverSeat: "advogado", slaHours: 24 },
      { order: 6, stage: "revisar", agentCode: "revisao", deliverable: "Petição revisada", gate: "release", approverSeat: "advogado", slaHours: 12 },
      { order: 7, stage: "validar", agentCode: "advogado", deliverable: "Petição validada para protocolo humano", gate: "approve", approverSeat: "advogado", slaHours: 24 },
    ],
  },
  {
    code: "societario.due_diligence",
    name: "Due diligence societária",
    universe: "societário",
    steps: [
      { order: 1, stage: "receber", agentCode: "xerife", deliverable: "Escopo registrado", gate: "release", approverSeat: "advogado", slaHours: 2 },
      { order: 2, stage: "triar", agentCode: "intake", deliverable: "Lista de documentos e riscos iniciais", gate: "none", gateOnHighRisk: true, approverSeat: "advogado", slaHours: 4 },
      { order: 3, stage: "organizar", agentCode: "controladoria", deliverable: "Data room e cronograma", gate: "release", approverSeat: "advogado", slaHours: 8 },
      { order: 4, stage: "pesquisar", agentCode: "subsidios", deliverable: "Achados por sociedade", gate: "release", approverSeat: "advogado", slaHours: 48 },
      { order: 5, stage: "produzir", agentCode: "producao", deliverable: "Relatório de due diligence", gate: "release", approverSeat: "advogado", slaHours: 48 },
      { order: 6, stage: "revisar", agentCode: "revisao", deliverable: "Relatório revisado", gate: "release", approverSeat: "advogado", slaHours: 24 },
      { order: 7, stage: "validar", agentCode: "advogado", deliverable: "Relatório aprovado", gate: "approve", approverSeat: "advogado", slaHours: 24 },
    ],
  },
  {
    code: "trabalhista.acordo",
    name: "Acordo trabalhista",
    universe: "trabalhista",
    steps: [
      { order: 1, stage: "receber", agentCode: "intake", deliverable: "Proposta registrada", gate: "none", approverSeat: "advogado", slaHours: 2 },
      { order: 2, stage: "triar", agentCode: "intake", deliverable: "Risco e alçada", gate: "none", gateOnHighRisk: true, approverSeat: "advogado", slaHours: 4 },
      { order: 3, stage: "organizar", agentCode: "controladoria", deliverable: "Prazo e minuta base", gate: "none", approverSeat: "advogado", slaHours: 8 },
      { order: 4, stage: "pesquisar", agentCode: "subsidios", deliverable: "Cálculos e precedentes", gate: "none", approverSeat: "advogado", slaHours: 24 },
      { order: 5, stage: "produzir", agentCode: "producao", deliverable: "Minuta de acordo", gate: "release", approverSeat: "advogado", slaHours: 24 },
      { order: 6, stage: "revisar", agentCode: "revisao", deliverable: "Acordo revisado", gate: "release", approverSeat: "advogado", slaHours: 12 },
      { order: 7, stage: "validar", agentCode: "advogado", deliverable: "Acordo aprovado", gate: "approve", approverSeat: "advogado", slaHours: 24 },
    ],
  },
];

export const FLOW_BY_CODE: Record<string, FlowDefinition> = Object.fromEntries(FLOWS.map((f) => [f.code, f]));
