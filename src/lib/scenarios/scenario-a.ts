import { daysBetween } from "@/lib/clock";
import { fmtDate, fmtTime } from "@/lib/format";
import type { MessageCard } from "@/lib/domain";
import type { ScenarioScript, ScriptCtx } from "./types";

// Cenário A — revisão de cláusula contratual (seção 7.2). O roteiro principal da demonstração.

const AVISO = new Date("2027-04-01T18:00:00-03:00");
const FIM = new Date("2027-06-30T18:00:00-03:00");

const SOURCES_DOSSIE = [
  { id: "cc-421", label: "Código Civil, art. 421" },
  { id: "cc-422", label: "Código Civil, art. 422" },
  { id: "cc-473", label: "Código Civil, art. 473" },
  { id: "int-parecer-12-2025", label: "Parecer 12/2025 (DEMO)" },
];

const SOURCES_REVISADAS = [
  { id: "cc-421", label: "Código Civil, art. 421" },
  { id: "cc-422", label: "Código Civil, art. 422" },
  { id: "cc-473", label: "Código Civil, art. 473" },
  { id: "int-checklist-v2", label: "Checklist de Renovação v2 (DEMO)" },
];

function proposedDeadline(c: ScriptCtx): Date {
  const iso = c.vars.avisoProposto as string | undefined;
  return iso ? new Date(iso) : AVISO;
}

function artifactCard(c: ScriptCtx, varName: string, title: string, version: number, sources: number, summary: string): MessageCard {
  return { type: "artefato", title, lines: summary.split(". ").slice(0, 3).map((s) => (s.endsWith(".") ? s : `${s}.`)), version, sources, artifactId: String(c.vars[varName] ?? ""), href: c.vars[varName] ? `/conversas/${c.conversationId}/documento/${c.vars[varName]}` : undefined, badge: "não enviado" };
}

function notaTecnica(focus: string, version: number | string, sources: typeof SOURCES_DOSSIE, formal: boolean): string {
  return [
    `NOTA TÉCNICA · Revisão da cláusula 8.2 · Fornecimento 2026 · versão ${version}`,
    "Conteúdo fictício · demonstração",
    "",
    "1. Objeto",
    "Revisão do prazo e da renovação automática da cláusula 8.2 da minuta v3 do contrato de fornecimento entre a Nordeste Alimentos S.A. e seu fornecedor.",
    "",
    "2. Fatos",
    "Contrato assinado em 01/07/2026, vigência de 12 meses até 30/06/2027, renovação automática por 12 meses, aviso prévio de 90 dias por escrito, multa de 10% do saldo, foro de São Paulo. O prazo de aviso cai em 01/04/2027.",
    "",
    "3. Análise",
    `${focus}`,
    "A cláusula admite renovação automática e exige aviso em 90 dias. O aceite de e-mail como forma de aviso reduz a segurança probatória: quem notifica precisa provar o recebimento (Código Civil, arts. 422 e 473). O prazo de 90 dias é curto para o porte do contrato. A multa de 10% do saldo precisa de teto expresso (Código Civil, art. 475).",
    "",
    "4. Recomendação",
    "Aviso por carta com AR ou protocolo eletrônico, além do e-mail. Prazo de aviso de 120 dias. Teto expresso para a multa.",
    "",
    "5. Fontes",
    ...sources.map((s) => `• ${s.label}`),
    "",
    formal ? "Respeitosamente submetida à validação do advogado responsável." : "Para validação do advogado responsável.",
  ].join("\n");
}

function resposta(formal: boolean): string {
  return formal
    ? "Prezada Mariana,\n\nRecebemos a minuta atualizada e analisamos a cláusula 8.2. Identificamos dois pontos de atenção: a validade do aviso por correio eletrônico e o prazo de 90 dias, que entendemos curto para o porte do contrato. Sugerimos que o aviso seja feito por carta com aviso de recebimento e que o prazo passe a 120 dias. Segue anexa a proposta de redação.\n\nAtenciosamente,\nRafael Nogueira"
    : "Olá, Mariana. Recebi a minuta atualizada. Analisei a cláusula 8.2 e encontrei dois pontos de atenção: a validade do aviso por e-mail e o prazo de 90 dias, curto para o porte do contrato. Sugiro aviso por carta com AR e prazo de 120 dias. Segue a proposta de redação. Rafael";
}

function focusText(instruction: string | null): string {
  const t = (instruction ?? "").toLowerCase();
  if (t.includes("multa")) return "Foco pedido pelo advogado: a multa sem teto, sem perder de vista a forma do aviso.";
  if (t.includes("aviso") || t.includes("prazo")) return "Foco pedido pelo advogado: a forma do aviso e o prazo de 90 dias.";
  return "Análise dos dois riscos identificados, sem foco específico pedido.";
}

export const SCENARIO_A: ScenarioScript = {
  code: "A",
  matterCode: "EI-2026-0142",
  flowCode: "contratos.revisao",
  approverKey: "rafael",
  steps: {
    1: {
      phases: [
        {
          workMinutes: 0,
          gate: "release",
          speaker: "xerife",
          title: "Enquadramento da demanda EI-2026-0142",
          effect: "Abre a demanda e instancia o fluxo de revisão contratual",
          message:
            "A Mariana, da Nordeste Alimentos, pediu a revisão da cláusula 8.2. Vinculei o contrato Fornecimento 2026 e a minuta v3. Vou montar a equipe: Controladoria, Camila na análise, Diego na redação e Beatriz na revisão. Você fecha a validação. Pode seguir?",
          actions: [
            { label: "Pode seguir", intent: "approve", primary: true },
            { label: "Ver mensagem", intent: "open", href: "@email:emailId" },
            { label: "Ajustar", intent: "adjust" },
          ],
          cards: () => [
            {
              type: "contexto",
              title: "EI-2026-0142 · Revisão da cláusula de renovação",
              lines: ["Cliente: Nordeste Alimentos · Mariana Lopes", "Contrato: Fornecimento 2026", "Serviço: revisão contratual", "Documentos: minuta v3 e duas revisões anteriores"],
              href: "/demandas/matter_EI-2026-0142",
            },
          ],
        },
      ],
      onAdjust: async (c, instruction) => {
        c.setVar("enquadramento", instruction);
      },
    },
    2: {
      phases: [],
      internal: {
        workMinutes: 1,
        work: async (c) => {
          await c.tools.call("panel.update", { kind: "matter", matterId: c.matter.id, patch: { riskLevel: "medio", priority: "normal", universe: "Contratos" } });
        },
      },
    },
    3: {
      phases: [
        {
          workMinutes: 1,
          gate: "release",
          title: "Prazo de aviso prévio",
          effect: "Registra o prazo de aviso prévio como confirmado",
          work: async (c) => {
            if (c.vars.tarefasCriadas) return;
            const due = new Date("2026-12-11T18:00:00-03:00").toISOString();
            await c.tools.call("task.create", { title: "Analisar cláusula 8.2", seatCode: "subsidios", agentCode: "subsidios", matterId: c.matter.id, dueAt: due, order: 1 });
            await c.tools.call("task.create", { title: "Redigir nota técnica e resposta à Mariana", seatCode: "producao", agentCode: "producao", matterId: c.matter.id, dueAt: due, order: 2 });
            await c.tools.call("task.create", { title: "Revisar antes da validação", seatCode: "revisao", agentCode: "revisao", matterId: c.matter.id, dueAt: due, order: 3, approvalRequired: true });
            c.setVar("tarefasCriadas", true);
            c.setVar("avisoProposto", AVISO.toISOString());
          },
          message: (c) =>
            `Abri 3 tarefas e registrei o prazo de aviso prévio em ${fmtDate(proposedDeadline(c))}, daqui a ${daysBetween(c.now, proposedDeadline(c))} dias. O contrato termina em ${fmtDate(FIM)}. Confirma a data?`,
          actions: [
            { label: "Confirmar", intent: "approve", primary: true },
            { label: "Corrigir", intent: "adjust" },
          ],
          cards: (c) => [
            {
              type: "prazo",
              title: "Aviso prévio de não renovação",
              lines: [`${fmtDate(proposedDeadline(c))} · daqui a ${daysBetween(c.now, proposedDeadline(c))} dias`, "Criticidade alta", "Responsável: Rafael Nogueira", "Fonte: cláusula 8.2 da minuta v3"],
            },
          ],
        },
      ],
      onAdjust: async (c, instruction) => {
        const m = instruction.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/);
        if (m) {
          const year = m[3] ? Number(m[3]) : 2027;
          c.setVar("avisoProposto", new Date(`${year}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}T18:00:00-03:00`).toISOString());
        }
      },
      onRelease: async (c) => {
        await c.tools.call("deadline.create", {
          matterId: c.matter.id,
          title: "Aviso prévio de não renovação",
          type: "contratual",
          dueAt: proposedDeadline(c).toISOString(),
          status: "confirmado",
          source: "Contrato Fornecimento 2026, cláusula 8.2 (minuta v3), confirmado por Rafael Nogueira",
          criticality: "alta",
          seatCode: "advogado",
        });
      },
    },
    4: {
      phases: [
        {
          workMinutes: 3,
          gate: "instruction",
          title: "Foco da pesquisa",
          effect: "Define o foco do dossiê",
          work: async (c) => {
            const docs = await c.tools.call<Array<{ id: string; name: string }>>("docs.find", { matterId: c.matter.id });
            const minuta = docs.data.find((d) => d.name.startsWith("Minuta v3"));
            if (minuta) await c.tools.call("docs.read", { documentId: minuta.id });
            await c.tools.call("legal.research", { tags: ["contratos", "renovação"] });
          },
          message:
            "Li a cláusula 8.2. Dois riscos: o e-mail vale como aviso, o que enfraquece a prova, e a multa de 10% não tem teto. Preciso de mais alguns minutos para fechar as fontes. Quer que eu foque no quê?",
          actions: [
            { label: "Focar no aviso", intent: "instruct", instruction: "Focar no aviso prévio e no prazo de 90 dias", primary: true },
            { label: "Focar na multa", intent: "instruct", instruction: "Focar na multa sem teto" },
            { label: "Siga", intent: "instruct", instruction: "Seguir com os dois riscos" },
          ],
        },
        {
          workMinutes: 8,
          gate: "release",
          title: "Dossiê da cláusula 8.2",
          effect: "Fecha a pesquisa e passa para a redação",
          work: async (c) => {
            await c.tools.call("knowledge.search", { tags: ["renovação", "aviso prévio"] });
            c.setVar("foco", c.instruction);
            const a = await c.artifact({
              lineage: `dossie_${c.matter.code}`,
              type: "dossie",
              title: "Dossiê · cláusula 8.2",
              summary: "Quatro fontes, dois riscos e uma recomendação. O aviso por e-mail enfraquece a prova. O prazo de 90 dias é curto; sugerir 120.",
              content: [
                "DOSSIÊ · Cláusula 8.2 · Fornecimento 2026",
                "Conteúdo fictício · demonstração",
                "",
                focusText(c.instruction),
                "",
                "Fatos: assinado em 01/07/2026; vigência até 30/06/2027; renovação automática por 12 meses; aviso de 90 dias por escrito; multa de 10% do saldo; foro de São Paulo.",
                "",
                "Risco 1 · Aviso por e-mail: a cláusula considera válida a comunicação por correio eletrônico. Sem confirmação de leitura, a prova do recebimento fica frágil (Código Civil, arts. 422 e 473).",
                "Risco 2 · Multa sem teto: 10% do saldo, sem limite expresso (Código Civil, art. 475).",
                "",
                "Recomendação: carta com AR ou protocolo eletrônico, além do e-mail; prazo de 120 dias; teto expresso para a multa.",
                "",
                "Fontes:",
                ...SOURCES_DOSSIE.map((s) => `• ${s.label}`),
              ].join("\n"),
              sources: SOURCES_DOSSIE,
              status: "aprovado",
            });
            c.setVar("dossieId", a.id);
          },
          message: (c) =>
            (c.instruction ?? "").toLowerCase().includes("multa")
              ? "Dossiê pronto: 4 fontes, 2 riscos e uma recomendação. A multa precisa de teto expresso, e o prazo de 90 dias é curto para o porte do contrato; sugiro 120. Mando para o Diego redigir?"
              : "Dossiê pronto: 4 fontes, 2 riscos e uma recomendação. O prazo de 90 dias é curto para o porte do contrato; sugiro 120. Mando para o Diego redigir?",
          actions: [
            { label: "Mandar para o Diego", intent: "approve", primary: true },
            { label: "Ver dossiê", intent: "open", href: "@artifact:dossieId" },
          ],
          cards: (c) => [artifactCard(c, "dossieId", "Dossiê · cláusula 8.2", 1, 4, "Aviso por e-mail enfraquece a prova. Multa de 10% sem teto. Prazo de 90 dias curto; sugerir 120")],
        },
      ],
      bastao: "Passei para o Diego. Ele escreve a nota técnica e a resposta para a Mariana. Te aviso quando estiver pronto.",
    },
    5: {
      phases: [
        {
          workMinutes: 11,
          gate: "release",
          title: "Nota técnica v1 e resposta",
          effect: "Envia a nota e a resposta para a revisão técnica",
          work: async (c) => {
            if (c.vars.notaId) return;
            await c.tools.call("knowledge.search", { tags: ["renovação"] });
            const nota = await c.artifact({
              lineage: `nota_${c.matter.code}`,
              type: "nota_tecnica",
              title: "Nota técnica · cláusula 8.2",
              summary: "Recomenda aviso por carta com AR e prazo de 120 dias. Pede teto expresso para a multa. Cita o Parecer 12/2025.",
              content: notaTecnica(focusText(c.vars.foco as string | null), 1, SOURCES_DOSSIE, false),
              sources: SOURCES_DOSSIE,
            });
            const resp = await c.artifact({
              lineage: `resposta_${c.matter.code}`,
              type: "resposta_cliente",
              title: "Resposta para a Mariana",
              summary: "Dois pontos de atenção: aviso por e-mail e prazo de 90 dias. Sugere carta com AR e 120 dias. Tom direto.",
              content: resposta(false),
              sources: SOURCES_DOSSIE,
            });
            const draft = await c.tools.call<{ messageId: string }>("mail.draft", {
              to: "mariana.lopes@nordestealimentos.com.br",
              subject: "Re: Minuta atualizada · cláusula 8.2",
              body: resposta(false),
              matterId: c.matter.id,
              clientId: c.matter.clientId,
            });
            c.setVar("notaId", nota.id);
            c.setVar("respostaId", resp.id);
            c.setVar("draftId", draft.data.messageId);
          },
          message: "Nota técnica v1 pronta. Recomendo aviso por carta com AR e prazo de 120 dias. Também escrevi a resposta para a Mariana, em tom direto. Mando para a revisão?",
          actions: [
            { label: "Mandar para revisão", intent: "approve", primary: true },
            { label: "Ler nota", intent: "open", href: "@artifact:notaId" },
          ],
          cards: (c) => [artifactCard(c, "notaId", "Nota técnica · cláusula 8.2", 1, 4, "Aviso por carta com AR e prazo de 120 dias. Teto expresso para a multa. Resposta à Mariana em tom direto")],
        },
      ],
      onAdjust: async (c, instruction) => {
        const formal = /formal/i.test(instruction);
        const nota = await c.artifact({
          lineage: `nota_${c.matter.code}`,
          type: "nota_tecnica",
          title: "Nota técnica · cláusula 8.2",
          summary: `Versão ajustada: ${instruction.slice(0, 80)}. Mantém carta com AR e 120 dias.`,
          content: notaTecnica(focusText(c.vars.foco as string | null), "ajustada", SOURCES_DOSSIE, formal),
          sources: SOURCES_DOSSIE,
          changeNote: `Ajuste pedido: ${instruction}`,
        });
        const resp = await c.artifact({
          lineage: `resposta_${c.matter.code}`,
          type: "resposta_cliente",
          title: "Resposta para a Mariana",
          summary: formal ? "Mesmo conteúdo, em tom mais formal." : `Ajustada: ${instruction.slice(0, 80)}.`,
          content: resposta(formal),
          sources: SOURCES_DOSSIE,
          changeNote: `Ajuste pedido: ${instruction}`,
        });
        c.setVar("notaId", nota.id);
        c.setVar("respostaId", resp.id);
        c.setVar("formal", formal);
      },
    },
    6: {
      phases: [
        {
          workMinutes: 6,
          gate: "release",
          title: "Revisão técnica",
          effect: "Envia a nota v2 e a resposta para a validação",
          work: async (c) => {
            if (c.vars.revisado) return;
            const k = await c.tools.call<Array<{ title: string; status: string }>>("knowledge.search", { tags: ["renovação", "aviso prévio"] });
            const obsolete = k.data.find((i) => i.status === "obsoleto");
            const formal = Boolean(c.vars.formal);
            const nota = await c.artifact({
              lineage: `nota_${c.matter.code}`,
              type: "nota_tecnica",
              title: "Nota técnica · cláusula 8.2",
              summary: "Carta com AR e prazo de 120 dias. Parecer 12/2025, obsoleto, trocado pela Checklist de Renovação v2. Quatro fontes conferidas.",
              content: notaTecnica(focusText(c.vars.foco as string | null), 2, SOURCES_REVISADAS, formal),
              sources: SOURCES_REVISADAS,
              status: "em_revisao",
              changeNote: `Troquei o ${obsolete?.title ?? "Parecer 12/2025"}, obsoleto desde novembro, pela Checklist de Renovação v2.`,
            });
            const resp = await c.artifact({
              lineage: `resposta_${c.matter.code}`,
              type: "resposta_cliente",
              title: "Resposta para a Mariana",
              summary: "Consistente com a nota v2. Dois pontos de atenção e a proposta de carta com AR e 120 dias.",
              content: resposta(formal),
              sources: SOURCES_REVISADAS,
              status: "em_revisao",
              changeNote: "Revisada: consistente com a nota técnica v2.",
            });
            c.setVar("notaId", nota.id);
            c.setVar("notaVersion", nota.version);
            c.setVar("respostaId", resp.id);
            c.setVar("revisado", true);
          },
          message: "Revisei. Um ponto: a nota cita o Parecer 12/2025, que está obsoleto desde novembro. Troquei pela Checklist de Renovação v2. A resposta está consistente. Envio para a sua validação?",
          actions: [
            { label: "Enviar à validação", intent: "approve", primary: true },
            { label: "Ver ajuste", intent: "open", href: "@artifact:notaId" },
          ],
          cards: (c) => [artifactCard(c, "notaId", "Nota técnica · cláusula 8.2", 2, 4, "Parecer 12/2025 trocado pela Checklist de Renovação v2. Carta com AR e 120 dias. Resposta consistente")],
        },
      ],
    },
    7: {
      phases: [
        {
          workMinutes: 1,
          gate: "approve",
          speaker: "xerife",
          title: "Aprovar e enviar a resposta à Mariana",
          effect: "Libera o envio da resposta, versão 2",
          message: (c) => `Sua validação: nota técnica v${Number(c.vars.notaVersion ?? 2)} e resposta para a Mariana. Risco médio, prazo em ${fmtDate(proposedDeadline(c))}, 4 fontes conferidas. Aprovar libera o envio.`,
          actions: [
            { label: "Aprovar e enviar", intent: "approve", primary: true },
            { label: "Ajustar texto", intent: "adjust" },
            { label: "Ler nota", intent: "open", href: "@artifact:notaId" },
          ],
          approvalArtifact: (c) => (c.vars.respostaId ? { id: String(c.vars.respostaId), version: Number(c.vars.respostaVersion ?? 2) } : null),
          work: async (c) => {
            const { db } = await import("@/lib/db");
            const resp = await db.artifact.findUnique({ where: { id: String(c.vars.respostaId) } });
            c.setVar("respostaVersion", resp?.version ?? 2);
          },
          cards: (c) => [
            {
              type: "liberacao",
              title: "Aprovar e enviar a resposta",
              lines: [`Resposta para a Mariana, versão ${Number(c.vars.respostaVersion ?? 2)}`, "Efeito: o e-mail sai para mariana.lopes@nordestealimentos.com.br"],
              risk: "medio",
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
          title: "Resposta para a Mariana",
          summary: `Ajustada por instrução: ${instruction.slice(0, 80)}.`,
          content: resposta(formal),
          sources: SOURCES_REVISADAS,
          status: "em_revisao",
          changeNote: `Ajuste pedido na validação: ${instruction}`,
        });
        c.setVar("respostaId", resp.id);
        c.setVar("respostaVersion", resp.version);
        c.setVar("formal", formal);
      },
      onRelease: async (c) => {
        const { db } = await import("@/lib/db");
        const resp = await db.artifact.findUniqueOrThrow({ where: { id: String(c.vars.respostaId) } });
        await c.tools.call("mail.send", { messageId: String(c.vars.draftId), body: resp.content });
        const at = c.now;
        await db.artifact.update({ where: { id: resp.id }, data: { status: "enviado", sentAt: at, approvedBy: c.approverName, approvedAt: at } });
        await db.artifact.updateMany({ where: { id: String(c.vars.notaId) }, data: { status: "aprovado", approvedBy: c.approverName, approvedAt: at } });
        c.setVar("sentAt", at.toISOString());
        c.setVar("sentVersion", resp.version);
      },
    },
  },
  completion: {
    work: async (c) => {
      await c.tools.call("panel.update", { kind: "time", personId: c.approverPersonId, matterId: c.matter.id, minutes: 40, description: "Validação e envio da resposta (cenário A)" });
      await c.tools.call("panel.update", { kind: "contract", contractId: "contract_NA-FORN-2026", nextAction: "Resposta enviada à Mariana; acompanhar retorno do fornecedor" });
      await c.tools.call("client.report.build", {
        clientId: c.matter.clientId,
        lineage: "report_nordeste_2026-12",
        title: "Relatório mensal · dezembro de 2026",
        summary: "Revisão da cláusula 8.2 concluída e resposta enviada.",
        content: "Revisão da cláusula 8.2 concluída em sete etapas. Resposta enviada à Mariana com a recomendação de carta com AR e prazo de 120 dias. Aviso prévio monitorado para 01/04/2027.",
      });
      await c.tools.call("panel.update", { kind: "activity", type: "e-mail", subject: "Resposta sobre a cláusula 8.2", body: "Resposta enviada com aprovação de Rafael Nogueira.", clientId: c.matter.clientId });
    },
    message: (c) => {
      const at = c.vars.sentAt ? new Date(String(c.vars.sentAt)) : c.now;
      return `Resposta enviada às ${fmtTime(at)}, versão ${Number(c.vars.sentVersion ?? 2)}, com a sua aprovação registrada. Atualizei o painel e deixei o relatório da Nordeste pronto para a revisão de amanhã.`;
    },
    actions: [{ label: "Ver envio", intent: "open", href: "@email:draftId" }],
  },
};
