# Escritório Inteligente

A especificação completa do produto está em `docs/briefing.md`. Leia antes de mudar qualquer regra.

Regras que não se negociam:
1. A interface é a conversa. Plataforma é consulta; não há formulário de dado operacional.
2. O agente executa, o humano libera. Toda decisão humana passa por `decide()` em `src/lib/approvals.ts`; o ciclo da etapa vive em `src/lib/flow/runtime.ts`
   e por ferramentas com `requiresRelease` em `src/lib/agents/tools.ts`.
3. Toda escrita passa por `tools.ts` ou `audit()`, com autor, motivo e trilha encadeada.

Comandos: `npm run setup`, `npm run dev`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm test`, `npm run test:e2e`.
Decisões tomadas durante a construção: `DECISIONS.md`.
