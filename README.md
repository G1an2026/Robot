# Escritório Inteligente · MVP de demonstração

Cada função do escritório é um assento ocupado por uma pessoa e apoiado por um agente. A interface é a conversa:
o agente prepara, pergunta em uma frase com até três botões, e só executa depois de um ato humano registrado.
A plataforma (ERP/CRM) é leitura e supervisão do que os agentes escreveram.

> **Tudo aqui é fictício.** Escritório, pessoas, clientes, processos, valores e e-mails são inventados
> e marcados como DEMO na tela. Nenhuma integração real é chamada no modo padrão.

A especificação do produto está em [`docs/briefing.md`](docs/briefing.md); as decisões tomadas durante a construção, em [`DECISIONS.md`](DECISIONS.md).

## Como rodar

Requisitos: Node 20 ou mais novo.

```bash
npm install
npm run setup   # cria o .env (se faltar), o banco SQLite e o seed do escritório
npm run dev     # http://localhost:3000
```

Abra `http://localhost:3000`, escolha um assento em **Entrar** (sem senha; o acesso vai para a auditoria)
ou vá direto a **`/demo`**, a página do apresentador.

| Comando | O que faz |
| --- | --- |
| `npm run setup` | `.env` a partir do `.env.example`, `prisma db push`, seed |
| `npm run dev` | servidor de desenvolvimento, com o monitor contínuo ligado |
| `npm run typecheck` / `npm run lint` | TypeScript estrito e ESLint sem avisos |
| `npm test` | Vitest: fluxo A, cenários B–F, monitor, RBAC, salvaguardas, governança, conversa (banco próprio `test.db`, relógio congelado) |
| `npm run test:e2e` | Playwright contra um build de produção com banco próprio (`e2e.db`) |
| `npm run build` | build de produção (nenhuma chamada de modelo durante o build) |

Variáveis em `.env.example`. As principais:

- `LLM_MODE=fixture` (padrão): os agentes usam respostas determinísticas, sem rede. Com `LLM_MODE=anthropic` e `ANTHROPIC_API_KEY`, `src/lib/agents/llm.ts` chama o modelo no servidor, com fallback de recusa no lado do servidor (`fallbacks: "default"`) e, se ainda assim falhar, volta ao fixture. A chave nunca vai ao navegador.
- `WHATSAPP_MODE=mock` (padrão): mensagens de saída vão para a tabela `OutboxMessage`. O webhook e o cliente da Cloud API existem, mas só são usados com `cloud`.
- `DEMO_SPEED`: velocidade do relógio simulado (o dia da demonstração é 10/12/2026, 14h). `0` congela e roda tudo na hora (testes).
- `MONITOR=off` desliga o monitor contínuo; `MONITOR_INTERVAL_MS` muda o intervalo (30 s).

## O que existe

- **Conversa** (`/conversas`): uma por pessoa, com bolhas por agente, cartões, documentos com versões, fila de "um pedido por vez", silêncio fora do horário e pausa. Texto livre vira intenção (liberar, ajustar, pausar, passar para alguém, trocar prazo, preparar cobranças, "por quê?").
- **Fluxo com portões** (`src/lib/flow/runtime.ts`): receber, triar, organizar, pesquisar, produzir, revisar, validar. Cada etapa só avança com liberação humana quando o portão pede; toda decisão passa por `decide()` em `src/lib/approvals.ts`.
- **Ferramentas com allowlist** (`src/lib/agents/tools.ts`): o catálogo não tem assinar, protocolar nem decidir. Enviar e-mail, alterar prazo, publicar relatório, enviar ao sistema do cliente, emitir cobrança e propor padrão exigem aprovação concedida por uma pessoa.
- **Auditoria encadeada por hash**: toda escrita tem autor, motivo, antes e depois. `/governanca/auditoria` verifica a cadeia inteira.
- **Plataforma** (leitura): painel, demandas, clientes, contratos, CRM, tarefas, financeiro, pessoas, memória, agentes (organograma e ao vivo) e governança. A única ação é "Falar com o agente", que abre a conversa com a ordem escrita.
- **Governança** (`/governanca`): delegação L0–L4 por agente, matriz de alçadas editável, dados e finalidade por cliente, riscos e salvaguardas acionadas, e o assistente de três passos para criar assento e agente. É a única escrita humana direta, e mesmo ela exige motivo e gera evento e trilha.
- **Monitor contínuo**: prazos em 72 h, pedidos parados (lembrete em 2 h, escala em 8 h), SLA estourado, contratos com aviso em 90 dias, faturas vencidas, clientes sem contato, padrões recém-aprovados e relatório mensal.
- **Portal do cliente** (`/portal`): demandas em linguagem do cliente, relatórios publicados, documentos compartilhados e comunicações enviadas. Nunca custo, rascunho ou nome de agente.
- **Seis cenários** (`/demo`): A revisão contratual, B notificação trabalhista, C cobranças com alçada, D contrato com instrução maliciosa, E relatório mensal ao cliente, F troca de prazo por texto.

## O que é simulado

- Caixa de e-mail, PJe, sistemas de clientes, agenda e pesquisa jurídica: tabelas locais e corpus fictício marcado DEMO.
- WhatsApp: modo mock por padrão.
- Modelo de linguagem: fixtures determinísticos por padrão.
- Tempo: relógio de demonstração acelerado, com controle em `/demo`.
- Login: escolha de assento sem senha, com cookie assinado e registro na auditoria.

## Demonstração em 7 minutos

Em `/demo`, clique em **Reiniciar demonstração** e siga o roteiro da própria página:

1. **0:00** Cenário A como Rafael: o Xerife leu o e-mail do cliente e pede para seguir. *Pode seguir* e *Confirmar*.
2. **1:30** Na pesquisa, *Focar no aviso*; abra o dossiê e mostre as fontes.
3. **2:30** Escreva "deixa a nota mais formal": nova versão e novo pedido.
4. **3:30** *Aprovar e enviar*; em *Ver envio*, quem liberou, a versão e a hora.
5. **4:15** *Modo plataforma*: demanda, prazo e relatório mudaram porque o agente escreveu.
6. **5:00** Cenário F como Helena: "antecipar o aviso para 15/03" e *Confirmar*.
7. **5:45** Cenário C como Paulo: *Preparar cobranças*; duas sobem para Helena pela alçada.
8. **6:30** Avance o relógio 2 h e rode o monitor: o lembrete aparece. Feche no portal da Aurora (cenário E) e em `/governanca/auditoria`, com a cadeia íntegra.

## Estrutura

```
src/lib/approvals.ts        portão único de decisão humana
src/lib/flow/runtime.ts     ciclo das etapas
src/lib/agents/             definições, ferramentas, cliente do modelo
src/lib/conversation/       interpretador, motor e regras de saída
src/lib/scenarios/          roteiros A–F, cobranças, relatório mensal
src/lib/watchdog.ts         monitor contínuo
src/lib/governance.ts       delegação, alçadas, novo assento
src/app/                    conversa, plataforma, portal, /demo, API
tests/, e2e/                Vitest e Playwright
```
