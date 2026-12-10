import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { assertCan } from "@/lib/auth/rbac";
import { withSession } from "@/lib/api/http";
import { serializeMessage, markRead } from "@/lib/conversation/outbox";
import { handleText } from "@/lib/conversation/engine";
import "@/lib/boot";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withSession(async (person) => {
    const conv = await db.conversation.findUniqueOrThrow({ where: { id } });
    assertCan(person, "conversation.read", { conversationPersonId: conv.personId });
    const rows = await db.conversationMessage.findMany({ where: { conversationId: id, status: { notIn: ["fila", "retida", "descartada"] } }, orderBy: [{ at: "asc" }, { createdAt: "asc" }] });
    if (conv.personId === person.id) await markRead(id);
    return NextResponse.json({ messages: rows.map(serializeMessage) });
  });
}

const Body = z.object({ text: z.string().min(1).max(900) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withSession(async (person) => {
    const conv = await db.conversation.findUniqueOrThrow({ where: { id } });
    assertCan(person, "conversation.write", { conversationPersonId: conv.personId }, "Você acompanha esta conversa, mas só o titular pode decidir nela.");
    const body = Body.safeParse(await req.json());
    if (!body.success) return NextResponse.json({ error: "Escreva até 900 caracteres." }, { status: 400 });
    const result = await handleText(person, { text: body.data.text, channel: "web", conversationId: id });
    return NextResponse.json(result);
  });
}
