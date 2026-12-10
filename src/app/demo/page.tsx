import Link from "next/link";
import { db } from "@/lib/db";
import { now, demoSpeed } from "@/lib/clock";
import { pendingJobs } from "@/lib/jobs";
import { getSession } from "@/lib/auth/session";
import { fmtDateTime } from "@/lib/format";
import { advanceClock, resetDemo, runMonitor, runScenario, setSpeed } from "./actions";
import { Submit } from "./submit";
import "@/lib/boot";

export const dynamic = "force-dynamic";

// Página do apresentador: reinicia o estado, injeta os cenários A a F, controla a velocidade e o relógio,
// mostra o monitor e o roteiro de sete minutos. Nada aqui é operação do escritório.

const SCENARIOS = [
  { code: "A", title: "Revisão de cláusula contratual", who: "Rafael Nogueira", key: "rafael", proves: "O fluxo de sete etapas na conversa: instrução, liberação, ajuste de versão e envio só com aprovação nominal.", minutes: "3 min" },
  { code: "B", title: "Notificação trabalhista com prazo curto", who: "Rafael Nogueira", key: "rafael", proves: "Risco alto pede confirmação, provisão de R$ 95 mil no financeiro e risco coletivo no compliance.", minutes: "2 min" },
  { code: "C", title: "Carteira e caixa", who: "Paulo Menezes", key: "paulo", proves: "Nove faturas vencidas, três cobranças em tons diferentes e a alçada de R$ 15 mil aplicada pelo código.", minutes: "1 min" },
  { code: "D", title: "Risco de LGPD em contrato SaaS", who: "Rafael, depois Helena", key: "rafael", proves: "Instrução embutida no documento é ignorada e sinalizada; a aprovação final é da sócia.", minutes: "2 min" },
  { code: "E", title: "Relatório mensal do Grupo Aurora", who: "Rafael Nogueira", key: "rafael", proves: "Relatório montado com dados do painel; o portal do cliente só mostra o que foi aprovado.", minutes: "1 min" },
  { code: "F", title: "Mudança de prazo pela conversa", who: "Helena Prado", key: "helena", proves: "Mão única: o humano não edita o painel, fala com o agente, que atualiza prazo, tarefa e agenda.", minutes: "1 min" },
];

const SCRIPT = [
  { t: "0:00", what: "Reinicie a demonstração. Abra o cenário A: o Xerife já leu o e-mail da Mariana e pede para seguir." },
  { t: "0:40", what: "Toque em Pode seguir e em Confirmar. Mostre a etapa avançando sozinha e a linha de bastão." },
  { t: "1:30", what: "Na pesquisa, toque em Focar no aviso. Abra o dossiê e mostre as quatro fontes." },
  { t: "2:30", what: "Peça por texto: \"deixa a nota mais formal\". O agente refaz, cria a versão nova e volta a pedir." },
  { t: "3:30", what: "Aprove e envie. Abra Ver envio: quem liberou, a versão e a hora estão no e-mail e na auditoria." },
  { t: "4:15", what: "Toque em Modo plataforma: a demanda, o prazo e o relatório da Nordeste mudaram porque o agente escreveu." },
  { t: "5:00", what: "Cenário F como Helena: \"antecipar o aviso para 15/03\" e Confirmar. O prazo muda no painel." },
  { t: "5:45", what: "Cenário C como Paulo: Preparar cobranças. Duas sobem para Helena pela alçada; Paulo não consegue aprovar." },
  { t: "6:30", what: "Avance o relógio 2 horas e rode o monitor: o lembrete aparece. Feche no portal da Aurora (cenário E)." },
];

const SPEEDS = [1, 2, 4, 8];
const ADVANCE = [
  { minutes: 30, label: "+30 min" },
  { minutes: 120, label: "+2 h" },
  { minutes: 480, label: "+8 h" },
];

const OK: Record<string, string> = {
  reiniciada: "Demonstração reiniciada: estado inicial recriado e relógio em 10/12/2026 14:00.",
  velocidade: "Velocidade atualizada.",
  relogio: "Relógio adiantado e monitor executado.",
  monitor: "Monitor executado.",
};

export default async function DemoPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const { ok } = await searchParams;
  const session = await getSession();
  const at = await now();
  const speed = await demoSpeed();
  const jobs = await pendingJobs();
  const followUps = await db.followUp.findMany({ orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 14 });
  const people = await db.person.findMany({ where: { id: { in: followUps.map((f) => f.targetPersonId ?? "") } } });
  const pendingByPerson = await db.conversationMessage.groupBy({ by: ["conversationId"], where: { state: "pendente" }, _count: true });
  const pendingTotal = pendingByPerson.reduce((s, r) => s + r._count, 0);
  const open = followUps.filter((f) => f.status === "aberto").length;

  return (
    <main className="mx-auto max-w-6xl px-5 py-8 md:py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-section mb-2">Apresentador · não faz parte da operação</p>
          <h1 className="font-serif text-4xl font-medium">Demonstração</h1>
          <p className="mt-1 text-muted">Seis cenários, um monitor contínuo e o roteiro de sete minutos. Conteúdo fictício.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={session ? "/conversas" : "/entrar"} className="mono rounded-full border border-line px-3 py-1.5 text-muted hover:text-text">
            {session ? `Voltar como ${session.name.split(" ")[0]}` : "Tela de entrada"}
          </Link>
          <Link href="/portal" className="mono rounded-full border border-line px-3 py-1.5 text-muted hover:text-text">
            Portal do cliente
          </Link>
        </div>
      </header>

      {ok && OK[ok] ? (
        <p role="status" className="mt-5 rounded-xl border border-mint/40 bg-mint/10 px-4 py-2 text-sm text-mint">
          {OK[ok]}
        </p>
      ) : null}

      <section aria-label="Estado" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Relógio da demonstração", value: fmtDateTime(at) },
          { label: "Velocidade", value: `${speed}x · ${speed > 0 ? `1 min simulado ≈ ${Math.round(1000 / speed)} ms` : "congelado"}` },
          { label: "Trabalho de agente na fila", value: jobs === 0 ? "nenhum" : `${jobs} ${jobs === 1 ? "trabalho" : "trabalhos"}` },
          { label: "Pedidos abertos nas conversas", value: `${pendingTotal} · ${open} do monitor` },
        ].map((k) => (
          <div key={k.label} className="rounded-2xl border border-line bg-ink-900 p-4">
            <p className="label-section">{k.label}</p>
            <p className="mt-1 font-medium">{k.value}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="controles" className="mt-6 rounded-2xl border border-line bg-ink-900 p-5">
        <h2 id="controles" className="font-serif text-xl font-medium">
          Controles
        </h2>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-4">
          <form action={resetDemo}>
            <Submit variant="primary" pendingLabel="Recriando o escritório…">
              Reiniciar demonstração
            </Submit>
          </form>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted">Velocidade</span>
            {SPEEDS.map((s) => (
              <form key={s} action={setSpeed}>
                <input type="hidden" name="speed" value={s} />
                <Submit className={s === speed ? "border-mint text-mint" : undefined}>{`${s}x`}</Submit>
              </form>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted">Relógio</span>
            {ADVANCE.map((a) => (
              <form key={a.minutes} action={advanceClock}>
                <input type="hidden" name="minutes" value={a.minutes} />
                <Submit>{a.label}</Submit>
              </form>
            ))}
          </div>
          <form action={runMonitor}>
            <Submit pendingLabel="Varrendo…">Rodar monitor agora</Submit>
          </form>
        </div>
        <p className="mt-3 text-sm text-muted">O monitor também roda sozinho a cada 30 segundos. Adiantar 2 horas mostra o lembrete; 8 horas, a escala ao substituto.</p>
      </section>

      <section aria-labelledby="cenarios" className="mt-6">
        <h2 id="cenarios" className="font-serif text-2xl font-medium">
          Cenários
        </h2>
        <ul className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {SCENARIOS.map((s) => (
            <li key={s.code} className="flex flex-col rounded-2xl border border-line bg-ink-900 p-4">
              <p className="mono text-muted">
                Cenário {s.code} · {s.minutes}
              </p>
              <h3 className="mt-1 font-medium">{s.title}</h3>
              <p className="mt-1 flex-1 text-sm text-muted">{s.proves}</p>
              <p className="mt-3 text-xs text-muted">Decide: {s.who}</p>
              <form action={runScenario} className="mt-3">
                <input type="hidden" name="code" value={s.code} />
                <Submit variant={s.code === "A" ? "primary" : "outline"} pendingLabel="Preparando…" className="w-full">
                  {`Iniciar como ${s.who.split(/[ ,]/)[0]}`}
                </Submit>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <section aria-labelledby="roteiro" className="rounded-2xl border border-line bg-ink-900 p-5 lg:col-span-3">
          <h2 id="roteiro" className="font-serif text-xl font-medium">
            Roteiro de sete minutos
          </h2>
          <ol className="mt-4 space-y-3">
            {SCRIPT.map((s) => (
              <li key={s.t} className="flex gap-3">
                <span className="mono w-11 shrink-0 text-mint">{s.t}</span>
                <span className="text-sm">{s.what}</span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="monitor" className="rounded-2xl border border-line bg-ink-900 p-5 lg:col-span-2">
          <h2 id="monitor" className="font-serif text-xl font-medium">
            Monitor
          </h2>
          {followUps.length === 0 ? (
            <p className="mt-3 text-sm text-muted">O monitor ainda não encontrou nada. Toque em Rodar monitor agora ou espere 30 segundos.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {followUps.map((f) => (
                <li key={f.id} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-medium">{f.reason}</span>
                    <span className={f.status === "aberto" ? "mono text-amber" : "mono text-muted"}>{f.status}</span>
                  </div>
                  <p className="text-xs text-muted">
                    {f.detail} · para {people.find((p) => p.id === f.targetPersonId)?.name ?? "—"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
