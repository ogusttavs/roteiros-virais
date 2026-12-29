# Klaki (Roteiros Virais): o que os agentes precisam saber

- **Produto:** pesquisa de vídeos virais e roteiro diário com IA para donos de pequenos negócios, com edição de vídeo.
- **Onde está o estado:** este repositório é o código (`CLAUDE.md` daqui é só sobre código). Regras do projeto, plano e histórico ficam fora deste repositório, na pasta do projeto `roteiros-virais/` (a pasta do projeto ao lado deste repositório): `CLAUDE.md`, `TODO.md`, `TAREFAS.md`, `HISTORICO.md` (decisões), `PROXIMO.md`, `FLUXO.md`, `estrategia/plano-de-execucao.md`. Quando o `CLAUDE.md` daqui disser `../`, é essa pasta. Se ela não existir na máquina, pergunte ao Gustavo.
- **Stack fechada:** TypeScript, Node 24, Next.js 15, React 19, CSS Modules com tokens, Postgres 16, Drizzle, pg-boss, better-auth, SDK da Anthropic, Groq, Apify, YouTube Data API, Resend, pino, Sentry, Vitest, Playwright, Docker Compose. Nada além disso sem decisão registrada.
- **Portão de qualidade:** `npm run lint && npm run typecheck && npm run test && npm run checar-texto && npm run checar-admin-protegido && npm run build`; `npm run test:e2e` para fluxo de tela.
- **Antes de mexer em schema de roteiro:** `npm run medir:gramatica` (custa centavos).
- **Dados sensíveis:** contas de clientes, pagamentos (Stripe), vídeos enviados pelos clientes.
- **Produção:** Deploy só por `deploy/deploy.sh <sha>` com o ok do Gustavo; ensaio antes (`deploy/ensaio/ensaiar.sh`).
- **Papéis (desde 09/12/2026):** o Arquiteto é a sessão central (antes "Roteiros Central"); os filhos substituem os executores Sonnet. O Fable segue como revisão final adversária, agora no agente `revisor`: só em mudança de dinheiro, banco, autenticação ou dado de cliente, e antes de produção.
- **O que vence quando o `CLAUDE.md` diz outra coisa:** push e "uma etapa por sessão e pare" valem para o Arquiteto, nunca para os filhos (filho não faz push). Deploy segue a regra mais restrita: só com o ok do Gustavo, mesmo onde o histórico diz que o Fable sobe sem pedir.
- **Arquivos de estado:** `TODO.md`, `TAREFAS.md`, `HISTORICO.md` ficam fora do repositório: o Arquiteto atualiza direto na pasta do projeto, fora do PR.
- **Design:** `roteiros-virais/estrategia/brief-frontend.md` e os componentes de `src/ui/`.
- **Commits:** em português, PR "etapa N: nome" com squash, como manda o `CLAUDE.md`.
- **Repositório público:** nada de dado de cliente, segredo ou caminho de servidor em arquivo commitado.
