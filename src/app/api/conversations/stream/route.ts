import { db } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { subscribe } from "@/lib/events/bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Lista de conversas ao vivo: só avisa qual conversa mudou; o conteúdo vem pela rota da lista, com permissão.
export async function GET(req: Request) {
  const person = await getSession();
  if (!person) return new Response("Sem sessão", { status: 401 });
  const convs = await db.conversation.findMany({ select: { id: true, personId: true } });
  const allowed = new Set(convs.filter((c) => can(person, "conversation.read", { conversationPersonId: c.personId })).map((c) => c.id));
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`retry: 3000\n\n`));
      const off = subscribe("conversations", (e) => {
        const data = e.data as { conversationId?: string };
        if (e.event !== "demo.reset" && (!data.conversationId || !allowed.has(data.conversationId))) return;
        if (!["message.created", "message.updated", "queue.updated", "flow.updated", "demo.reset", "conversation.reset"].includes(e.event)) return;
        try {
          controller.enqueue(encoder.encode(`id: ${e.id}\nevent: changed\ndata: ${JSON.stringify({ conversationId: data.conversationId ?? null })}\n\n`));
        } catch {
          cleanup();
        }
      });
      const ping = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`));
        } catch {
          cleanup();
        }
      }, 15000);
      cleanup = () => {
        off();
        clearInterval(ping);
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          /* já fechado */
        }
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } });
}
