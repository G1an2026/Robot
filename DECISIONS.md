# Decisões

Escolhas tomadas durante a construção, com o motivo. Uma linha por decisão; a fase aparece entre colchetes.

- [0] A raiz do repositório é a raiz do projeto. O briefing completo vive em `docs/briefing.md`; o `CLAUDE.md` é curto e aponta para ele, para não carregar o documento inteiro a cada sessão.
- [0] Fontes Fraunces, Inter e JetBrains Mono vêm de pacotes `@fontsource` locais, não do Google Fonts: o build e a demonstração não dependem de rede.
- [0] A "foto de escritório à noite" de `/entrar` é uma ilustração em SVG gerada no código, pela mesma razão e para não usar imagem de terceiros.
- [0] Componentes de interface escritos à mão em `src/components/ui` (botão, avatar, etiqueta, cartão) no lugar do gerador do shadcn/ui: são poucos, seguem a paleta da seção 11 e evitam dependências extras.
