# Plano: lista de espera com banco, admin, rate limit em camadas e testes

Espec: `docs/superpowers/specs/2026-11-11-lista-de-espera-admin-design.md`.
Executado em dois pacotes paralelos (agentes Opus) com arquivos disjuntos; o
contrato comum (`src/lib/waitlist-store.ts`, `vitest.config.mts`,
`tests/setup.ts`, scripts do `package.json`) foi escrito antes, pelo planejador.

## Pacote A — cadastro, banco e rate limit

Arquivos: `src/lib/waitlist-sqlite.ts`, `src/lib/rate-limit.ts` (reescrita),
`src/lib/waitlist-validate.ts`, `src/lib/waitlist.ts`,
`src/app/api/waitlist/route.ts`, `src/components/WaitlistForm.tsx` (so o campo
armadilha), `.gitignore` (`/data/`), `tests/helpers/store-contract.ts`,
`tests/unit/{rate-limit,waitlist-validate,waitlist-store}.test.ts`,
`tests/integration/waitlist-route.test.ts`,
`tests/regression/{waitlist-contract,waitlist-form}.test.ts(x)`.

1. Store SQLite (`node:sqlite`, WAL, `user_version`, registro no topo).
2. Rate limit: `Strategy` (`peek`/`consume`), `slidingWindow`, `fixedWindow`,
   `tokenBucket`, `createPolicy` com `peek`/`consume`/`check`, relogio
   injetavel, `waitlistPolicy`, `createAdminLoginPolicy`/`adminLoginPolicy`,
   `clientAddress` mantido.
3. Validacao extraida da rota para `waitlist-validate.ts`.
4. Rota: armadilha → 201 sem gravar; politica → 429 + `Retry-After`;
   `saveWaitlistEntry` grava no store e agenda o webhook com `after()`
   (fallback fora do escopo de request).
5. Formulario: campo `website` invisivel.
6. Testes das tres camadas para tudo acima.

## Pacote B — area do administrador

Arquivos: `src/lib/admin/{config,session,auth,csv}.ts`, `src/proxy.ts`,
`src/app/admin/**`, `src/app/api/admin/**`, `src/app/robots.ts`,
`.env.example`, `README.md` (secao do admin e do `DATA_DIR`),
`playwright.config.ts`, `tests/unit/{session,csv}.test.ts`,
`tests/integration/{proxy,admin-routes,admin-login}.test.ts`,
`tests/regression/robots-headers.test.ts`, `tests/e2e/*.spec.ts`.

1. Config por ambiente (sem padrao), senha em tempo constante, sessao HMAC.
2. `proxy.ts` com matcher `/admin/:path*` e `/api/admin/:path*`.
3. DAL `requireAdmin` (paginas/acoes) e `requireAdminFromHeaders` (rotas).
4. Telas: login, fila (filtro, busca, paginacao, acoes, sair, CSV).
5. Rotas JSON e CSV.
6. Testes das tres camadas + e2e em Playwright.

## Fechamento (planejador)

Rodar `pnpm test`, `pnpm lint`, `pnpm typecheck`; tentar `pnpm test:e2e`
(depende de memoria livre para o `next dev`); registrar o prompt [174] em
`prompts.txt`; commitar em `main`.
