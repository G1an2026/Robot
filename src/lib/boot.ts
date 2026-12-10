// Registra handlers de trabalho, continuações e intenções. Importado por toda rota que mexe no fluxo.
import "@/lib/flow/runtime";
import "@/lib/conversation/engine";
import "@/lib/scenarios/finance";
import "@/lib/scenarios/report";
import "@/lib/watchdog";

export const BOOTED = true;
