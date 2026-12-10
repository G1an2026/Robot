import { NextResponse } from "next/server";
import { withSession } from "@/lib/api/http";
import { assertCan } from "@/lib/auth/rbac";
import { seedDatabase } from "@/lib/seed";
import { resetClock } from "@/lib/clock";
import { publish } from "@/lib/events/bus";
import "@/lib/boot";

export const dynamic = "force-dynamic";

export async function POST() {
  return withSession(async (person) => {
    assertCan(person, "demo.control");
    await seedDatabase();
    await resetClock();
    publish("conversations", "demo.reset", {});
    return NextResponse.json({ ok: true });
  });
}
