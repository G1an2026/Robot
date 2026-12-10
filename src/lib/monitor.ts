import { pump } from "@/lib/jobs";
import { releaseHeld } from "@/lib/conversation/outbox";
import { resumeDuePauses } from "@/lib/flow/runtime";
import { scan } from "@/lib/watchdog";

// Monitor contínuo (seções 5.6 e 6.7). Varre trabalhos vencidos, mensagens retidas, pausas que acabaram
// e as condições do escritório que viram pedido de agente (FollowUp).
export async function tick(): Promise<{ jobs: number; released: number; resumed: number; followUps: number; closed: number }> {
  const jobs = await pump();
  const released = await releaseHeld();
  const resumed = await resumeDuePauses();
  const { created, closed } = await scan();
  return { jobs, released, resumed, followUps: created, closed };
}
