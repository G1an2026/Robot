import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { agentName } from "@/lib/agents/definitions";
import { StatusTag } from "@/components/ui/badge";
import { PageHeader } from "@/components/platform/table";
import { TalkToAgent } from "@/components/platform/talk";
import { cn } from "@/components/ui/cn";

export const dynamic = "force-dynamic";

export default async function MemoriaPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { tipo } = await searchParams;
  await requireSession();
  const items = await db.knowledgeItem.findMany({ orderBy: [{ status: "asc" }, { usageCount: "desc" }] });
  const people = await db.person.findMany();
  const pBy = new Map(people.map((p) => [p.id, p.name]));
  const types = [...new Set(items.map((i) => i.type))];
  const shown = items.filter((i) => !tipo || i.type === tipo);
  return (
    <>
      <PageHeader title="Memória do escritório" eyebrow={`${items.filter((i) => i.status === "aprovado").length} padrões aprovados · o agente de Memória propõe, um sócio aprova`}>
        <TalkToAgent text="Memória, proponha um padrão novo a partir de " label="Pedir ao agente" />
      </PageHeader>
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Tipos">
        <a href="/memoria" className={cn("rounded-full border px-3 py-1 text-sm", !tipo ? "border-mint text-mint" : "border-line text-muted")}>
          Todos
        </a>
        {types.map((t) => (
          <a key={t} href={`/memoria?tipo=${encodeURIComponent(t)}`} className={cn("rounded-full border px-3 py-1 text-sm", tipo === t ? "border-mint text-mint" : "border-line text-muted")}>
            {t}
          </a>
        ))}
      </nav>
      <ul className="grid gap-3 md:grid-cols-2">
        {shown.map((k) => (
          <li key={k.id} className={cn("rounded-xl border bg-ink-900 p-4", k.status === "obsoleto" ? "border-line opacity-70" : "border-line")}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="label-section">{k.type}</p>
                <h2 className="mt-0.5 font-medium">{k.title}</h2>
              </div>
              <StatusTag tone={k.status === "aprovado" ? "mint" : k.status === "obsoleto" ? "red" : "amber"}>{k.status}</StatusTag>
            </div>
            <p className="mt-2 text-sm text-muted">{k.summary}</p>
            <p className="mt-2 flex flex-wrap gap-1.5">
              {(k.tags as string[]).map((t) => (
                <span key={t} className="mono rounded bg-ink-800 px-1.5 py-0.5 text-muted">
                  {t}
                </span>
              ))}
            </p>
            <p className="mono mt-2 text-muted">
              {k.approvedBy ? `aprovado por ${pBy.get(k.approvedBy) ?? k.approvedBy} em ${fmtDate(k.approvedAt)}` : "sem aprovação"} · usado {k.usageCount}× · {k.createdByAgent ? `proposto por ${agentName(k.createdByAgent)}` : ""}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
