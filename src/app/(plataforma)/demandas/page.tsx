import Link from "next/link";
import { requireSession } from "@/lib/auth/session";
import { clientScope } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { agentName } from "@/lib/agents/definitions";
import { fmtDate } from "@/lib/format";
import { MATTER_STAGE_LABEL } from "@/lib/domain";
import { StatusTag, riskTone } from "@/components/ui/badge";
import { DataTable, PageHeader } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { StageTrail } from "@/components/platform/trail";
import { RISK_LABEL } from "@/lib/platform/format";

export const dynamic = "force-dynamic";

type Search = { cliente?: string; universo?: string; etapa?: string; risco?: string; responsavel?: string };

export default async function DemandasPage({ searchParams }: { searchParams: Promise<Search> }) {
  const person = await requireSession();
  const f = await searchParams;
  const scope = clientScope(person);
  const all = await db.matter.findMany({ where: scope ? { clientId: scope } : {}, orderBy: { openedAt: "desc" } });
  const clients = await db.client.findMany({ where: { id: { in: [...new Set(all.map((m) => m.clientId))] } } });
  const cBy = new Map(clients.map((c) => [c.id, c]));
  const seats = await db.seat.findMany();
  const sBy = new Map(seats.map((s) => [s.code, s]));
  const steps = await db.stepExecution.findMany({ where: { matterId: { in: all.map((m) => m.id) } }, orderBy: { order: "asc" } });

  const rows = all.filter(
    (m) =>
      (!f.cliente || m.clientId === f.cliente) &&
      (!f.universo || m.universe === f.universo) &&
      (!f.etapa || m.stage === f.etapa) &&
      (!f.risco || m.riskLevel === f.risco) &&
      (!f.responsavel || m.ownerSeatId === f.responsavel),
  );
  const universes = [...new Set(all.map((m) => m.universe))];
  const stages = [...new Set(all.map((m) => m.stage))];
  const owners = [...new Set(all.map((m) => m.ownerSeatId))];

  const select = (name: keyof Search, label: string, options: Array<[string, string]>) => (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <select name={name} defaultValue={f[name] ?? ""} className="h-10 rounded-lg border border-line bg-ink-850 px-2 text-sm text-text">
        <option value="">Todos</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <PageHeader title="Demandas" eyebrow={`${rows.length} de ${all.length} na sua carteira`}>
        <TalkToAgent text="Xerife, quais demandas estão paradas e por quê?" />
      </PageHeader>
      <form className="mb-5 flex flex-wrap items-end gap-3" aria-label="Filtros">
        {select("cliente", "Cliente", clients.map((c) => [c.id, c.name]))}
        {select("universo", "Universo", universes.map((u) => [u, u]))}
        {select("etapa", "Etapa", stages.map((s) => [s, MATTER_STAGE_LABEL[s] ?? s]))}
        {select("responsavel", "Responsável", owners.map((o) => [o, sBy.get(o)?.name ?? o]))}
        {select("risco", "Risco", [["alto", "alto"], ["medio", "médio"], ["baixo", "baixo"]])}
        <button type="submit" className="h-10 rounded-lg bg-mint px-4 text-sm font-medium text-ink-950">
          Filtrar
        </button>
        {Object.values(f).some(Boolean) && (
          <Link href="/demandas" className="h-10 content-center px-2 text-sm text-muted hover:text-text">
            Limpar
          </Link>
        )}
      </form>
      <DataTable
        rows={rows}
        rowKey={(m) => m.id}
        empty="Nenhuma demanda com esses filtros."
        columns={[
          {
            key: "code",
            header: "Demanda",
            cell: (m) => (
              <div>
                <Link href={`/demandas/${m.id}`} className="font-medium hover:text-mint">
                  {m.code}
                </Link>
                <p className="text-xs text-muted">{m.title}</p>
              </div>
            ),
          },
          { key: "client", header: "Cliente", cell: (m) => cBy.get(m.clientId)?.name },
          { key: "universe", header: "Universo", cell: (m) => m.universe },
          {
            key: "trail",
            header: "Etapa",
            className: "min-w-44",
            cell: (m) => {
              const s = steps.filter((x) => x.matterId === m.id);
              return (
                <div>
                  <p className="mb-1 text-xs">{MATTER_STAGE_LABEL[m.stage] ?? m.stage}</p>
                  {s.length > 0 && <StageTrail compact steps={s.map((x) => ({ order: x.order, stage: x.stage, agent: agentName(x.agentCode), status: x.status, gate: x.gate, deliverable: x.deliverable }))} />}
                </div>
              );
            },
          },
          { key: "owner", header: "Responsável", cell: (m) => sBy.get(m.ownerSeatId)?.name ?? "—" },
          { key: "risk", header: "Risco", cell: (m) => <StatusTag tone={riskTone(m.riskLevel)}>{RISK_LABEL[m.riskLevel]}</StatusTag> },
          { key: "due", header: "Prazo", cell: (m) => <span className="mono">{fmtDate(m.dueAt)}</span> },
          { key: "talk", header: "", cell: (m) => <TalkToAgent compact label="Falar" text={`Como está a ${m.code}?`} /> },
        ]}
      />
    </>
  );
}
