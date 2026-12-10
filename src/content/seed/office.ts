import type { SeatClass } from "@/lib/domain";

// Dados fictícios do escritório de demonstração. Nenhuma pessoa, cliente ou processo real.

export const OFFICE = {
  name: "WeUnfold Demo",
  slug: "weunfold-demo",
  city: "São Paulo",
  timezone: "America/Sao_Paulo",
};

export const DEMO_NOW_ISO = "2026-12-10T14:00:00-03:00";

export interface SeatSeed {
  code: string;
  name: string;
  class: SeatClass;
  delegationDefault: 0 | 1 | 2 | 3 | 4;
  approvalLimitCents: number;
  substitute?: string;
  status: "ocupado" | "vago" | "agente";
}

export const SEATS: SeatSeed[] = [
  { code: "intake", name: "Estagiário e entrada", class: "estagiario", delegationDefault: 3, approvalLimitCents: 0, substitute: "coordenacao", status: "ocupado" },
  { code: "controladoria", name: "Controladoria jurídica", class: "controladoria", delegationDefault: 2, approvalLimitCents: 0, substitute: "coordenacao", status: "ocupado" },
  { code: "subsidios", name: "Subsídios e pesquisa", class: "especialista", delegationDefault: 3, approvalLimitCents: 0, substitute: "revisao", status: "ocupado" },
  { code: "producao", name: "Produção técnica", class: "especialista", delegationDefault: 3, approvalLimitCents: 0, substitute: "revisao", status: "ocupado" },
  { code: "revisao", name: "Revisão técnica", class: "especialista_senior", delegationDefault: 2, approvalLimitCents: 0, substitute: "advogado", status: "ocupado" },
  { code: "advogado", name: "Advogado responsável", class: "advogado", delegationDefault: 2, approvalLimitCents: 0, substitute: "gestao", status: "ocupado" },
  { code: "coordenacao", name: "Coordenação", class: "coordenacao", delegationDefault: 3, approvalLimitCents: 0, substitute: "gestao", status: "ocupado" },
  { code: "xerife", name: "Xerife central", class: "orquestracao", delegationDefault: 3, approvalLimitCents: 0, substitute: "coordenacao", status: "agente" },
  { code: "memoria", name: "Memória do escritório", class: "conhecimento", delegationDefault: 2, approvalLimitCents: 0, substitute: "gestao", status: "agente" },
  { code: "financeiro", name: "Financeiro", class: "financeiro", delegationDefault: 2, approvalLimitCents: 1_500_000, substitute: "gestao", status: "ocupado" },
  { code: "compliance", name: "Risco e compliance", class: "compliance", delegationDefault: 2, approvalLimitCents: 0, substitute: "gestao", status: "ocupado" },
  { code: "secretaria", name: "Secretaria e atendimento", class: "secretaria", delegationDefault: 3, approvalLimitCents: 0, substitute: "coordenacao", status: "ocupado" },
  { code: "people", name: "Pessoas e desenvolvimento", class: "administracao", delegationDefault: 3, approvalLimitCents: 0, substitute: "gestao", status: "ocupado" },
  { code: "gestao", name: "Gestão e sócios", class: "socio", delegationDefault: 2, approvalLimitCents: 100_000_000, status: "ocupado" },
  { code: "ti", name: "Administração do sistema", class: "administracao", delegationDefault: 2, approvalLimitCents: 0, substitute: "gestao", status: "ocupado" },
  { code: "ambiental", name: "Especialista ambiental", class: "especialista", delegationDefault: 2, approvalLimitCents: 0, substitute: "subsidios", status: "vago" },
  { code: "segunda_instancia", name: "Advogado de segunda instância", class: "advogado", delegationDefault: 2, approvalLimitCents: 0, substitute: "advogado", status: "vago" },
];

export interface PersonSeed {
  key: string;
  name: string;
  seat: string;
  role: string;
  initials: string;
  email: string;
  phone: string;
  demoRole: string;
  status: "presente" | "ausente";
}

export const PEOPLE: PersonSeed[] = [
  { key: "helena", name: "Helena Prado", seat: "gestao", role: "Sócia", initials: "HP", email: "helena.prado@weunfold.demo", phone: "+55 11 90000-0101", demoRole: "Aprova risco alto, alçada e padrões", status: "presente" },
  { key: "otavio", name: "Otávio Kern", seat: "coordenacao", role: "Coordenação", initials: "OK", email: "otavio.kern@weunfold.demo", phone: "+55 11 90000-0102", demoRole: "Destrava e redistribui", status: "presente" },
  { key: "rafael", name: "Rafael Nogueira", seat: "advogado", role: "Advogado", initials: "RN", email: "rafael.nogueira@weunfold.demo", phone: "+55 11 90000-0103", demoRole: "Valida atos externos", status: "presente" },
  { key: "camila", name: "Camila Ferraz", seat: "subsidios", role: "Especialista", initials: "CF", email: "camila.ferraz@weunfold.demo", phone: "+55 11 90000-0104", demoRole: "Contratos e societário", status: "presente" },
  { key: "diego", name: "Diego Salles", seat: "producao", role: "Especialista", initials: "DS", email: "diego.salles@weunfold.demo", phone: "+55 11 90000-0105", demoRole: "Trabalhista e cível", status: "presente" },
  { key: "beatriz", name: "Beatriz Aquino", seat: "revisao", role: "Especialista sênior", initials: "BA", email: "beatriz.aquino@weunfold.demo", phone: "+55 11 90000-0106", demoRole: "Revisa antes da validação", status: "presente" },
  { key: "marcos", name: "Marcos Tavares", seat: "controladoria", role: "Controladoria", initials: "MT", email: "marcos.tavares@weunfold.demo", phone: "+55 11 90000-0107", demoRole: "Prazos, tarefas, acervo", status: "presente" },
  { key: "julia", name: "Júlia Andrade", seat: "intake", role: "Estagiária", initials: "JA", email: "julia.andrade@weunfold.demo", phone: "+55 11 90000-0108", demoRole: "Intake e triagem", status: "presente" },
  { key: "paulo", name: "Paulo Menezes", seat: "financeiro", role: "Financeiro", initials: "PM", email: "paulo.menezes@weunfold.demo", phone: "+55 11 90000-0109", demoRole: "Carteira e caixa", status: "presente" },
  { key: "sofia", name: "Sofia Lima", seat: "compliance", role: "Compliance", initials: "SL", email: "sofia.lima@weunfold.demo", phone: "+55 11 90000-0110", demoRole: "Risco e LGPD", status: "presente" },
  { key: "ana", name: "Ana Beatriz Rocha", seat: "secretaria", role: "Secretaria", initials: "AR", email: "ana.rocha@weunfold.demo", phone: "+55 11 90000-0111", demoRole: "Agenda e contato", status: "presente" },
  { key: "clara", name: "Clara Viana", seat: "people", role: "Administração", initials: "CV", email: "clara.viana@weunfold.demo", phone: "+55 11 90000-0112", demoRole: "Carga e alocação", status: "presente" },
  { key: "eduardo", name: "Eduardo Prates", seat: "ti", role: "Administração", initials: "EP", email: "eduardo.prates@weunfold.demo", phone: "+55 11 90000-0113", demoRole: "Agentes e auditoria", status: "presente" },
];

/** Quais clientes cada assento atende. Sócio e administração leem a carteira inteira pelo RBAC. */
export const ALLOCATIONS: Record<string, string[]> = {
  advogado: ["nordeste", "vidaplena", "horizonte", "technova", "rotasul", "aurora"],
  revisao: ["nordeste", "vidaplena", "horizonte", "technova", "rotasul", "aurora"],
  controladoria: ["nordeste", "vidaplena", "horizonte", "technova", "rotasul", "aurora"],
  intake: ["nordeste", "vidaplena", "horizonte", "technova", "rotasul", "aurora"],
  coordenacao: ["nordeste", "vidaplena", "horizonte", "technova", "rotasul", "aurora"],
  financeiro: ["nordeste", "vidaplena", "horizonte", "technova", "rotasul", "aurora"],
  compliance: ["nordeste", "vidaplena", "horizonte", "technova", "rotasul", "aurora"],
  secretaria: ["nordeste", "vidaplena", "horizonte", "technova", "rotasul", "aurora"],
  subsidios: ["nordeste", "technova", "aurora"],
  producao: ["nordeste", "vidaplena", "horizonte", "rotasul"],
  people: [],
};
