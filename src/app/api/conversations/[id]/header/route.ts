import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { withSession } from "@/lib/api/http";
import { assertCan } from "@/lib/auth/rbac";
import { conversationHeader } from "@/lib/conversation/queries";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withSession(async (person) => {
    const conv = await db.conversation.findUniqueOrThrow({ where: { id } });
    assertCan(person, "conversation.read", { conversationPersonId: conv.personId });
    return NextResponse.json(await conversationHeader(id, person));
  });
}
