import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { db } from "./db";
import { audit, agentActor, SYSTEM, type Actor } from "./audit";
import { resetClock } from "./clock";
import { OFFICE, SEATS, PEOPLE, ALLOCATIONS } from "@/content/seed/office";
import * as D from "@/content/seed/data";
import { dt } from "@/content/seed/data";
import { FLOWS, FLOW_BY_CODE } from "./flow/definitions";
import { AGENTS, AGENT_BY_CODE } from "./agents/definitions";
import type { MessageAction, MessageCard } from "./domain";

// Seed determinístico: `npm run setup` e o botão "Reiniciar" de /demo recriam exatamente este estado.

const TODAY = "2026-12-10";

function sha(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

async function wipe(): Promise<void> {
  await db.$executeRawUnsafe("PRAGMA foreign_keys = OFF");
  const models = Object.values(Prisma.ModelName);
  for (const m of models) {
    const key = (m.charAt(0).toLowerCase() + m.slice(1)) as keyof typeof db;
    const delegate = db[key] as unknown as { deleteMany: () => Promise<unknown> };
    await delegate.deleteMany();
  }
  await db.$executeRawUnsafe("PRAGMA foreign_keys = ON");
}

function dateOnly(s: string): Date {
  return s.includes("T") ? new Date(`${s}:00-03:00`) : dt(s);
}

export async function seedDatabase(): Promise<{ counts: Record<string, number> }> {
  await wipe();

  await db.office.create({
    data: { id: "office_demo", name: OFFICE.name, slug: OFFICE.slug, timezone: OFFICE.timezone, demoMode: true, demoSpeed: Number(process.env.DEMO_SPEED ?? 4) || 4, clockResetAt: new Date() },
  });
  await resetClock();

  // Assentos e pessoas
  const seatId = (code: string) => `seat_${code}`;
  for (const s of SEATS) {
    await db.seat.create({
      data: {
        id: seatId(s.code),
        code: s.code,
        name: s.name,
        class: s.class,
        delegationDefault: s.delegationDefault,
        approvalLimitCents: s.approvalLimitCents,
        substituteSeatId: s.substitute ? seatId(s.substitute) : null,
        status: s.status,
        createdBySeat: "seed",
      },
    });
  }
  const personId = (key: string) => `person_${key}`;
  for (const p of PEOPLE) {
    await db.person.create({
      data: { id: personId(p.key), key: p.key, name: p.name, email: p.email, phone: p.phone, role: p.role, initials: p.initials, status: p.status, demoRole: p.demoRole, seatId: seatId(p.seat) },
    });
  }
  const personBySeat = (code: string) => PEOPLE.find((p) => p.seat === code);

  // Clientes, contatos, alocação
  const clientId = (key: string) => `client_${key}`;
  for (const c of D.CLIENTS) {
    await db.client.create({
      data: {
        id: clientId(c.key),
        key: c.key,
        name: c.name,
        legalName: c.legalName,
        segment: c.segment,
        status: c.status,
        riskLevel: c.riskLevel,
        annualValueCents: c.annualValueCents,
        portalToken: c.portalToken,
        summary: c.summary,
        purpose: c.purpose,
        retentionMonths: c.retentionMonths,
        sharingRule: c.sharingRule,
        lastContactAt: dt(c.lastContactAt, "10:00"),
        createdByAgent: "xerife",
      },
    });
  }
  for (const [seat, clients] of Object.entries(ALLOCATIONS)) {
    for (const c of clients) await db.allocation.create({ data: { seatCode: seat, clientId: clientId(c) } });
  }
  const contactIds: Record<string, string> = {};
  for (const [i, c] of D.CONTACTS.entries()) {
    const row = await db.contact.create({
      data: { id: `contact_${i + 1}`, clientId: clientId(c.client), name: c.name, role: c.role, email: c.email, phone: c.phone, consent: c.consent, lastTouchAt: dt(c.lastTouchAt, "10:00"), createdByAgent: "secretaria" },
    });
    contactIds[c.name] = row.id;
  }

  for (const s of D.SERVICES) await db.serviceCatalog.create({ data: s });
  for (const f of FLOWS) await db.flowDefinition.create({ data: { code: f.code, name: f.name, universe: f.universe, steps: f.steps as unknown as Prisma.InputJsonValue } });

  for (const a of AGENTS) {
    await db.agentDefinition.create({
      data: {
        code: a.code,
        name: a.name,
        seatCode: a.seatCode,
        mission: a.mission,
        universes: a.universes,
        promptVersion: a.promptVersion,
        tools: a.tools,
        guardrails: a.guardrails,
        speaksWhen: a.speaksWhen,
        escalatesTo: a.escalatesTo,
        defaultDelegation: a.defaultDelegation,
        status: a.seatCode === "ambiental" || a.seatCode === "segunda_instancia" ? "modo assistido" : "ativo",
      },
    });
    await db.delegationSetting.create({
      data: { seatCode: a.seatCode, agentCode: a.code, level: a.defaultDelegation, updatedBy: "Helena Prado", reason: "Padrão do MVP: L2 no que toca o mundo externo, L3 no bastidor" },
    });
  }
  for (const r of D.AUTHORITY_RULES) {
    await db.authorityRule.create({ data: { act: r.act, label: r.label, approverSeats: r.approverSeats, limitCents: r.limitCents, rule: r.rule } });
  }

  // Documentos
  const docIds: Record<string, string> = {};
  for (const [i, d] of D.DOCUMENTS.entries()) {
    const row = await db.document.create({
      data: {
        id: `doc_${i + 1}`,
        name: d.name,
        kind: d.kind,
        status: d.status,
        source: d.source,
        contentText: d.text,
        hash: sha(d.text),
        clientId: clientId(d.client),
        sharedWithClient: d.shared,
        flagged: Boolean((d as { flagged?: boolean }).flagged),
        createdByAgent: "intake",
      },
    });
    docIds[d.name] = row.id;
  }

  for (const c of D.CONTRACTS) {
    await db.contract.create({
      data: {
        id: `contract_${c.code}`,
        clientId: clientId(c.client),
        code: c.code,
        title: c.title,
        type: c.type,
        startAt: dt(c.startAt),
        endAt: dt(c.endAt),
        valueCents: c.valueCents,
        renewalType: c.renewalType,
        noticeDays: c.noticeDays,
        status: c.status,
        nextAction: c.nextAction,
        documentId: c.doc ? docIds[c.doc] : null,
        createdByAgent: "controladoria",
      },
    });
  }

  // Demandas, fluxo e histórico das etapas
  const matterId = (code: string) => `matter_${code}`;
  let runCounter = 0;
  for (const m of D.MATTERS) {
    const opened = dt(m.openedAt, "09:00");
    await db.matter.create({
      data: {
        id: matterId(m.code),
        code: m.code,
        title: m.title,
        area: m.area,
        universe: m.universe,
        stage: m.stage,
        status: m.status,
        priority: m.priority,
        riskLevel: m.risk,
        ownerSeatId: "advogado",
        clientId: clientId(m.client),
        contractId: m.contract ? `contract_${m.contract}` : null,
        serviceCode: m.service,
        openedAt: opened,
        dueAt: dt(m.dueAt, "18:00"),
        closedAt: m.status === "concluida" ? dt(m.dueAt, "17:00") : null,
        summary: m.summary,
        aiCostCents: m.aiCostCents,
        createdByAgent: "intake",
      },
    });
    await audit({ actor: agentActor("intake", "Intake"), action: "matter.created", entity: "Matter", entityId: matterId(m.code), matterId: matterId(m.code), after: { code: m.code, title: m.title }, reason: "Demanda aberta a partir da entrada do cliente", channel: "email", at: opened });

    const flow = FLOW_BY_CODE[m.flow];
    const instanceId = `flow_${m.code}`;
    await db.flowInstance.create({
      data: { id: instanceId, matterId: matterId(m.code), definitionCode: flow.code, currentStep: Math.min(m.currentOrder, 7), status: m.currentOrder > 7 ? "concluido" : "ativo" },
    });
    const totalMs = (dt(TODAY, "08:00").getTime() - opened.getTime()) || 86_400_000;
    for (const step of flow.steps) {
      const delivered = step.order < m.currentOrder;
      const current = step.order === m.currentOrder;
      const startedAt = new Date(opened.getTime() + ((step.order - 1) / 7) * totalMs);
      const completedAt = new Date(opened.getTime() + (step.order / 7) * totalMs);
      const approver = personBySeat(step.approverSeat);
      const gated = step.gate !== "none" || (step.gateOnHighRisk && m.risk === "alto");
      // 0144 está parada além do SLA de propósito: o monitor aciona a Coordenação.
      const stalledStart = m.code === "EI-2026-0144" && current ? dt("2026-12-09", "08:00") : null;
      const stepRow = await db.stepExecution.create({
        data: {
          flowInstanceId: instanceId,
          matterId: matterId(m.code),
          order: step.order,
          stage: step.stage,
          agentCode: step.agentCode,
          deliverable: step.deliverable,
          gate: step.gate,
          approverSeatCode: step.approverSeat,
          status: delivered ? "entregue" : current ? "trabalhando" : "aguardando",
          releasedBy: delivered && gated && approver ? personId(approver.key) : null,
          releasedAt: delivered && gated ? completedAt : null,
          // A etapa atual começou hoje cedo (dentro do SLA), salvo a 0144, parada de propósito.
          startedAt: delivered ? startedAt : current ? (stalledStart ?? new Date(Math.max(startedAt.getTime(), dt(TODAY, "08:00").getTime()))) : null,
          completedAt: delivered ? completedAt : null,
          slaHours: step.slaHours,
        },
      });
      if (delivered || current) {
        runCounter += 1;
        const agent = AGENT_BY_CODE[step.agentCode];
        const cost = Math.round(m.aiCostCents / Math.max(1, Math.min(m.currentOrder, 7)));
        await db.agentRun.create({
          data: {
            id: `run_seed_${runCounter}`,
            agentCode: step.agentCode,
            matterId: matterId(m.code),
            stepId: stepRow.id,
            trigger: "flow",
            status: delivered ? "concluido" : "trabalhando",
            startedAt: stalledStart ?? startedAt,
            finishedAt: delivered ? completedAt : null,
            tokensIn: 3200 + step.order * 410,
            tokensOut: 900 + step.order * 120,
            costCents: cost,
            confidence: 0.82,
            summary: delivered ? `${step.deliverable}.` : `${agent.name} trabalhando: ${step.deliverable.toLowerCase()}.`,
            requestedBy: "xerife",
            steps: {
              create: [
                { index: 0, type: "plan", title: "Planejar a etapa", detail: step.deliverable, payload: {}, durationMs: 1200, at: stalledStart ?? startedAt },
                { index: 1, type: "tool", title: delivered ? "Consultar documentos da demanda" : "Ler documentos vinculados", detail: "docs.find, docs.read", payload: { tools: ["docs.find", "docs.read"] }, durationMs: 3400, at: stalledStart ?? startedAt },
                ...(delivered ? [{ index: 2, type: "deliver", title: "Entregar e registrar no painel", detail: "panel.update", payload: {}, durationMs: 800, at: completedAt }] : []),
              ],
            },
          },
        });
      }
      if (delivered && gated && approver) {
        await db.approval.create({
          data: {
            kind: step.gate === "approve" ? "approve" : "release",
            title: `${step.deliverable} · ${m.code}`,
            effect: "Liberação da etapa registrada",
            riskLevel: m.risk,
            requiredSeatCode: step.approverSeat,
            requestedByAgent: step.agentCode,
            status: "aprovada",
            decision: "aprovada",
            decidedBy: personId(approver.key),
            decidedAt: completedAt,
            matterId: matterId(m.code),
            stepExecutionId: stepRow.id,
            continuation: "flow.step",
            payload: {},
          },
        });
        await audit({ actor: { type: "humano", id: personId(approver.key), name: approver.name }, action: "flow.step.released", entity: "StepExecution", entityId: stepRow.id, matterId: matterId(m.code), before: { status: "pedindo_liberacao" }, after: { status: "liberada" }, reason: `Liberação da etapa ${step.order} (${step.stage})`, channel: "whatsapp", delegationLevel: 2, at: completedAt });
      }
    }
  }

  for (const d of D.DEADLINES) {
    await db.deadline.create({
      data: { matterId: matterId(d.matter), title: d.title, type: d.type, dueAt: dt(d.dueAt, "18:00"), status: d.status, source: d.source, criticality: d.criticality, responsibleSeatId: d.seat, createdByAgent: "controladoria" },
    });
  }
  // documentos vinculados às demandas
  for (const d of D.DOCUMENTS) {
    if (d.matter) await db.document.update({ where: { id: docIds[d.name] }, data: { matterId: matterId(d.matter) } });
  }
  for (const [i, t] of D.TASKS.entries()) {
    await db.task.create({
      data: {
        title: t.title,
        status: t.status,
        priority: t.matter === "EI-2026-0144" || t.matter === "EI-2026-0139" ? "alta" : "normal",
        assigneeSeatId: t.seat,
        assigneeAgentCode: t.agent,
        matterId: t.matter ? matterId(t.matter) : null,
        dueAt: dt(t.dueAt, "18:00"),
        approvalRequired: Boolean((t as { approval?: boolean }).approval),
        order: i,
        createdByAgent: "controladoria",
      },
    });
  }

  // Financeiro
  const today = dt(TODAY, "14:00");
  for (const inv of D.INVOICES) {
    const due = dt(inv.dueAt, "18:00");
    const aging = inv.status === "vencida" ? Math.round((today.getTime() - due.getTime()) / 86_400_000) : 0;
    await db.invoice.create({
      data: {
        number: inv.number,
        clientId: clientId(inv.client),
        amountCents: inv.amountCents,
        issuedAt: dt(inv.issuedAt),
        dueAt: due,
        paidAt: (inv as { paidAt?: string }).paidAt ? dt((inv as { paidAt?: string }).paidAt!) : null,
        status: inv.status,
        agingDays: aging,
        createdByAgent: "financeiro",
      },
    });
  }
  for (const e of D.EXPENSES) {
    await db.expense.create({
      data: { supplier: e.supplier, category: e.category, amountCents: e.amountCents, dueAt: dt(e.dueAt), paidAt: (e as { paidAt?: string }).paidAt ? dt((e as { paidAt?: string }).paidAt!) : null, status: e.status, costCenter: e.costCenter, createdByAgent: "financeiro" },
    });
  }
  let balance = 42_000_000;
  for (let w = 0; w < 13; w++) {
    const weekStart = new Date(dt("2026-12-07").getTime() + w * 7 * 86_400_000);
    const inflow = [6_200_000, 9_000_000, 2_000_000, 14_800_000, 5_100_000, 6_900_000, 3_200_000, 15_400_000, 5_600_000, 7_300_000, 2_800_000, 16_100_000, 6_000_000][w];
    const outflow = [4_400_000, 2_100_000, 25_900_000, 1_800_000, 4_600_000, 2_300_000, 25_700_000, 2_000_000, 4_800_000, 2_400_000, 25_800_000, 2_100_000, 4_900_000][w];
    balance += inflow - outflow;
    await db.cashProjection.create({
      data: { weekStart, month: weekStart.toISOString().slice(0, 7), inflowCents: inflow, outflowCents: outflow, balanceCents: balance, scenario: "base", createdByAgent: "financeiro" },
    });
  }
  const timePeople = ["rafael", "camila", "diego", "beatriz", "marcos", "julia"];
  const timeMatters = ["EI-2026-0142", "EI-2026-0143", "EI-2026-0144", "EI-2026-0139", "EI-2026-0140", "EI-2026-0138"];
  for (let i = 0; i < 26; i++) {
    const p = timePeople[i % timePeople.length];
    const m = timeMatters[(i * 5) % timeMatters.length];
    await db.timeEntry.create({
      data: {
        personId: personId(p),
        matterId: matterId(m),
        minutes: 30 + ((i * 37) % 180),
        description: ["Análise de documentos", "Reunião com cliente", "Redação", "Revisão", "Conferência de prazos", "Pesquisa"][i % 6],
        date: new Date(dt("2026-11-24").getTime() + (i % 12) * 86_400_000),
        billable: i % 7 !== 0,
        createdByAgent: "controladoria",
      },
    });
  }

  // CRM
  const leadIds: Record<string, string> = {};
  for (const l of D.LEADS) {
    const row = await db.lead.create({
      data: { name: l.name, company: l.company, source: l.source, stage: l.stage, score: l.score, ownerSeatId: l.owner, nextActionAt: dt(l.nextActionAt, "10:00"), notes: l.notes, createdByAgent: "secretaria" },
    });
    leadIds[l.company] = row.id;
  }
  const oppIds: Record<string, string> = {};
  for (const o of D.OPPORTUNITIES) {
    const row = await db.opportunity.create({
      data: {
        title: o.title,
        clientId: o.client ? clientId(o.client) : null,
        leadId: o.lead ? leadIds[o.lead] : null,
        serviceCode: o.serviceCode,
        valueCents: o.valueCents,
        stage: o.stage,
        probability: o.probability,
        expectedCloseAt: dt(o.expectedCloseAt),
        ownerSeatId: o.owner,
        nextStep: o.nextStep,
        createdByAgent: "xerife",
      },
    });
    oppIds[o.title] = row.id;
  }
  for (const f of D.FEE_PROPOSALS) {
    await db.feeProposal.create({ data: { opportunityId: oppIds[f.opportunity], model: f.model, amountCents: f.amountCents, status: f.status, createdByAgent: "financeiro" } });
  }
  for (const a of D.ACTIVITIES) {
    await db.activity.create({
      data: { type: a.type, subject: a.subject, body: a.body, occurredAt: dateOnly(a.occurredAt), clientId: a.client ? clientId(a.client) : null, contactId: a.contact ? contactIds[a.contact] : null, createdByAgent: "secretaria" },
    });
  }

  // Conhecimento, risco, agenda, pessoas, integrações
  for (const k of D.KNOWLEDGE) {
    await db.knowledgeItem.create({
      data: { id: `knowledge_${k.key}`, type: k.type, title: k.title, summary: k.summary, body: k.body, tags: k.tags, status: k.status, approvedBy: k.approvedBy, approvedAt: k.approvedAt ? dateOnly(k.approvedAt) : null, usageCount: k.usage, supersededBy: (k as { supersededBy?: string }).supersededBy ? `knowledge_${(k as { supersededBy?: string }).supersededBy}` : null, createdByAgent: "memoria" },
    });
  }
  for (const r of D.RISKS) {
    await db.complianceRisk.create({ data: { clientId: clientId(r.client), matterId: r.matter ? matterId(r.matter) : null, title: r.title, level: r.level, status: r.status, obligations: r.obligations, ownerSeat: r.ownerSeat, createdByAgent: "compliance" } });
  }
  for (const a of D.APPOINTMENTS) {
    await db.appointment.create({ data: { title: a.title, at: dateOnly(a.at), clientId: a.client ? clientId(a.client) : null, seatCode: a.seat, createdByAgent: "secretaria" } });
  }
  for (const a of D.ABSENCES) {
    await db.absence.create({ data: { personId: personId(a.person), type: a.type, startAt: dt(a.startAt, "00:00"), endAt: dt(a.endAt, "23:59") } });
  }
  for (const i of D.INTEGRATIONS) {
    await db.integrationAccount.create({ data: { kind: i.kind, label: i.label, status: i.status, config: i.config, lastSyncAt: dt(TODAY, "08:00") } });
  }

  // Artefatos: relatórios de cliente e peças das demandas em curso
  for (const r of D.REPORTS) {
    await db.artifact.create({
      data: {
        lineage: `report_${r.client}_2026-11`,
        type: "relatorio_cliente",
        title: r.title,
        content: r.content,
        summary: r.content.split(". ")[0] + ".",
        version: 1,
        status: r.status,
        sources: [],
        clientId: clientId(r.client),
        authorAgent: "xerife",
        approvedBy: r.status === "publicado" ? "Rafael Nogueira" : null,
        approvedAt: r.publishedAt ? dateOnly(r.publishedAt) : null,
        publishedAt: r.publishedAt ? dateOnly(r.publishedAt) : null,
        createdByAgent: "xerife",
      },
    });
  }
  const petSources = [{ id: "cc-206", label: "Código Civil, art. 206, § 3º, V" }, { id: "doc", label: "Planilha de débito atualizada" }];
  await db.artifact.create({
    data: { lineage: "peticao_0139", type: "peticao", title: "Petição inicial de cobrança", version: 1, status: "obsoleto", content: "Excelentíssimo Senhor Doutor Juiz de Direito (DEMO).\n\nConstrutora Horizonte Engenharia Ltda. propõe ação de cobrança em face de Alicerce Obras Ltda. (fictícia)...", summary: "Primeira versão da inicial.", sources: petSources, matterId: matterId("EI-2026-0139"), authorAgent: "producao", createdByAgent: "producao" },
  });
  await db.artifact.create({
    data: { lineage: "peticao_0139", type: "peticao", title: "Petição inicial de cobrança", version: 2, status: "em_revisao", content: "Excelentíssimo Senhor Doutor Juiz de Direito (DEMO).\n\nConstrutora Horizonte Engenharia Ltda. propõe ação de cobrança em face de Alicerce Obras Ltda. (fictícia), pelo débito de R$ 248.360 atualizado, com pedido de tutela de evidência.\n\nA petição não será protocolada pelo agente: o protocolo é ato humano.", summary: "Versão revisada por Beatriz Aquino, com cálculo atualizado e pedido de tutela de evidência.", sources: petSources, matterId: matterId("EI-2026-0139"), authorAgent: "revisao", changeNote: "Atualizado o cálculo e incluída a tutela de evidência.", createdByAgent: "revisao" },
  });
  await db.artifact.create({
    data: { lineage: "dd_0140", type: "relatorio", title: "Relatório parcial de due diligence", version: 1, status: "rascunho", content: "Relatório parcial (DEMO).\n\n1. Garantias cruzadas entre SPEs: duas SPEs garantem dívidas da controladora.\n2. Capital social: aumento de capital não registrado em uma SPE.\n\nRecomendações em elaboração.", summary: "Dois achados relevantes: garantias cruzadas e aumento de capital não registrado.", sources: [{ id: "doc", label: "Atas de assembleia 2025" }, { id: "doc", label: "Organograma societário Solaris" }], matterId: matterId("EI-2026-0140"), authorAgent: "producao", createdByAgent: "producao" },
  });
  await db.artifact.create({
    data: { lineage: "acordo_0138", type: "acordo", title: "Termo de acordo trabalhista", version: 2, status: "enviado", content: "Termo de acordo (DEMO) no processo DEMO 0001234-56.2026.5.04.0001: R$ 38.000 em quatro parcelas.", summary: "Acordo aprovado por Rafael e enviado à parte contrária.", sources: [{ id: "clt-59", label: "CLT, art. 59" }], matterId: matterId("EI-2026-0138"), authorAgent: "producao", approvedBy: "Rafael Nogueira", approvedAt: dt("2026-11-28", "16:20"), sentAt: dt("2026-11-28", "16:21"), createdByAgent: "producao" },
  });

  // Painel: cartões escritos por agentes
  const digests = [
    { scope: "dia", title: "Prioridades do dia", authorAgent: "xerife", body: "1. TechNova: pesquisa de LGPD parada há 30 horas; prazo em 19/12.\n2. Horizonte: petição de cobrança em validação; distribuição até 15/12.\n3. Aurora: relatório parcial de due diligence vence em 12/12.\n4. Nove faturas vencidas somam R$ 187.400.\n5. Clínica Vida Plena: resposta à notificação até 12/01/2027." },
    { scope: "risco", title: "Risco aberto", authorAgent: "compliance", body: "Dois riscos altos: horas extras na equipe de enfermagem da Clínica Vida Plena e transferência internacional de dados no contrato SaaS da TechNova. Uma instrução embutida em documento foi sinalizada e ignorada." },
    { scope: "caixa", title: "Caixa em 90 dias", authorAgent: "financeiro", body: "Saldo projetado de R$ 420 mil hoje para R$ 571 mil em março. As semanas de folha seguram o caixa; receber as três maiores faturas vencidas antecipa R$ 128.500." },
    { scope: "carga", title: "Carga da equipe", authorAgent: "people", body: "Diego Salles com 46 horas alocadas para 40 disponíveis nesta semana. Camila Ferraz com folga de 9 horas. Sugestão: mover a pesquisa da TechNova para Camila." },
  ];
  for (const d of digests) {
    await db.panelDigest.create({ data: { ...d, version: 1, at: dt(TODAY, "08:00") } });
  }

  // Conversas: uma por pessoa, com histórico
  for (const p of PEOPLE) {
    await db.conversation.create({
      data: { id: `conv_${p.key}`, personId: personId(p.key), channel: "whatsapp", externalId: p.phone, status: "ativa", lastInboundAt: dt(TODAY, "09:00") },
    });
  }
  const history: Array<{ to: string; at: string; author: string; kind: string; body: string; human?: boolean; matter?: string }> = [
    { to: "rafael", at: "2026-12-02T16:10", author: "xerife", kind: "confirmacao", body: "Acordo da Rota Sul homologado. Encerrei a demanda EI-2026-0138 e mandei a lição aprendida para a Memória.", matter: "EI-2026-0138" },
    { to: "rafael", at: "2026-12-02T16:12", author: "rafael", kind: "instrucao", body: "Ótimo, obrigado.", human: true },
    { to: "rafael", at: "2026-12-09T17:40", author: "xerife", kind: "relato", body: "A petição da Horizonte voltou revisada pela Beatriz, versão 2. Estou organizando o material para a sua validação; te chamo quando estiver pronto.", matter: "EI-2026-0139" },
    { to: "rafael", at: "2026-12-10T09:15", author: "controladoria", kind: "relato", body: "Bom dia. Na sua carteira: dois prazos nos próximos 7 dias e nenhum vencendo em 72 horas." },
    { to: "helena", at: "2026-12-09T18:00", author: "memoria", kind: "confirmacao", body: "Checklist de Renovação v2 publicada na memória com a sua aprovação. O Parecer 12/2025 ficou marcado como obsoleto." },
    { to: "diego", at: "2026-12-09T18:30", author: "producao", kind: "relato", body: "Capítulo de garantias cruzadas da due diligence Aurora em 60%. Sigo amanhã cedo.", matter: "EI-2026-0140" },
    { to: "beatriz", at: "2026-12-09T18:12", author: "revisao", kind: "confirmacao", body: "Você revisou a petição da Horizonte às 18:12, versão 2. Mandei para a validação do Rafael.", matter: "EI-2026-0139" },
    { to: "julia", at: "2026-12-09T11:05", author: "intake", kind: "relato", body: "Registrei a notificação da Clínica Vida Plena como EI-2026-0143 e classifiquei como risco alto. O Rafael confirmou.", matter: "EI-2026-0143" },
    { to: "sofia", at: "2026-12-08T10:20", author: "compliance", kind: "alerta", body: "Encontrei uma instrução embutida no rodapé do contrato SaaS da TechNova pedindo envio a terceiros. Ignorei e registrei no risco de compliance.", matter: "EI-2026-0144" },
    { to: "paulo", at: "2026-12-09T17:00", author: "financeiro", kind: "relato", body: "Conciliei três recebimentos de novembro: Aurora, Nordeste e TechNova, R$ 110 mil." },
    { to: "ana", at: "2026-12-09T15:30", author: "secretaria", kind: "relato", body: "Agendei a primeira reunião com a Logística Vale Verde para 14/12 às 11:00." },
    { to: "otavio", at: "2026-12-09T19:00", author: "coordenacao", kind: "relato", body: "Fechamento do dia: 4 etapas entregues, 1 bloqueio resolvido, 0 prazos perdidos." },
    { to: "clara", at: "2026-12-10T08:30", author: "people", kind: "relato", body: "Atualizei a carga da semana. Diego segue acima da capacidade; Camila tem folga." },
    { to: "eduardo", at: "2026-12-10T08:00", author: "ti", kind: "relato", body: "Cadeia de auditoria íntegra às 08:00. Quinze agentes ativos e dois assentos em modo assistido." },
    { to: "camila", at: "2026-12-09T16:45", author: "subsidios", kind: "relato", body: "Separei 3 decisões da ANPD sobre transferência internacional para o caso TechNova.", matter: "EI-2026-0144" },
    { to: "marcos", at: "2026-12-10T08:05", author: "controladoria", kind: "relato", body: "Comitê de prazos amanhã às 09:00. Pauta pronta com 8 prazos em acompanhamento." },
  ];
  for (const h of history) {
    const at = dateOnly(h.at);
    const person = PEOPLE.find((p) => p.key === h.to)!;
    await createSeedMessage({
      conversationId: `conv_${h.to}`,
      direction: h.human ? "in" : "out",
      authorType: h.human ? "humano" : "agente",
      authorId: h.human ? personId(person.key) : h.author,
      authorName: h.human ? person.name : AGENT_BY_CODE[h.author]?.name ?? h.author,
      kind: h.kind,
      body: h.body,
      at,
      status: "lida",
      matterId: h.matter ? matterId(h.matter) : null,
    });
  }

  // Modo assistido: assentos vagos acumulam liberações para o substituto
  await seedAssistedRequest({
    to: "helena",
    agent: "segunda_instancia",
    at: dt(TODAY, "11:00"),
    matter: "EI-2026-0139",
    title: "Contrarrazões no recurso da Horizonte",
    body: "O assento de segunda instância está vago e a liberação vem para você. Preparei as contrarrazões no recurso DEMO 0004567-89.2026.8.26.0100 da Construtora Horizonte. Posso mandar para a revisão da Beatriz?",
    effect: "Contrarrazões seguem para a revisão técnica",
    risk: "medio",
    seat: "gestao",
    confirm: "Liberado. As contrarrazões seguiram para a revisão da Beatriz, com a sua liberação registrada.",
    task: { title: "Revisar contrarrazões da Horizonte", seat: "revisao", agent: "revisao" },
  });
  await seedAssistedRequest({
    to: "camila",
    agent: "ambiental",
    at: dt(TODAY, "12:30"),
    matter: "EI-2026-0139",
    title: "Licença de instalação do canteiro Horizonte Norte",
    body: "O assento ambiental está vago e você é a substituta. Conferi a licença de instalação do canteiro Horizonte Norte (DEMO): vence em 28/02/2027 e a renovação pede 120 dias. Libero o alerta para a Controladoria?",
    effect: "Cria prazo de renovação da licença na Controladoria",
    risk: "medio",
    seat: "subsidios",
    confirm: "Alerta liberado. A Controladoria registrou o protocolo da renovação até 18/12/2026, com a fonte da licença, e abriu tarefa.",
    deadline: { title: "Protocolo de renovação da licença de instalação", dueAt: "2026-12-18", source: "Licença de instalação DEMO LI-2025-0471, condicionante 12" },
  });
  await seedAssistedRequest({
    to: "clara",
    agent: "people",
    at: dt(TODAY, "13:10"),
    matter: null,
    title: "Redistribuir pesquisa TechNova",
    body: "Diego está com 46 horas alocadas para 40 disponíveis nesta semana, e Camila tem 9 horas livres. Proponho à Coordenação mover a pesquisa da TechNova para a Camila. Posso propor?",
    effect: "Proposta de redistribuição enviada à Coordenação",
    risk: "baixo",
    seat: "people",
    confirm: "Proposta enviada ao Otávio, da Coordenação, com a sua liberação. Te aviso quando ele decidir.",
    task: { title: "Decidir redistribuição da pesquisa TechNova", seat: "coordenacao", agent: "coordenacao" },
  });

  await audit({ actor: SYSTEM, action: "seed.completed", entity: "Office", entityId: "office_demo", after: { office: OFFICE.name }, reason: "Estado inicial da demonstração recriado", channel: "sistema" });

  const counts = {
    documentos: await db.document.count(),
    tarefas: await db.task.count(),
    faturasVencidas: await db.invoice.count({ where: { status: "vencida" } }),
    relatorios: await db.artifact.count({ where: { type: "relatorio_cliente" } }),
    demandas: await db.matter.count(),
  };
  return { counts };
}

interface SeedMessage {
  conversationId: string;
  direction: "in" | "out";
  authorType: "humano" | "agente" | "sistema";
  authorId: string;
  authorName: string;
  kind: string;
  body: string;
  at: Date;
  status: string;
  state?: string | null;
  matterId?: string | null;
  approvalId?: string | null;
  actions?: MessageAction[];
  cards?: MessageCard[];
}

async function createSeedMessage(m: SeedMessage) {
  const row = await db.conversationMessage.create({
    data: {
      conversationId: m.conversationId,
      direction: m.direction,
      authorType: m.authorType,
      authorId: m.authorId,
      authorName: m.authorName,
      authorRole: m.authorType === "agente" ? AGENT_BY_CODE[m.authorId]?.seatCode ?? "" : "",
      kind: m.kind,
      body: m.body,
      actions: (m.actions ?? []) as unknown as Prisma.InputJsonValue,
      cards: (m.cards ?? []) as unknown as Prisma.InputJsonValue,
      status: m.status,
      state: m.state ?? null,
      matterId: m.matterId ?? null,
      approvalId: m.approvalId ?? null,
      at: m.at,
      meta: {},
    },
  });
  await db.conversation.update({
    where: { id: m.conversationId },
    data: { lastMessageAt: m.at, unreadCount: m.state === "pendente" ? { increment: 1 } : undefined },
  });
  return row;
}

async function seedAssistedRequest(input: {
  to: string;
  agent: string;
  at: Date;
  matter: string | null;
  title: string;
  body: string;
  effect: string;
  risk: "baixo" | "medio" | "alto";
  seat: string;
  confirm: string;
  task?: { title: string; seat: string; agent: string };
  deadline?: { title: string; dueAt: string; source: string };
}) {
  const person = PEOPLE.find((p) => p.key === input.to)!;
  const matterId = input.matter ? `matter_${input.matter}` : null;
  const approval = await db.approval.create({
    data: {
      kind: "release",
      title: input.title,
      effect: input.effect,
      riskLevel: input.risk,
      requiredSeatCode: input.seat,
      requestedByAgent: input.agent,
      status: "pendente",
      matterId,
      continuation: "generic",
      payload: { confirm: input.confirm, task: input.task ?? null, deadline: input.deadline ?? null } as Prisma.InputJsonValue,
      createdAt: input.at,
    },
  });
  const actions: MessageAction[] = [
    { id: "a1", label: "Liberar", intent: "approve", approvalId: approval.id, primary: true },
    { id: "a2", label: "Ajustar", intent: "adjust", approvalId: approval.id },
    { id: "a3", label: "Recusar", intent: "reject", approvalId: approval.id },
  ];
  const cards: MessageCard[] = [{ type: "liberacao", title: input.title, lines: [input.effect, "Assento vago · modo assistido"], risk: input.risk }];
  const msg = await createSeedMessage({
    conversationId: `conv_${input.to}`,
    direction: "out",
    authorType: "agente",
    authorId: input.agent,
    authorName: AGENT_BY_CODE[input.agent].name,
    kind: "pedido",
    body: input.body,
    at: input.at,
    status: "entregue",
    state: "pendente",
    matterId,
    approvalId: approval.id,
    actions,
    cards,
  });
  const actor: Actor = agentActor(input.agent, AGENT_BY_CODE[input.agent].name);
  await audit({ actor, action: "approval.requested", entity: "Approval", entityId: approval.id, matterId, after: { title: input.title, to: person.name, messageId: msg.id }, reason: "Pedido de liberação em modo assistido", channel: "whatsapp", delegationLevel: 2, at: input.at });
}
