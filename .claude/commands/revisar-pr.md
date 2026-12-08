---
description: Revisar um pull request do repo-link-mate com foco em dinheiro, segurança e regras do AGENTS.md
argument-hint: <número do PR>
allowed-tools: Bash(gh pr view:*), Bash(gh pr diff:*), Bash(gh pr checks:*), Bash(gh pr list:*), Bash(gh pr review:*), Bash(gh pr comment:*), Bash(git diff:*), Bash(git log:*), Bash(npm run lint:*), Bash(npm run build:*)
---

Revise o PR $ARGUMENTS de `anasofia26698-create/repo-link-mate`.

1. Leia o PR com `gh pr view $ARGUMENTS --json title,body,author,headRefName,baseRefName,files,statusCheckRollup`.
2. Leia o diff com `gh pr diff $ARGUMENTS`.
3. Verifique, nesta ordem:
   - **Dinheiro e datas**: arredondamento em centavos, limites diários e mensais, datas de parcelas, fuso.
   - **Atomicidade**: confirmações devem continuar em transação com lock e gravar fluxo, pagamentos e auditoria juntos.
   - **Segurança**: senha de Metas validada no servidor, nada sensível no navegador, nenhum segredo no diff.
   - **Migrações**: não alteram migrações antigas; nova migração tem número sequencial.
   - **Sincronia**: `daily_sales`, `flow_day_goal` e `simulationRules` continuam batendo.
   - **Qualidade**: lint e build, tipos, código morto.
4. Se for possível, rode `npm run lint` e `npm run build` na branch do PR e registre o resultado.
5. Apresente o parecer: **aprovar**, **pedir mudanças** ou **comentar**, com cada problema citando o arquivo e a linha (`arquivo:linha`).
6. Só publique o parecer no GitHub (`gh pr review` ou `gh pr comment`) depois de o usuário confirmar o texto.
