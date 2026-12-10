// Interpretador determinístico de texto livre (seção 4.2). Regras e palavras-chave; o modelo é só fallback opcional.

export type Intent =
  | { type: "action"; actionId: string }
  | { type: "release" }
  | { type: "approve" }
  | { type: "adjust"; instruction: string }
  | { type: "instruct"; instruction: string }
  | { type: "status"; query: string }
  | { type: "handoff"; personName: string }
  | { type: "reassign"; personName: string }
  | { type: "pause"; until: Date }
  | { type: "why" }
  | { type: "cancel" }
  | { type: "deadline_change"; date: Date; text: string }
  | { type: "invoices" }
  | { type: "note"; text: string };

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[.!?,;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const RELEASE = /^(pode seguir|pode ir|segue|siga|seguir|ok|okay|pode|confirmo|confirmar|confirma|libero|liberar|liberado|enviar|envia|pode enviar|manda|mandar|sim|de acordo|tudo certo)( .*)?$/;
const APPROVE = /^(aprovo|aprovar|aprovado|aprova|aprovar e enviar|aprovo e envio)( .*)?$/;
const WHY = /^(por que|porque|por qual motivo|qual o motivo|justifica|explica)\b/;
const STATUS = /\b(como esta|como anda|status|andamento|em que pe|onde esta|situacao)\b/;
const HANDOFF = /\b(passa|passe|passar|repassa|encaminha|encaminhe) (isso |a demanda |o caso )?(para|pra|pro) (a |o )?([a-z]+)/;
const REASSIGN = /\b(muda|mude|mudar|troca|troque|redistribui|redistribua) (a etapa |isso )?(para|pra|pro) (a |o )?([a-z]+)/;
const PAUSE = /^(pausa|pausar|pause|segura|suspende|suspender)\b/;
const CANCEL = /^(cancela|cancelar|cancele|encerra|encerrar)\b/;
const ADJUST = /\b(ajusta|ajustar|ajuste|corrige|corrigir|corrija|muda o tom|mude o tom|mais formal|mais direto|reescreve|reescreva|troca o tom|refaz|refaca)\b/;
const FOCUS = /\b(foca|focar|foque|concentra|concentre|prioriza|priorize|aprofunda|aprofunde|olha|olhe|considera|considere)\b/;
const DEADLINE = /\b(antecipar|antecipa|antecipe|adiar|adia|adie|mudar o prazo|muda o prazo|altera o prazo|alterar o prazo|novo prazo|aviso para|prazo para)\b/;
const INVOICES = /\b(prepara|preparar|prepare|emite|emitir|faz|fazer) (as )?cobrancas\b/;

const WEEKDAYS: Record<string, number> = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };

/** Interpreta "15/03", "15/03/2027", "segunda", "amanhã". Sempre no futuro a partir de `base`. Horário de 08:00 em São Paulo. */
export function parseDate(text: string, base: Date): Date | null {
  const t = normalize(text);
  const m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = m[3] ? Number(m[3]) : new Date(base.getTime() - 3 * 3_600_000).getUTCFullYear();
    if (year < 100) year += 2000;
    let d = new Date(Date.UTC(year, month - 1, day, 11, 0, 0));
    if (!m[3] && d.getTime() < base.getTime()) d = new Date(Date.UTC(year + 1, month - 1, day, 11, 0, 0));
    return d;
  }
  if (/\bamanha\b/.test(t)) {
    const local = new Date(base.getTime() - 3 * 3_600_000);
    return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1, 11, 0, 0));
  }
  for (const [name, dow] of Object.entries(WEEKDAYS)) {
    if (new RegExp(`\\b${name}\\b`).test(t)) {
      const local = new Date(base.getTime() - 3 * 3_600_000);
      let add = (dow - local.getUTCDay() + 7) % 7;
      if (add === 0) add = 7;
      return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + add, 11, 0, 0));
    }
  }
  return null;
}

export interface IntentContext {
  pendingActions: Array<{ id: string; label: string }>;
  now: Date;
}

export function interpret(text: string, ctx: IntentContext): Intent {
  const t = normalize(text);

  // 1. O texto repete o rótulo de um botão pendente: vale como o toque.
  for (const a of ctx.pendingActions) {
    const label = normalize(a.label);
    if (t === label || (label.length > 6 && t.startsWith(label))) return { type: "action", actionId: a.id };
  }

  const reassign = t.match(REASSIGN);
  if (reassign) return { type: "reassign", personName: reassign[5] };
  const handoff = t.match(HANDOFF);
  if (handoff) return { type: "handoff", personName: handoff[5] };

  if (PAUSE.test(t)) {
    const until = parseDate(t, ctx.now) ?? new Date(ctx.now.getTime() + 24 * 3_600_000);
    return { type: "pause", until };
  }
  if (CANCEL.test(t)) return { type: "cancel" };
  if (WHY.test(t)) return { type: "why" };
  if (APPROVE.test(t)) return { type: "approve" };

  if (DEADLINE.test(t)) {
    const date = parseDate(t, ctx.now);
    if (date) return { type: "deadline_change", date, text: text.trim() };
  }
  if (INVOICES.test(t)) return { type: "invoices" };
  if (STATUS.test(t)) return { type: "status", query: text.trim() };
  if (ADJUST.test(t)) return { type: "adjust", instruction: text.trim() };
  if (FOCUS.test(t)) return { type: "instruct", instruction: text.trim() };
  if (RELEASE.test(t)) return { type: "release" };
  return { type: "note", text: text.trim() };
}

/** Extrai um código de demanda (EI-2026-0142) ou um nome de cliente citado no texto. */
export function extractMatterRef(text: string): { code?: string; clientHint?: string } {
  const code = text.match(/EI-\d{4}-\d{4}/i)?.[0]?.toUpperCase();
  const t = normalize(text);
  const hints = ["nordeste", "vida plena", "horizonte", "technova", "rota sul", "aurora"];
  const clientHint = hints.find((h) => t.includes(h));
  return { code, clientHint };
}
