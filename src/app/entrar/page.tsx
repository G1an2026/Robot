import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { NightOffice } from "./night-office";
import { listSeatPeople } from "./people";
import { enterAs } from "./actions";

export const dynamic = "force-dynamic";

export default async function EntrarPage() {
  const people = await listSeatPeople();
  return (
    <main className="relative min-h-[calc(100dvh-24px)] overflow-hidden">
      <NightOffice />
      <div className="relative mx-auto flex max-w-5xl flex-col gap-10 px-5 py-14 md:py-20">
        <header className="max-w-2xl">
          <p className="label-section mb-3">WeUnfold Demo · São Paulo</p>
          <h1 className="font-serif text-4xl font-medium leading-tight md:text-5xl">Escritório Inteligente</h1>
          <p className="mt-3 text-lg text-muted">Uma operação jurídica modular, humana e apoiada por inteligência.</p>
        </header>

        <section aria-labelledby="assumir" className="rounded-3xl border border-line bg-ink-900/85 p-5 backdrop-blur md:p-7">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="assumir" className="font-serif text-2xl font-medium">
                Assumir um assento
              </h2>
              <p className="text-sm text-muted">Escolha quem você é hoje. O agente do assento já está trabalhando.</p>
            </div>
            <p className="mono text-muted">sem senha · acesso registrado na auditoria</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {people.map((p) => (
              <li key={p.key}>
                <form action={enterAs}>
                  <input type="hidden" name="person" value={p.key} />
                  <button
                    type="submit"
                    className="flex w-full items-center gap-3 rounded-2xl border border-line bg-ink-850 p-3 text-left transition-colors hover:border-mint/60"
                    aria-label={`Entrar como ${p.name}, ${p.seatName}`}
                  >
                    <Avatar initials={p.initials} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {p.seatName} · {p.className}
                      </span>
                    </span>
                    <span className={p.pending > 0 ? "mono rounded-full bg-mint px-2 py-0.5 text-ink-950" : "mono text-muted"}>
                      {p.pending > 0 ? `${p.pending} pedido${p.pending > 1 ? "s" : ""}` : p.status}
                    </span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-sm text-muted">
            <Link href="/portal" className="underline decoration-line underline-offset-4 hover:text-mint">
              Entrar como cliente
            </Link>{" "}
            · o ambiente do cliente mostra só o que foi aprovado. ·{" "}
            <Link href="/demo" className="underline decoration-line underline-offset-4 hover:text-mint">
              Página do apresentador
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}
