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
- [3] `decide()` vive em `src/lib/approvals.ts`, não no runtime do fluxo: aprovações nascem também fora do fluxo (prazo pela conversa, cobranças, pedidos assistidos). Cada origem registra uma continuação nomeada; o runtime do fluxo é só uma delas (`flow.step`).
- [3] O interpretador de texto livre é determinístico (regras e palavras-chave). O modelo só entra como reserva quando o texto não casa com nenhuma regra e `LLM_MODE=anthropic`; botões e fluxo nunca dependem dele.
- [3] "Ajustar" sem texto põe a conversa em modo de ajuste (`awaitingInput`): a próxima frase é a instrução. Assim o botão funciona igual no WhatsApp, que não tem campo de texto no botão.
- [3] Mensagem que nasce como consequência direta de um ato da própria pessoa (`continuation`) não entra na fila de um pedido por vez nem fica retida por horário. Sem isso, cada "Pode seguir" travaria a conversa atrás de si mesmo.
- [3] O canal web e o WhatsApp usam o mesmo motor e as mesmas regras de mensagem (900 caracteres, até três botões de até 20). No modo simulado o envio grava em `OutboxMessage` com `wamid.DEMO.*`; no modo nuvem, o id do botão é `mensagem:ação` e o webhook resolve pela mesma rota de decisão.
- [3] SSE com buffer em memória de 200 eventos por tópico e reconexão por `Last-Event-ID`. Processo único: suficiente para a demonstração local.
- [4] O roteiro de cada cenário é dado declarativo (`src/lib/scenarios`): falas, botões, artefatos, tempos simulados e efeitos. O runtime executa o roteiro; o modelo, quando ligado, só reescreve a fala, e a reescrita é descartada se passar de 900 caracteres.
- [4] Etapas sem roteiro de cenário usam uma etapa genérica (pedir liberação do entregável), para que os outros fluxos do catálogo também rodem até o fim.
- [4] Um ajuste pedido na validação final gera versão nova do artefato e a aprovação passa a apontar para ela. Aprovar um pedido cuja versão ficou para trás expira o pedido e reabre a validação na versão atual.
- [5] Segurar uma bolha (ou o botão "•••", para teclado e mouse) abre copiar, ver fontes e "por que você fez isso". A pergunta sai como texto na conversa, com o código da demanda, e cai no mesmo interpretador.
- [5] Clipe e microfone são simulados, mas fazem algo: o clipe envia um arquivo fictício que o Intake registra e vincula à demanda em foco; o microfone "dita" uma ordem curta no campo, coerente com o pedido aberto.
- [5] Na leitura do documento, "Aprovar e enviar" só aparece na versão atual e quando há pedido aberto que cobre o documento; fica bloqueado enquanto houver texto de ajuste escrito e não enviado.
- [5] A lista mostra a conversa da própria pessoa e, para Sócio, Coordenação e Administração do sistema, as dos outros em supervisão. A atualização ao vivo da lista só avisa qual conversa mudou; o conteúdo vem pela rota com permissão.
- [6] "Falar com o agente" é um link para `/falar?texto=…`, que abre a conversa da própria pessoa com a ordem escrita no campo. A plataforma não tem nenhum botão que grave dado operacional.
- [6] Os campos `ownerSeatId` e `assigneeSeatId` guardam o código do assento (`advogado`), não o id da linha: leitura direta no seed, nos agentes e nas telas.
- [6] A carga da equipe é estimada como 9 horas por tarefa aberta mais as horas lançadas na semana, sobre 40 horas. É uma visão, não fonte de verdade; o texto de alerta vem do agente de Pessoas.
- [6] Gráficos de série única (caixa, aging) não têm legenda; o título diz o que mostram e o tooltip dá o valor. Violeta foi validado contra a superfície escura. Sem animação, para leitura imediata e para respeitar movimento reduzido.
- [6] Agentes e Governança entram no menu só na fase 8, junto com as telas, para não haver link sem destino.
