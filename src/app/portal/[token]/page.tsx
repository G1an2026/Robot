import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { now, daysBetween } from "@/lib/clock";
import { fmtDate, fmtDateTime } from "@/lib/format";
import type { Stage } from "@/lib/domain";

export const dynamic = "force-dynamic";

// Portal do cliente (seção 7.6). Mostra só o que foi aprovado: relatórios publicados, documentos
// compartilhados e o andamento em linguagem do cliente. Sem custo interno, sem nome de agente,
// sem rascunho e sem conversa interna.

const CLIENT_STAGE: Record<Stage | "concluida", string> = {
  receber: "Recebida",
  triar: "Em análise inicial",
  organizar: "Em organização",
  pesquisar: "Em análise",
  produzir: "Em elaboração",
  revisar: "Em revisão",
  validar: "Em validação final",
  concluida: "Concluída",
};

export default async function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const client = await db.client.findUnique({ where: { portalToken: token } });
  if (!client) notFound();
  const at = await now();
  const matters = await db.matter.findMany({ where: { clientId: client.id }, orderBy: { openedAt: "desc" } });
  const reports = await db.artifact.findMany({ where: { clientId: client.id, type: "relatorio_cliente", status: "publicado" }, orderBy: { publishedAt: "desc" } });
  const docs = await db.document.findMany({ where: { clientId: client.id, sharedWithClient: true }, orderBy: { name: "asc" } });
  const sent = await db.artifact.findMany({ where: { clientId: client.id, status: "enviado" }, orderBy: { sentAt: "desc" }, take: 5 });
  const owners = await db.person.findMany({ where: { seat: { code: { in: [...new Set(matters.map((m) => m.ownerSeatId))] } } }, include: { seat: true } });
  const ownerName = (seat: string) => owners.find((p) => p.seat.code === seat)?.name ?? "Equipe do escritório";
  const active = matters.filter((m) => m.status !== "concluida");

  return (
    <main className="min-h-[calc(100dvh-24px)] bg-paper text-paper-ink">
      <div className="mx-auto max-w-4xl px-5 py-10">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-paper-ink/15 pb-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-paper-ink/60">Portal do cliente · We Unfold Advocacia</p>
            <h1 className="mt-1 font-serif text-4xl font-medium">{client.name}</h1>
            <p className="mt-1 text-sm text-paper-ink/70">Conteúdo fictício · demonstração · atualizado em {fmtDateTime(at)}</p>
          </div>
          <p className="text-sm text-paper-ink/70">
            {active.length} {active.length === 1 ? "demanda em andamento" : "demandas em andamento"}
          </p>
        </header>

        <section aria-labelledby="demandas" className="mt-8">
          <h2 id="demandas" className="font-serif text-2xl font-medium">
            Suas demandas
          </h2>
          {matters.length === 0 ? (
            <p className="mt-3 text-paper-ink/70">Nenhuma demanda aberta neste momento.</p>
          ) : (
            <ul className="mt-4 divide-y divide-paper-ink/10 rounded-2xl border border-paper-ink/15 bg-white/60">
              {matters.map((m) => {
                const stage = (m.status === "concluida" ? "concluida" : m.stage) as Stage | "concluida";
                return (
                  <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="font-mono text-[12px] text-paper-ink/60">{m.code}</p>
                      <p className="font-medium">{m.title}</p>
                      <p className="text-sm text-paper-ink/70">Responsável: {ownerName(m.ownerSeatId)}</p>
                    </div>
                    <div className="text-right text-sm">
                      <span className="inline-block rounded-full border border-paper-ink/20 px-2.5 py-0.5">{CLIENT_STAGE[stage] ?? "Em andamento"}</span>
                      {m.dueAt && m.status !== "concluida" ? (
                        <p className="mt-1 text-paper-ink/70">
                          Previsão: {fmtDate(m.dueAt)} · {daysBetween(at, m.dueAt)} dias
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="relatorios" className="mt-10">
          <h2 id="relatorios" className="font-serif text-2xl font-medium">
            Relatórios publicados
          </h2>
          {reports.length === 0 ? (
            <p className="mt-3 text-paper-ink/70">O primeiro relatório mensal aparece aqui assim que for aprovado pelo seu advogado.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {reports.map((r, i) => (
                <li key={r.id}>
                  <details open={i === 0} className="rounded-2xl border border-paper-ink/15 bg-white/60 p-4">
                    <summary className="cursor-pointer list-none">
                      <span className="font-medium">{r.title}</span>
                      <span className="block text-sm text-paper-ink/70">
                        Publicado em {r.publishedAt ? fmtDateTime(r.publishedAt) : "—"}
                        {r.approvedBy ? ` · aprovado por ${r.approvedBy}` : ""}
                      </span>
                    </summary>
                    <pre className="mt-3 whitespace-pre-wrap font-serif text-[15px] leading-relaxed">{r.content}</pre>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="mt-10 grid gap-8 md:grid-cols-2">
          <section aria-labelledby="documentos">
            <h2 id="documentos" className="font-serif text-2xl font-medium">
              Documentos compartilhados
            </h2>
            {docs.length === 0 ? (
              <p className="mt-3 text-paper-ink/70">Nenhum documento compartilhado ainda.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {docs.map((d) => (
                  <li key={d.id} className="rounded-xl border border-paper-ink/15 bg-white/60 px-3 py-2">
                    <span className="block font-medium">{d.name}</span>
                    <span className="text-sm text-paper-ink/70">{d.kind}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="comunicacoes">
            <h2 id="comunicacoes" className="font-serif text-2xl font-medium">
              Comunicações enviadas
            </h2>
            {sent.length === 0 ? (
              <p className="mt-3 text-paper-ink/70">As respostas do escritório aparecem aqui depois de enviadas.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {sent.map((a) => (
                  <li key={a.id} className="rounded-xl border border-paper-ink/15 bg-white/60 px-3 py-2">
                    <span className="block font-medium">{a.title}</span>
                    <span className="text-sm text-paper-ink/70">Enviada em {a.sentAt ? fmtDateTime(a.sentAt) : "—"}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <footer className="mt-12 border-t border-paper-ink/15 pt-5 text-sm text-paper-ink/65">
          Você vê apenas o que foi aprovado pelo escritório. Dúvidas? Responda a qualquer e-mail do seu advogado.{" "}
          <Link href="/portal" className="underline underline-offset-4">
            Trocar de cliente
          </Link>
        </footer>
      </div>
    </main>
  );
}
