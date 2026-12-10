import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { verifyChain } from "@/lib/audit";
import { fmtDateTime } from "@/lib/format";
import { StatusTag } from "@/components/ui/badge";
import { PageHeader } from "@/components/platform/table";

export const dynamic = "force-dynamic";

const ACTOR_TONE = { humano: "mint", agente: "violet", sistema: "muted" } as const;
const field = "rounded-lg border border-line bg-ink-950 px-2.5 py-1.5 text-sm focus:border-mint focus:outline-none";

function json(v: unknown): string {
  if (v === null || v === undefined || (typeof v === "object" && Object.keys(v as object).length === 0)) return "—";
  return JSON.stringify(v, null, 2);
}

export default async function AuditoriaPage({ searchParams }: { searchParams: Promise<{ ator?: string; acao?: string; demanda?: string; q?: string }> }) {
  const person = await requireSession();
  if (!can(person, "audit.read")) notFound();
  const { ator = "", acao = "", demanda = "", q = "" } = await searchParams;
  const matters = await db.matter.findMany({ select: { id: true, code: true }, orderBy: { code: "asc" } });
  const matter = matters.find((m) => m.code === demanda);
  const where: Prisma.AuditEventWhereInput = {
    ...(ator ? { actorType: ator } : {}),
    ...(acao ? { action: { startsWith: acao } } : {}),
    ...(matter ? { matterId: matter.id } : {}),
    ...(q ? { OR: [{ reason: { contains: q } }, { actorName: { contains: q } }, { action: { contains: q } }] } : {}),
  };
  const [chain, events, total, families] = await Promise.all([
    verifyChain(),
    db.auditEvent.findMany({ where, orderBy: { seq: "desc" }, take: 120 }),
    db.auditEvent.count({ where }),
    db.auditEvent.findMany({ select: { action: true }, distinct: ["action"] }),
  ]);
  const prefixes = [...new Set(families.map((f) => f.action.split(".")[0]))].sort();
  const mCode = new Map(matters.map((m) => [m.id, m.code]));

  return (
    <>
      <PageHeader title="Auditoria" eyebrow="Trilha encadeada por hash · cada escrita tem autor, motivo, antes e depois">
        <Link href="/governanca" className="inline-flex min-h-9 items-center rounded-lg border border-line px-3 text-xs font-medium hover:border-mint hover:text-mint">
          Voltar à governança
        </Link>
      </PageHeader>

      <div className={`mb-4 flex items-center gap-3 rounded-xl border px-4 py-3 ${chain.ok ? "border-mint/40 bg-mint/10" : "border-red/40 bg-red/10"}`} role="status">
        {chain.ok ? <ShieldCheck size={18} className="text-mint" aria-hidden="true" /> : <ShieldAlert size={18} className="text-red" aria-hidden="true" />}
        <p className="text-sm">
          {chain.ok
            ? `Cadeia íntegra: ${chain.count} eventos, cada um com o hash do anterior. Nenhum registro foi alterado ou apagado.`
            : `Quebra na cadeia no evento #${chain.brokenAt}: um registro foi alterado depois de gravado.`}
        </p>
      </div>

      <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
        <label className="space-y-1 text-xs">
          <span className="label-section block">Autor</span>
          <select name="ator" defaultValue={ator} className={field}>
            <option value="">todos</option>
            <option value="humano">humano</option>
            <option value="agente">agente</option>
            <option value="sistema">sistema</option>
          </select>
        </label>
        <label className="space-y-1 text-xs">
          <span className="label-section block">Família</span>
          <select name="acao" defaultValue={acao} className={field}>
            <option value="">todas</option>
            {prefixes.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs">
          <span className="label-section block">Demanda</span>
          <select name="demanda" defaultValue={demanda} className={field}>
            <option value="">todas</option>
            {matters.map((m) => <option key={m.id} value={m.code}>{m.code}</option>)}
          </select>
        </label>
        <label className="flex-1 space-y-1 text-xs">
          <span className="label-section block">Busca</span>
          <input name="q" defaultValue={q} placeholder="motivo, autor ou ação" className={`${field} w-full`} />
        </label>
        <button className="min-h-9 rounded-lg bg-mint px-3 text-sm font-medium text-ink-950">Filtrar</button>
      </form>

      <p className="mb-2 text-xs text-muted">{total} evento{total === 1 ? "" : "s"}{total > events.length ? ` · mostrando os ${events.length} mais recentes` : ""}</p>
      {events.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Nenhum evento com esses filtros. Limpe a busca para ver a trilha inteira.</p>
      ) : (
        <ol className="space-y-1.5">
          {events.map((e) => (
            <li key={e.id}>
              <details className="rounded-xl border border-line bg-ink-900 px-4 py-2.5">
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="mono text-xs text-muted">#{e.seq}</span>
                  <span className="mono text-xs text-muted">{fmtDateTime(e.at)}</span>
                  <StatusTag tone={ACTOR_TONE[e.actorType as keyof typeof ACTOR_TONE] ?? "muted"}>{e.actorName}</StatusTag>
                  <span className="mono text-xs">{e.action}</span>
                  {e.matterId && <span className="mono text-xs text-muted">{mCode.get(e.matterId)}</span>}
                  <span className="min-w-0 flex-1 truncate text-muted">{e.reason}</span>
                </summary>
                <div className="mt-3 grid gap-3 text-xs md:grid-cols-2">
                  <div>
                    <p className="label-section mb-1">Antes</p>
                    <pre className="scroll-thin mono max-h-48 overflow-auto rounded-lg bg-ink-950 p-2 whitespace-pre-wrap">{json(e.before)}</pre>
                  </div>
                  <div>
                    <p className="label-section mb-1">Depois</p>
                    <pre className="scroll-thin mono max-h-48 overflow-auto rounded-lg bg-ink-950 p-2 whitespace-pre-wrap">{json(e.after)}</pre>
                  </div>
                  <p className="text-muted md:col-span-2">
                    {e.entity} <span className="mono">{e.entityId}</span> · canal {e.channel}
                    {e.delegationLevel !== null && ` · L${e.delegationLevel}`}
                    {e.model && ` · ${e.model}`}
                    {" · "}hash <span className="mono">{e.hash.slice(0, 12)}…</span> ← <span className="mono">{e.prevHash.slice(0, 12)}…</span>
                  </p>
                </div>
              </details>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
