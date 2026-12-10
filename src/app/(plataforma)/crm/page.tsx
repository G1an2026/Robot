import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { agentName } from "@/lib/agents/definitions";
import { DataTable, PageHeader, Tabs } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { StatusTag } from "@/components/ui/badge";
import { brl } from "@/lib/platform/format";

export const dynamic = "force-dynamic";

const STAGES = [
  ["contato", "Contato"],
  ["diagnostico", "Diagnóstico"],
  ["proposta", "Proposta"],
  ["negociacao", "Negociação"],
  ["fechamento", "Fechamento"],
] as const;

export default async function CrmPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const { aba = "funil" } = await searchParams;
  const person = await requireSession();
  if (!can(person, "crm.read")) notFound();
  const [opps, leads, activities, contacts, clients] = await Promise.all([
    db.opportunity.findMany({ orderBy: { valueCents: "desc" } }),
    db.lead.findMany({ orderBy: { score: "desc" } }),
    db.activity.findMany({ orderBy: { occurredAt: "desc" }, take: 60 }),
    db.contact.findMany({ orderBy: { name: "asc" } }),
    db.client.findMany(),
  ]);
  const cBy = new Map(clients.map((c) => [c.id, c.name]));
  const lBy = new Map(leads.map((l) => [l.id, l]));
  const phone = can(person, "contact.phone.view");
  const pipeline = opps.filter((o) => o.stage !== "fechamento").reduce((s, o) => s + o.valueCents * (o.probability / 100), 0);
  const subject = (o: (typeof opps)[number]) => (o.clientId ? cBy.get(o.clientId) : lBy.get(o.leadId ?? "")?.company) ?? o.title;

  return (
    <>
      <PageHeader title="CRM" eyebrow={`Funil ponderado ${brl(Math.round(pipeline))} · o agente move os cartões quando registra a atividade`}>
        <TalkToAgent text="Secretaria, quais oportunidades pedem contato nesta semana?" />
      </PageHeader>
      <Tabs
        base="/crm"
        active={aba}
        tabs={[
          { key: "funil", label: "Funil", count: opps.length },
          { key: "leads", label: "Leads", count: leads.length },
          { key: "atividades", label: "Atividades", count: activities.length },
          { key: "contatos", label: "Contatos", count: contacts.length },
        ]}
      />
      {aba === "funil" && (
        <div className="scroll-thin grid auto-cols-[minmax(240px,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
          {STAGES.map(([key, label]) => {
            const list = opps.filter((o) => o.stage === key);
            return (
              <section key={key} className="rounded-xl border border-line bg-ink-900 p-2.5" aria-label={label}>
                <h2 className="label-section mb-2 flex justify-between px-1">
                  {label} <span className="mono">{list.length}</span>
                </h2>
                {list.length === 0 && <p className="px-1 py-3 text-xs text-muted">Nenhuma oportunidade neste estágio.</p>}
                <ul className="space-y-2">
                  {list.map((o) => (
                    <li key={o.id} className="rounded-lg border border-line bg-ink-850 p-3">
                      <p className="text-sm font-medium">{subject(o)}</p>
                      <p className="text-xs text-muted">{o.title}</p>
                      <p className="mt-1.5 flex justify-between text-sm">
                        <span>{brl(o.valueCents)}</span>
                        <span className="mono text-muted">{o.probability}%</span>
                      </p>
                      <p className="mt-1 text-xs text-violet">{o.nextStep}</p>
                      <div className="mt-2">
                        <TalkToAgent compact text={`Sobre a oportunidade "${o.title}" (${subject(o)}): `} />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      {aba === "leads" && (
        <DataTable
          rows={leads}
          rowKey={(l) => l.id}
          empty="Nenhum lead."
          columns={[
            { key: "n", header: "Lead", cell: (l) => <div><p className="font-medium">{l.company}</p><p className="text-xs text-muted">{l.name}</p></div> },
            { key: "o", header: "Origem", cell: (l) => l.source },
            { key: "s", header: "Estágio", cell: (l) => l.stage },
            { key: "p", header: "Pontuação", align: "right", cell: (l) => <span className="mono">{l.score}</span> },
            { key: "a", header: "Próxima ação", cell: (l) => <span className="mono">{fmtDate(l.nextActionAt)}</span> },
            { key: "x", header: "Notas", cell: (l) => <span className="text-xs text-muted">{l.notes}</span> },
            { key: "t", header: "", cell: (l) => <TalkToAgent compact label="Falar" text={`Sobre o lead ${l.company}: `} /> },
          ]}
        />
      )}
      {aba === "atividades" && (
        <DataTable
          rows={activities}
          rowKey={(a) => a.id}
          empty="Nenhuma atividade registrada."
          columns={[
            { key: "w", header: "Quando", cell: (a) => <span className="mono">{fmtDateTime(a.occurredAt)}</span> },
            { key: "t", header: "Tipo", cell: (a) => a.type },
            { key: "c", header: "Cliente", cell: (a) => (a.clientId ? cBy.get(a.clientId) : "—") },
            { key: "s", header: "Assunto", cell: (a) => <div><p>{a.subject}</p><p className="text-xs text-muted">{a.body}</p></div> },
            { key: "b", header: "Registrado por", cell: (a) => (a.createdByAgent ? agentName(a.createdByAgent) : "—") },
          ]}
        />
      )}
      {aba === "contatos" && (
        <DataTable
          rows={contacts}
          rowKey={(c) => c.id}
          empty="Nenhum contato."
          columns={[
            { key: "n", header: "Contato", cell: (c) => <div><p className="font-medium">{c.name}</p><p className="text-xs text-muted">{c.role}</p></div> },
            { key: "c", header: "Cliente", cell: (c) => cBy.get(c.clientId) },
            { key: "e", header: "E-mail", cell: (c) => <span className="mono">{c.email}</span> },
            { key: "p", header: "Telefone", cell: (c) => <span className="mono">{phone ? c.phone : "restrito"}</span> },
            { key: "k", header: "Consentimento", cell: (c) => <StatusTag tone={c.consent ? "mint" : "amber"}>{c.consent ? "registrado" : "pendente"}</StatusTag> },
            { key: "l", header: "Último contato", cell: (c) => <span className="mono">{fmtDate(c.lastTouchAt)}</span> },
          ]}
        />
      )}
    </>
  );
}
