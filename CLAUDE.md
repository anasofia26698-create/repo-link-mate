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
```

## Regras de negócio que a revisão deve checar

Estão em `AGENTS.md`. Resumo do que mais importa em revisões:
- Simulador e servidor usam as mesmas regras compartilhadas de validação de data, parcelas e orçamento.
- Confirmações usam transação com lock no banco e gravam fluxo de caixa, pagamentos e auditoria juntos. Não quebrar essa atomicidade.
- `daily_sales` e a função `flow_day_goal` precisam ficar em sincronia com `simulationRules`.
- Dashboard de compras usa só dados persistidos no servidor, nunca dados locais do navegador.

## Fluxo de trabalho

1. Ler a issue ou o PR completo antes de agir.
2. Criar branch a partir de `main` com prefixo `claude/`.
3. Commits pequenos, com mensagem em português descrevendo o porquê.
4. Antes de abrir PR: `npm run lint` e `npm run build` precisam passar.
5. Toda ação pública (comentar, aplicar label, fechar issue, abrir PR) só depois de confirmação do usuário.
