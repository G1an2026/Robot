import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { ForbiddenError, type PersonCtx } from "@/lib/auth/rbac";
import { GuardrailError } from "@/lib/agents/tools";
import { MessageRuleError } from "@/lib/conversation/outbox";

export async function withSession(fn: (p: PersonCtx) => Promise<Response>): Promise<Response> {
  const person = await getSession();
  if (!person) return NextResponse.json({ error: "Entre com um assento para continuar." }, { status: 401 });
  try {
    return await fn(person);
  } catch (err) {
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    if (err instanceof GuardrailError) return NextResponse.json({ error: err.message, code: err.code }, { status: 422 });
    if (err instanceof MessageRuleError) return NextResponse.json({ error: err.message }, { status: 422 });
    console.error(err);
    return NextResponse.json({ error: "Algo falhou do nosso lado. O erro ficou registrado." }, { status: 500 });
  }
}
