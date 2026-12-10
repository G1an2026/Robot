import Link from "next/link";
import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { listConversations } from "@/lib/conversation/queries";
import { ConversationList } from "@/components/chat/conversation-list";
import "@/lib/boot";

export const dynamic = "force-dynamic";

export default async function ConversasPage() {
  const person = await requireSession();
  const data = await listConversations(person);
  const own = await db.conversation.findUnique({ where: { personId: person.id } });
  return (
    <main className="h-[calc(100dvh-24px)] lg:grid lg:grid-cols-[380px_1fr]">
      <div className="h-full border-r border-line">
        <ConversationList initial={data} viewerName={`${person.name} · ${person.seatName}`} />
      </div>
      <div className="hidden h-full items-center justify-center lg:flex">
        <div className="max-w-sm text-center">
          <p className="font-serif text-2xl font-medium">A conversa é a interface.</p>
          <p className="mt-2 text-sm text-muted">Todos os agentes falam com você em uma única conversa. É nela que se libera, ajusta e decide.</p>
          {own && (
            <Link href={`/conversas/${own.id}`} className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-mint px-5 text-sm font-medium text-ink-950">
              Abrir minha conversa
            </Link>
          )}
        </div>
      </div>
    </main>
  );
}
