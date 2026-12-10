import Link from "next/link";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// Entrada da demonstração no ambiente do cliente. Em produção, cada cliente recebe o próprio link.
export default async function PortalIndex() {
  const clients = await db.client.findMany({ orderBy: { name: "asc" } });
  return (
    <main className="min-h-[calc(100dvh-24px)] bg-paper text-paper-ink">
      <div className="mx-auto max-w-3xl px-5 py-12">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-paper-ink/60">Portal do cliente · demonstração</p>
        <h1 className="mt-2 font-serif text-4xl font-medium">Entrar como cliente</h1>
        <p className="mt-2 text-paper-ink/75">Cada cliente acessa por um link próprio e vê apenas o que o escritório aprovou. Escolha um cliente fictício.</p>
        <ul className="mt-8 grid gap-3 sm:grid-cols-2">
          {clients.map((c) => (
            <li key={c.id}>
              <Link href={`/portal/${c.portalToken}`} className="block rounded-2xl border border-paper-ink/15 bg-white/60 p-4 transition-colors hover:border-paper-ink/40">
                <span className="block font-medium">{c.name}</span>
                <span className="block text-sm text-paper-ink/65">{c.segment}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-8 text-sm text-paper-ink/65">
          <Link href="/entrar" className="underline underline-offset-4">
            Voltar ao escritório
          </Link>
        </p>
      </div>
    </main>
  );
}
