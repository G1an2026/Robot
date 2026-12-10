import type { Matter, StepExecution } from "@prisma/client";
import type { ActionIntent, MessageCard, RiskLevel } from "@/lib/domain";
import type { Toolbelt } from "@/lib/agents/tools";

// Roteiro de cenário: falas, botões, artefatos, tempos e efeitos no painel (seção 7).
// O runtime executa o roteiro de forma determinística; o modelo, quando ligado, só reescreve as falas.

export interface ScriptCtx {
  matter: Matter;
  step: StepExecution;
  now: Date;
  conversationId: string;
  approverPersonId: string;
  approverName: string;
  vars: Record<string, unknown>;
  tools: Toolbelt;
  /** Instrução humana registrada na etapa (foco, ajuste). */
  instruction: string | null;
  setVar: (key: string, value: unknown) => void;
  /** Cria uma versão de artefato (saída estruturada do agente), auditada pelo runtime. */
  artifact: (input: ArtifactInput) => Promise<{ id: string; version: number }>;
}

export interface ArtifactInput {
  lineage: string;
  type: string;
  title: string;
  content: string;
  summary: string;
  sources: Array<{ id: string; label: string }>;
  status?: string;
  changeNote?: string;
}

export type Text = string | ((c: ScriptCtx) => string);

export interface ScriptAction {
  label: string;
  intent: ActionIntent;
  instruction?: string;
  /** Destino para "open". Use @artifact:<var>, @matter, @email:<var> ou um caminho. */
  href?: string;
  primary?: boolean;
}

export interface PhaseScript {
  /** Minutos simulados de trabalho antes da fala. */
  workMinutes: number;
  /** "instruction": o humano escolhe o foco; "release": libera a etapa; "approve": aprova a saída. */
  gate: "instruction" | "release" | "approve";
  /** Trabalho interno antes da fala (L3: sem efeito externo). */
  work?: (c: ScriptCtx) => Promise<void>;
  /** Quem fala; padrão é o agente da etapa. */
  speaker?: string;
  message: Text;
  actions: ScriptAction[] | ((c: ScriptCtx) => ScriptAction[]);
  cards?: (c: ScriptCtx) => MessageCard[];
  /** Artefato e versão que a aprovação cobre (portão final). */
  approvalArtifact?: (c: ScriptCtx) => { id: string; version: number } | null;
  title?: Text;
  effect?: Text;
  risk?: RiskLevel;
}

export interface StepScript {
  phases: PhaseScript[];
  /** Etapa interna (portão "none"): trabalho e, opcionalmente, um relato. */
  internal?: { workMinutes: number; work?: (c: ScriptCtx) => Promise<void>; relato?: Text };
  /** Executa depois da liberação humana, com a aprovação como autorização das ferramentas. */
  onRelease?: (c: ScriptCtx) => Promise<void>;
  /** Fala do Xerife depois da entrega (mensagem de bastão narrada). */
  bastao?: Text;
  /** Resposta do agente a um pedido de ajuste: refaz e volta a pedir. */
  onAdjust?: (c: ScriptCtx, instruction: string) => Promise<void>;
}

export interface ScenarioScript {
  code: string;
  matterCode: string;
  flowCode: string;
  approverKey: string;
  steps: Record<number, StepScript>;
  completion: {
    message: Text;
    actions?: ScriptAction[];
    work?: (c: ScriptCtx) => Promise<void>;
  };
}
