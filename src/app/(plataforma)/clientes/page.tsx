import Link from "next/link";
import { requireSession } from "@/lib/auth/session";
import { can, clientScope } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { StatusTag, riskTone } from "@/components/ui/badge";
import { DataTable, PageHeader } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { RISK_LABEL, brl } from "@/lib/platform/format";

export const dynamic = "force-dynamic";

export default async function ClientesPage() {
  const person = await requireSession();
  const scope = clientScope(person);
  const clients = await db.client.findMany({ where: scope ? { id: scope } : {}, orderBy: { name: "asc" } });
  const ids = clients.map((c) => c.id);
  const [contracts, matters, invoices] = await Promise.all([
    db.contract.findMany({ where: { clientId: { in: ids } } }),
    db.matter.findMany({ where: { clientId: { in: ids }, status: { not: "concluida" } } }),
    db.invoice.findMany({ where: { clientId: { in: ids }, status: "vencida" } }),
  ]);
  const finance = can(person, "finance.read");
  return (
    <>
      <PageHeader title="Clientes" eyebrow={scope ? `${clients.length} clientes alocados ao seu assento` : `${clients.length} clientes na carteira`}>
        <TalkToAgent text="Xerife, qual cliente está sem contato há mais tempo?" />
      </PageHeader>
      <DataTable
        rows={clients}
        rowKey={(c) => c.id}
        empty="Nenhum cliente alocado ao seu assento."
        columns={[
          {
            key: "n",
            header: "Cliente",
            cell: (c) => (
              <div>
                <Link href={`/clientes/${c.id}`} className="font-medium hover:text-mint">
                  {c.name}
                </Link>
                <p className="text-xs text-muted">{c.segment}</p>
              </div>
            ),
          },
          { key: "ct", header: "Contrato", cell: (c) => contracts.filter((x) => x.clientId === c.id).map((x) => x.code).join(", ") || "—" },
          { key: "v", header: "Valor anual", align: "right", cell: (c) => (finance ? brl(c.annualValueCents) : "restrito") },
          { key: "r", header: "Risco", cell: (c) => <StatusTag tone={riskTone(c.riskLevel)}>{RISK_LABEL[c.riskLevel] ?? c.riskLevel}</StatusTag> },
          { key: "m", header: "Demandas abertas", align: "right", cell: (c) => matters.filter((m) => m.clientId === c.id).length },
          {
            key: "f",
            header: "Financeiro",
            cell: (c) => {
              const overdue = invoices.filter((i) => i.clientId === c.id);
              if (!finance) return <span className="text-muted">restrito</span>;
              return overdue.length ? <StatusTag tone="red">{overdue.length} vencida{overdue.length > 1 ? "s" : ""} · {brl(overdue.reduce((s, i) => s + i.amountCents, 0))}</StatusTag> : <StatusTag tone="mint">em dia</StatusTag>;
            },
          },
          { key: "x", header: "", cell: (c) => <TalkToAgent compact label="Falar" text={`Como está a ${c.name}?`} /> },
        ]}
      />
    </>
  );
}
