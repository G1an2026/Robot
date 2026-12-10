import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  align?: "right";
}

/** Tabela densa de leitura. Sem edição: a ação de cada linha é falar com o agente. */
export function DataTable<T>({ rows, columns, rowKey, empty, highlight }: { rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; empty: string; highlight?: (r: T) => boolean }) {
  if (rows.length === 0) return <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{empty}</p>;
  return (
    <div className="scroll-thin overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[520px] border-collapse text-sm">
        <thead className="bg-ink-900">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cn("label-section whitespace-nowrap px-3 py-2.5 text-left", c.align === "right" && "text-right", c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} className={cn("border-t border-line align-top", highlight?.(r) && "bg-amber/5")}>
              {columns.map((c) => (
                <td key={c.key} className={cn("px-3 py-2.5", c.align === "right" && "text-right tabular-nums", c.className)}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PageHeader({ title, eyebrow, children }: { title: string; eyebrow?: string; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && <p className="label-section mb-1">{eyebrow}</p>}
        <h1 className="font-serif text-3xl font-medium">{title}</h1>
      </div>
      {children}
    </header>
  );
}

export function Kpi({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: "red" | "amber" | "mint" }) {
  return (
    <div className="rounded-xl border border-line bg-ink-900 px-4 py-3">
      <p className="label-section">{label}</p>
      <p className={cn("mt-1 font-serif text-2xl", tone === "red" && "text-red", tone === "amber" && "text-amber", tone === "mint" && "text-mint")}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Tabs({ tabs, active, base }: { tabs: Array<{ key: string; label: string; count?: number }>; active: string; base: string }) {
  return (
    <nav className="scroll-thin mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Abas">
      {tabs.map((t) => (
        <a
          key={t.key}
          href={`${base}${base.includes("?") ? "&" : "?"}aba=${t.key}`}
          aria-current={t.key === active ? "page" : undefined}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm", t.key === active ? "border-mint text-text" : "border-transparent text-muted hover:text-text")}
        >
          {t.label}
          {t.count !== undefined && <span className="mono ml-1.5 text-muted">{t.count}</span>}
        </a>
      ))}
    </nav>
  );
}
