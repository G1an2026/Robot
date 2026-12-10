import Link from "next/link";
import { requireSession } from "@/lib/auth/session";
import { can, clientScope } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { now, addDays, daysBetween } from "@/lib/clock";
import { fmtDate, fmtDateShort } from "@/lib/format";
import { Panel } from "@/components/ui/card";
import { StatusTag } from "@/components/ui/badge";
import { DigestBody } from "@/components/platform/digest";
import { TalkToAgent } from "@/components/platform/talk";
import { PageHeader } from "@/components/platform/table";
import { CashChart } from "@/components/platform/charts";
import { Avatar } from "@/components/ui/avatar";

export const dynamic = "force-dynamic";

async function digest(scope: string) {
  return db.panelDigest.findFirst({ where: { scope }, orderBy: { version: "desc" } });
}

export default async function PainelPage() {
  const person = await requireSession();
  const at = await now();
  const scope = clientScope(person);
  const matterWhere = scope ? { clientId: scope } : {};

  const [dia, risco, caixa, carga] = await Promise.all([digest("dia"), digest("risco"), digest("caixa"), digest("carga")]);
  const approvals = await db.approval.findMany({ where: { status: "pendente" }, orderBy: { createdAt: "asc" } });
  const seats = await db.seat.findMany({ include: { people: true } });
  const seatBy = new Map(seats.map((s) => [s.code, s]));
  const bySeat = new Map<string, typeof approvals>();
  for (const a of approvals) bySeat.set(a.requiredSeatCode, [...(bySeat.get(a.requiredSeatCode) ?? []), a]);
  const convs = await db.conversation.findMany();
  const convBy = new Map(convs.map((c) => [c.personId, c.id]));

  const matterIds = (await db.matter.findMany({ where: matterWhere, select: { id: true } })).map((m) => m.id);
  const deadlines = await db.deadline.findMany({ where: { matterId: { in: matterIds }, dueAt: { gte: addDays(at, -1), lte: addDays(at, 7) }, status: { not: "cumprido" } }, orderBy: { dueAt: "asc" } });
  const matters = await db.matter.findMany({ where: { id: { in: deadlines.map((d) => d.matterId) } } });
  const mBy = new Map(matters.map((m) => [m.id, m]));
  const finance = can(person, "finance.read");
  const cash = finance ? await db.cashProjection.findMany({ where: { scenario: "base" }, orderBy: { weekStart: "asc" }, take: 13 }) : [];
  const risks = await db.complianceRisk.findMany({ where: { status: { not: "tratado" }, ...(scope ? { clientId: scope } : {}) }, orderBy: { level: "asc" } });
  const tasks = await db.task.groupBy({ by: ["assigneeSeatId"], where: { status: { not: "concluida" } }, _count: true });

  return (
    <>
      <PageHeader title="O dia do escritório" eyebrow={`${fmtDate(at)} · leitura em 30 segundos`}>
        <TalkToAgent text="Xerife, o que mudou nas prioridades de hoje?" />
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2" eyebrow="Xerife" title="Prioridades do dia" accent="violet" action={<TalkToAgent compact text="Xerife, detalhe as prioridades do dia" />}>
          <DigestBody digest={dia} fallback="O Xerife ainda não escreveu as prioridades de hoje." />
        </Panel>
        <Panel eyebrow="Pedidos abertos" title="Aguardando validação" accent="mint">
          {bySeat.size === 0 ? (
            <p className="text-sm text-muted">Nenhum pedido esperando validação.</p>
          ) : (
            <ul className="space-y-2.5">
              {[...bySeat.entries()].map(([code, list]) => {
                const seat = seatBy.get(code);
                const holder = seat?.people[0];
                const convId = holder ? convBy.get(holder.id) : undefined;
                return (
                  <li key={code} className="flex items-center gap-3">
                    <Avatar initials={holder?.initials ?? "—"} kind={seat?.status === "vago" ? "vago" : "humano"} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{seat?.name ?? code}</p>
                      <p className="truncate text-xs text-muted">{list[0].title}</p>
                    </div>
                    <span className="mono rounded-full bg-mint/15 px-2 py-0.5 text-mint">{list.length}</span>
                    {convId && can(person, "conversation.read", { conversationPersonId: holder!.id }) && (
                      <Link href={`/conversas/${convId}`} className="text-xs text-muted hover:text-mint">
                        conversa
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel eyebrow="Controladoria" title="Prazos em 7 dias" accent="amber" action={<TalkToAgent compact text="Controladoria, quais prazos vencem nesta semana?" />}>
          {deadlines.length === 0 ? (
            <p className="text-sm text-muted">Nenhum prazo nos próximos 7 dias na sua carteira.</p>
          ) : (
            <ul className="divide-y divide-line">
              {deadlines.map((d) => {
                const days = daysBetween(at, d.dueAt);
                return (
                  <li key={d.id} className="flex items-start gap-3 py-2">
                    <span className="mono w-12 shrink-0 pt-0.5 text-muted">{fmtDateShort(d.dueAt)}</span>
                    <div className="min-w-0 flex-1">
                      <Link href={`/demandas/${d.matterId}?aba=prazos`} className="text-sm hover:text-mint">
                        {d.title}
                      </Link>
                      <p className="text-xs text-muted">{mBy.get(d.matterId)?.code}</p>
                    </div>
                    <StatusTag tone={days <= 2 ? "red" : days <= 4 ? "amber" : "muted"}>{days <= 0 ? "hoje" : `${days} d`}</StatusTag>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel className="lg:col-span-2" eyebrow="Financeiro" title="Caixa em 90 dias" accent="violet" action={finance ? <TalkToAgent compact text="Financeiro, explique a projeção de caixa de 90 dias" /> : undefined}>
          {finance ? (
            <>
              <CashChart data={cash.map((c) => ({ week: fmtDateShort(c.weekStart), balance: c.balanceCents / 100, inflow: c.inflowCents / 100, outflow: c.outflowCents / 100 }))} />
              <div className="mt-3">
                <DigestBody digest={caixa} fallback="O Financeiro ainda não comentou a projeção." />
              </div>
            </>
          ) : (
            <p className="text-sm text-muted">O caixa é visível para Sócio, Administração e Financeiro.</p>
          )}
        </Panel>

        <Panel eyebrow="Compliance" title="Risco aberto" accent="red" action={<TalkToAgent compact text="Compliance, qual risco aberto pede ação primeiro?" />}>
          <DigestBody digest={risco} fallback="Nenhum risco comentado hoje." />
          {risks.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {risks.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{r.title}</span>
                  <StatusTag tone={r.level === "alto" ? "red" : r.level === "medio" ? "amber" : "mint"}>{r.level}</StatusTag>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="lg:col-span-2" eyebrow="Pessoas" title="Carga da equipe" accent="mint" action={<TalkToAgent compact text="Pessoas, como está a carga da equipe nesta semana?" />}>
          <DigestBody digest={carga} fallback="O agente de Pessoas ainda não atualizou a carga." />
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {tasks
              .sort((a, b) => b._count - a._count)
              .slice(0, 8)
              .map((t) => (
                <li key={t.assigneeSeatId} className="rounded-lg border border-line px-3 py-2">
                  <p className="truncate text-xs text-muted">{seatBy.get(t.assigneeSeatId)?.name ?? t.assigneeSeatId}</p>
                  <p className="font-serif text-xl">{t._count}</p>
                  <p className="text-xs text-muted">tarefas abertas</p>
                </li>
              ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
