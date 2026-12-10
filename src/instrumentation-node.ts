import "@/lib/boot";
import { tick } from "@/lib/monitor";

// Nunca durante o build e nunca nos testes (que chamam tick() direto).
const g = globalThis as unknown as { __monitorTimer?: ReturnType<typeof setInterval> };
const disabled = process.env.NEXT_PHASE === "phase-production-build" || process.env.DEMO_SPEED === "0" || process.env.MONITOR === "off";

async function run() {
  try {
    await tick();
  } catch (err) {
    console.error("[monitor]", err instanceof Error ? err.message : err);
  }
}

if (!disabled && !g.__monitorTimer) {
  const interval = Number(process.env.MONITOR_INTERVAL_MS ?? 30_000);
  g.__monitorTimer = setInterval(() => void run(), interval);
  setTimeout(() => void run(), 4_000);
}
