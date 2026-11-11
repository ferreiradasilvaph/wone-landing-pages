# Lista de espera: persistencia, tela do administrador, rate limit em camadas e testes

Data: 2026-11-11. Origem: pedido do CTO, repassado pelo dono:

> "Fazer com que o sistema de form de registro presente na landing page funcione
> corretamente, os usuarios aguardando convite devem aparecer apenas em telas
> acessiveis por um administrador, rate limit multi estrategico e testes
> unitarios, regressivos e de integracao sao obrigatorios"

## Intencao

Hoje `POST /api/waitlist` valida bem, mas o cadastro so vai para um webhook
opcional (`WAITLIST_WEBHOOK_URL`) ou para o log do container. Sem a variavel,
o visitante ve "voce esta na fila" e ninguem fica sabendo. O rate limit e uma
estrategia so (janela deslizante por IP, em memoria). Nao existe tela para ver
quem esta esperando, e nao existe nenhum teste no repositorio.

O que muda: o cadastro passa a ser gravado num banco local (SQLite nativo do
Node), com o webhook virando notificacao secundaria; nasce a area `/admin`,
protegida por senha e sessao assinada, onde se ve e se administra a fila; o
rate limit vira uma politica composta de varias estrategias independentes; e
entra uma suite de testes em tres camadas, obrigatoria no `pnpm test`.

## Objetivos

1. Nenhum cadastro se perde: gravado antes de responder 201.
2. A fila so e visivel autenticado como administrador, em `/admin`.
3. Rate limit em camadas que se defendem de abusos diferentes (IP unico,
   rotacao de IPs, mesmo e-mail repetido, robo preenchendo tudo).
4. Testes unitarios, de integracao e de regressao rodando em `pnpm test`,
   mais um e2e em Playwright (`pnpm test:e2e`).
5. Zero mudanca visual na landing (um campo armadilha invisivel e tudo).

## Nao-objetivos

- Multiplas replicas / contador compartilhado (Redis). O site roda num
  container so; a interface do store de rate limit fica pronta para trocar.
- Multiplos administradores, papeis, 2FA. Um unico administrador por senha.
- Convite em si (e-mail/Telegram). O admin so marca o status.
- CSP completa, i18n da area admin (ela e interna e so em portugues).

## Anti-objetivos

- Senha padrao. Sem `ADMIN_PASSWORD` e `ADMIN_SESSION_SECRET` a area admin
  responde 503 e avisa no log; nunca abre com credencial de fabrica.
- Dizer ao visitante se um e-mail ja esta na fila (enumeracao). Cadastro
  repetido responde exatamente como o primeiro.
- Dependencia nativa que precise compilar no Nixpacks. O banco e `node:sqlite`
  (Node 22.14 em producao, 24 local; estavel desde 22.13 sem flag).

## Decisoes

### Persistencia

- `node:sqlite` (`DatabaseSync`), arquivo em `${DATA_DIR:-./data}/wone.db`,
  `journal_mode=WAL`, `busy_timeout=5000`. Pasta criada em tempo de execucao;
  `data/` no `.gitignore`. No Easypanel monta-se um volume em `/app/data`.
- Se o Turbopack nao reconhecer `node:sqlite`, carregar via
  `process.getBuiltinModule("node:sqlite")`, que passa por fora do bundler.
- Conexao unica por processo guardada em `globalThis` (sobrevive ao HMR).
- Migracoes em codigo por `PRAGMA user_version`.
- Tabela `waitlist`: `id`, `name`, `email` (UNIQUE, minusculo), `telegram`,
  `nationality`, `phone`, `status` ('pending' | 'invited'), `created_at`,
  `invited_at`, `updated_at`. Sem IP, sem user agent: dado pessoal minimo.
- Interface `WaitlistStore` em `src/lib/waitlist-store.ts` com duas
  implementacoes: SQLite (producao) e memoria (testes). `getWaitlistStore()`
  devolve a de producao; testes trocam com `setWaitlistStoreForTests`.
- `saveWaitlistEntry` grava no store; e-mail repetido nao cria linha e nao e
  erro. Depois da resposta, `after()` dispara o webhook se configurado; falha
  do webhook vira log, nunca 500.

### Rate limit em camadas (`src/lib/rate-limit.ts`)

Politica = lista ordenada de estrategias; todas sao consultadas antes de
qualquer uma consumir (`peek` em todas, `consume` so se todas permitem), para
um pedido negado nao gastar cota das outras. Relogio injetavel. Store em
memoria com teto de chaves e expurgo preguicoso; interface pronta para Redis.

Politica do cadastro (`POST /api/waitlist`):

| Estrategia | Chave | Limite | Contra o que |
|---|---|---|---|
| Janela deslizante | IP | 10 / 60 s (60 / 60 s se IP desconhecido) | laco de curl de um endereco |
| Janela fixa longa | IP | 40 / 1 h | gotejamento lento do mesmo endereco |
| Balde de fichas global | site inteiro | 120 de capacidade, recarga 60 / min | rotacao de IPs, enxurrada distribuida |
| Janela fixa por e-mail | e-mail normalizado | 3 / 24 h | mesmo e-mail martelado |
| Armadilha (honeypot) | campo `website` do formulario | preenchido = robo | preenchimento automatico |

A armadilha nao e rate limit: e a camada zero. Robo que a preenche recebe 201
identico ao sucesso e nada e gravado. Resposta negada: 429, `Retry-After`
calculado pela estrategia que negou, corpo `{ code: "rate_limited" }` (codigo
que os dois dicionarios ja traduzem).

Politica do login do admin: janela deslizante 5 / 15 min por IP, contando so
tentativas erradas, mais balde global de 30 / 15 min. Negado = 429 na acao.

### Area do administrador

- Variaveis: `ADMIN_PASSWORD` (>= 12 caracteres) e `ADMIN_SESSION_SECRET`
  (>= 32). Sem elas: `/admin/*` e `/api/admin/*` respondem 503 com aviso no
  log. Comparacao da senha em tempo constante (`timingSafeEqual` sobre
  hashes SHA-256).
- Sessao sem estado: token `base64url(payload).base64url(hmac)` com
  HMAC-SHA256 do secret, payload `{ v: 1, iat, exp }`, validade 12 h. Cookie
  `wone_admin`: `httpOnly`, `secure` em producao, `sameSite=strict`,
  `path=/`. Logout apaga o cookie.
- `src/proxy.ts` (convencao do Next 16; `middleware` esta deprecado): matcher
  `/admin/:path*` e `/api/admin/:path*`. Sem sessao valida: pagina redireciona
  para `/admin/login`, API responde 401 JSON. `/admin/login` passa livre.
  Toda resposta da area leva `X-Robots-Tag: noindex, nofollow`.
- Defesa em profundidade: paginas, acoes e rotas da area chamam
  `requireAdmin()` (DAL em `src/lib/admin/`), como manda o guia de seguranca
  do Next — o proxy nao e a unica barreira.
- Telas (portugues, mesma paleta ink/cream/laranja, sem header/rodape da
  landing): `/admin/login` (formulario com `useActionState`), `/admin` (tabela
  da fila: nome, e-mail, telegram, pais, telefone, data, status; filtro por
  status; busca por nome/e-mail; paginacao de 50; acoes "marcar convidado" /
  "voltar para pendente"; botao de sair; link para exportar CSV).
- Rotas: `GET /api/admin/waitlist` (JSON paginado, mesmos filtros) e
  `GET /api/admin/waitlist/export` (exportacao CSV). Mutacoes pela UI sao Server
  Actions finas chamando a DAL.
- `robots.ts` passa a proibir `/admin/`. O sitemap nao muda.
- Layout de `/admin` com `metadata.robots = { index: false, follow: false }`.

### Formulario da landing

So entra o campo armadilha `website`: fora da arvore de acessibilidade
(`aria-hidden`, `tabIndex={-1}`, `autoComplete="off"`), escondido por CSS,
enviado junto no JSON. Nada mais muda de contrato: os codigos de erro e os
dois dicionarios continuam iguais.

### Testes

Ferramentas: Vitest (node por padrao; `jsdom` por arquivo para componentes),
Testing Library, Playwright Test para o e2e. Scripts: `test` (vitest run),
`test:watch`, `test:e2e`, `test:all`.

- `tests/unit/`: estrategias e politica de rate limit com relogio falso;
  assinatura/validade/adulteracao do token de sessao; validacao do cadastro;
  store em memoria; escape do CSV; `waitlistMessage`.
- `tests/integration/`: rotas e acoes de verdade contra SQLite em arquivo
  temporario — 201 e linha gravada; repetido = 201 sem segunda linha;
  armadilha = 201 sem linha; 400 por campo; 413; 429 com `Retry-After` apos o
  limite; webhook disparado depois da resposta e falha dele nao vira 500;
  login errado 401 e bloqueio apos 5; login certo poe cookie; proxy redireciona
  sem cookie, deixa passar com cookie valido, 401 JSON na API; listagem e CSV
  so autenticado; marcar convidado persiste; sem variaveis do admin = 503.
- `tests/regression/`: contratos que ja existiam e nao podem quebrar —
  paridade pt/en de `form.errors` com todos os codigos; `EMAIL_PATTERN`;
  `NATIONALITIES` x `form.countries` nos dois dicionarios; `maxLength=120` no
  formulario = `MAX_FIELD_LENGTH` da rota; codigo desconhecido cai em
  `unknown`; teto 60 do IP desconhecido; precedencia `cf-connecting-ip` >
  primeiro `x-forwarded-for`; o formulario nao chama `fetch` com campos
  invalidos e foca o primeiro errado; sucesso chama `onSuccess`; robots proibe
  `/api/` e `/admin/`; cabecalhos de seguranca do `next.config.ts`.
- `tests/e2e/`: Playwright sobe `next dev` numa porta propria com `DATA_DIR`
  temporario e credenciais de teste — visitante cadastra pela landing; `/admin`
  sem login redireciona; login; o cadastro aparece; marcar convidado.

## Restricoes

- Zero dependencia nova em producao. Dev: vitest, @vitejs/plugin-react,
  jsdom, @testing-library/{react,dom,user-event,jest-dom}, vite-tsconfig-paths,
  @playwright/test; `@types/node` sobe para 24 (tipos de `node:sqlite`).
- Comentarios no estilo do repositorio (portugues, explicam o porque).
- Commits sem acento no assunto, corpo em secoes com bullets; o prompt entra em
  `prompts.txt` como bloco [174].
- Nao rodar `next build` nem `next dev` durante a implementacao: a maquina
  esta sem memoria e o Turbopack falha ao criar o worker do PostCSS
  (0xc0000142). Os testes de unidade/integracao/regressao nao dependem disso.

## O que fica para quem constroi

Nomes internos, SQL exato, aparencia detalhada das telas do admin dentro da
paleta, e a organizacao dos helpers de teste.
