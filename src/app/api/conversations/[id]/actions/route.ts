import { NextResponse } from "next/server";
import { z } from "zod";
import { withSession } from "@/lib/api/http";
import { handleAction } from "@/lib/conversation/engine";
import "@/lib/boot";

export const dynamic = "force-dynamic";

const Body = z.object({ messageId: z.string(), actionId: z.string(), comment: z.string().max(900).nullish() });

// Toque em botão: vira decisão registrada por decide(), com a mesma regra do WhatsApp.
export async function POST(req: Request) {
  return withSession(async (person) => {
    const body = Body.safeParse(await req.json());
    if (!body.success) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
    const result = await handleAction(person, { messageId: body.data.messageId, actionId: body.data.actionId, comment: body.data.comment ?? null, channel: "web" });
    return NextResponse.json(result, { status: result.ok ? 200 : 409 });
  });
}
