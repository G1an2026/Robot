import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { now, daysBetween } from "@/lib/clock";
import { fmtDate, fmtDateShort } from "@/lib/format";
import { Panel } from "@/components/ui/card";
import { StatusTag } from "@/components/ui/badge";
import { DataTable, Kpi, PageHeader } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { BucketChart, CashChart } from "@/components/platform/charts";
import { DigestBody } from "@/components/platform/digest";
import { brl } from "@/lib/platform/format";

export const dynamic = "force-dynamic";

export default async function FinanceiroPage() {
  const person = await requireSession();
  if (!can(person, "finance.read")) notFound();
  const at = await now();
  const [invoices, expenses, cash, matters, clients, digest] = await Promise.all([
    db.invoice.findMany({ orderBy: { dueAt: "asc" } }),
    db.expense.findMany({ orderBy: { dueAt: "asc" } }),
    db.cashProjection.findMany({ where: { scenario: "base" }, orderBy: { weekStart: "asc" }, take: 13 }),
    db.matter.findMany({ orderBy: { aiCostCents: "desc" } }),
    db.client.findMany(),
    db.panelDigest.findFirst({ where: { scope: "caixa" }, orderBy: { version: "desc" } }),
  ]);
  const cBy = new Map(clients.map((c) => [c.id, c.name]));
  const open = invoices.filter((i) => i.status !== "paga" && i.status !== "cancelada");
  const overdue = open.filter((i) => i.dueAt < at);
  const late = (i: (typeof invoices)[number]) => Math.max(0, daysBetween(i.dueAt, at));
  const buckets = [
    { label: "a vencer", test: (d: number, i: (typeof invoices)[number]) => i.dueAt >= at },
    { label: "1–30 d", test: (d: number, i: (typeof invoices)[number]) => i.dueAt < at && d <= 30 },
    { label: "31–60 d", test: (d: number) => d > 30 && d <= 60 },
    { label: "61–90 d", test: (d: number) => d > 60 && d <= 90 },
    { label: "90+ d", test: (d: number) => d > 90 },
  ].map((b) => {
    const list = open.filter((i) => b.test(late(i), i));
    return { label: b.label, value: list.reduce((s, i) => s + i.amountCents, 0) / 100, note: `${list.length} fatura${list.length === 1 ? "" : "s"}` };
  });
  const payable = expenses.filter((e) => e.status !== "paga");
  const aiTotal = matters.reduce((s, m) => s + m.aiCostCents, 0);

  return (
    <>
      <PageHeader title="Financeiro" eyebrow="Contas, caixa e custo de IA · lançados pelo agente Financeiro">
        <TalkToAgent text="Prepara as cobranças das faturas vencidas" label="Preparar cobranças" />
      </PageHeader>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="A receber" value={brl(open.reduce((s, i) => s + i.amountCents, 0))} hint={`${open.length} faturas abertas`} />
        <Kpi label="Vencido" value={brl(overdue.reduce((s, i) => s + i.amountCents, 0))} hint={`${overdue.length} faturas`} tone="red" />
        <Kpi label="A pagar" value={brl(payable.reduce((s, e) => s + e.amountCents, 0))} hint={`${payable.length} despesas`} />
        <Kpi label="Custo de IA" value={brl(aiTotal)} hint="todas as demandas, estimado" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel eyebrow="Contas a receber" title="Aging por atraso" accent="red">
          <BucketChart data={buckets} />
        </Panel>
        <Panel eyebrow="Financeiro" title="Caixa em 90 dias" accent="violet">
          <CashChart data={cash.map((c) => ({ week: fmtDateShort(c.weekStart), balance: c.balanceCents / 100, inflow: c.inflowCents / 100, outflow: c.outflowCents / 100 }))} height={200} />
          <div className="mt-2">
            <DigestBody digest={digest} fallback="Sem comentário do Financeiro." />
          </div>
        </Panel>
      </div>
      <h2 className="label-section mb-2 mt-6">Contas a receber</h2>
      <DataTable
        rows={open}
        rowKey={(i) => i.id}
        highlight={(i) => i.dueAt < at}
        empty="Nenhuma fatura aberta."
        columns={[
          { key: "n", header: "Fatura", cell: (i) => <span className="mono">{i.number}</span> },
          { key: "c", header: "Cliente", cell: (i) => cBy.get(i.clientId) },
          { key: "v", header: "Valor", align: "right", cell: (i) => brl(i.amountCents) },
          { key: "d", header: "Vencimento", cell: (i) => <span className="mono">{fmtDate(i.dueAt)}</span> },
          { key: "a", header: "Atraso", align: "right", cell: (i) => (late(i) > 0 ? <span className="mono text-red">{late(i)} d</span> : "—") },
          { key: "s", header: "Estado", cell: (i) => <StatusTag tone={i.dueAt < at ? "red" : "muted"}>{i.dueAt < at ? "vencida" : i.status}</StatusTag> },
          { key: "k", header: "Cobrança", cell: (i) => <span className="text-xs text-muted">{i.collectionStatus ?? "—"}</span> },
        ]}
      />
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div>
          <h2 className="label-section mb-2">Contas a pagar</h2>
          <DataTable
            rows={payable}
            rowKey={(e) => e.id}
            empty="Nenhuma conta a pagar."
            columns={[
              { key: "s", header: "Fornecedor", cell: (e) => <div><p>{e.supplier}</p><p className="text-xs text-muted">{e.category} · {e.costCenter}</p></div> },
              { key: "v", header: "Valor", align: "right", cell: (e) => brl(e.amountCents) },
              { key: "d", header: "Vencimento", cell: (e) => <span className="mono">{fmtDate(e.dueAt)}</span> },
              { key: "t", header: "Estado", cell: (e) => e.status },
            ]}
          />
        </div>
        <div>
          <h2 className="label-section mb-2">Custo de IA por demanda</h2>
          <DataTable
            rows={matters.filter((m) => m.aiCostCents > 0)}
            rowKey={(m) => m.id}
            empty="Nenhum custo de IA registrado."
            columns={[
              { key: "m", header: "Demanda", cell: (m) => <div><p>{m.code}</p><p className="text-xs text-muted">{m.title}</p></div> },
              { key: "c", header: "Cliente", cell: (m) => cBy.get(m.clientId) },
              { key: "v", header: "Custo", align: "right", cell: (m) => brl(m.aiCostCents) },
            ]}
          />
        </div>
      </div>
    </>
  );
}
