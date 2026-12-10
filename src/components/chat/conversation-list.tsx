"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Search, LayoutGrid } from "lucide-react";
import type { ConversationRow } from "@/lib/conversation/queries";
import { Avatar } from "@/components/ui/avatar";
import { StatusTag, type Tone } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { fmtClock } from "./bubble";

interface ListData {
  rows: ConversationRow[];
  pendingTotal: number;
  runningMatters: number;
}

const STATE_TONE: Record<ConversationRow["state"], Tone> = { aguardando: "mint", trabalhando: "violet", pausado: "amber", "em dia": "muted" };
const SECTIONS: Array<{ key: ConversationRow["section"]; title: string; empty: string }> = [
  { key: "aguardando", title: "Aguardando você", empty: "Nenhum pedido esperando você. Quando um agente precisar, aparece aqui." },
  { key: "andamento", title: "Em andamento", empty: "Nenhum trabalho rodando agora." },
  { key: "concluidas", title: "Concluídas hoje", empty: "Nada concluído hoje ainda." },
];

export function ConversationList({ initial, activeId, viewerName }: { initial: ListData; activeId?: string; viewerName: string }) {
  const [data, setData] = useState(initial);
  const [q, setQ] = useState("");

  const refresh = useCallback(async () => {
    const r = await fetch("/api/conversations", { cache: "no-store" });
    if (r.ok) setData(await r.json());
  }, []);

  useEffect(() => {
    const es = new EventSource("/api/conversations/stream");
    let t: ReturnType<typeof setTimeout> | null = null;
    es.addEventListener("changed", () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => void refresh(), 300);
    });
    return () => {
      es.close();
      if (t) clearTimeout(t);
    };
  }, [refresh]);

  const term = q.trim().toLowerCase();
  const rows = data.rows.filter((r) => !term || `${r.personName} ${r.seatName} ${r.preview}`.toLowerCase().includes(term));

  return (
    <nav className="flex h-full flex-col bg-ink-900" aria-label="Conversas">
      <div className="border-b border-line px-4 pb-3 pt-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="font-serif text-xl font-medium">WeUnfold</p>
            <p className="text-xs text-muted">{viewerName}</p>
          </div>
          <Link href="/painel" className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted hover:text-mint" aria-label="Modo plataforma" title="Modo plataforma">
            <LayoutGrid size={19} />
          </Link>
        </div>
        <label className="relative block">
          <span className="sr-only">Buscar conversa</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" className="h-10 w-full rounded-xl border border-line bg-ink-850 pl-9 pr-3 text-sm placeholder:text-muted focus:border-mint/60 focus:outline-none" />
        </label>
      </div>
      <div className="scroll-thin flex-1 overflow-y-auto">
        {SECTIONS.map((s) => {
          const items = rows.filter((r) => r.section === s.key);
          if (items.length === 0 && (term || s.key !== "aguardando")) return null;
          return (
            <section key={s.key} className="px-2 pt-3">
              <h2 className="label-section px-2 pb-1.5">{s.title}</h2>
              {items.length === 0 ? (
                <p className="px-2 pb-2 text-sm text-muted">{s.empty}</p>
              ) : (
                <ul>
                  {items.map((r) => (
                    <li key={r.id}>
                      <Link
                        href={`/conversas/${r.id}`}
                        aria-current={r.id === activeId ? "page" : undefined}
                        className={cn("flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-ink-850", r.id === activeId && "bg-ink-850")}
                      >
                        <Avatar initials={r.own ? "X" : r.personInitials} kind={r.own ? "agente" : "humano"} size={44} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-medium">{r.own ? "WeUnfold · Xerife" : `${r.personName} · ${r.seatName}`}</span>
                            {r.lastAt && <span className="mono shrink-0 text-muted">{fmtClock(r.lastAt)}</span>}
                          </span>
                          <span className="mt-0.5 flex items-center justify-between gap-2">
                            <span className="truncate text-sm text-muted">
                              {r.previewAuthor && <span className="text-text/80">{r.previewAuthor}: </span>}
                              {r.preview}
                            </span>
                            {r.unread > 0 && <span className="mono inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-mint px-1.5 font-semibold text-ink-950">{r.unread}</span>}
                          </span>
                          <span className="mt-1 flex items-center gap-2">
                            <StatusTag tone={STATE_TONE[r.state]}>{r.state}</StatusTag>
                            {!r.own && <span className="mono text-muted">supervisão</span>}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      <p className="mono border-t border-line px-4 py-2.5 text-muted">
        {data.pendingTotal} {data.pendingTotal === 1 ? "pedido esperando você" : "pedidos esperando você"} · {data.runningMatters} {data.runningMatters === 1 ? "demanda em execução" : "demandas em execução"}
      </p>
    </nav>
  );
}
