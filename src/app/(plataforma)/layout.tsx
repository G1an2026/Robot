import Link from "next/link";
import type { ReactNode } from "react";
import { MessageCircle } from "lucide-react";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { PlatformNav } from "@/components/platform/nav";
import "@/lib/boot";

export const dynamic = "force-dynamic";

// Modo plataforma: leitura e supervisão do ERP/CRM que os agentes alimentam. "Voltar para a conversa" sempre visível.
export default async function PlataformaLayout({ children }: { children: ReactNode }) {
  const person = await requireSession();
  const conv = await db.conversation.findUnique({ where: { personId: person.id } });
  const items = [
    { href: "/painel", label: "Painel", show: true },
    { href: "/demandas", label: "Demandas", show: true },
    { href: "/clientes", label: "Clientes", show: true },
    { href: "/contratos", label: "Contratos", show: true },
    { href: "/crm", label: "CRM", show: can(person, "crm.read") },
    { href: "/tarefas", label: "Tarefas", show: true },
    { href: "/financeiro", label: "Financeiro", show: can(person, "finance.read") },
    { href: "/pessoas", label: "Pessoas", show: can(person, "people.read") },
    { href: "/memoria", label: "Memória", show: true },
    { href: "/agentes", label: "Agentes", show: true },
    { href: "/governanca", label: "Governança", show: can(person, "governance.read") },
  ].filter((i) => i.show);
  return (
    <div className="min-h-[calc(100dvh-24px)]">
      <header className="sticky top-6 z-40 border-b border-line bg-ink-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5">
          <Link href="/painel" className="font-serif text-lg font-medium">
            WeUnfold
          </Link>
          <span className="hidden text-xs text-muted sm:inline">plataforma · leitura e supervisão</span>
          <span className="ml-auto hidden text-xs text-muted md:inline">
            {person.name} · {person.seatName}
          </span>
          <Link href={conv ? `/conversas/${conv.id}` : "/conversas"} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-mint px-3.5 text-sm font-medium text-ink-950">
            <MessageCircle size={16} aria-hidden="true" />
            Voltar para a conversa
          </Link>
        </div>
        <PlatformNav items={items} />
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}
