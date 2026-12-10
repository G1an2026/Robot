import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { db } from "@/lib/db";

// "Falar com o agente": abre a conversa da pessoa com a mensagem já escrita. A mudança acontece lá.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const person = await getSession();
  if (!person) return NextResponse.redirect(new URL("/entrar", url));
  const conv = await db.conversation.findUnique({ where: { personId: person.id } });
  const texto = (url.searchParams.get("texto") ?? "").slice(0, 900);
  const dest = new URL(conv ? `/conversas/${conv.id}` : "/conversas", url);
  if (texto) dest.searchParams.set("texto", texto);
  return NextResponse.redirect(dest);
}
