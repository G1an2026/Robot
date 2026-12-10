"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/conversation/outbox";
import type { MessageAction, MessageCard } from "@/lib/domain";
import { cn } from "@/components/ui/cn";
import { StatusTag, riskTone } from "@/components/ui/badge";

const RISK_LABEL: Record<string, string> = { baixo: "risco baixo", medio: "risco médio", alto: "risco alto" };

export function fmtClock(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
}

function receipt(m: ChatMessage): string {
  if (m.direction === "in") return "lida";
  if (m.status === "lida") return "lida";
  if (m.status === "entregue") return "entregue";
  if (m.status === "falhou") return "falhou · reenviando";
  return "enviada";
}

/** Marcador de etapa: uma linha discreta entre as bolhas, com o traço mint até a posição atual. */
export function StageMarker({ message }: { message: ChatMessage }) {
  const card = message.cards.find((c) => c.type === "etapa");
  const order = Number(card?.lines?.[0] ?? 0);
  const detail = card?.lines?.[1];
  return (
    <div className="bubble-in my-3 flex flex-col items-center gap-1.5" role="status">
      <div className="flex w-full max-w-sm items-center gap-1" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className={cn("h-[3px] flex-1 rounded-full", i < order ? "bg-mint" : "bg-line")} />
        ))}
      </div>
      <p className="mono text-muted">
        {card?.href ? (
          <Link href={card.href} className="hover:text-mint">
            {message.body}
          </Link>
        ) : (
          message.body
        )}
        <span className="ml-2">{fmtClock(message.at)}</span>
      </p>
      {detail && <p className="text-xs text-muted">{detail}</p>}
    </div>
  );
}

function CardView({ card }: { card: MessageCard }) {
  if (card.type === "etapa") return null;
  const tone = card.type === "liberacao" ? "border-violet/60 bg-ink-800" : card.type === "prazo" ? "border-amber/50 bg-ink-800" : "border-line bg-ink-900";
  const cta = card.type === "artefato" || card.type === "liberacao" ? "Ler" : "Ver";
  return (
    <div className={cn("mt-2.5 rounded-xl border p-3", tone)}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="label-section mb-0.5">{{ liberacao: "Liberação", artefato: "Artefato", prazo: "Prazo", contexto: "Contexto", etapa: "Etapa" }[card.type]}</p>
          <p className="text-sm font-semibold leading-snug">{card.title}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {card.risk && <StatusTag tone={riskTone(card.risk)}>{RISK_LABEL[card.risk] ?? card.risk}</StatusTag>}
          {(card.version || card.sources) && (
            <span className="mono text-muted">
              {card.version ? `v${card.version}` : ""}
              {card.version && card.sources ? " · " : ""}
              {card.sources ? `${card.sources} fontes` : ""}
            </span>
          )}
        </div>
      </div>
      {card.lines.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-[13px] text-muted">
          {card.lines.slice(0, 4).map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
      {(card.href || card.badge) && (
        <div className="mt-2 flex items-center justify-between gap-2">
          {card.badge ? <span className="mono text-amber">{card.badge}</span> : <span />}
          {card.href && (
            <Link href={card.href} className="inline-flex min-h-9 items-center rounded-lg border border-line px-3 text-xs font-medium hover:border-mint hover:text-mint">
              {cta}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

export interface BubbleProps {
  message: ChatMessage;
  ownerFirst: string;
  readOnly: boolean;
  busy: boolean;
  matterCode?: string;
  onAction: (m: ChatMessage, a: MessageAction) => void;
  onAsk: (text: string) => void;
}

export function Bubble({ message: m, ownerFirst, readOnly, busy, matterCode, onAction, onAsk }: BubbleProps) {
  const human = m.direction === "in";
  const [menu, setMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const actionable = m.state === "pendente" && !readOnly;
  const artifactHref = m.cards.find((c) => c.artifactId && c.href)?.href;

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const accent = m.kind === "alerta" ? "before:bg-amber" : m.kind === "confirmacao" ? "before:bg-mint" : "before:bg-violet";

  return (
    <div className={cn("bubble-in group flex", human ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "relative max-w-[min(560px,90%)] px-3.5 pb-2 pt-2.5",
          human
            ? "rounded-[14px] rounded-tr-[4px] bg-mint text-ink-950"
            : cn("rounded-[14px] rounded-tl-[4px] bg-ink-850 before:absolute before:inset-y-2 before:left-0 before:w-[2px] before:rounded-full", accent),
        )}
        onPointerDown={() => {
          hold.current = setTimeout(() => setMenu(true), 500);
        }}
        onPointerUp={() => hold.current && clearTimeout(hold.current)}
        onPointerLeave={() => hold.current && clearTimeout(hold.current)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu(true);
        }}
      >
        {!human && (
          <p className="mb-0.5 text-xs font-semibold text-violet">
            {m.authorName}
            {m.authorRole && <span className="ml-1.5 font-normal text-muted">{m.authorRole === "xerife" ? "coordena" : ""}</span>}
          </p>
        )}
        {human && m.authorName.split(" ")[0] !== ownerFirst && <p className="mb-0.5 text-xs font-semibold">{m.authorName}</p>}
        <p className="whitespace-pre-line break-words">{m.body}</p>
        {m.cards.map((c, i) => (
          <CardView key={i} card={c} />
        ))}
        {m.actions.length > 0 && (
          <div data-actions className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {m.actions.map((a, i) => {
              const open = a.intent === "open";
              const disabled = open ? !a.href : !actionable || busy;
              return (
                <button
                  key={a.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onAction(m, a)}
                  className={cn(
                    "min-h-11 rounded-xl px-4 text-sm font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45",
                    i === 0 && !open ? "border border-mint bg-mint text-ink-950 hover:brightness-110" : "border border-line hover:border-mint/70 hover:text-mint",
                  )}
                >
                  {a.label}
                </button>
              );
            })}
          </div>
        )}
        <div className={cn("mt-1 flex items-center justify-end gap-2", human ? "text-ink-950/70" : "text-muted")}>
          {m.state === "respondida" && <span className="mono">respondido</span>}
          {m.state === "expirada" && <span className="mono">expirou</span>}
          {m.state === "cancelada" && <span className="mono">cancelado</span>}
          {m.template && <span className="mono">modelo aprovado</span>}
          {m.fallback && <span className="mono" title="O modelo não respondeu a tempo; saiu o texto de reserva">texto de reserva</span>}
          <span className="mono">{fmtClock(m.at)}</span>
          <span className="mono">{receipt(m)}</span>
          <button
            type="button"
            aria-label="Mais opções da mensagem"
            onClick={() => setMenu((v) => !v)}
            className={cn("mono -mr-1 rounded px-1 opacity-60 hover:opacity-100 focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-60", human && "text-ink-950")}
          >
            •••
          </button>
        </div>
        {menu && (
          <div ref={menuRef} role="menu" className={cn("absolute z-20 mt-1 min-w-48 rounded-xl border border-line bg-ink-800 p-1 text-sm text-text shadow-xl", human ? "right-0" : "left-0")}>
            <button
              role="menuitem"
              type="button"
              className="block w-full rounded-lg px-3 py-2 text-left hover:bg-ink-850"
              onClick={async () => {
                await navigator.clipboard?.writeText(m.body).catch(() => undefined);
                setCopied(true);
                setTimeout(() => {
                  setCopied(false);
                  setMenu(false);
                }, 700);
              }}
            >
              {copied ? "Copiado" : "Copiar"}
            </button>
            {artifactHref && (
              <Link role="menuitem" href={artifactHref} className="block rounded-lg px-3 py-2 hover:bg-ink-850">
                Ver fontes
              </Link>
            )}
            {!human && matterCode && !readOnly && (
              <button
                role="menuitem"
                type="button"
                className="block w-full rounded-lg px-3 py-2 text-left hover:bg-ink-850"
                onClick={() => {
                  setMenu(false);
                  onAsk(`Por que você fez isso? ${matterCode}`);
                }}
              >
                Por que você fez isso?
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function TypingBubble({ agent }: { agent: string }) {
  return (
    <div className="bubble-in flex justify-start" aria-live="polite">
      <div className="rounded-[14px] rounded-tl-[4px] bg-ink-850 px-3.5 py-2.5">
        <p className="mb-0.5 text-xs font-semibold text-violet">{agent}</p>
        <p className="flex items-center gap-1 text-sm text-muted">
          digitando
          <span className="typing-dot">.</span>
          <span className="typing-dot [animation-delay:150ms]">.</span>
          <span className="typing-dot [animation-delay:300ms]">.</span>
        </p>
      </div>
    </div>
  );
}

export function DaySeparator({ label }: { label: string }) {
  return (
    <div className="my-4 flex justify-center">
      <span className="rounded-full border border-line bg-ink-900 px-3 py-0.5 text-xs text-muted">{label}</span>
    </div>
  );
}
