"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Uma série por gráfico: sem legenda, título diz o que mostra, grade e eixos recessivos, tooltip ao passar o mouse.

const AXIS = { stroke: "#25304A", tick: { fill: "#98A2B8", fontSize: 11 }, tickLine: false } as const;
const VIOLET = "#8C7BF5";

function money(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")} mi`;
  return `R$ ${Math.round(v / 1_000)} mil`;
}

/** Eixo: rótulo curto, sem quebra de linha. */
function tick(v: number): string {
  return Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1).replace(".", ",")} mi` : `${Math.round(v / 1_000)} mil`;
}

function TipBox({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-line bg-ink-800 px-3 py-2 text-xs shadow-xl">
      <p className="text-muted">{label}</p>
      <p className="font-semibold text-text">{value}</p>
      {note && <p className="text-muted">{note}</p>}
    </div>
  );
}

export function CashChart({ data, height = 220 }: { data: Array<{ week: string; balance: number; inflow: number; outflow: number }>; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label={`Saldo projetado por semana, de ${money(data[0]?.balance ?? 0)} a ${money(data.at(-1)?.balance ?? 0)}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
          <CartesianGrid stroke="#25304A" strokeOpacity={0.5} vertical={false} />
          <XAxis dataKey="week" {...AXIS} interval="preserveStartEnd" minTickGap={24} />
          <YAxis {...AXIS} axisLine={false} width={52} tickFormatter={tick} domain={["auto", "auto"]} />
          <Tooltip
            cursor={{ stroke: "#98A2B8", strokeDasharray: "3 3" }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as { balance: number; inflow: number; outflow: number };
              return <TipBox label={`Semana de ${label}`} value={`Saldo ${money(p.balance)}`} note={`entra ${money(p.inflow)} · sai ${money(p.outflow)}`} />;
            }}
          />
          <Line type="monotone" dataKey="balance" stroke={VIOLET} strokeWidth={2} dot={false} isAnimationActive={false} activeDot={{ r: 5, stroke: "#0E1424", strokeWidth: 2 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BucketChart({ data, height = 200, unit = "money" }: { data: Array<{ label: string; value: number; note?: string }>; height?: number; unit?: "money" | "count" }) {
  const fmt = (v: number) => (unit === "money" ? money(v) : String(v));
  const axisFmt = (v: number) => (unit === "money" ? tick(v) : String(v));
  return (
    <div style={{ height }} role="img" aria-label={data.map((d) => `${d.label}: ${fmt(d.value)}`).join("; ")}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid stroke="#25304A" strokeOpacity={0.5} vertical={false} />
          <XAxis dataKey="label" {...AXIS} />
          <YAxis {...AXIS} axisLine={false} width={unit === "money" ? 52 : 32} tickFormatter={axisFmt} allowDecimals={false} />
          <Tooltip cursor={{ fill: "#172034" }} content={({ active, payload }) => (active && payload?.length ? <TipBox label={String((payload[0].payload as { label: string }).label)} value={fmt(Number(payload[0].value))} note={(payload[0].payload as { note?: string }).note} /> : null)} />
          <Bar dataKey="value" isAnimationActive={false} fill={VIOLET} radius={[4, 4, 0, 0]} maxBarSize={56} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
