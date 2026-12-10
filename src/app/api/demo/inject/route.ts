import { NextResponse } from "next/server";
import { z } from "zod";
import { withSession } from "@/lib/api/http";
import { assertCan } from "@/lib/auth/rbac";
import { injectScenario } from "@/lib/scenarios/inject";
import "@/lib/boot";

export const dynamic = "force-dynamic";

const Body = z.object({ scenario: z.enum(["A", "B", "C", "D", "E", "F"]) });

export async function POST(req: Request) {
  return withSession(async (person) => {
    assertCan(person, "demo.control");
    const body = Body.safeParse(await req.json());
    if (!body.success) return NextResponse.json({ error: "Cenário desconhecido." }, { status: 400 });
    const result = await injectScenario(body.data.scenario, { type: "humano", id: person.id, name: person.name });
    return NextResponse.json({ ok: true, ...result });
  });
}
