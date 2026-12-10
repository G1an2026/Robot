import { TZDate } from "@date-fns/tz";
import { format, formatDistanceStrict } from "date-fns";
import { ptBR } from "date-fns/locale";

const TZ = "America/Sao_Paulo";

function tz(d: Date | string | number): TZDate {
  return new TZDate(new Date(d), TZ);
}

export function fmtTime(d: Date | string): string {
  return format(tz(d), "HH:mm");
}

export function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "sem data";
  return format(tz(d), "dd/MM/yyyy");
}

export function fmtDateShort(d: Date | string): string {
  return format(tz(d), "dd/MM");
}

export function fmtDateTime(d: Date | string): string {
  return format(tz(d), "dd/MM/yyyy HH:mm");
}

export function fmtDayLabel(d: Date | string, today: Date): string {
  const a = format(tz(d), "yyyy-MM-dd");
  const b = format(tz(today), "yyyy-MM-dd");
  if (a === b) return "Hoje";
  const y = format(tz(new Date(today.getTime() - 86_400_000)), "yyyy-MM-dd");
  if (a === y) return "Ontem";
  return format(tz(d), "EEEE, dd 'de' MMMM", { locale: ptBR });
}

export function fmtRelative(d: Date | string, base: Date): string {
  return formatDistanceStrict(new Date(d), base, { locale: ptBR, addSuffix: true });
}

export function localHour(d: Date): number {
  return Number(format(tz(d), "H"));
}

export function fmtMonth(d: Date | string): string {
  return format(tz(d), "MMM/yy", { locale: ptBR });
}
