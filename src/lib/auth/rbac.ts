import { db } from "@/lib/db";

// Matriz explícita de permissões (seção 8.10). Nenhuma ação confia em botão oculto: toda ação sensível chama can().

export interface PersonCtx {
  id: string;
  key: string;
  name: string;
  initials: string;
  seatCode: string;
  seatName: string;
  seatClass: string;
  approvalLimitCents: number;
  /** Clientes aos quais o assento está alocado. */
  clientIds: string[];
  /** Assentos que esta pessoa cobre: vagos ou com titular ausente. */
  covers: string[];
}

export type Action =
  | "matter.read"
  | "client.read"
  | "portfolio.read"
  | "approval.decide"
  | "conversation.read"
  | "conversation.write"
  | "finance.read"
  | "crm.read"
  | "people.read"
  | "governance.read"
  | "governance.write"
  | "delegation.change"
  | "authority.change"
  | "audit.read"
  | "contact.phone.view"
  | "knowledge.publish"
  | "demo.control";

export interface Resource {
  clientId?: string | null;
  requiredSeatCode?: string;
  conversationPersonId?: string;
  amountCents?: number;
  approvalKind?: string;
}

const PARTNER = new Set(["socio"]);
const ADMIN = new Set(["administracao"]);
const SUPERVISORS = new Set(["socio", "coordenacao"]);

export function isPartner(p: PersonCtx): boolean {
  return PARTNER.has(p.seatClass);
}

function isSystemAdmin(p: PersonCtx): boolean {
  return p.seatCode === "ti";
}

export function can(p: PersonCtx, action: Action, r: Resource = {}): boolean {
  switch (action) {
    case "portfolio.read":
      return isPartner(p) || isSystemAdmin(p);
    case "matter.read":
    case "client.read":
      if (isPartner(p) || isSystemAdmin(p)) return true;
      return Boolean(r.clientId && p.clientIds.includes(r.clientId));
    case "approval.decide": {
      if (!r.requiredSeatCode) return false;
      const seatOk = r.requiredSeatCode === p.seatCode || p.covers.includes(r.requiredSeatCode) || isPartner(p);
      if (!seatOk) return false;
      if (r.approvalKind === "invoice" && r.amountCents !== undefined && !isPartner(p)) {
        return r.amountCents <= p.approvalLimitCents;
      }
      return true;
    }
    case "conversation.read":
      return r.conversationPersonId === p.id || SUPERVISORS.has(p.seatClass) || isSystemAdmin(p);
    case "conversation.write":
      return r.conversationPersonId === p.id;
    case "finance.read":
      return p.seatCode === "financeiro" || isPartner(p) || isSystemAdmin(p);
    case "crm.read":
      return isPartner(p) || isSystemAdmin(p) || ["secretaria", "advogado", "coordenacao", "financeiro"].includes(p.seatCode);
    case "people.read":
      return isPartner(p) || ADMIN.has(p.seatClass) || p.seatCode === "coordenacao";
    case "governance.read":
      return isPartner(p) || ADMIN.has(p.seatClass) || p.seatCode === "compliance" || p.seatCode === "coordenacao";
    case "governance.write":
    case "delegation.change":
    case "authority.change":
      return isPartner(p) || isSystemAdmin(p);
    case "audit.read":
      return isPartner(p) || isSystemAdmin(p) || p.seatCode === "compliance" || p.seatCode === "coordenacao";
    case "contact.phone.view":
      return p.seatCode === "secretaria" || ADMIN.has(p.seatClass);
    case "knowledge.publish":
      return isPartner(p);
    case "demo.control":
      return true;
  }
}

export class ForbiddenError extends Error {
  readonly status = 403;
  constructor(message: string) {
    super(message);
  }
}

export function assertCan(p: PersonCtx, action: Action, r: Resource = {}, message?: string): void {
  if (!can(p, action, r)) {
    throw new ForbiddenError(message ?? "Seu assento não tem alçada para isso. Peça ao assento responsável pela conversa.");
  }
}

export async function loadPersonCtx(personId: string): Promise<PersonCtx | null> {
  const person = await db.person.findUnique({ where: { id: personId }, include: { seat: true } });
  if (!person) return null;
  const allocations = await db.allocation.findMany({ where: { seatCode: person.seat.code } });
  // Cobertura: assentos vagos cujo substituto é o meu, e assentos de pessoas ausentes.
  const covered = await db.seat.findMany({ where: { substituteSeatId: person.seat.id } });
  const covers: string[] = [];
  for (const s of covered) {
    if (s.status === "vago") covers.push(s.code);
    else {
      const holder = await db.person.findFirst({ where: { seatId: s.id } });
      if (holder && holder.status === "ausente") covers.push(s.code);
    }
  }
  return {
    id: person.id,
    key: person.key,
    name: person.name,
    initials: person.initials,
    seatCode: person.seat.code,
    seatName: person.seat.name,
    seatClass: person.seat.class,
    approvalLimitCents: person.seat.approvalLimitCents,
    clientIds: allocations.map((a) => a.clientId),
    covers,
  };
}

/** Filtro Prisma de clientes visíveis para a pessoa (segregação). */
export function clientScope(p: PersonCtx): { in: string[] } | undefined {
  if (isPartner(p) || isSystemAdmin(p)) return undefined;
  return { in: p.clientIds };
}
