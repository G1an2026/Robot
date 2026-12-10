"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LayoutGrid, Mic, Paperclip, SendHorizontal, ChevronLeft, MoreVertical } from "lucide-react";
import type { ChatMessage } from "@/lib/conversation/outbox";
import type { ConversationHeader } from "@/lib/conversation/queries";
import type { MessageAction } from "@/lib/domain";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/components/ui/cn";
import { Bubble, DaySeparator, StageMarker, TypingBubble } from "./bubble";

const HIDDEN = new Set(["fila", "retida", "descartada"]);

function dayKey(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
}

function dayLabel(iso: string, todayKey: string, yesterdayKey: string): string {
  const k = dayKey(iso);
  if (k === todayKey) return "Hoje";
  if (k === yesterdayKey) return "Ontem";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit" }).format(new Date(iso));
}

export interface ChatProps {
  conversationId: string;
  initialMessages: ChatMessage[];
  initialHeader: ConversationHeader;
  matterCodes: Record<string, string>;
  nowIso: string;
  draft?: string;
  leaveAction: () => Promise<void>;
}

export function Chat({ conversationId, initialMessages, initialHeader, matterCodes, nowIso, draft: initialDraft, leaveAction }: ChatProps) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [header, setHeader] = useState<ConversationHeader>(initialHeader);
  const [typing, setTyping] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState(initialDraft ?? "");
  const [menu, setMenu] = useState(false);
  const [attach, setAttach] = useState(false);
  const [listening, setListening] = useState(false);
  const [codes, setCodes] = useState(matterCodes);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const readOnly = !header.own;

  const refreshHeader = useCallback(async () => {
    const r = await fetch(`/api/conversations/${conversationId}/header`, { cache: "no-store" });
    if (r.ok) setHeader(await r.json());
  }, [conversationId]);

  const refreshMessages = useCallback(async () => {
    const r = await fetch(`/api/conversations/${conversationId}/messages`, { cache: "no-store" });
    if (r.ok) setMessages(((await r.json()) as { messages: ChatMessage[] }).messages);
  }, [conversationId]);

  const upsert = useCallback((m: ChatMessage) => {
    if (HIDDEN.has(m.status)) return;
    setMessages((prev) => {
      const i = prev.findIndex((x) => x.id === m.id);
      if (i === -1) return [...prev, m];
      const next = prev.slice();
      next[i] = m;
      return next;
    });
    if (m.matterId && !codes[m.matterId]) void refreshMessages().then(() => router.refresh());
  }, [codes, refreshMessages, router]);

  useEffect(() => setCodes(matterCodes), [matterCodes]);

  useEffect(() => {
    const es = new EventSource(`/api/conversations/${conversationId}/stream`);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refreshHeader(), 250);
    };
    es.addEventListener("message.created", (e) => {
      const m = JSON.parse((e as MessageEvent).data) as ChatMessage;
      upsert(m);
      if (m.direction === "out") setTyping(null);
      soon();
    });
    es.addEventListener("message.updated", (e) => upsert(JSON.parse((e as MessageEvent).data) as ChatMessage));
    es.addEventListener("typing.started", (e) => setTyping((JSON.parse((e as MessageEvent).data) as { agent: string }).agent));
    es.addEventListener("typing.stopped", () => setTyping(null));
    for (const ev of ["composer.mode", "queue.updated", "flow.updated"]) es.addEventListener(ev, soon);
    es.addEventListener("conversation.reset", () => {
      void refreshMessages();
      soon();
    });
    return () => {
      es.close();
      if (timer) clearTimeout(timer);
    };
  }, [conversationId, upsert, refreshHeader, refreshMessages]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, typing]);

  // Ao abrir, a conversa começa no fim (depois que fontes e cartões assentam).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const toEnd = () => {
      el.scrollTop = el.scrollHeight;
    };
    toEnd();
    const raf = requestAnimationFrame(toEnd);
    const t = setTimeout(toEnd, 300);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, []);

  const onScroll = () => {
    const el = scroller.current;
    if (el) atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  const pending = useMemo(() => [...messages].reverse().find((m) => m.state === "pendente"), [messages]);

  async function act(m: ChatMessage, a: MessageAction) {
    if (a.intent === "open") {
      if (a.href) router.push(a.href);
      return;
    }
    setBusy(true);
    setNotice(null);
    atBottom.current = true;
    try {
      const r = await fetch(`/api/conversations/${conversationId}/actions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messageId: m.id, actionId: a.id }) });
      const body = (await r.json()) as { notice?: string; error?: string; href?: string };
      if (!r.ok) setNotice(body.notice ?? body.error ?? "Não consegui registrar. Tente de novo.");
      if (body.href) router.push(body.href);
    } finally {
      setBusy(false);
      void refreshHeader();
    }
  }

  async function send(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    setNotice(null);
    setDraft("");
    atBottom.current = true;
    try {
      const r = await fetch(`/api/conversations/${conversationId}/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: t }) });
      if (!r.ok) {
        const body = (await r.json()) as { error?: string };
        setNotice(body.error ?? "Não consegui enviar. Tente de novo.");
        setDraft(t);
      }
    } finally {
      setBusy(false);
      void refreshHeader();
    }
  }

  function dictate() {
    setListening(true);
    setTimeout(() => {
      setListening(false);
      const sample = pending ? "Pode seguir" : header.focusMatter ? `Como está a ${header.focusMatter.code}?` : "Como está a Nordeste?";
      setDraft((d) => (d ? `${d} ${sample}` : sample));
    }, 1200);
  }

  const todayKey = dayKey(nowIso);
  const yesterdayKey = dayKey(new Date(new Date(nowIso).getTime() - 86_400_000).toISOString());

  const subtitle = header.awaiting
    ? "aguardando você"
    : header.agentsWorking.length > 0
      ? `orquestrando ${header.agentsWorking.length} ${header.agentsWorking.length === 1 ? "agente" : "agentes"}`
      : "em dia";

  const suggestions: Array<{ label: string; run: () => void }> = [];
  if (pending && !readOnly && !header.awaitingInput) {
    for (const a of pending.actions.filter((x) => x.intent !== "open").slice(0, 2)) suggestions.push({ label: a.label, run: () => void act(pending, a) });
    const open = pending.actions.find((x) => x.intent === "open" && x.href) ?? null;
    const detailHref = open?.href ?? pending.cards.find((c) => c.href)?.href ?? (pending.matterId ? `/demandas/${pending.matterId}` : null);
    if (detailHref) suggestions.push({ label: "Ver detalhe", run: () => router.push(detailHref) });
  }

  let lastDay = "";

  return (
    <section className="flex h-full min-w-0 flex-col" aria-label={`Conversa de ${header.ownerName}`}>
      <header className="flex items-center gap-3 border-b border-line bg-ink-900 px-3 py-2.5">
        <Link href="/conversas" className="inline-flex h-11 w-9 items-center justify-center rounded-lg text-muted hover:text-text lg:hidden" aria-label="Voltar para a lista">
          <ChevronLeft size={20} />
        </Link>
        <Link href={header.focusMatter ? `/demandas/${header.focusMatter.id}` : "/painel"} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg" aria-label="Ver a demanda em foco">
          <span className="relative">
            <Avatar initials="X" kind="agente" size={40} />
            {header.agentsWorking.length > 0 && !header.awaiting && <span className="pulse-dot absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-ink-900 bg-mint" aria-hidden="true" />}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-serif text-[17px] font-medium">WeUnfold · Xerife</span>
            <span className={cn("block truncate text-xs", header.awaiting ? "text-mint" : "text-muted")}>
              {readOnly ? `supervisão · conversa de ${header.ownerName}` : subtitle}
              {header.stage && <span className="mono ml-2 text-muted">{header.stage.label}</span>}
            </span>
          </span>
        </Link>
        <Link href="/painel" className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted hover:text-mint" aria-label="Modo plataforma" title="Modo plataforma">
          <LayoutGrid size={19} />
        </Link>
        <div className="relative">
          <button type="button" onClick={() => setMenu((v) => !v)} className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted hover:text-text" aria-label="Menu da conversa" aria-expanded={menu}>
            <MoreVertical size={19} />
          </button>
          {menu && (
            <div role="menu" className="absolute right-0 z-30 mt-1 w-56 rounded-xl border border-line bg-ink-800 p-1 text-sm shadow-2xl">
              {header.focusMatter && (
                <Link role="menuitem" href={`/demandas/${header.focusMatter.id}`} className="block rounded-lg px-3 py-2.5 hover:bg-ink-850">
                  Ver demanda {header.focusMatter.code}
                </Link>
              )}
              {header.focusMatter && !readOnly && (
                <button
                  role="menuitem"
                  type="button"
                  className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-ink-850"
                  onClick={() => {
                    setMenu(false);
                    void send(`Pausa até amanhã ${header.focusMatter!.code}`);
                  }}
                >
                  Pausar até amanhã
                </button>
              )}
              <Link role="menuitem" href="/painel" className="block rounded-lg px-3 py-2.5 hover:bg-ink-850">
                Modo plataforma
              </Link>
              <form action={leaveAction}>
                <button role="menuitem" type="submit" className="block w-full rounded-lg px-3 py-2.5 text-left text-muted hover:bg-ink-850 hover:text-text">
                  Trocar de assento
                </button>
              </form>
            </div>
          )}
        </div>
      </header>

      <div ref={scroller} onScroll={onScroll} className="scroll-thin flex-1 overflow-y-auto px-3 py-4 sm:px-6" aria-live="polite" aria-relevant="additions">
        <div className="mx-auto flex max-w-3xl flex-col gap-2.5">
          {messages.length === 0 && (
            <p className="mx-auto mt-10 max-w-sm text-center text-sm text-muted">Nenhuma mensagem ainda. Quando um agente precisar de você, o pedido aparece aqui.</p>
          )}
          {messages.map((m) => {
            const k = dayKey(m.at);
            const sep = k !== lastDay ? <DaySeparator key={`d-${k}`} label={dayLabel(m.at, todayKey, yesterdayKey)} /> : null;
            lastDay = k;
            return (
              <div key={m.id} className="contents">
                {sep}
                {m.kind === "bastao" ? (
                  <StageMarker message={m} />
                ) : (
                  <Bubble message={m} ownerFirst={header.ownerFirst} readOnly={readOnly} busy={busy} matterCode={m.matterId ? codes[m.matterId] : undefined} onAction={act} onAsk={(t) => void send(t)} />
                )}
              </div>
            );
          })}
          {typing && <TypingBubble agent={typing} />}
        </div>
      </div>

      <footer className="border-t border-line bg-ink-900 px-3 pb-3 pt-2 sm:px-6">
        <div className="mx-auto max-w-3xl">
          {notice && (
            <p role="alert" className="mb-2 rounded-lg border border-amber/40 bg-amber/10 px-3 py-2 text-sm text-amber">
              {notice}
            </p>
          )}
          {!header.windowOpen && !readOnly && <p className="mono mb-2 text-amber">Janela de 24 horas fechada: o próximo aviso sai por modelo aprovado.</p>}
          {header.queued > 0 && !readOnly && (
            <p className="mono mb-2 text-muted">
              {header.queued} {header.queued === 1 ? "pedido espera" : "pedidos esperam"} a vez. Chegam um de cada vez.
            </p>
          )}
          {readOnly ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-muted">
              Modo supervisão: você acompanha a conversa de {header.ownerName}. Só o titular do assento decide aqui.
            </p>
          ) : (
            <>
              {header.awaitingInput && (
                <p className="mb-2 text-sm text-violet">
                  Ajuste em <span className="font-semibold">{header.awaitingInput.title}</span>. Escreva o que mudar e envie.
                </p>
              )}
              {suggestions.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2" aria-label="Sugestões de resposta">
                  {suggestions.map((s) => (
                    <button key={s.label} type="button" disabled={busy} onClick={s.run} className="min-h-9 rounded-full border border-line px-3 text-sm hover:border-mint hover:text-mint disabled:opacity-45">
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
              <form
                className="flex items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(draft);
                }}
              >
                <div className="relative">
                  <button type="button" onClick={() => setAttach((v) => !v)} className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:text-text" aria-label="Anexar arquivo (simulado)" aria-expanded={attach}>
                    <Paperclip size={19} />
                  </button>
                  {attach && (
                    <div role="menu" className="absolute bottom-12 left-0 z-30 w-64 rounded-xl border border-line bg-ink-800 p-1 text-sm shadow-2xl">
                      <p className="label-section px-3 pb-1 pt-2">Anexo simulado</p>
                      {["contrato-assinado.pdf", "foto-do-documento.jpg", "planilha-de-ponto.xlsx"].map((f) => (
                        <button
                          key={f}
                          role="menuitem"
                          type="button"
                          className="block w-full rounded-lg px-3 py-2 text-left hover:bg-ink-850"
                          onClick={() => {
                            setAttach(false);
                            void send(`Arquivo recebido: ${f}${header.focusMatter ? ` (${header.focusMatter.code})` : ""}`);
                          }}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <label className="sr-only" htmlFor="composer">
                  Responda ou dê uma ordem
                </label>
                <textarea
                  id="composer"
                  rows={1}
                  maxLength={900}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send(draft);
                    }
                  }}
                  placeholder={header.awaitingInput ? "Escreva o ajuste" : listening ? "Ouvindo…" : "Responda ou dê uma ordem"}
                  className="max-h-40 min-h-11 flex-1 resize-none rounded-xl border border-line bg-ink-850 px-3.5 py-2.5 text-[15px] placeholder:text-muted focus:border-mint/60 focus:outline-none"
                />
                <button type="button" onClick={dictate} className={cn("inline-flex h-11 w-11 items-center justify-center rounded-xl hover:text-text", listening ? "text-mint" : "text-muted")} aria-label="Ditar mensagem (simulado)">
                  <Mic size={19} />
                </button>
                <button type="submit" disabled={!draft.trim() || busy} className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-mint text-ink-950 disabled:opacity-40" aria-label="Enviar">
                  <SendHorizontal size={19} />
                </button>
              </form>
              {draft.length > 700 && <p className="mono mt-1 text-right text-muted">{draft.length}/900</p>}
            </>
          )}
        </div>
      </footer>
    </section>
  );
}
