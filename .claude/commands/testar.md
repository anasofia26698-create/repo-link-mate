---
description: Rodar lint e build do projeto e resumir o resultado
allowed-tools: Bash(npm i:*), Bash(npm run lint:*), Bash(npm run build:*), Bash(npx tsc:*)
---

Verifique a saúde do projeto:

1. Se `node_modules` não existir, rode `npm i`. O projeto não tem `package-lock.json` versionado, então não use `npm ci`.
2. Rode `npm run lint`.
3. Rode `npm run build`.
4. Resuma: quantos erros e avisos de lint, se o build passou, e as primeiras falhas com `arquivo:linha`.

Não corrija nada automaticamente. Mostre o resultado e pergunte se o usuário quer que eu corrija.
