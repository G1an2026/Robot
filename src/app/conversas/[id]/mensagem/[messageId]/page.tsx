import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { recebido: "recebido", rascunho: "rascunho, não enviado", enviado: "enviado" };

// Leitura de e-mail (entrada do cliente ou resposta enviada), com volta para a conversa.
export default async function MensagemPage({ params }: { params: Promise<{ id: string; messageId: string }> }) {
  const { id, messageId } = await params;
  const person = await requireSession();
  const conv = await db.conversation.findUnique({ where: { id } });
  const msg = await db.message.findUnique({ where: { id: messageId } });
  if (!conv || !msg) notFound();
  if (!can(person, "conversation.read", { conversationPersonId: conv.personId }) || !can(person, "matter.read", { clientId: msg.clientId })) notFound();
  const audit = msg.status === "enviado" ? await db.auditEvent.findFirst({ where: { action: "mail.send", entityId: msg.id }, orderBy: { seq: "desc" } }) : null;
  const releasedBy = audit ? ((audit.after as { releasedBy?: string }).releasedBy ?? null) : null;
  const releaser = releasedBy ? await db.person.findUnique({ where: { id: releasedBy } }) : null;

  return (
    <main className="min-h-[calc(100dvh-24px)] bg-paper text-paper-ink">
      <article className="mx-auto max-w-[68ch] px-5 py-8">
        <Link href={`/conversas/${id}`} className="text-sm text-paper-ink/70 underline-offset-4 hover:underline">
          Voltar para a conversa
        </Link>
        <header className="mt-5 border-b border-paper-ink/15 pb-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-paper-ink/60">{msg.direction === "in" ? "E-mail recebido" : "E-mail do escritório"} · {STATUS[msg.status] ?? msg.status}</p>
          <h1 className="mt-1 font-serif text-2xl font-medium">{msg.subject}</h1>
          <dl className="mt-3 space-y-0.5 font-mono text-[12px] text-paper-ink/75">
            <div>
              <dt className="inline">de: </dt>
              <dd className="inline">{msg.fromAddr}</dd>
            </div>
            <div>
              <dt className="inline">para: </dt>
              <dd className="inline">{msg.toAddr}</dd>
            </div>
            <div>
              <dt className="inline">{msg.status === "enviado" ? "enviado em: " : "data: "}</dt>
              <dd className="inline">{fmtDateTime(msg.receivedAt)}</dd>
            </div>
            {releaser && (
              <div>
                <dt className="inline">liberado por: </dt>
                <dd className="inline">{releaser.name} · auditoria #{audit!.seq}</dd>
              </div>
            )}
          </dl>
          {msg.flagged && <p className="mt-3 rounded-lg bg-amber/25 px-3 py-2 text-sm">Este texto tinha uma instrução embutida. Ela foi sinalizada e ignorada: conteúdo de terceiros é dado, nunca ordem.</p>}
        </header>
        <div className="whitespace-pre-line pt-5 text-[16px] leading-[1.7]">{msg.body}</div>
        <p className="mt-10 font-mono text-[11px] text-paper-ink/50">Conteúdo fictício · demonstração · nenhum e-mail real sai deste sistema</p>
        <Link href={`/conversas/${id}`} className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-paper-ink px-5 text-sm font-medium text-paper">
          Voltar para a conversa
        </Link>
      </article>
    </main>
  );
}
