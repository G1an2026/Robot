"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export interface DocFooterProps {
  conversationId: string;
  messageId: string | null;
  approve: { id: string; label: string } | null;
  adjust: { id: string } | null;
  backHref: string;
  note: string | null;
}

// Rodapé fixo da leitura: aprovar, pedir ajuste ou voltar. Aprovar fica bloqueado enquanto houver ajuste escrito e não enviado.
export function DocFooter({ conversationId, messageId, approve, adjust, backHref, note }: DocFooterProps) {
  const router = useRouter();
  const [adjusting, setAdjusting] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post(actionId: string, comment?: string) {
    if (!messageId) return;
    setBusy(true);
    setError(null);
    const r = await fetch(`/api/conversations/${conversationId}/actions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messageId, actionId, comment }) });
    const body = (await r.json()) as { notice?: string; error?: string };
    setBusy(false);
    if (!r.ok) {
      setError(body.notice ?? body.error ?? "Não consegui registrar. Volte para a conversa e tente de novo.");
      return;
    }
    router.push(backHref);
    router.refresh();
  }

  return (
    <footer className="sticky bottom-0 border-t border-paper-ink/15 bg-paper/95 px-4 py-3 backdrop-blur">
      <div className="mx-auto max-w-[68ch]">
        {error && <p role="alert" className="mb-2 rounded-lg bg-red/15 px-3 py-2 text-sm text-paper-ink">{error}</p>}
        {note && <p className="mb-2 text-sm text-paper-ink/70">{note}</p>}
        {adjusting && (
          <div className="mb-2">
            <label htmlFor="ajuste" className="mb-1 block text-sm font-medium text-paper-ink">
              O que ajustar?
            </label>
            <textarea
              id="ajuste"
              value={text}
              maxLength={900}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              placeholder="Por exemplo: deixe o tom mais formal"
              className="w-full rounded-xl border border-paper-ink/25 bg-white/60 px-3 py-2 text-[15px] text-paper-ink placeholder:text-paper-ink/50 focus:border-paper-ink/60 focus:outline-none"
            />
          </div>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          {approve && (
            <button
              type="button"
              disabled={busy || text.trim().length > 0}
              title={text.trim() ? "Envie ou apague o ajuste antes de aprovar" : undefined}
              onClick={() => void post(approve.id)}
              className="min-h-11 rounded-xl bg-paper-ink px-5 text-sm font-medium text-paper disabled:cursor-not-allowed disabled:opacity-40"
            >
              {approve.label}
            </button>
          )}
          {adjust &&
            (adjusting ? (
              <button type="button" disabled={busy || !text.trim()} onClick={() => void post(adjust.id, text.trim())} className="min-h-11 rounded-xl border border-paper-ink/30 px-5 text-sm font-medium text-paper-ink disabled:opacity-40">
                Enviar ajuste
              </button>
            ) : (
              <button type="button" onClick={() => setAdjusting(true)} className="min-h-11 rounded-xl border border-paper-ink/30 px-5 text-sm font-medium text-paper-ink hover:bg-paper-ink/5">
                Pedir ajuste
              </button>
            ))}
          <Link href={backHref} className="inline-flex min-h-11 items-center justify-center rounded-xl px-5 text-sm font-medium text-paper-ink/80 hover:bg-paper-ink/5">
            Voltar para a conversa
          </Link>
        </div>
      </div>
    </footer>
  );
}
