"use client";

import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { Lock } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { createSeatAction } from "./actions";

interface Template {
  code: string;
  name: string;
  mission: string;
  tools: Array<{ name: string; description: string; release: boolean }>;
}

const DELEGATION = [
  { v: 1, label: "L1 · sugere" },
  { v: 2, label: "L2 · prepara e pede liberação" },
  { v: 3, label: "L3 · executa no bastidor" },
];

const STEPS = ["Assento", "Agente", "Limites"];

function Next({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={disabled || pending} className="min-h-10 rounded-xl bg-mint px-4 text-sm font-medium text-ink-950 disabled:opacity-50">
      {pending ? "Criando…" : "Criar assento e agente"}
    </button>
  );
}

const field = "w-full rounded-lg border border-line bg-ink-950 px-3 py-2 text-sm focus:border-mint focus:outline-none";

/** Assistente de três passos da governança. É a única escrita humana direta do produto, e mesmo ela gera evento e trilha. */
export function SeatWizard({ templates, seats, classes }: { templates: Template[]; seats: Array<{ code: string; name: string }>; classes: Array<{ value: string; label: string }> }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [seatClass, setSeatClass] = useState("especialista");
  const [substitute, setSubstitute] = useState("coordenacao");
  const [template, setTemplate] = useState(templates[0]?.code ?? "");
  const tpl = useMemo(() => templates.find((t) => t.code === template) ?? templates[0], [templates, template]);
  const [tools, setTools] = useState<string[]>(() => (templates[0]?.tools ?? []).filter((t) => !t.release).map((t) => t.name));
  const [agentName, setAgentName] = useState("");
  const [mission, setMission] = useState("");
  const [delegation, setDelegation] = useState(2);
  const [limit, setLimit] = useState("0");
  const [reason, setReason] = useState("");

  const pickTemplate = (c: string) => {
    setTemplate(c);
    const t = templates.find((x) => x.code === c);
    setTools((t?.tools ?? []).filter((x) => !x.release).map((x) => x.name));
  };
  const toggle = (t: string) => setTools((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const ok = [name.trim().length >= 3, tools.length > 0, reason.trim().length >= 8];

  return (
    <form action={createSeatAction} className="space-y-4">
      <ol className="flex gap-2" aria-label="Passos">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              onClick={() => (i <= step || ok.slice(0, i).every(Boolean) ? setStep(i) : undefined)}
              aria-current={i === step ? "step" : undefined}
              className={cn("rounded-full border px-3 py-1 text-xs", i === step ? "border-mint text-mint" : "border-line text-muted")}
            >
              {i + 1}. {s}
            </button>
          </li>
        ))}
      </ol>

      {/* Os três passos ficam no mesmo formulário; os ocultos continuam enviando seus campos. */}
      <div hidden={step !== 0} className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="label-section">Nome do assento</span>
          <input name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Especialista em Agronegócio" className={field} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="label-section">Código (opcional)</span>
          <input name="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="gerado a partir do nome" className={field} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="label-section">Classe</span>
          <select name="seatClass" value={seatClass} onChange={(e) => setSeatClass(e.target.value)} className={field}>
            {classes.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="label-section">Cobre enquanto estiver vago</span>
          <select name="substitute" value={substitute} onChange={(e) => setSubstitute(e.target.value)} className={field}>
            {seats.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-muted sm:col-span-2">O assento nasce vago. Até alguém ocupá-lo, as liberações vão para o assento substituto.</p>
      </div>

      <div hidden={step !== 1} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="label-section">Agente modelo</span>
            <select name="template" value={template} onChange={(e) => pickTemplate(e.target.value)} className={field}>
              {templates.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="label-section">Nome do agente</span>
            <input name="agentName" value={agentName} onChange={(e) => setAgentName(e.target.value)} placeholder={name || "igual ao assento"} className={field} />
          </label>
        </div>
        <label className="block space-y-1 text-sm">
          <span className="label-section">Missão</span>
          <textarea name="mission" value={mission} onChange={(e) => setMission(e.target.value)} rows={2} placeholder={tpl?.mission} className={field} />
        </label>
        <fieldset>
          <legend className="label-section mb-2">Ferramentas (só as do modelo; o catálogo não cresce aqui)</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {tpl?.tools.map((t) => (
              <label key={t.name} className="flex items-start gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                <input type="checkbox" name="tools" value={t.name} checked={tools.includes(t.name)} onChange={() => toggle(t.name)} className="mt-1 accent-[var(--color-mint)]" />
                <span>
                  <span className="mono">{t.name}</span>
                  {t.release && (
                    <span className="ml-1.5 inline-flex items-center gap-1 text-xs text-amber">
                      <Lock size={11} aria-hidden="true" /> exige liberação
                    </span>
                  )}
                  <span className="block text-xs text-muted">{t.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div hidden={step !== 2} className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="label-section">Delegação inicial</span>
          <select name="delegation" value={delegation} onChange={(e) => setDelegation(Number(e.target.value))} className={field}>
            {DELEGATION.map((d) => (
              <option key={d.v} value={d.v}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="label-section">Alçada de aprovação (R$)</span>
          <input name="limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} className={field} />
        </label>
        <label className="space-y-1 text-sm sm:col-span-2">
          <span className="label-section">Motivo (fica na auditoria)</span>
          <input name="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: Nova carteira de agronegócio a partir de janeiro" className={field} />
        </label>
        <p className="text-xs text-muted sm:col-span-2">
          O agente começa em modo assistido. Enviar, assinar, protocolar e decidir continuam atrás de um ato humano em qualquer nível.
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
        <button type="button" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0} className="min-h-10 rounded-xl border border-line px-4 text-sm disabled:opacity-40">
          Voltar
        </button>
        {step < 2 ? (
          <button type="button" onClick={() => setStep((s) => s + 1)} disabled={!ok[step]} className="min-h-10 rounded-xl bg-mint px-4 text-sm font-medium text-ink-950 disabled:opacity-50">
            Continuar
          </button>
        ) : (
          <Next disabled={!ok.every(Boolean)} />
        )}
      </div>
    </form>
  );
}
