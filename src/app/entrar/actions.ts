"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { endSession, getSession, startSession } from "@/lib/auth/session";

export async function enterAs(formData: FormData) {
  const key = String(formData.get("person") ?? "");
  const person = await db.person.findUnique({ where: { key } });
  if (!person) redirect("/entrar");
  const ctx = await startSession(person.id);
  if (!ctx) redirect("/entrar");
  await audit({
    actor: { type: "humano", id: ctx.id, name: ctx.name },
    action: "session.started",
    entity: "Person",
    entityId: ctx.id,
    after: { seat: ctx.seatCode },
    reason: "Acesso ao assento pela tela de entrada (sem senha no MVP)",
    channel: "web",
  });
  const conv = await db.conversation.findUnique({ where: { personId: ctx.id } });
  redirect(conv ? `/conversas/${conv.id}` : "/conversas");
}

export async function leave() {
  const s = await getSession();
  if (s) {
    await audit({ actor: { type: "humano", id: s.id, name: s.name }, action: "session.ended", entity: "Person", entityId: s.id, reason: "Troca de assento", channel: "web" });
  }
  await endSession();
  redirect("/entrar");
}
