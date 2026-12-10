import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { now } from "@/lib/clock";
import { parseWebhook, verifySignature } from "@/lib/channels/whatsapp";
import { emitToConversation } from "@/lib/channels/web";
import { serializeMessage } from "@/lib/conversation/outbox";
import { handleAction, handleText, personByPhone } from "@/lib/conversation/engine";
import "@/lib/boot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Verificação do webhook (Cloud API).
export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Token inválido", { status: 403 });
}

// Entrada: assinatura conferida, idempotência pelo id da mensagem, botão vira decisão, texto vira intenção.
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Assinatura inválida", { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("JSON inválido", { status: 400 });
  }
  const { messages, statuses } = parseWebhook(body);
  const handled: string[] = [];

  for (const s of statuses) {
    const msg = await db.conversationMessage.findUnique({ where: { externalId: s.waMessageId } });
    if (!msg) continue;
    const status = s.status === "read" ? "lida" : s.status === "delivered" ? "entregue" : s.status === "failed" ? "falhou" : msg.status;
    const row = await db.conversationMessage.update({ where: { id: msg.id }, data: { status, readAt: s.status === "read" ? await now() : msg.readAt } });
    emitToConversation(msg.conversationId, "message.updated", serializeMessage(row));
  }

  for (const m of messages) {
    const dup = await db.conversationMessage.findUnique({ where: { externalId: m.waMessageId } });
    if (dup) continue; // reentrega do provedor: já tratada
    const person = await personByPhone(m.from);
    if (!person) continue;
    if (m.type === "button" && m.buttonId?.includes(":")) {
      const [messageId, actionId] = m.buttonId.split(":");
      await handleAction(person, { messageId, actionId, channel: "whatsapp", externalId: m.waMessageId });
    } else if (m.type === "media") {
      await handleText(person, { text: `Arquivo recebido: ${m.mediaCaption}`, channel: "whatsapp", externalId: m.waMessageId });
    } else {
      await handleText(person, { text: m.text ?? "", channel: "whatsapp", externalId: m.waMessageId });
    }
    handled.push(m.waMessageId);
  }
  return NextResponse.json({ ok: true, handled });
}
