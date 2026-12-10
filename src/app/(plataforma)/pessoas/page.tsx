import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { fmtDate } from "@/lib/format";
import { Panel } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { StatusTag } from "@/components/ui/badge";
import { DataTable, PageHeader } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { DigestBody } from "@/components/platform/digest";
import { cn } from "@/components/ui/cn";

export const dynamic = "force-dynamic";

const CAPACITY_MIN = 40 * 60;

export default async function PessoasPage() {
  const person = await requireSession();
  if (!can(person, "people.read")) notFound();
  const at = await now();
  const weekAgo = new Date(at.getTime() - 7 * 86_400_000);
  const [seats, people, tasks, time, absences, allocations, clients, digest] = await Promise.all([
    db.seat.findMany({ orderBy: { name: "asc" } }),
    db.person.findMany(),
    db.task.findMany({ where: { status: { not: "concluida" } } }),
    db.timeEntry.findMany({ where: { date: { gte: weekAgo } } }),
    db.absence.findMany({ orderBy: { startAt: "asc" } }),
    db.allocation.findMany(),
    db.client.findMany(),
    db.panelDigest.findFirst({ where: { scope: "carga" }, orderBy: { version: "desc" } }),
  ]);
  const cBy = new Map(clients.map((c) => [c.id, c.name]));
  const rows = seats.map((s) => {
    const holder = people.find((p) => p.seatId === s.id) ?? null;
    const open = tasks.filter((t) => t.assigneeSeatId === s.code).length;
    const minutes = holder ? time.filter((t) => t.personId === holder.id).reduce((a, t) => a + t.minutes, 0) : 0;
    const load = Math.round(((open * 9 * 60 + minutes) / CAPACITY_MIN) * 100);
    return { seat: s, holder, open, minutes, load };
  });
  const pBy = new Map(people.map((p) => [p.id, p]));

  return (
    <>
      <PageHeader title="Pessoas" eyebrow="Carga, alocação e ausências · atualizadas pelo agente de Pessoas">
        <TalkToAgent text="Pessoas, quem está sobrecarregado e o que dá para redistribuir?" />
      </PageHeader>
      <Panel eyebrow="Agente de Pessoas" title="Alerta de carga" accent="amber" className="mb-4">
        <DigestBody digest={digest} fallback="Sem alerta de sobrecarga nesta semana." />
      </Panel>
      <DataTable
        rows={rows}
        rowKey={(r) => r.seat.id}
        empty="Nenhum assento."
        columns={[
          {
            key: "s",
            header: "Assento",
            cell: (r) => (
              <div className="flex items-center gap-2.5">
                <Avatar initials={r.holder?.initials ?? "—"} kind={r.seat.status === "vago" ? "vago" : "humano"} size={32} />
                <div>
                  <p className="font-medium">{r.seat.name}</p>
                  <p className="text-xs text-muted">{r.holder ? r.holder.name : `${r.seat.status === "agente" ? "só agente · supervisão de" : "vago · coberto por"} ${seats.find((x) => x.id === r.seat.substituteSeatId)?.name ?? "—"}`}</p>
                </div>
              </div>
            ),
          },
          { key: "c", header: "Classe", cell: (r) => r.seat.class },
          { key: "t", header: "Tarefas abertas", align: "right", cell: (r) => r.open },
          { key: "h", header: "Horas na semana", align: "right", cell: (r) => <span className="mono">{(r.minutes / 60).toFixed(1).replace(".", ",")}</span> },
          {
            key: "l",
            header: "Carga",
            className: "min-w-40",
            cell: (r) => (
              <div className="flex items-center gap-2">
                <div className="h-1.5 flex-1 rounded-full bg-line">
                  <div className={cn("h-1.5 rounded-full", r.load > 100 ? "bg-red" : r.load > 80 ? "bg-amber" : "bg-mint")} style={{ width: `${Math.min(100, r.load)}%` }} />
                </div>
                <span className={cn("mono w-10 text-right", r.load > 100 && "text-red")}>{r.load}%</span>
              </div>
            ),
          },
          { key: "a", header: "Clientes", cell: (r) => <span className="text-xs text-muted">{allocations.filter((a) => a.seatCode === r.seat.code).map((a) => cBy.get(a.clientId)).join(", ") || "—"}</span> },
          { key: "e", header: "Estado", cell: (r) => <StatusTag tone={r.seat.status === "vago" ? "amber" : r.holder?.status === "ausente" ? "amber" : "mint"}>{r.seat.status === "vago" ? "modo assistido" : (r.holder?.status ?? r.seat.status)}</StatusTag> },
        ]}
      />
      <h2 className="label-section mb-2 mt-6">Ausências e férias</h2>
      <DataTable
        rows={absences}
        rowKey={(a) => a.id}
        empty="Nenhuma ausência registrada."
        columns={[
          { key: "p", header: "Pessoa", cell: (a) => pBy.get(a.personId)?.name },
          { key: "t", header: "Tipo", cell: (a) => a.type },
          { key: "i", header: "De", cell: (a) => <span className="mono">{fmtDate(a.startAt)}</span> },
          { key: "f", header: "Até", cell: (a) => <span className="mono">{fmtDate(a.endAt)}</span> },
        ]}
      />
    </>
  );
}
