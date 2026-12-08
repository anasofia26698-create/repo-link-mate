# Fluxo de Caixa — instruções para o Claude

Site de fluxo de caixa e compras (TanStack Start + React 19 + Drizzle + Postgres/Supabase), gerado no Lovable. Repositório: `anasofia26698-create/repo-link-mate`. Idioma das conversas, issues e comentários: português.

## Regras que não podem ser quebradas

- **Nunca** fazer `git push --force`, `rebase`, `amend` ou `squash` em commits que já foram enviados. O histórico é sincronizado com o Lovable.
- Push para `main` sincroniza com o Lovable e aparece no editor. Só enviar código que passa em `npm run lint` e `npm run build`.
- **Nunca** commitar `.env` nem colocar segredos, senhas ou tokens em issues, PRs, commits ou comentários. O repositório é **público**.
- A senha da área de Metas é validada no servidor. Não gravar, logar nem exibir senhas em nenhum lugar.
- Migrações em `drizzle/migrations/` são históricas. Nunca editar uma migração já existente; criar uma nova.
- Não executar ações que mexem em dinheiro, pagamentos ou confirmações reais de compra a partir de automações.

## Comandos úteis

```sh
npm i             # instalar dependências (o projeto tem bun.lock; não commitar package-lock.json)
npm run dev       # servidor de desenvolvimento (vite dev)
npm run build     # build de produção
npm run lint      # eslint
npm run format    # prettier
bun install --frozen-lockfile   # o que o CI usa
bunx tsc --noEmit               # tipos
bunx vitest run                 # testes (75 passando no último check)
```

O CI (`.github/workflows/ci.yml`) roda tsc, vitest e build. Lint não está no CI.

## Regras de negócio que a revisão deve checar

Estão em `AGENTS.md`. Resumo do que mais importa em revisões:
- Simulador e servidor usam as mesmas regras compartilhadas de validação de data, parcelas e orçamento.
- Confirmações usam transação com lock no banco e gravam fluxo de caixa, pagamentos e auditoria juntos. Não quebrar essa atomicidade.
- `daily_sales` e a função `flow_day_goal` precisam ficar em sincronia com `simulationRules`.
- Dashboard de compras usa só dados persistidos no servidor, nunca dados locais do navegador.

## Dados que alimentam o site

- **Fluxo de caixa** (aba Importar Planilha): XLSX, primeira aba, com coluna de data e coluna "Débito" (crédito e saldo são opcionais). A importação **substitui** só os débitos importados (`replaceImportedEntries`) e **mantém** os lançamentos manuais. Não pede senha.
- **Comprador** (aba Comprador): XLSX com coluna de vencimento (contém "venc") e uma coluna por comprador (Marcelo, Suellen, Maurício). A importação **substitui** os pagamentos dos compradores (`replaceBuyerPayments`) e **exige** a senha de acesso. Linhas com "Total" ou sem data são ignoradas.
- **Origem:** painel Contas a Pagar do MySeer (`sistema.myseer.io/paineis20/ContasaPagar`), exportado em XLSX no estilo Analítico. A aba COMPRADOR exporta a tabela "Contas a Pagar" com vencimento e uma coluna por comprador.
- **Automação diária planejada:** script no Windows, agendado para 08:30, usando um perfil de navegador já logado no MySeer. A senha de acesso do site fica em variável de ambiente local, nunca no repositório, no chat ou em logs. Ainda não está ativa.

## Precisão dos números

- Valores são guardados em centavos inteiros no banco. Converter texto BRL com as funções existentes, nunca com aritmética de ponto flutuante na persistência.
- As participações dos compradores precisam somar 100%. Hoje são 40,60 / 32,54 / 26,86 para dez/2026 em diante.
- Um mês só é "não cadastrado" depois que a consulta de orçamentos terminou (`isPending` falso). Mostrar zeros durante o carregamento confunde a leitura.
- Antes de afirmar um número no site, conferir a fonte: banco (`query_database`), resposta do servidor e tela. As três podem divergir durante o carregamento.

## Estado atual e pendências (dez/2026)

- Design aprovado e mesclado (PR #11). Carregamento do Fluxo corrigido (PR #14).
- Pendentes: PR #8 (validação de senha no servidor com `ACCESS_PASSWORD`), PR #13 (atualização de dependências), `xlsx` com vulnerabilidade alta sem correção, `.env` versionado (decisão em aberto), R$ 142.495,87 em débitos sem comprador (mês ainda não definido).

## Fluxo de trabalho

1. Ler a issue ou o PR completo antes de agir.
2. Criar branch a partir de `main` com prefixo `claude/`.
3. Commits pequenos, com mensagem em português descrevendo o porquê.
4. Antes de abrir PR: `npm run lint` e `npm run build` precisam passar.
5. Toda ação pública (comentar, aplicar label, fechar issue, abrir PR) só depois de confirmação do usuário.
