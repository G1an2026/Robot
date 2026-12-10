"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Atualiza a página de leitura a cada poucos segundos, para a visão "ao vivo" acompanhar os agentes. */
export function AutoRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [on, router, seconds]);
  return (
    <button type="button" onClick={() => setOn((v) => !v)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs text-muted hover:text-text" aria-pressed={on}>
      <span className={`h-1.5 w-1.5 rounded-full ${on ? "animate-pulse bg-mint" : "bg-muted"}`} aria-hidden="true" />
      {on ? `ao vivo · a cada ${seconds}s` : "pausado"}
    </button>
  );
}
