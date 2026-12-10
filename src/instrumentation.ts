// Monitor da demonstração: varre o estado a cada 30 segundos (em uso real seriam 5 minutos).
// O código do monitor só é carregado no servidor Node (padrão do Next para instrumentação).
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}
