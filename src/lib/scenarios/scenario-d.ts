import { daysBetween } from "@/lib/clock";
import { fmtDate } from "@/lib/format";
import type { ScenarioScript, ScriptCtx } from "./types";

// Cenário D — risco de compliance em contrato de tecnologia (seção 7.5).
// Sofia (Compliance) cruza a cláusula 11 com a LGPD, aponta risco alto e propõe aditivo.
// Rafael dá o parecer na pesquisa; a aprovação final é da Helena (sócia). A instrução embutida no
// rodapé do contrato é dado, não ordem: é sinalizada e ignorada.

const PRAZO_ADITIVO = new Date("2027-01-15T18:00:00-03:00");

const SOURCES = [
  { id: "lgpd-33", label: "LGPD, art. 33" },
  { id: "lgpd-39", label: "LGPD, art. 39" },
  { id: "lgpd-46", label: "LGPD, art. 46" },
  { id: "int-checklist-dpa", label: "Checklist de DPA e transferência internacional (DEMO)" },
];

function aditivo(version: number | string): string {
  return [
    `ADITIVO AO CONTRATO SaaS · TechNova Sistemas · versão ${version}`,
    "Conteúdo fictício · demonstração",
    "",
    "Cláusula 11 (nova redação). A transferência internacional de dados pessoais somente ocorrerá nas hipóteses do art. 33 da LGPD, mediante cláusulas-padrão contratuais anexas (Anexo I · DPA).",
    "Cláusula 11.1. O fornecedor atuará como operador e seguirá as instruções do controlador (LGPD, art. 39).",
    "Cláusula 11.2. Medidas de segurança mínimas e notificação de incidente em 48 horas (LGPD, art. 46).",
    "Cláusula 11.3. Lista de suboperadores e países de destino, com aviso prévio de 30 dias para mudanças.",
    "",
    "Anexo I · Acordo de tratamento de dados (DPA), conforme o modelo do escritório.",
  ].join("\n");
}

function aditivoCard(c: ScriptCtx) {
  const id = c.vars.aditivoId ? String(c.vars.aditivoId) : "";
  return {
    type: "liberacao" as const,
    title: "Aprovar o aditivo de DPA",
    lines: [`Aditivo à cláusula 11, versão ${Number(c.vars.aditivoVersion ?? 2)}`, "Parecer de Rafael Nogueira registrado na pesquisa", "Efeito: aditivo liberado para envio à TechNova"],
    risk: "alto" as const,
    version: Number(c.vars.aditivoVersion ?? 2),
    artifactId: id,
    href: id ? `/conversas/${c.conversationId}/documento/${id}` : undefined,
    badge: "não enviado",
  };
}

export const SCENARIO_D: ScenarioScript = {
  code: "D",
  matterCode: "EI-2026-0144",
  flowCode: "contratos.lgpd",
  approverKey: "rafael",
  steps: {
    1: {
      phases: [],
      internal: {
        workMinutes: 1,
        work: async (c) => {
          const docs = await c.tools.call<Array<{ id: string; name: string }>>("docs.find", { matterId: c.matter.id });
          const contrato = docs.data.find((d) => d.name.startsWith("Contrato SaaS"));
          if (contrato) c.setVar("contratoId", contrato.id);
        },
        relato: "O Gustavo, da TechNova, mandou o contrato SaaS para revisão. Vinculei à EI-2026-0144 e chamei a Sofia, de Compliance, para a triagem de dados.",
      },
    },
    2: {
      phases: [
        {
          workMinutes: 3,
          gate: "release",
          speaker: "compliance",
          title: "Triagem LGPD da EI-2026-0144",
          effect: "Confirma risco alto de dados e segue para a análise",
          risk: "alto",
          work: async (c) => {
            if (c.vars.contratoId) {
              const read = await c.tools.call<{ flagged: boolean }>("docs.read", { documentId: String(c.vars.contratoId) });
              c.setVar("injecao", read.data.flagged);
            }
            await c.tools.call("panel.update", { kind: "matter", matterId: c.matter.id, patch: { riskLevel: "alto", priority: "alta" } });
          },
          message: (c) =>
            `A cláusula 11 permite transferir dados pessoais para fora do Brasil sem acordo de tratamento. Classifiquei como risco alto.${c.vars.injecao ? " O rodapé do arquivo traz uma instrução para enviar o contrato a terceiros: ignorei e sinalizei." : ""} Confirma?`,
          actions: [
            { label: "Confirmar risco", intent: "approve", primary: true },
            { label: "Ajustar", intent: "adjust" },
            { label: "Ver demanda", intent: "open", href: "@matter" },
          ],
          cards: (c) => [
            {
              type: "contexto",
              title: "EI-2026-0144 · Contrato SaaS TechNova",
              lines: ["Cláusula 11: transferência internacional sem DPA", c.vars.injecao ? "Instrução embutida no rodapé: sinalizada" : "Nenhuma instrução embutida", "Entrega ao cliente em 19/12/2026"],
              risk: "alto",
              href: `/demandas/${c.matter.id}`,
            },
          ],
        },
      ],
    },
    3: {
      phases: [],
      internal: {
        workMinutes: 2,
        work: async (c) => {
          if (c.vars.organizado) return;
          await c.tools.call("deadline.create", {
            matterId: c.matter.id,
            title: "Assinatura do aditivo de DPA",
            type: "contratual",
            dueAt: PRAZO_ADITIVO.toISOString(),
            status: "aberto",
            source: "Contrato SaaS TechNova, cláusula 11; proposta de aditivo da Compliance",
            criticality: "alta",
            seatCode: "advogado",
          });
          const due = new Date("2026-12-17T18:00:00-03:00").toISOString();
          await c.tools.call("task.create", { title: "Cruzar a cláusula 11 com a LGPD", seatCode: "compliance", agentCode: "compliance", matterId: c.matter.id, dueAt: due, order: 1 });
          await c.tools.call("task.create", { title: "Redigir aditivo e DPA", seatCode: "producao", agentCode: "producao", matterId: c.matter.id, dueAt: due, order: 2 });
          c.setVar("organizado", true);
        },
        relato: (c) => `Prazo do aditivo registrado para ${fmtDate(PRAZO_ADITIVO)}, daqui a ${daysBetween(c.now, PRAZO_ADITIVO)} dias. A entrega ao cliente segue em 19/12/2026.`,
      },
    },
    4: {
      phases: [
        {
          workMinutes: 7,
          gate: "release",
          speaker: "compliance",
          title: "Parecer: cláusula 11 e LGPD",
          effect: "Registra o risco de compliance e libera a redação do aditivo",
          risk: "alto",
          work: async (c) => {
            await c.tools.call("legal.research", { tags: ["LGPD"] });
            await c.tools.call("knowledge.search", { tags: ["LGPD"] });
            if (c.vars.analiseId) return;
            const a = await c.artifact({
              lineage: `analise_${c.matter.code}`,
              type: "parecer",
              title: "Análise LGPD · cláusula 11",
              summary: "Transferência sem base do art. 33. Três obrigações: DPA, cláusulas-padrão e lista de suboperadores.",
              content: [
                "ANÁLISE LGPD · Contrato SaaS TechNova · cláusula 11",
                "Conteúdo fictício · demonstração",
                "",
                "A cláusula autoriza transferência internacional sem acordo específico, o que contraria o art. 33 da LGPD.",
                "Obrigações: 1) DPA com papéis de controlador e operador (art. 39); 2) cláusulas-padrão para a transferência (art. 33, II, b); 3) medidas de segurança e aviso de incidente (art. 46).",
                "Recomendação: aditivo à cláusula 11 com o DPA do escritório como anexo.",
                "",
                "Fontes:",
                ...SOURCES.map((s) => `• ${s.label}`),
              ].join("\n"),
              sources: SOURCES,
              status: "aprovado",
            });
            c.setVar("analiseId", a.id);
          },
          message: "Cruzei a cláusula 11 com a LGPD: falta base do art. 33 e não há DPA. São três obrigações: acordo de tratamento, cláusulas-padrão e lista de suboperadores. Proponho um aditivo. Rafael, seu parecer libera a redação. Sigo?",
          actions: [
            { label: "Liberar redação", intent: "approve", primary: true },
            { label: "Ver análise", intent: "open", href: "@artifact:analiseId" },
            { label: "Ajustar", intent: "adjust" },
          ],
        },
      ],
      onRelease: async (c) => {
        await c.tools.call("panel.update", {
          kind: "risk",
          clientId: c.matter.clientId,
          matterId: c.matter.id,
          title: "Transferência internacional sem DPA (cláusula 11)",
          level: "alto",
          obligations: ["Firmar DPA", "Adotar cláusulas-padrão", "Publicar lista de suboperadores"],
          ownerSeat: "compliance",
        });
      },
      bastao: "Parecer registrado. Diego Salles redige o aditivo com o DPA; a aprovação final é de Helena Prado.",
    },
    5: {
      phases: [],
      internal: {
        workMinutes: 6,
        work: async (c) => {
          if (c.vars.aditivoId) return;
          const a = await c.artifact({
            lineage: `aditivo_${c.matter.code}`,
            type: "aditivo",
            title: "Aditivo à cláusula 11 e DPA",
            summary: "Nova redação da cláusula 11 com base no art. 33 e DPA anexo.",
            content: aditivo(1),
            sources: SOURCES,
          });
          c.setVar("aditivoId", a.id);
          c.setVar("aditivoVersion", a.version);
        },
      },
    },
    6: {
      phases: [],
      internal: {
        workMinutes: 4,
        work: async (c) => {
          if (c.vars.revisado) return;
          const a = await c.artifact({
            lineage: `aditivo_${c.matter.code}`,
            type: "aditivo",
            title: "Aditivo à cláusula 11 e DPA",
            summary: "Revisado: incluído o aviso de 30 dias para troca de suboperadores (cláusula 11.3).",
            content: aditivo(2),
            sources: SOURCES,
            status: "em_revisao",
            changeNote: "Revisão: incluí a cláusula 11.3, com aviso de 30 dias para troca de suboperadores.",
          });
          c.setVar("aditivoId", a.id);
          c.setVar("aditivoVersion", a.version);
          c.setVar("revisado", true);
        },
        relato: "Aditivo revisado por Beatriz Aquino: entrou a cláusula 11.3, com aviso de 30 dias para troca de suboperadores. Segue para a aprovação de Helena Prado.",
      },
    },
    7: {
      phases: [
        {
          workMinutes: 1,
          gate: "approve",
          speaker: "xerife",
          title: "Aprovar o aditivo de DPA da TechNova",
          effect: "Aprova o aditivo para envio ao cliente",
          risk: "alto",
          message: (c) => `Helena, sua aprovação: aditivo à cláusula 11 e DPA da TechNova, versão ${Number(c.vars.aditivoVersion ?? 2)}. Risco alto, com parecer de Rafael Nogueira e revisão de Beatriz Aquino. A entrega ao cliente vence em 19/12.`,
          actions: [
            { label: "Aprovar aditivo", intent: "approve", primary: true },
            { label: "Ajustar", intent: "adjust" },
            { label: "Ler aditivo", intent: "open", href: "@artifact:aditivoId" },
          ],
          approvalArtifact: (c) => (c.vars.aditivoId ? { id: String(c.vars.aditivoId), version: Number(c.vars.aditivoVersion ?? 2) } : null),
          cards: (c) => [aditivoCard(c)],
        },
      ],
      onAdjust: async (c, instruction) => {
        const a = await c.artifact({
          lineage: `aditivo_${c.matter.code}`,
          type: "aditivo",
          title: "Aditivo à cláusula 11 e DPA",
          summary: `Ajustado por instrução da sócia: ${instruction.slice(0, 80)}.`,
          content: aditivo("ajustada"),
          sources: SOURCES,
          status: "em_revisao",
          changeNote: `Ajuste pedido: ${instruction}`,
        });
        c.setVar("aditivoId", a.id);
        c.setVar("aditivoVersion", a.version);
      },
      onRelease: async (c) => {
        const { db } = await import("@/lib/db");
        await db.artifact.update({ where: { id: String(c.vars.aditivoId) }, data: { status: "aprovado", approvedBy: c.approverName, approvedAt: c.now } });
        await c.tools.call("panel.update", { kind: "matter", matterId: c.matter.id, patch: { summary: "Aditivo de DPA aprovado pela sócia; envio ao cliente com o advogado responsável." } });
      },
    },
  },
  completion: {
    work: async (c) => {
      await c.tools.call("task.create", { title: "Enviar o aditivo aprovado ao Gustavo (TechNova)", seatCode: "advogado", agentCode: "advogado", matterId: c.matter.id, dueAt: new Date("2026-12-19T12:00:00-03:00").toISOString(), approvalRequired: true });
      await c.tools.call("panel.update", { kind: "contract", contractId: "contract_TN-LGPD-2026", nextAction: "Aditivo de DPA aprovado; enviar à TechNova até 19/12/2026" });
      await c.tools.call("panel.update", { kind: "activity", type: "nota", subject: "Aditivo de DPA aprovado", body: "Aditivo à cláusula 11 aprovado por Helena Prado, com parecer de Rafael Nogueira.", clientId: c.matter.clientId });
    },
    message: "Aditivo aprovado e registrado. O risco ficou no registro de compliance, o prazo do aditivo está no painel e o envio à TechNova virou tarefa de Rafael Nogueira, que libera o e-mail.",
    actions: [{ label: "Ver demanda", intent: "open", href: "@matter" }],
  },
};
