export function brl(cents: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
}

export function brlShort(cents: number): string {
  const v = cents / 100;
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")} mi`;
  if (Math.abs(v) >= 1_000) return `R$ ${Math.round(v / 1_000)} mil`;
  return brl(cents);
}

export const RISK_LABEL: Record<string, string> = { baixo: "baixo", medio: "médio", alto: "alto" };
