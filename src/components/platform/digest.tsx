import type { PanelDigest } from "@prisma/client";
import { agentName } from "@/lib/agents/definitions";
import { fmtDateTime } from "@/lib/format";

/** Bloco escrito por agente (PanelDigest): autor, hora e versão. */
export function DigestBody({ digest, fallback }: { digest: PanelDigest | null; fallback: string }) {
  if (!digest) return <p className="text-sm text-muted">{fallback}</p>;
  return (
    <div>
      <p className="whitespace-pre-line text-[15px] leading-relaxed">{digest.body}</p>
      <p className="mono mt-2 text-muted">
        escrito por {agentName(digest.authorAgent)} · {fmtDateTime(digest.at)} · v{digest.version}
      </p>
    </div>
  );
}
