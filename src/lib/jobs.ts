import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { demoSpeed } from "./clock";

// Trabalho agendado dos agentes. Grava em Job para sobreviver a reinício; dispara por setTimeout
// e é varrido pelo monitor. Com DEMO_SPEED=0 (testes) executa na hora, em linha.

type JobHandler = (payload: Record<string, unknown>) => Promise<void>;

interface JobState {
  handlers: Map<string, JobHandler>;
  pumping: boolean;
  again: boolean;
}

const g = globalThis as unknown as { __jobs?: JobState };
const state: JobState = g.__jobs ?? { handlers: new Map(), pumping: false, again: false };
g.__jobs = state;

export function registerJob(kind: string, handler: JobHandler): void {
  state.handlers.set(kind, handler);
}

export async function enqueue(kind: string, payload: Record<string, unknown>, delayMs = 0): Promise<void> {
  const speed = await demoSpeed();
  if (speed <= 0 || delayMs <= 0) {
    await runInline(kind, payload);
    return;
  }
  await db.job.create({ data: { kind, payload: payload as Prisma.InputJsonValue, runAt: new Date(Date.now() + delayMs), status: "pendente" } });
  setTimeout(() => void pump(), delayMs + 20);
}

async function runInline(kind: string, payload: Record<string, unknown>): Promise<void> {
  const handler = state.handlers.get(kind);
  if (!handler) throw new Error(`Sem handler para o trabalho ${kind}`);
  await handler(payload);
}

/** Executa os trabalhos vencidos, um de cada vez, na ordem de agendamento. */
export async function pump(): Promise<number> {
  if (state.pumping) {
    state.again = true;
    return 0;
  }
  state.pumping = true;
  let done = 0;
  try {
    do {
      state.again = false;
      const due = await db.job.findMany({ where: { status: "pendente", runAt: { lte: new Date() } }, orderBy: { runAt: "asc" }, take: 20 });
      for (const job of due) {
        const claimed = await db.job.updateMany({ where: { id: job.id, status: "pendente" }, data: { status: "executando", attempts: { increment: 1 } } });
        if (claimed.count === 0) continue;
        try {
          await runInline(job.kind, job.payload as Record<string, unknown>);
          await db.job.update({ where: { id: job.id }, data: { status: "feito" } });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const retry = job.attempts + 1 < 2;
          await db.job.update({
            where: { id: job.id },
            data: retry ? { status: "pendente", lastError: message, runAt: new Date(Date.now() + 1500) } : { status: "falhou", lastError: message },
          });
          if (!retry) await state.handlers.get("job.failed")?.({ kind: job.kind, payload: job.payload, error: message });
        }
        done += 1;
      }
    } while (state.again);
  } finally {
    state.pumping = false;
  }
  return done;
}

export async function pendingJobs(): Promise<number> {
  return db.job.count({ where: { status: { in: ["pendente", "executando"] } } });
}
