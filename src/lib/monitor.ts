import { pump } from "@/lib/jobs";
import { releaseHeld } from "@/lib/conversation/outbox";
import { resumeDuePauses } from "@/lib/flow/runtime";

// Monitor contínuo (seção 5.6). Varre trabalhos vencidos, mensagens retidas e pausas que acabaram.
export async function tick(): Promise<{ jobs: number; released: number; resumed: number }> {
  const jobs = await pump();
  const released = await releaseHeld();
  const resumed = await resumeDuePauses();
  return { jobs, released, resumed };
}
