import { createHash } from "node:crypto";
import { db } from "./db";
import { now } from "./clock";

// Trilha de auditoria somente inserção, encadeada por SHA-256 (seção 8.11).
// Escritas são serializadas neste processo para que seq e prevHash formem uma cadeia contínua.

export interface Actor {
  type: "humano" | "agente" | "sistema";
  id: string;
  name: string;
}

export const SYSTEM: Actor = { type: "sistema", id: "sistema", name: "Sistema" };

export function agentActor(code: string, name?: string): Actor {
  return { type: "agente", id: code, name: name ?? code };
}

export interface AuditInput {
  actor: Actor;
  action: string;
  entity: string;
  entityId: string;
  matterId?: string | null;
  before?: unknown;
  after?: unknown;
  reason: string;
  channel?: string;
  delegationLevel?: number | null;
  model?: string | null;
  costCents?: number | null;
  /** Só para o histórico semeado: data original do evento. */
  at?: Date;
}

const GENESIS = "0".repeat(64);
const g = globalThis as unknown as { __auditChain?: Promise<unknown> };

function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) => {
    if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));
    }
    return v;
  });
}

export function hashEvent(prevHash: string, e: {
  seq: number;
  actorType: string;
  actorId: string;
  action: string;
  entity: string;
  entityId: string;
  before: unknown;
  after: unknown;
  reason: string;
  channel: string;
  at: Date;
}): string {
  const body = canonical({ ...e, at: e.at.toISOString() });
  return createHash("sha256").update(prevHash + body).digest("hex");
}

function plain(value: unknown): unknown {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value));
}

export function audit(input: AuditInput): Promise<{ id: string; seq: number; hash: string }> {
  const run = async () => {
    const last = await db.auditEvent.findFirst({ orderBy: { seq: "desc" }, select: { seq: true, hash: true } });
    const seq = (last?.seq ?? 0) + 1;
    const prevHash = last?.hash ?? GENESIS;
    const at = input.at ?? (await now());
    const before = plain(input.before);
    const after = plain(input.after);
    const channel = input.channel ?? "sistema";
    const hash = hashEvent(prevHash, {
      seq,
      actorType: input.actor.type,
      actorId: input.actor.id,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      before,
      after,
      reason: input.reason,
      channel,
      at,
    });
    const row = await db.auditEvent.create({
      data: {
        seq,
        actorType: input.actor.type,
        actorId: input.actor.id,
        actorName: input.actor.name,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId,
        matterId: input.matterId ?? null,
        before: before as object,
        after: after as object,
        reason: input.reason,
        channel,
        delegationLevel: input.delegationLevel ?? null,
        model: input.model ?? null,
        costCents: input.costCents ?? null,
        at,
        prevHash,
        hash,
      },
    });
    return { id: row.id, seq, hash };
  };
  const next = (g.__auditChain ?? Promise.resolve()).then(run, run);
  g.__auditChain = next.catch(() => undefined);
  return next;
}

export interface ChainCheck {
  ok: boolean;
  count: number;
  brokenAt?: number;
}

export async function verifyChain(): Promise<ChainCheck> {
  const rows = await db.auditEvent.findMany({ orderBy: { seq: "asc" } });
  let prev = GENESIS;
  for (const r of rows) {
    const expected = hashEvent(prev, {
      seq: r.seq,
      actorType: r.actorType,
      actorId: r.actorId,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      before: r.before,
      after: r.after,
      reason: r.reason,
      channel: r.channel,
      at: r.at,
    });
    if (r.prevHash !== prev || r.hash !== expected) return { ok: false, count: rows.length, brokenAt: r.seq };
    prev = r.hash;
  }
  return { ok: true, count: rows.length };
}
