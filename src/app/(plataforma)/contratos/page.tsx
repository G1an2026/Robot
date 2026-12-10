import { requireSession } from "@/lib/auth/session";
import { can, clientScope } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { now, daysBetween, addDays } from "@/lib/clock";
import { fmtDate } from "@/lib/format";
import { StatusTag } from "@/components/ui/badge";
import { DataTable, PageHeader } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { brl } from "@/lib/platform/format";

export const dynamic = "force-dynamic";

export default async function ContratosPage() {
  const person = await requireSession();
  const scope = clientScope(person);
  const at = await now();
  const contracts = await db.contract.findMany({ where: scope ? { clientId: scope } : {}, orderBy: { endAt: "asc" } });
  const clients = await db.client.findMany();
  const cBy = new Map(clients.map((c) => [c.id, c.name]));
  const finance = can(person, "finance.read");
  const rows = contracts.map((c) => {
    const notice = addDays(c.endAt, -c.noticeDays);
    return { ...c, notice, noticeIn: daysBetween(at, notice) };
  });
  const soon = rows.filter((r) => r.noticeIn >= 0 && r.noticeIn < 90).length;
  return (
    <>
      <PageHeader title="Contratos" eyebrow={`${rows.length} contratos · ${soon} com aviso prévio em menos de 90 dias`}>
        <TalkToAgent text="Controladoria, quais avisos prévios vencem nos próximos 90 dias?" />
      </PageHeader>
      <DataTable
        rows={rows}
        rowKey={(c) => c.id}
        highlight={(c) => c.noticeIn >= 0 && c.noticeIn < 90}
        empty="Nenhum contrato na sua carteira."
        columns={[
          { key: "cl", header: "Cliente", cell: (c) => cBy.get(c.clientId) },
          {
            key: "t",
            header: "Contrato",
            cell: (c) => (
              <div>
                <p className="font-medium">{c.title}</p>
                <p className="mono text-muted">{c.code}</p>
              </div>
            ),
          },
          { key: "i", header: "Início", cell: (c) => <span className="mono">{fmtDate(c.startAt)}</span> },
          { key: "f", header: "Fim", cell: (c) => <span className="mono">{fmtDate(c.endAt)}</span> },
          { key: "r", header: "Renovação", cell: (c) => c.renewalType },
          {
            key: "a",
            header: "Aviso prévio",
            cell: (c) => (
              <div>
                <span className="mono">{fmtDate(c.notice)}</span>
                {c.noticeIn >= 0 && c.noticeIn < 90 && (
                  <div className="mt-1">
                    <StatusTag tone={c.noticeIn < 30 ? "red" : "amber"}>em {c.noticeIn} dias</StatusTag>
                  </div>
                )}
              </div>
            ),
          },
          { key: "v", header: "Valor", align: "right", cell: (c) => (finance ? brl(c.valueCents) : "restrito") },
          { key: "s", header: "Estado", cell: (c) => c.status },
          { key: "n", header: "Próxima ação", cell: (c) => <span className="text-sm text-violet">{c.nextAction ?? "—"}</span> },
          { key: "x", header: "", cell: (c) => <TalkToAgent compact label="Falar" text={`Sobre o contrato ${c.code}: `} /> },
        ]}
      />
    </>
  );
}
