import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import type { MessageAction } from "@/lib/domain";
import { TEMPLATES, WINDOW_HOURS } from "./templates";

// Adaptador do WhatsApp Cloud API com o mesmo contrato do canal web (seção 5.8).
// WHATSAPP_MODE=mock (padrão): registra em OutboxMessage e nada sai do servidor.
// WHATSAPP_MODE=cloud: envia de verdade com as credenciais do ambiente.

export type WhatsAppMode = "mock" | "cloud";

export function whatsappMode(): WhatsAppMode {
  return process.env.WHATSAPP_MODE === "cloud" && process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID ? "cloud" : "mock";
}

export interface OutgoingWhatsApp {
  conversationMessageId: string;
  to: string;
  body: string;
  actions: MessageAction[];
  documentLink?: { url: string; filename: string };
  lastInboundAt: Date | null;
  now: Date;
}

export interface SendResult {
  externalId: string;
  status: "entregue" | "falhou";
  template?: string;
  windowClosed: boolean;
}

export function windowOpen(lastInboundAt: Date | null, now: Date): boolean {
  if (!lastInboundAt) return false;
  return now.getTime() - lastInboundAt.getTime() < WINDOW_HOURS * 3_600_000;
}

/** Corpo da API para mensagem interativa com até três botões de resposta. */
export function interactivePayload(m: OutgoingWhatsApp) {
  const replyButtons = m.actions.filter((a) => a.intent !== "open").slice(0, 3);
  if (replyButtons.length === 0) {
    return { messaging_product: "whatsapp", to: m.to, type: "text", text: { body: m.body } };
  }
  return {
    messaging_product: "whatsapp",
    to: m.to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: m.body },
      action: {
        buttons: replyButtons.map((a) => ({ type: "reply", reply: { id: `${m.conversationMessageId}:${a.id}`, title: a.label.slice(0, 20) } })),
      },
    },
  };
}

function templatePayload(to: string, name: string) {
  return { messaging_product: "whatsapp", to, type: "template", template: { name, language: { code: "pt_BR" } } };
}

async function postToCloud(payload: unknown): Promise<string> {
  const url = `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`WhatsApp respondeu ${res.status}`);
  const json = (await res.json()) as { messages?: Array<{ id: string }> };
  return json.messages?.[0]?.id ?? `wamid.unknown.${Date.now()}`;
}

export async function sendWhatsApp(m: OutgoingWhatsApp): Promise<SendResult> {
  const open = windowOpen(m.lastInboundAt, m.now);
  const template = open ? undefined : TEMPLATES.novo_pedido.name;
  const payload = template ? templatePayload(m.to, template) : interactivePayload(m);
  const mode = whatsappMode();
  const row = await db.outboxMessage.create({
    data: {
      channel: "whatsapp",
      to: m.to,
      template: template ?? null,
      payload: payload as object,
      status: mode === "mock" ? "simulado" : "pendente",
      conversationMessageId: m.conversationMessageId,
    },
  });
  if (mode === "mock") {
    return { externalId: `wamid.DEMO.${row.id}`, status: "entregue", template, windowClosed: !open };
  }
  // Envio real: duas tentativas com backoff; a falha fica visível como "não entregue".
  let lastError = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const id = await postToCloud(payload);
      await db.outboxMessage.update({ where: { id: row.id }, data: { status: "enviado", attempts: attempt } });
      return { externalId: id, status: "entregue", template, windowClosed: !open };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      await new Promise((r) => setTimeout(r, attempt * 800));
    }
  }
  await db.outboxMessage.update({
    where: { id: row.id },
    data: { status: "falhou", attempts: 3, lastError, nextAttemptAt: new Date(Date.now() + 5 * 60_000) },
  });
  return { externalId: `wamid.failed.${row.id}`, status: "falhou", template, windowClosed: !open };
}

export function verifySignature(rawBody: string, signatureHeader: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return whatsappMode() === "mock";
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(signatureHeader.slice(7));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface InboundWhatsApp {
  waMessageId: string;
  from: string;
  type: "text" | "button" | "media";
  text?: string;
  buttonId?: string;
  mediaCaption?: string;
}

export interface StatusUpdate {
  waMessageId: string;
  status: "sent" | "delivered" | "read" | "failed";
}

interface WebhookBody {
  entry?: Array<{
    changes?: Array<{
      value?: {
        messages?: Array<{
          id: string;
          from: string;
          type: string;
          text?: { body: string };
          interactive?: { button_reply?: { id: string; title: string } };
          button?: { payload: string; text: string };
          image?: { caption?: string };
          document?: { caption?: string; filename?: string };
        }>;
        statuses?: Array<{ id: string; status: StatusUpdate["status"] }>;
      };
    }>;
  }>;
}

export function parseWebhook(body: unknown): { messages: InboundWhatsApp[]; statuses: StatusUpdate[] } {
  const messages: InboundWhatsApp[] = [];
  const statuses: StatusUpdate[] = [];
  for (const entry of (body as WebhookBody).entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const m of change.value?.messages ?? []) {
        if (m.type === "interactive" && m.interactive?.button_reply) {
          messages.push({ waMessageId: m.id, from: m.from, type: "button", buttonId: m.interactive.button_reply.id, text: m.interactive.button_reply.title });
        } else if (m.type === "button" && m.button) {
          messages.push({ waMessageId: m.id, from: m.from, type: "button", buttonId: m.button.payload, text: m.button.text });
        } else if (m.type === "text") {
          messages.push({ waMessageId: m.id, from: m.from, type: "text", text: m.text?.body ?? "" });
        } else if (m.type === "image" || m.type === "document") {
          messages.push({ waMessageId: m.id, from: m.from, type: "media", mediaCaption: m.image?.caption ?? m.document?.caption ?? m.document?.filename ?? "arquivo" });
        }
      }
      for (const s of change.value?.statuses ?? []) statuses.push({ waMessageId: s.id, status: s.status });
    }
  }
  return { messages, statuses };
}
