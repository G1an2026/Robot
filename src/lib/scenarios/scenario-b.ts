import { daysBetween } from "@/lib/clock";
import { fmtDate } from "@/lib/format";
import type { MessageCard } from "@/lib/domain";
import type { ScenarioScript, ScriptCtx } from "./types";

// Cenário B — entrada trabalhista com prazo curto (seção 7.3).
// Intake registra e classifica risco alto (Rafael confirma), Compliance mapeia exposição,
// Diego redige resposta e estratégia de acordo, Financeiro provisiona, Beatriz revisa, Rafael valida o envio.

const PRAZO = new Date("2027-01-12T18:00:00-03:00");

const SOURCES = [
  { id: "clt-59", label: "CLT, art. 59" },
  { id: "clt-74", label: "CLT, art. 74, § 2º" },
  { id: "clt-611a", label: "CLT, art. 611-A" },
  { id: "int-modelo-notificacao", label: "Modelo: resposta a notificação trabalhista (DEMO)" },
];

function card(c: ScriptCtx, varName: string, title: string, version: number, lines: string[]): MessageCard {
  const id = c.vars[varName] ? String(c.vars[varName]) : "";
  return { type: "artefato", title, lines, version, sources: SOURCES.length, artifactId: id, href: id ? `/conversas/${c.conversationId}/documento/${id}` : undefined, badge: "não enviado" };
}

function respostaTexto(formal: boolean): string {
  return [
    "RESPOSTA À NOTIFICAÇÃO EXTRAJUDICIAL · Clínica Vida Plena",
    "Conteúdo fictício · demonstração",
    "",
    formal ? "Prezada Senhora Joana Ribeiro," : "Prezada Joana,",
    "",
    "Acusamos o recebimento da notificação sobre horas extras no período de dezembro de 2024 a novembro de 2026.",
    "A Clínica Vida Plena reserva todos os seus direitos e solicita a indicação dos dias e jornadas que fundamentam o pedido, para conferência com os registros de ponto (CLT, art. 74, § 2º).",
    "Sem prejuízo da apuração, a Clínica se coloca à disposição para uma reunião de conciliação na segunda quinzena de dezembro.",
    "",
    "Atenciosamente,",
    "Rafael Nogueira · We Unfold Advocacia (DEMO)",
  ].join("\n");
}

const ESTRATEGIA = [
  "ESTRATÉGIA DE ACORDO · EI-2026-0143",
  "Conteúdo fictício · demonstração",
  "",
  "Estimativa da notificante: R$ 180.000. Exposição provável após conferência do ponto: R$ 120.000 a R$ 140.000.",
  "Banco de horas sem acordo coletivo no período (CLT, art. 59, § 2º; art. 611-A): ponto fraco da defesa.",
  "Faixa de acordo recomendada: R$ 70.000 a R$ 95.000, em até quatro parcelas.",
  "Provisão contábil sugerida: R$ 95.000.",
  "Risco reflexo: outros 11 colaboradores na mesma escala 12x36 (possível ação coletiva).",
].join("\n");

export const SCENARIO_B: ScenarioScript = {
  code: "B",
  matterCode: "EI-2026-0143",
  flowCode: "trabalhista.notificacao",
  approverKey: "rafael",
  steps: {
    1: {
      phases: [],
      internal: {
        workMinutes: 1,
        work: async (c) => {
          const docs = await c.tools.call<Array<{ id: string; name: string }>>("docs.find", { matterId: c.matter.id });
          const notif = docs.data.find((d) => d.name.startsWith("Notificação"));
          if (notif) await c.tools.call("docs.read", { documentId: notif.id });
        },
        relato: "Registrei a notificação da Clínica Vida Plena como EI-2026-0143 e vinculei os cartões de ponto e o contrato de trabalho da Joana Ribeiro.",
      },
    },
    2: {
      phases: [
        {
          workMinutes: 2,
          gate: "release",
          speaker: "intake",
          title: "Triagem: risco alto na EI-2026-0143",
          effect: "Confirma risco alto e prazo de resposta",
          risk: "alto",
          work: async (c) => {
            await c.tools.call("panel.update", { kind: "matter", matterId: c.matter.id, patch: { riskLevel: "alto", priority: "alta", universe: "Trabalhista" } });
          },
          message: (c) =>
            `Classifiquei a notificação da Joana Ribeiro como risco alto: horas extras de dois anos, estimadas em R$ 180.000, e 312 dias acima de 8 horas no ponto. A resposta vence em ${fmtDate(PRAZO)}, daqui a ${daysBetween(c.now, PRAZO)} dias. Confirma o risco?`,
          actions: [
            { label: "Confirmar risco", intent: "approve", primary: true },
            { label: "Ajustar", intent: "adjust" },
            { label: "Ver demanda", intent: "open", href: "@matter" },
          ],
          cards: (c) => [
            {
              type: "contexto",
              title: "EI-2026-0143 · Notificação trabalhista",
              lines: ["Cliente: Clínica Vida Plena", "Notificante: Joana Ribeiro, técnica de enfermagem", "Valor estimado: R$ 180.000", `Prazo: ${fmtDate(PRAZO)} · ${daysBetween(c.now, PRAZO)} dias`],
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
          const due = new Date("2026-12-18T18:00:00-03:00").toISOString();
          await c.tools.call("task.create", { title: "Mapear exposição e risco coletivo", seatCode: "compliance", agentCode: "compliance", matterId: c.matter.id, dueAt: due, order: 1 });
          await c.tools.call("task.create", { title: "Redigir resposta e estratégia de acordo", seatCode: "producao", agentCode: "producao", matterId: c.matter.id, dueAt: due, order: 2 });
          await c.tools.call("task.create", { title: "Revisar resposta antes da validação", seatCode: "revisao", agentCode: "revisao", matterId: c.matter.id, dueAt: due, order: 3, approvalRequired: true });
          await c.tools.call("panel.update", { kind: "expense", supplier: "Provisão · EI-2026-0143 (Joana Ribeiro)", category: "Provisão trabalhista", amountCents: 9_500_000, dueAt: PRAZO.toISOString(), costCenter: "Trabalhista" });
          c.setVar("organizado", true);
        },
        relato: (c) => `Prazo de resposta em ${fmtDate(PRAZO)} monitorado, daqui a ${daysBetween(c.now, PRAZO)} dias. Abri 3 tarefas e lancei uma provisão de R$ 95.000 no financeiro.`,
      },
    },
    4: {
      phases: [
        {
          workMinutes: 6,
          gate: "release",
          speaker: "compliance",
          title: "Exposição e risco coletivo",
          effect: "Registra o risco de compliance e passa para a redação",
          work: async (c) => {
            await c.tools.call("legal.research", { tags: ["trabalhista", "jornada"] });
            await c.tools.call("knowledge.search", { tags: ["trabalhista", "notificação"] });
          },
          message:
            "Dois pontos além do valor: a escala 12x36 tem outros 11 colaboradores, o que abre risco de ação coletiva, e a clínica é conhecida na região, o que expõe a imagem. Registro no risco de compliance e passo para Diego Salles?",
          actions: [
            { label: "Registrar e seguir", intent: "approve", primary: true },
            { label: "Ajustar", intent: "adjust" },
          ],
          cards: () => [{ type: "contexto", title: "Exposição mapeada", lines: ["11 colaboradores na mesma escala 12x36", "Banco de horas sem acordo coletivo", "Exposição de imagem regional"], risk: "alto" }],
        },
      ],
      onRelease: async (c) => {
        await c.tools.call("panel.update", {
          kind: "risk",
          clientId: c.matter.clientId,
          matterId: c.matter.id,
          title: "Risco de ação coletiva na escala 12x36",
          level: "alto",
          obligations: ["Revisar o banco de horas", "Negociar acordo coletivo", "Mapear os 11 colaboradores da escala"],
          ownerSeat: "compliance",
        });
      },
      bastao: "Passei para Diego Salles, na produção: a resposta à Joana e a estratégia de acordo vêm a seguir.",
    },
    5: {
      phases: [
        {
          workMinutes: 9,
          gate: "release",
          title: "Resposta e estratégia de acordo",
          effect: "Envia a resposta e a estratégia para a revisão",
          work: async (c) => {
            if (c.vars.respostaId) return;
            const resp = await c.artifact({
              lineage: `resposta_${c.matter.code}`,
              type: "resposta_cliente",
              title: "Resposta à notificação de Joana Ribeiro",
              summary: "Reserva de direitos, pedido de detalhamento das jornadas e convite para conciliação.",
              content: respostaTexto(false),
              sources: SOURCES,
            });
            const estr = await c.artifact({
              lineage: `estrategia_${c.matter.code}`,
              type: "parecer",
              title: "Estratégia de acordo · Joana Ribeiro",
              summary: "Exposição provável de R$ 120 a 140 mil. Faixa de acordo de R$ 70 a 95 mil, em até quatro parcelas.",
              content: ESTRATEGIA,
              sources: SOURCES,
              status: "aprovado",
            });
            const draft = await c.tools.call<{ messageId: string }>("mail.draft", {
              to: "joana.ribeiro@correio.demo",
              subject: "Resposta à notificação extrajudicial · Clínica Vida Plena",
              body: respostaTexto(false),
              matterId: c.matter.id,
              clientId: c.matter.clientId,
            });
            c.setVar("respostaId", resp.id);
            c.setVar("estrategiaId", estr.id);
            c.setVar("draftId", draft.data.messageId);
          },
          message: "Resposta pronta, com reserva de direitos e convite para conciliação. Na estratégia, a faixa de acordo fica entre R$ 70 e 95 mil, em até quatro parcelas. Mando para a revisão de Beatriz Aquino?",
          actions: [
            { label: "Mandar para revisão", intent: "approve", primary: true },
            { label: "Ler resposta", intent: "open", href: "@artifact:respostaId" },
            { label: "Ver estratégia", intent: "open", href: "@artifact:estrategiaId" },
          ],
          cards: (c) => [card(c, "respostaId", "Resposta à notificação", 1, ["Reserva de direitos.", "Pede o detalhamento das jornadas.", "Convida para conciliação."])],
        },
      ],
      onAdjust: async (c, instruction) => {
        const formal = /formal/i.test(instruction);
        const resp = await c.artifact({
          lineage: `resposta_${c.matter.code}`,
          type: "resposta_cliente",
          title: "Resposta à notificação de Joana Ribeiro",
          summary: `Ajustada: ${instruction.slice(0, 80)}.`,
          content: respostaTexto(formal),
          sources: SOURCES,
          changeNote: `Ajuste pedido: ${instruction}`,
        });
        c.setVar("respostaId", resp.id);
        c.setVar("formal", formal);
      },
    },
    6: {
      phases: [],
      internal: {
        workMinutes: 4,
        work: async (c) => {
          if (c.vars.revisado) return;
          await c.tools.call("knowledge.search", { tags: ["trabalhista"] });
          const resp = await c.artifact({
            lineage: `resposta_${c.matter.code}`,
            type: "resposta_cliente",
            title: "Resposta à notificação de Joana Ribeiro",
            summary: "Revisada: incluída a referência ao art. 74, § 2º, da CLT e retirada a admissão implícita de jornada.",
            content: respostaTexto(Boolean(c.vars.formal)),
            sources: SOURCES,
            status: "em_revisao",
            changeNote: "Revisão: retirei uma frase que podia ser lida como admissão de jornada.",
          });
          c.setVar("respostaId", resp.id);
          c.setVar("respostaVersion", resp.version);
          c.setVar("revisado", true);
        },
        relato: "Revisão concluída por Beatriz Aquino: tirei uma frase que podia ser lida como admissão de jornada. Segue para a sua validação.",
      },
    },
    7: {
      phases: [
        {
          workMinutes: 1,
          gate: "approve",
          speaker: "xerife",
          title: "Aprovar e enviar a resposta à Joana",
          effect: "Libera o envio da resposta à notificante",
          risk: "alto",
          work: async (c) => {
            const { db } = await import("@/lib/db");
            const resp = await db.artifact.findUnique({ where: { id: String(c.vars.respostaId) } });
            c.setVar("respostaVersion", resp?.version ?? 2);
          },
          message: (c) => `Sua validação: resposta à Joana Ribeiro, versão ${Number(c.vars.respostaVersion ?? 2)}, revisada por Beatriz Aquino. Risco alto, prazo em ${fmtDate(PRAZO)}. Aprovar libera o envio.`,
          actions: [
            { label: "Aprovar e enviar", intent: "approve", primary: true },
            { label: "Ajustar texto", intent: "adjust" },
            { label: "Ler resposta", intent: "open", href: "@artifact:respostaId" },
          ],
          approvalArtifact: (c) => (c.vars.respostaId ? { id: String(c.vars.respostaId), version: Number(c.vars.respostaVersion ?? 2) } : null),
          cards: (c) => [
            {
              type: "liberacao",
              title: "Aprovar e enviar a resposta",
              lines: [`Resposta à notificação, versão ${Number(c.vars.respostaVersion ?? 2)}`, "Efeito: o e-mail sai para a notificante"],
              risk: "alto",
              version: Number(c.vars.respostaVersion ?? 2),
              artifactId: String(c.vars.respostaId ?? ""),
              href: c.vars.respostaId ? `/conversas/${c.conversationId}/documento/${c.vars.respostaId}` : undefined,
              badge: "não enviado",
            },
          ],
        },
      ],
      onAdjust: async (c, instruction) => {
        const formal = /formal/i.test(instruction) || Boolean(c.vars.formal);
        const resp = await c.artifact({
          lineage: `resposta_${c.matter.code}`,
          type: "resposta_cliente",
          title: "Resposta à notificação de Joana Ribeiro",
          summary: `Ajustada na validação: ${instruction.slice(0, 80)}.`,
          content: respostaTexto(formal),
          sources: SOURCES,
          status: "em_revisao",
          changeNote: `Ajuste pedido na validação: ${instruction}`,
        });
        c.setVar("respostaId", resp.id);
        c.setVar("respostaVersion", resp.version);
      },
      onRelease: async (c) => {
        const { db } = await import("@/lib/db");
        const resp = await db.artifact.findUniqueOrThrow({ where: { id: String(c.vars.respostaId) } });
        await c.tools.call("mail.send", { messageId: String(c.vars.draftId), body: resp.content });
        await db.artifact.update({ where: { id: resp.id }, data: { status: "enviado", sentAt: c.now, approvedBy: c.approverName, approvedAt: c.now } });
        c.setVar("sentVersion", resp.version);
      },
    },
  },
  completion: {
    work: async (c) => {
      await c.tools.call("panel.update", { kind: "time", personId: c.approverPersonId, matterId: c.matter.id, minutes: 35, description: "Validação e envio da resposta à notificação (cenário B)" });
      await c.tools.call("panel.update", { kind: "activity", type: "e-mail", subject: "Resposta à notificação de Joana Ribeiro", body: "Resposta enviada com aprovação de Rafael Nogueira; conciliação proposta.", clientId: c.matter.clientId });
    },
    message: (c) => `Resposta enviada à Joana, versão ${Number(c.vars.sentVersion ?? 2)}, com a sua aprovação. A provisão de R$ 95.000 e o risco coletivo estão no painel. O prazo de ${fmtDate(PRAZO)} segue monitorado até a conciliação.`,
    actions: [{ label: "Ver envio", intent: "open", href: "@email:draftId" }],
  },
};
