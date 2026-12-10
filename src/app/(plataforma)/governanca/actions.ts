"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { ForbiddenError } from "@/lib/auth/rbac";
import { changeDelegation, createSeatAndAgent, GovernanceError, updateAuthorityRule } from "@/lib/governance";
import "@/lib/boot";

// Governança é a única escrita humana direta: cada ação abaixo chama governance.ts, que audita e emite evento.

function fail(tab: string, e: unknown): never {
  if (e instanceof GovernanceError || e instanceof ForbiddenError) redirect(`/governanca?aba=${tab}&erro=${encodeURIComponent(e.message)}`);
  throw e;
}

function cents(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

export async function changeDelegationAction(formData: FormData) {
  const person = await requireSession();
  try {
    await changeDelegation(person, String(formData.get("agentCode")), Number(formData.get("level")), String(formData.get("reason") ?? ""));
  } catch (e) {
    fail("agentes", e);
  }
  revalidatePath("/governanca");
  redirect("/governanca?aba=agentes&ok=delegacao");
}

export async function updateAuthorityAction(formData: FormData) {
  const person = await requireSession();
  try {
    await updateAuthorityRule(
      person,
      String(formData.get("act")),
      { limitCents: cents(formData.get("limit")), approverSeats: formData.getAll("seats").map(String), rule: String(formData.get("rule") ?? "") },
      String(formData.get("reason") ?? ""),
    );
  } catch (e) {
    fail("alcadas", e);
  }
  revalidatePath("/governanca");
  redirect("/governanca?aba=alcadas&ok=alcada");
}

export async function createSeatAction(formData: FormData) {
  const person = await requireSession();
  let seatCode = "";
  try {
    const r = await createSeatAndAgent(person, {
      code: String(formData.get("code") ?? ""),
      name: String(formData.get("name") ?? ""),
      seatClass: String(formData.get("seatClass") ?? ""),
      substituteSeatCode: String(formData.get("substitute") ?? ""),
      approvalLimitCents: cents(formData.get("limit")) ?? 0,
      templateAgent: String(formData.get("template") ?? ""),
      agentName: String(formData.get("agentName") ?? ""),
      mission: String(formData.get("mission") ?? ""),
      tools: formData.getAll("tools").map(String),
      delegation: Number(formData.get("delegation") ?? 2),
      reason: String(formData.get("reason") ?? ""),
    });
    seatCode = r.seatCode;
  } catch (e) {
    fail("novo", e);
  }
  revalidatePath("/governanca");
  redirect(`/agentes/${seatCode}?ok=criado`);
}
