import { publish } from "@/lib/events/bus";

// Canal web: grava (feito pelo motor) e emite SSE. Imita o WhatsApp; o motor é o mesmo.

export function conversationTopic(conversationId: string): string {
  return `conv:${conversationId}`;
}

export function emitToConversation(conversationId: string, event: string, data: unknown): void {
  publish(conversationTopic(conversationId), event, data);
  publish("conversations", event, { conversationId, ...(typeof data === "object" && data ? data : {}) });
}
