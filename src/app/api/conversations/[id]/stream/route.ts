import { db } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { conversationTopic } from "@/lib/channels/web";
import { replay, subscribe, type StreamEvent } from "@/lib/events/bus";
import "@/lib/boot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// SSE da conversa: mensagens, digitando, fila e estado do fluxo. Reconexão com Last-Event-ID.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const person = await getSession();
  if (!person) return new Response("Sem sessão", { status: 401 });
  const conv = await db.conversation.findUnique({ where: { id } });
  if (!conv || !can(person, "conversation.read", { conversationPersonId: conv.personId })) return new Response("Sem acesso", { status: 403 });

  const topic = conversationTopic(id);
  const lastId = Number(req.headers.get("last-event-id") ?? new URL(req.url).searchParams.get("after") ?? 0);
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      const send = (e: StreamEvent) => {
        try {
          controller.enqueue(encoder.encode(`id: ${e.id}\nevent: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`));
        } catch {
          cleanup();
        }
      };
      controller.enqueue(encoder.encode(`retry: 2000\n\n`));
      if (lastId > 0) for (const e of replay(topic, lastId)) send(e);
      const off = subscribe(topic, send);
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
