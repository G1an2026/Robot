import Link from "next/link";
import { notFound } from "next/navigation";
import { Lock, ShieldCheck } from "lucide-react";
import { requireSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { verifyChain } from "@/lib/audit";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { AGENTS } from "@/lib/agents/definitions";
import { RELEASE_REQUIRED, TOOL_DESCRIPTION, NEVER_DELEGATED, type ToolName } from "@/lib/agents/tool-names";
import { DELEGATION_LABEL, SEAT_CLASS_LABEL } from "@/lib/governance";
import { Panel } from "@/components/ui/card";
import { StatusTag, riskTone } from "@/components/ui/badge";
import { DataTable, Kpi, PageHeader, Tabs } from "@/components/platform/table";
import { brl } from "@/lib/platform/format";
import { changeDelegationAction, updateAuthorityAction } from "./actions";
import { SeatWizard } from "./wizard";

export const dynamic = "force-dynamic";

const OK: Record<string, string> = {
  delegacao: "Nível de delegação alterado. A mudança está na auditoria, com o seu motivo.",
  alcada: "Alçada atualizada. A mudança está na auditoria, com antes e depois.",
};

const field = "rounded-lg border border-line bg-ink-950 px-2.5 py-1.5 text-sm focus:border-mint focus:outline-none";

export default async function GovernancaPage({ searchParams }: { searchParams: Promise<{ aba?: string; ok?: string; erro?: string }> }) {
  const person = await requireSession();
  if (!can(person, "governance.read")) notFound();
  const { aba = "agentes", ok, erro } = await searchParams;
  const canWrite = can(person, "governance.write");
  const [agents, delegations, seats, rules, clients, allocations, risks, guardrailEvents, chain, recent] = await Promise.all([
    db.agentDefinition.findMany({ orderBy: { name: "asc" } }),
    db.delegationSetting.findMany(),
    db.seat.findMany({ orderBy: { name: "asc" } }),
    db.authorityRule.findMany({ orderBy: { label: "asc" } }),
    db.client.findMany({ orderBy: { name: "asc" } }),
    db.allocation.findMany(),
    db.complianceRisk.findMany({ orderBy: { createdAt: "desc" } }),
    db.auditEvent.findMany({ where: { action: { startsWith: "guardrail." } }, orderBy: { seq: "desc" }, take: 20 }),
    verifyChain(),
    db.auditEvent.findMany({ where: { action: { startsWith: "governance." } }, orderBy: { seq: "desc" }, take: 6 }),
  ]);
  const seatName = new Map(seats.map((s) => [s.code, s.name]));
  const cName = new Map(clients.map((c) => [c.id, c.name]));
  const level = (code: string) => delegations.find((d) => d.agentCode === code);

  const tabs = [
    { key: "agentes", label: "Agentes e delegação", count: agents.length },
    { key: "alcadas", label: "Classes e alçadas", count: rules.length },
    { key: "dados", label: "Dados e finalidade", count: clients.length },
    { key: "risco", label: "Risco e salvaguardas", count: risks.filter((r) => r.status !== "mitigado").length },
    ...(canWrite ? [{ key: "novo", label: "Novo assento" }] : []),
  ];

  return (
    <>
      <PageHeader title="Governança" eyebrow="Delegação, alçadas, dados e risco · a única área com escrita humana direta">
        <Link href="/governanca/auditoria" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium hover:border-mint hover:text-mint">
          <ShieldCheck size={14} aria-hidden="true" />
          Auditoria {chain.ok ? "íntegra" : "com quebra"}
        </Link>
      </PageHeader>

      {ok && OK[ok] && <p role="status" className="mb-4 rounded-xl border border-mint/40 bg-mint/10 px-4 py-2.5 text-sm">{OK[ok]}</p>}
      {erro && <p role="alert" className="mb-4 rounded-xl border border-red/40 bg-red/10 px-4 py-2.5 text-sm">{erro}</p>}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Agentes" value={agents.length} hint={`${agents.filter((a) => a.status !== "ativo").length} fora de operação plena`} />
        <Kpi label="Assentos vagos" value={seats.filter((s) => s.status === "vago").length} hint="cobertos pelo substituto" tone="amber" />
        <Kpi label="Riscos abertos" value={risks.filter((r) => r.status !== "mitigado").length} hint={`${risks.filter((r) => r.level === "alto").length} de nível alto`} tone="red" />
        <Kpi label="Trilha de auditoria" value={chain.ok ? "íntegra" : `quebra no #${chain.brokenAt}`} hint={`${chain.count} eventos encadeados`} tone={chain.ok ? "mint" : "red"} />
      </div>

      <Tabs tabs={tabs} active={aba} base="/governanca" />

      {aba === "agentes" && (
        <>
          <p className="mb-3 text-sm text-muted">
            O nível diz quanto o agente faz sozinho. Em qualquer nível, {NEVER_DELEGATED.join(", ")} ficam com um humano.
          </p>
          <DataTable
            rows={agents}
            rowKey={(a) => a.id}
            empty="Nenhum agente cadastrado."
            columns={[
              { key: "a", header: "Agente", cell: (a) => <Link href={`/agentes/${a.code}`} className="hover:text-mint"><p className="font-medium">{a.name}</p><p className="text-xs text-muted">{seatName.get(a.seatCode) ?? a.seatCode}</p></Link> },
              { key: "s", header: "Estado", cell: (a) => <StatusTag tone={a.status === "ativo" ? "mint" : "amber"}>{a.status}</StatusTag> },
              { key: "l", header: "Delegação", cell: (a) => { const d = level(a.code); return <div><p>{DELEGATION_LABEL[d?.level ?? a.defaultDelegation]}</p>{d && <p className="text-xs text-muted">por {d.updatedBy} · {d.reason}</p>}</div>; } },
              {
                key: "c",
                header: "Mudar",
                cell: (a) =>
                  can(person, "delegation.change") ? (
                    <form action={changeDelegationAction} className="flex flex-wrap items-center gap-1.5">
                      <input type="hidden" name="agentCode" value={a.code} />
                      <select name="level" defaultValue={level(a.code)?.level ?? a.defaultDelegation} className={field} aria-label={`Nível de ${a.name}`}>
                        {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>L{n}</option>)}
                      </select>
                      <input name="reason" required minLength={8} placeholder="motivo" className={`${field} w-36`} aria-label="Motivo" />
                      <button className="min-h-8 rounded-lg border border-line px-2.5 text-xs hover:border-mint hover:text-mint">Aplicar</button>
                    </form>
                  ) : (
                    <span className="text-xs text-muted">só sócios e TI</span>
                  ),
              },
            ]}
          />
        </>
      )}

      {aba === "alcadas" && (
        <>
          <p className="mb-3 text-sm text-muted">Quem libera cada ato. Uma mudança aqui vale na próxima liberação; a de cobrança também ajusta o limite do assento Financeiro.</p>
          <div className="grid gap-3 lg:grid-cols-2">
            {rules.map((r) => {
              const approvers = (r.approverSeats as string[]) ?? [];
              return (
                <Panel key={r.id} eyebrow={r.act} title={r.label} accent="violet">
                  <p className="mb-2 text-sm">
                    {approvers.map((s) => seatName.get(s) ?? s).join(", ")}
                    {r.limitCents !== null && <> · até <span className="mono">{brl(r.limitCents)}</span></>}
                  </p>
                  <p className="mb-3 text-xs text-muted">{r.rule} · atualizada em {fmtDate(r.updatedAt)}</p>
                  {can(person, "authority.change") ? (
                    <details>
                      <summary className="cursor-pointer text-xs text-mint">Editar alçada</summary>
                      <form action={updateAuthorityAction} className="mt-3 space-y-2">
                        <input type="hidden" name="act" value={r.act} />
                        <fieldset className="flex flex-wrap gap-1.5">
                          <legend className="label-section mb-1">Assentos que aprovam</legend>
                          {seats.filter((s) => s.status !== "agente").map((s) => (
                            <label key={s.code} className="flex items-center gap-1.5 rounded-lg border border-line px-2 py-1 text-xs">
                              <input type="checkbox" name="seats" value={s.code} defaultChecked={approvers.includes(s.code)} />
                              {s.name}
                            </label>
                          ))}
                        </fieldset>
                        <div className="flex flex-wrap gap-2">
                          <input name="limit" defaultValue={r.limitCents !== null ? String(r.limitCents / 100) : ""} placeholder="limite em R$ (vazio = sem limite)" className={`${field} w-52`} aria-label="Limite" />
                          <input name="rule" defaultValue={r.rule} className={`${field} flex-1`} aria-label="Regra" />
                        </div>
                        <div className="flex gap-2">
                          <input name="reason" required minLength={8} placeholder="motivo da mudança" className={`${field} flex-1`} aria-label="Motivo" />
                          <button className="min-h-8 rounded-lg bg-mint px-3 text-xs font-medium text-ink-950">Salvar</button>
                        </div>
                      </form>
                    </details>
                  ) : (
                    <p className="text-xs text-muted">Só sócios e TI alteram alçadas.</p>
                  )}
                </Panel>
              );
            })}
          </div>
          <h2 className="label-section mb-2 mt-6">Assentos e classes</h2>
          <DataTable
            rows={seats}
            rowKey={(s) => s.id}
            empty="Nenhum assento."
            columns={[
              { key: "n", header: "Assento", cell: (s) => <div><p>{s.name}</p><p className="mono text-xs text-muted">{s.code}</p></div> },
              { key: "c", header: "Classe", cell: (s) => SEAT_CLASS_LABEL[s.class] ?? s.class },
              { key: "l", header: "Alçada", align: "right", cell: (s) => (s.approvalLimitCents ? brl(s.approvalLimitCents) : "—") },
              { key: "d", header: "Delegação padrão", cell: (s) => `L${s.delegationDefault}` },
              { key: "s", header: "Estado", cell: (s) => <StatusTag tone={s.status === "vago" ? "amber" : s.status === "agente" ? "violet" : "mint"}>{s.status}</StatusTag> },
              { key: "b", header: "Substituto", cell: (s) => seats.find((x) => x.id === s.substituteSeatId)?.name ?? "—" },
            ]}
          />
        </>
      )}

      {aba === "dados" && (
        <>
          <p className="mb-3 text-sm text-muted">Finalidade, retenção e regra de compartilhamento de cada cliente, e quais assentos enxergam seus dados. Mudanças passam pela Compliance, na conversa.</p>
          <DataTable
            rows={clients}
            rowKey={(c) => c.id}
            empty="Nenhum cliente."
            columns={[
              { key: "c", header: "Cliente", cell: (c) => <Link href={`/clientes/${c.id}`} className="hover:text-mint">{c.name}</Link> },
              { key: "p", header: "Finalidade", cell: (c) => <span className="text-xs">{c.purpose || "—"}</span> },
              { key: "r", header: "Retenção", cell: (c) => `${c.retentionMonths} meses` },
              { key: "s", header: "Compartilhamento", cell: (c) => <span className="text-xs">{c.sharingRule || "—"}</span> },
              { key: "a", header: "Assentos com acesso", cell: (c) => <span className="text-xs text-muted">{allocations.filter((a) => a.clientId === c.id).map((a) => seatName.get(a.seatCode) ?? a.seatCode).join(", ") || "só sócios"}</span> },
            ]}
          />
        </>
      )}

      {aba === "risco" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <h2 className="label-section mb-2">Riscos de compliance</h2>
            <DataTable
              rows={risks}
              rowKey={(r) => r.id}
              empty="Nenhum risco registrado."
              columns={[
                { key: "t", header: "Risco", cell: (r) => <div><p>{r.title}</p><p className="text-xs text-muted">{cName.get(r.clientId)} · {seatName.get(r.ownerSeat) ?? r.ownerSeat}</p></div> },
                { key: "l", header: "Nível", cell: (r) => <StatusTag tone={riskTone(r.level)}>{r.level}</StatusTag> },
                { key: "s", header: "Estado", cell: (r) => r.status },
              ]}
            />
          </div>
          <div>
            <h2 className="label-section mb-2">Salvaguardas acionadas</h2>
            <DataTable
              rows={guardrailEvents}
              rowKey={(e) => e.id}
              empty="Nenhuma salvaguarda acionada ainda. Rode o cenário D em /demo para ver uma instrução maliciosa ser ignorada."
              columns={[
                { key: "a", header: "Evento", cell: (e) => <div><p className="mono text-xs">{e.action}</p><p className="text-xs text-muted">{e.reason}</p></div> },
                { key: "w", header: "Quando", cell: (e) => <span className="mono text-xs">{fmtDateTime(e.at)}</span> },
              ]}
            />
            <Panel eyebrow="Sempre atrás de portão" title="Ferramentas que exigem liberação" accent="amber" className="mt-4">
              <ul className="space-y-1 text-sm">
                {[...RELEASE_REQUIRED].map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    <Lock size={12} className="text-amber" aria-hidden="true" />
                    <span className="mono">{t}</span>
                    <span className="text-xs text-muted">{TOOL_DESCRIPTION[t]}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      )}

      {aba === "novo" && canWrite && (
        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <Panel eyebrow="Assistente · 3 passos" title="Novo assento com agente" accent="mint">
            <SeatWizard
              seats={seats.filter((s) => s.status !== "vago").map((s) => ({ code: s.code, name: s.name }))}
              classes={Object.entries(SEAT_CLASS_LABEL).map(([value, label]) => ({ value, label }))}
              templates={AGENTS.map((a) => ({ code: a.code, name: a.name, mission: a.mission, tools: a.tools.map((t: ToolName) => ({ name: t, description: TOOL_DESCRIPTION[t], release: RELEASE_REQUIRED.has(t) })) }))}
            />
          </Panel>
          <Panel eyebrow="Últimas mudanças de governança" title="Trilha" accent="violet">
            {recent.length === 0 ? (
              <p className="text-sm text-muted">Nenhuma mudança de governança registrada ainda.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {recent.map((e) => (
                  <li key={e.id} className="border-b border-line pb-2 last:border-0">
                    <p className="mono text-xs text-muted">#{e.seq} · {fmtDateTime(e.at)} · {e.actorName}</p>
                    <p>{e.action.replace("governance.", "")}: {e.reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
