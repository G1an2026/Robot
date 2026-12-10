import { NextResponse } from "next/server";
import { withSession } from "@/lib/api/http";
import { listConversations } from "@/lib/conversation/queries";
import "@/lib/boot";

export const dynamic = "force-dynamic";

export async function GET() {
  return withSession(async (person) => NextResponse.json(await listConversations(person)));
}
