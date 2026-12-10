import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { serializeMessage, markRead } from "@/lib/conversation/outbox";
import { conversationHeader, listConversations, matterCodes } from "@/lib/conversation/queries";
import { ConversationList } from "@/components/chat/conversation-list";
import { Chat } from "@/components/chat/chat";
import { leave } from "@/app/entrar/actions";
import "@/lib/boot";

export const dynamic = "force-dynamic";

export default async function ConversaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ texto?: string }> }) {
  const { id } = await params;
  const { texto } = await searchParams;
  const person = await requireSession();
  const conv = await db.conversation.findUnique({ where: { id } });
  if (!conv) notFound();
  if (!can(person, "conversation.read", { conversationPersonId: conv.personId })) {
    const own = await db.conversation.findUnique({ where: { personId: person.id } });
    redirect(own ? `/conversas/${own.id}` : "/conversas");
  }
  if (conv.personId === person.id) await markRead(id);
  const [rows, header, codes, list] = await Promise.all([
    db.conversationMessage.findMany({ where: { conversationId: id, status: { notIn: ["fila", "retida", "descartada"] } }, orderBy: [{ at: "asc" }, { createdAt: "asc" }] }),
    conversationHeader(id, person),
    matterCodes(id),
    listConversations(person),
  ]);
  return (
    <main className="h-[calc(100dvh-24px)] lg:grid lg:grid-cols-[380px_1fr]">
      <div className="hidden h-full border-r border-line lg:block">
        <ConversationList initial={list} activeId={id} viewerName={`${person.name} · ${person.seatName}`} />
      </div>
      <Chat
        key={id}
        conversationId={id}
        initialMessages={rows.map(serializeMessage)}
        initialHeader={header}
        matterCodes={codes}
        nowIso={(await now()).toISOString()}
        draft={texto?.slice(0, 900)}
        leaveAction={leave}
      />
    </main>
  );
}
