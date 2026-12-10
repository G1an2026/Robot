import { NextResponse } from "next/server";
import { tick } from "@/lib/monitor";
import "@/lib/boot";

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json(await tick());
}
