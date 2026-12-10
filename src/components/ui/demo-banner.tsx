/** Faixa permanente de demonstração. Não fecha. */
export function DemoBanner() {
  return (
    <div
      role="note"
      className="sticky top-0 z-50 flex h-6 items-center justify-center border-b border-amber/30 bg-amber/10 text-[11px] font-semibold tracking-[0.12em] text-amber"
    >
      DEMO · FICTÍCIO · dados simulados
    </div>
  );
}
