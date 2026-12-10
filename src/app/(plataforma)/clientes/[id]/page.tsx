import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { MATTER_STAGE_LABEL } from "@/lib/domain";
import { Panel } from "@/components/ui/card";
import { StatusTag, riskTone } from "@/components/ui/badge";
import { TalkToAgent } from "@/components/platform/talk";
import { RISK_LABEL, brl } from "@/lib/platform/format";

export const dynamic = "force-dynamic";

function List({ items, empty }: { items: React.ReactNode[]; empty: string }) {
  return items.length ? <ul className="divide-y divide-line">{items}</ul> : <p className="text-sm text-muted">{empty}</p>;
}

export default async function ClientePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const person = await requireSession();
  const client = await db.client.findUnique({ where: { id } });
  if (!client || !can(person, "client.read", { clientId: id })) notFound();
  const [contacts, contracts, matters, docs, invoices, reports, allocations] = await Promise.all([
    db.contact.findMany({ where: { clientId: id } }),
    db.contract.findMany({ where: { clientId: id } }),
    db.matter.findMany({ where: { clientId: id }, orderBy: { openedAt: "desc" } }),
    db.document.findMany({ where: { clientId: id }, orderBy: { createdAt: "desc" }, take: 8 }),
    db.invoice.findMany({ where: { clientId: id }, orderBy: { dueAt: "desc" } }),
    db.artifact.findMany({ where: { clientId: id, type: "relatorio" }, orderBy: { createdAt: "desc" } }),
    db.allocation.findMany({ where: { clientId: id } }),
  ]);
  const seats = await db.seat.findMany({ where: { code: { in: allocations.map((a) => a.seatCode) } } });
  const finance = can(person, "finance.read");
  const phone = can(person, "contact.phone.view");
  return (
    <>
      <p className="mb-4 rounded-lg border border-violet/40 bg-violet/10 px-3 py-2 text-sm">Ambiente exclusivo deste cliente. Só os assentos alocados veem estes dados.</p>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-section mb-1">
            <Link href="/clientes" className="hover:text-text">
              Clientes
            </Link>{" "}
            · {client.segment}
          </p>
          <h1 className="font-serif text-3xl font-medium">{client.name}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <StatusTag tone={riskTone(client.riskLevel)}>risco {RISK_LABEL[client.riskLevel] ?? client.riskLevel}</StatusTag>
            {finance && <span className="mono text-muted">valor anual {brl(client.annualValueCents)}</span>}
            <span className="mono text-muted">último contato {fmtDate(client.lastContactAt)}</span>
          </div>
        </div>
        <TalkToAgent text={`Como está a ${client.name}?`} />
      </header>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2" eyebrow="Xerife" title="Visão 360">
          <p className="text-[15px] leading-relaxed">{client.summary}</p>
          <p className="mono mt-3 text-muted">
            finalidade: {client.purpose} · retenção {client.retentionMonths} meses · {client.sharingRule}
          </p>
        </Panel>
        <Panel eyebrow="Pessoas do cliente" title="Contatos">
          <List
            empty="Nenhum contato registrado."
            items={contacts.map((c) => (
              <li key={c.id} className="py-2 text-sm">
                <p className="font-medium">{c.name}</p>
                <p className="text-xs text-muted">
                  {c.role} · {c.email}
                  {phone ? ` · ${c.phone}` : ""}
                </p>
                <p className="mono text-muted">{c.consent ? "consentimento registrado" : "sem consentimento"}</p>
              </li>
            ))}
          />
        </Panel>
        <Panel eyebrow="Contratos" title="Vigências">
          <List
            empty="Nenhum contrato."
            items={contracts.map((c) => (
              <li key={c.id} className="py-2 text-sm">
                <p className="font-medium">{c.title}</p>
                <p className="text-xs text-muted">
                  {fmtDate(c.startAt)} a {fmtDate(c.endAt)} · aviso de {c.noticeDays} dias
                </p>
                {c.nextAction && <p className="text-xs text-violet">{c.nextAction}</p>}
              </li>
            ))}
          />
        </Panel>
        <Panel eyebrow="Operação" title="Demandas">
          <List
            empty="Nenhuma demanda."
            items={matters.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <Link href={`/demandas/${m.id}`} className="hover:text-mint">
                  {m.code} · {m.title}
                </Link>
                <StatusTag tone={m.status === "concluida" ? "mint" : "violet"}>{MATTER_STAGE_LABEL[m.stage] ?? m.stage}</StatusTag>
              </li>
            ))}
          />
        </Panel>
        <Panel eyebrow="Acervo" title="Documentos recentes">
          <List
            empty="Nenhum documento."
            items={docs.map((d) => (
              <li key={d.id} className="py-2 text-sm">
                <p className={d.flagged ? "text-amber" : ""}>{d.name}</p>
                <p className="text-xs text-muted">
                  {d.kind} · {d.status}
                  {d.sharedWithClient ? " · no portal" : ""}
                </p>
              </li>
            ))}
          />
        </Panel>
        <Panel eyebrow="Financeiro" title="Faturas">
          {finance ? (
            <List
              empty="Nenhuma fatura."
              items={invoices.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    {i.number} <span className="mono text-muted">vence {fmtDate(i.dueAt)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {brl(i.amountCents)}
                    <StatusTag tone={i.status === "vencida" ? "red" : i.status === "paga" ? "mint" : "muted"}>{i.status}</StatusTag>
                  </span>
                </li>
              ))}
            />
          ) : (
            <p className="text-sm text-muted">Faturas são visíveis para Sócio, Administração e Financeiro.</p>
          )}
        </Panel>
        <Panel eyebrow="Para o cliente" title="Relatórios e acessos">
          <List
            empty="Nenhum relatório produzido."
            items={reports.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>{r.title}</span>
                <StatusTag tone={r.status === "publicado" ? "mint" : "amber"}>{r.status}</StatusTag>
              </li>
            ))}
          />
          <p className="mt-3 text-xs text-muted">Assentos com acesso: {seats.map((s) => s.name).join(", ") || "sócios e administração"}.</p>
        </Panel>
      </div>
    </>
  );
}
