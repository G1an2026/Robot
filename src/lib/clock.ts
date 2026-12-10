import { db } from "./db";
import { DEMO_NOW_ISO } from "@/content/seed/office";

// Relógio da demonstração. Todas as datas derivam de DEMO_NOW.
// agora = DEMO_NOW + tempo real desde o reinício + minutos simulados de trabalho dos agentes.
// Com DEMO_SPEED=0 (testes) o tempo real não conta: o relógio só anda com o trabalho simulado.

export const DEMO_NOW = new Date(DEMO_NOW_ISO);
export const TIMEZONE = "America/Sao_Paulo";

interface ClockState {
  skewMs: number;
  resetAt: number;
  speed: number;
  loaded: boolean;
}

const g = globalThis as unknown as { __clock?: ClockState };
const state: ClockState = g.__clock ?? { skewMs: 0, resetAt: Date.now(), speed: envSpeed(), loaded: false };
g.__clock = state;

function envSpeed(): number {
  const raw = Number(process.env.DEMO_SPEED ?? "4");
  return Number.isFinite(raw) ? raw : 4;
}

export function isFrozen(): boolean {
  return process.env.DEMO_SPEED === "0";
}

async function load(): Promise<void> {
  if (state.loaded) return;
  const office = await db.office.findFirst();
  if (office) {
    state.skewMs = office.clockSkewMs;
    state.resetAt = office.clockResetAt.getTime();
    state.speed = isFrozen() ? 0 : office.demoSpeed;
  }
  state.loaded = true;
}

export async function now(): Promise<Date> {
  await load();
  const realElapsed = isFrozen() ? 0 : Math.max(0, Date.now() - state.resetAt);
  return new Date(DEMO_NOW.getTime() + realElapsed + state.skewMs);
}

/** Avança o relógio pelos minutos simulados de trabalho (e pelos atalhos de /demo). */
export async function advance(minutes: number): Promise<Date> {
  await load();
  state.skewMs += minutes * 60_000;
  await db.office.updateMany({ data: { clockSkewMs: state.skewMs } });
  return now();
}

export async function resetClock(): Promise<void> {
  state.skewMs = 0;
  state.resetAt = Date.now();
  state.loaded = true;
  await db.office.updateMany({ data: { clockSkewMs: 0, clockResetAt: new Date(state.resetAt) } });
}

export async function demoSpeed(): Promise<number> {
  await load();
  return isFrozen() ? 0 : state.speed;
}

export async function setDemoSpeed(speed: number): Promise<void> {
  state.speed = speed;
  await db.office.updateMany({ data: { demoSpeed: speed } });
}

/** Atraso real para um trabalho de N minutos simulados: velocidade 1 = 1 s por minuto; 4 = 250 ms; 0 = imediato. */
export async function realDelayMs(simMinutes: number): Promise<number> {
  const speed = await demoSpeed();
  if (speed <= 0) return 0;
  return Math.min(9000, Math.max(900, Math.round((simMinutes * 1000) / speed)));
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000);
}

export function addHours(d: Date, hours: number): Date {
  return new Date(d.getTime() + hours * 3_600_000);
}

export function daysBetween(from: Date, to: Date): number {
  const f = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const t = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.round((t - f) / 86_400_000);
}
