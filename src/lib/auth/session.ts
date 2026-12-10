import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { loadPersonCtx, type PersonCtx } from "./rbac";

// Cookie seat_session assinado com personId, seatCode e officeId (seção 8.10). Sem senha no MVP.

export const SESSION_COOKIE = "seat_session";

interface SessionPayload {
  personId: string;
  seatCode: string;
  officeId: string;
  at: number;
}

function secret(): string {
  return process.env.SESSION_SECRET || "troque-este-segredo-de-demonstracao";
}

function sign(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

export function encodeSession(p: SessionPayload): string {
  const data = Buffer.from(JSON.stringify(p)).toString("base64url");
  return `${data}.${sign(data)}`;
}

export function decodeSession(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const [data, mac] = token.split(".");
  if (!data || !mac) return null;
  const expected = sign(data);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(data, "base64url").toString()) as SessionPayload;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<PersonCtx | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const payload = decodeSession(token);
  if (!payload) return null;
  return loadPersonCtx(payload.personId);
}

export async function requireSession(): Promise<PersonCtx> {
  const s = await getSession();
  if (!s) redirect("/entrar");
  return s;
}

export async function startSession(personId: string): Promise<PersonCtx | null> {
  const person = await db.person.findUnique({ where: { id: personId }, include: { seat: true } });
  if (!person) return null;
  const office = await db.office.findFirst();
  const token = encodeSession({ personId: person.id, seatCode: person.seat.code, officeId: office?.id ?? "office_demo", at: Date.now() });
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIE !== "1" });
  return loadPersonCtx(person.id);
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
