# Decisões

Escolhas tomadas durante a construção, com o motivo. Uma linha por decisão; a fase aparece entre colchetes.

- [0] A raiz do repositório é a raiz do projeto. O briefing completo vive em `docs/briefing.md`; o `CLAUDE.md` é curto e aponta para ele, para não carregar o documento inteiro a cada sessão.
- [0] Fontes Fraunces, Inter e JetBrains Mono vêm de pacotes `@fontsource` locais, não do Google Fonts: o build e a demonstração não dependem de rede.
- [0] A "foto de escritório à noite" de `/entrar` é uma ilustração em SVG gerada no código, pela mesma razão e para não usar imagem de terceiros.
- [0] Componentes de interface escritos à mão em `src/components/ui` (botão, avatar, etiqueta, cartão) no lugar do gerador do shadcn/ui: são poucos, seguem a paleta da seção 11 e evitam dependências extras.
- [1] Enums ficam em `src/lib/domain.ts` como uniões de texto; o SQLite guarda `String`. Prisma com SQLite não oferece enum nativo, e assim o domínio tem uma única fonte de verdade.
- [1] Ids das linhas semeadas são fixos (`person_rafael`, `matter_EI-2026-0142`); linhas criadas em operação usam `cuid()`. O seed fica determinístico e os testes podem referenciar registros.
- [1] Relógio da demonstração: agora = DEMO_NOW + tempo real desde o reinício + minutos simulados de trabalho dos agentes. Com `DEMO_SPEED=0` o tempo real não conta (testes). Os horários do roteiro A (10:42…) viram deslocamentos a partir da injeção, porque o relógio parte de 14:00.
- [1] Tabelas além da seção 9: `Allocation` (segregação por cliente), `AuthorityRule` (matriz de alçadas editável), `Job` (trabalho agendado que sobrevive a reinício, no lugar de fila externa), `EventLog` (eventos da seção 6.4), `Appointment`, `Absence` e `ComplianceRisk` (telas de agenda, pessoas e risco).
- [1] Artefatos são versionados por linha: cada versão é um registro com o mesmo `lineage`. A aprovação aponta para o id da versão, e é isso que faz "aprovar a versão 2" ser verificável.
- [1] As demandas 0142, 0143 e 0144 nascem no estado da tabela 7.1. Rodar os cenários A, B ou D reinicia a demanda correspondente a partir da entrada, com evento de auditoria; assim o painel nasce completo e o roteiro continua reproduzível.
- [1] O estado inicial não deixa pedido pendente para o Rafael (protagonista do cenário A). Pedidos semeados ficam com Helena, Camila e Clara, nos assentos vagos e na carga da equipe.
- [2] A conversa de cada pessoa só recebe escrita dela mesma. Sócio, Coordenação e Administração do sistema leem as conversas dos outros em modo supervisão, sem botão ativo: o portão é nominal.
- [2] A cobertura (assento vago ou titular ausente) é calculada a partir de `substituteSeatId` e entra em `can()`, de modo que o substituto decide pelo assento coberto sem regra especial espalhada.
- [2] Toda gravação de auditoria passa por uma fila em memória do processo, para que `seq` e `prevHash` formem uma cadeia contínua mesmo com ações simultâneas. Não há transação interativa no app, para evitar bloqueio do SQLite.
