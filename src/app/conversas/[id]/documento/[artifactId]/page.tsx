import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { agentName } from "@/lib/agents/definitions";
import { DocFooter } from "@/components/doc/doc-footer";
import type { MessageAction, MessageCard } from "@/lib/domain";
import "@/lib/boot";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { rascunho: "rascunho", em_revisao: "em revisão", aprovado: "aprovado", enviado: "enviado", publicado: "publicado", obsoleto: "versão anterior" };
const TYPE: Record<string, string> = { dossie: "Dossiê", nota_tecnica: "Nota técnica", resposta_cliente: "Resposta ao cliente", relatorio: "Relatório", parecer: "Parecer", peticao: "Petição", aditivo: "Aditivo", relatorio_cliente: "Relatório ao cliente", acordo: "Acordo" };

export default async function DocumentoPage({ params }: { params: Promise<{ id: string; artifactId: string }> }) {
  const { id, artifactId } = await params;
  const person = await requireSession();
  const conv = await db.conversation.findUnique({ where: { id } });
  const art = await db.artifact.findUnique({ where: { id: artifactId } });
  if (!conv || !art) notFound();
  if (!can(person, "conversation.read", { conversationPersonId: conv.personId }) || !can(person, "matter.read", { clientId: art.clientId })) notFound();

  const versions = await db.artifact.findMany({ where: { lineage: art.lineage }, orderBy: { version: "desc" } });
  const latest = versions[0];
  const sources = (art.sources ?? []) as Array<{ id: string; label: string }>;
  const matter = art.matterId ? await db.matter.findUnique({ where: { id: art.matterId } }) : null;

  // Pedido pendente desta conversa que cobre este documento (pela linha de versões).
  const own = conv.personId === person.id;
  const pendings = await db.conversationMessage.findMany({ where: { conversationId: id, state: "pendente" } });
  const lineageIds = new Set(versions.map((v) => v.id));
  const pending = pendings.find((m) => {
    const cards = (m.cards ?? []) as unknown as MessageCard[];
    const acts = (m.actions ?? []) as unknown as MessageAction[];
    return cards.some((c) => c.artifactId && lineageIds.has(c.artifactId)) || acts.some((a) => a.href && [...lineageIds].some((lid) => a.href!.endsWith(`/documento/${lid}`)));
  });
  const actions = ((pending?.actions ?? []) as unknown as MessageAction[]);
  const approveAction = own && art.id === latest.id ? actions.find((a) => a.intent === "approve") : undefined;
  const adjustAction = own ? actions.find((a) => a.intent === "adjust") : undefined;
  const note = !own
    ? "Modo supervisão: só o titular do assento libera este documento."
    : art.id !== latest.id
      ? `Esta é a versão ${art.version}. A versão atual é a ${latest.version}.`
      : !pending
        ? "Nenhum pedido aberto para este documento agora."
        : null;

  return (
    <main className="min-h-[calc(100dvh-24px)] bg-paper text-paper-ink">
      <article className="mx-auto max-w-[68ch] px-5 pb-10 pt-8">
        <Link href={`/conversas/${id}`} className="text-sm text-paper-ink/70 underline-offset-4 hover:underline">
          Voltar para a conversa
        </Link>
        <header className="mt-5 border-b border-paper-ink/15 pb-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-paper-ink/60">
            {TYPE[art.type] ?? art.type} · {matter?.code ?? "sem demanda"}
          </p>
          <h1 className="mt-1 font-serif text-3xl font-medium leading-tight">{art.title}</h1>
          <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] text-paper-ink/70">
            <div>
              <dt className="inline">versão </dt>
              <dd className="inline font-semibold text-paper-ink">{art.version}</dd>
            </div>
            <div>
              <dt className="inline">autor </dt>
              <dd className="inline">{agentName(art.authorAgent ?? "xerife")}</dd>
            </div>
            <div>
              <dt className="inline">fontes </dt>
              <dd className="inline">{sources.length}</dd>
            </div>
            <div>
              <dt className="inline">estado </dt>
              <dd className="inline">{STATUS[art.status] ?? art.status}</dd>
            </div>
            <div>
              <dd className="inline">{fmtDateTime(art.createdAt)}</dd>
            </div>
          </dl>
          {art.changeNote && <p className="mt-3 rounded-lg bg-paper-ink/5 px-3 py-2 text-sm">O que mudou: {art.changeNote}</p>}
          {art.approvedBy && (
            <p className="mt-2 font-mono text-[11px] text-paper-ink/70">
              aprovado por {art.approvedBy}
              {art.approvedAt ? ` em ${fmtDateTime(art.approvedAt)}` : ""}
            </p>
          )}
        </header>
        <div className="whitespace-pre-line pt-6 font-serif text-[17px] leading-[1.7]">{art.content}</div>
        <section className="mt-8 border-t border-paper-ink/15 pt-4" aria-labelledby="fontes">
          <h2 id="fontes" className="text-[11px] font-semibold uppercase tracking-[0.08em] text-paper-ink/60">
            Fontes
          </h2>
          {sources.length === 0 ? (
            <p className="mt-2 text-sm text-paper-ink/70">Este documento não cita fontes.</p>
          ) : (
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
              {sources.map((s) => (
                <li key={s.id}>{s.label}</li>
              ))}
            </ol>
          )}
        </section>
        {versions.length > 1 && (
          <section className="mt-6" aria-labelledby="versoes">
            <h2 id="versoes" className="text-[11px] font-semibold uppercase tracking-[0.08em] text-paper-ink/60">
              Versões
            </h2>
            <ul className="mt-2 space-y-1 text-sm">
              {versions.map((v) => (
                <li key={v.id}>
                  {v.id === art.id ? (
                    <span className="font-semibold">v{v.version} · lendo agora</span>
                  ) : (
                    <Link href={`/conversas/${id}/documento/${v.id}`} className="underline underline-offset-4">
                      v{v.version}
                    </Link>
                  )}
                  <span className="text-paper-ink/60"> · {STATUS[v.status] ?? v.status}{v.changeNote ? ` · ${v.changeNote}` : ""}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="mt-10 font-mono text-[11px] text-paper-ink/50">Conteúdo fictício · demonstração</p>
      </article>
      <DocFooter
        conversationId={id}
        messageId={pending?.id ?? null}
        approve={approveAction ? { id: approveAction.id, label: approveAction.label } : null}
        adjust={adjustAction ? { id: adjustAction.id } : null}
        backHref={`/conversas/${id}`}
        note={note}
      />
    </main>
  );
}
