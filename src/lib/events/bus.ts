import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { now } from "@/lib/clock";

// Barramento em memória com buffer dos últimos 200 eventos por tópico para reconexão (seção 8.9).
// Eventos de domínio (seção 6.4) também ficam gravados em EventLog.

export type DomainEventType =
  | "matter.created"
  | "flow.instantiated"
  | "flow.step.started"
  | "flow.step.awaiting"
  | "flow.step.released"
  | "flow.step.completed"
  | "flow.step.returned"
  | "flow.step.blocked"
  | "flow.completed"
  | "message.received"
  | "message.sent"
  | "message.delivered"
  | "message.read"
  | "message.failed"
  | "conversation.opened"
  | "run.started"
  | "run.step"
  | "run.paused"
  | "artifact.created"
  | "artifact.revised"
  | "approval.requested"
  | "approval.granted"
  | "approval.rejected"
  | "approval.adjusted"
  | "deadline.created"
  | "deadline.confirmed"
  | "escalation.raised"
  | "handoff.assigned"
  | "knowledge.proposed"
  | "governance.changed"
  | "followup.created"
  | "followup.closed"
  | "client.report.published"
  | "invoice.collection_sent"
  | "client.report.ready"
  | "client.system.updated"
  | "audit.recorded";

export interface DomainEvent {
  id: string;
  type: DomainEventType;
  at: Date;
  actor: string;
  matterId?: string | null;
  stepId?: string | null;
  payload: Record<string, unknown>;
  correlationId: string;
}

export interface StreamEvent {
  id: number;
  event: string;
  data: unknown;
}

interface BusState {
  emitter: EventEmitter;
  buffers: Map<string, StreamEvent[]>;
  seq: number;
}

const g = globalThis as unknown as { __bus?: BusState };
const bus: BusState = g.__bus ?? { emitter: new EventEmitter(), buffers: new Map(), seq: 0 };
bus.emitter.setMaxListeners(500);
g.__bus = bus;

const BUFFER = 200;

export function publish(topic: string, event: string, data: unknown): StreamEvent {
  bus.seq += 1;
  const e: StreamEvent = { id: bus.seq, event, data };
  const buf = bus.buffers.get(topic) ?? [];
  buf.push(e);
  if (buf.length > BUFFER) buf.splice(0, buf.length - BUFFER);
  bus.buffers.set(topic, buf);
  bus.emitter.emit(topic, e);
  return e;
}

export function subscribe(topic: string, fn: (e: StreamEvent) => void): () => void {
  bus.emitter.on(topic, fn);
  return () => bus.emitter.off(topic, fn);
}

export function replay(topic: string, afterId: number): StreamEvent[] {
  return (bus.buffers.get(topic) ?? []).filter((e) => e.id > afterId);
}

export async function emit(
  type: DomainEventType,
  input: { actor: string; matterId?: string | null; stepId?: string | null; payload?: Record<string, unknown>; correlationId?: string },
): Promise<DomainEvent> {
  const event: DomainEvent = {
    id: randomUUID(),
    type,
    at: await now(),
    actor: input.actor,
    matterId: input.matterId ?? null,
    stepId: input.stepId ?? null,
    payload: input.payload ?? {},
    correlationId: input.correlationId ?? input.matterId ?? randomUUID(),
  };
  await db.eventLog.create({
    data: {
      type: event.type,
      at: event.at,
      actor: event.actor,
      matterId: event.matterId,
      stepId: event.stepId,
      payload: JSON.parse(JSON.stringify(event.payload)),
      correlationId: event.correlationId,
    },
  });
  publish("domain", type, event);
  if (event.matterId) publish(`matter:${event.matterId}`, type, event);
  return event;
}
