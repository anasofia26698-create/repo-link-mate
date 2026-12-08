---
description: Triar issues abertas do GitHub: sugerir labels, prioridade e resumo
allowed-tools: Bash(gh issue list:*), Bash(gh issue view:*), Bash(gh label list:*), Bash(gh issue edit:*), Bash(gh issue comment:*)
---

Faça a triagem das issues abertas de `anasofia26698-create/repo-link-mate`.

1. Liste as issues abertas com `gh issue list --state open --limit 50 --json number,title,labels,createdAt,author`.
2. Para cada issue sem label, leia o corpo com `gh issue view <n>`.
3. Sugira, sem aplicar ainda:
   - **Tipo**: bug, melhoria, dúvida, financeiro ou documentação
   - **Prioridade**: alta (dinheiro errado, segurança, site fora do ar), média ou baixa
   - **Resumo** em uma frase
4. Mostre a tabela com número, título, tipo, prioridade e motivo.
5. Só depois de o usuário confirmar, aplique as labels com `gh issue edit <n> --add-label ...`. Se a label não existir, pergunte antes de criar.

Nunca copie senhas, tokens ou valores de `.env` para uma issue ou comentário.
