"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit, SYSTEM, type Actor } from "@/lib/audit";
import { advance, resetClock, setDemoSpeed } from "@/lib/clock";
import { getSession, startSession } from "@/lib/auth/session";
import { seedDatabase } from "@/lib/seed";
import { publish } from "@/lib/events/bus";
import { injectScenario } from "@/lib/scenarios/inject";
import { tick } from "@/lib/monitor";
import "@/lib/boot";

// Controles da página de demonstração. Cada ato fica na auditoria, com o apresentador como autor.

async function presenter(): Promise<Actor> {
  const s = await getSession();
  return s ? { type: "humano", id: s.id, name: s.name } : { ...SYSTEM, name: "Apresentador da demonstração" };
}

export async function resetDemo() {
  await seedDatabase();
  await resetClock();
  publish("conversations", "demo.reset", {});
  revalidatePath("/demo");
  redirect("/demo?ok=reiniciada");
}

export async function setSpeed(formData: FormData) {
  const speed = Number(formData.get("speed"));
  if (![1, 2, 4, 8].includes(speed)) redirect("/demo");
  await setDemoSpeed(speed);
  await audit({ actor: await presenter(), action: "demo.speed", entity: "Office", entityId: "office_demo", after: { speed }, reason: `Velocidade da demonstração: ${speed}x`, channel: "sistema" });
  redirect(`/demo?ok=velocidade`);
}

export async function advanceClock(formData: FormData) {
  const minutes = Number(formData.get("minutes"));
  if (![30, 120, 480].includes(minutes)) redirect("/demo");
  await advance(minutes);
  await audit({ actor: await presenter(), action: "demo.clock_advanced", entity: "Office", entityId: "office_demo", after: { minutes }, reason: `Relógio da demonstração adiantado em ${minutes} minutos`, channel: "sistema" });
  await tick();
  redirect(`/demo?ok=relogio`);
}

export async function runMonitor() {
  await tick();
  redirect(`/demo?ok=monitor`);
}

/** Injeta o cenário, assume o assento de quem decide e abre a conversa. */
export async function runScenario(formData: FormData) {
  const code = String(formData.get("code") ?? "");
  if (!["A", "B", "C", "D", "E", "F"].includes(code)) redirect("/demo");
  const r = await injectScenario(code, await presenter());
  const key = r.personKey ?? "rafael";
  const person = await db.person.findUniqueOrThrow({ where: { key } });
  const ctx = await startSession(person.id);
  if (ctx) {
    await audit({ actor: { type: "humano", id: ctx.id, name: ctx.name }, action: "session.started", entity: "Person", entityId: ctx.id, after: { seat: ctx.seatCode, scenario: code }, reason: `Assento assumido para o cenário ${code}`, channel: "web" });
  }
  redirect(r.href ?? (r.conversationId ? `/conversas/${r.conversationId}` : "/conversas"));
}
