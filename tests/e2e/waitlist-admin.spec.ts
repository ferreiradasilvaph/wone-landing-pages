import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * A historia inteira, num navegador de verdade: o visitante entra na fila pela
 * landing e o administrador o encontra em `/admin` e o marca como convidado.
 *
 * E o unico teste que atravessa as pecas que nenhum dos outros alcanca: o
 * `proxy.ts` rodando de fato antes da rota, o cookie sendo escrito por
 * `cookies()` dentro de uma Server Action, o SQLite gravando no disco e a
 * revalidacao da tela depois da mutacao.
 */

const SENHA = "senha-de-teste-123456";

/* E-mail unico por corrida: o e-mail e UNIQUE no banco, e um segundo cadastro
   do mesmo endereco responde sucesso sem criar linha (regra anti-enumeracao).
   Com endereco fixo, a segunda corrida na mesma pasta de dados encontraria a
   linha da primeira — ja convidada — e o teste do chip passaria por engano. */
const EMAIL = `e2e-${Date.now()}@example.com`;
const NOME = "Visitante E2E";

test.describe.configure({ mode: "serial" });

test("a area do admin nao abre sem sessao", async ({ page }) => {
  await page.goto("/admin");
  /* O destino viaja na URL para o login devolver a pessoa onde ela estava. */
  await expect(page).toHaveURL(/\/admin\/login\?next=%2Fadmin$/);
  await expect(page.getByLabel("Senha")).toBeVisible();
});

test("a rota JSON do admin responde 401 sem cookie", async ({ request }) => {
  /* `request` e um contexto proprio, sem os cookies da pagina: e exatamente o
     que um script de fora teria. */
  const response = await request.get("/api/admin/waitlist");
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual({ code: "unauthorized" });
});

test("o visitante entra na fila pela landing", async ({ page }) => {
  /* O triplo do tempo para ESTE teste, e nao para a suite: e a primeira visita
     a `/` num `next dev`, entao o Turbopack compila a landing inteira sob
     demanda — cena 3D, `three`, `@react-three/*` — enquanto o navegador espera.
     As telas do admin, que sao as outras, compilam em um pulo. */
  test.slow();

  /* `domcontentloaded` e nao `load`: a landing sobe uma cena 3D em WebGL, e
     esperar o `load` dela e esperar por coisa que nao tem nada a ver com o
     formulario. */
  await page.goto("/", { waitUntil: "domcontentloaded" });

  /* Os campos sao achados por `id`, nao por rotulo: o idioma inicial segue o
     navegador, e o rotulo sai em portugues ou em ingles conforme a maquina que
     roda o teste. O `id` e o mesmo nos dois. */
  const nome = page.locator("#waitlist-name");
  await nome.scrollIntoViewIfNeeded();
  await nome.fill(NOME);
  await page.locator("#waitlist-email").fill(EMAIL);

  await page.locator("form").filter({ has: nome }).locator("button[type=submit]").click();

  /* A confirmacao e a coluna da esquerda com `role="status"` — o fecho da
     pagina passa a dizer "Voce esta na fila." no corpo de um H2. */
  await expect(page.getByRole("status")).toBeVisible();
});

test("senha errada nao entra", async ({ page }) => {
  await page.goto("/admin/login");
  await page.getByLabel("Senha").fill("senha-errada-123456");
  await page.getByRole("button", { name: "Entrar" }).click();

  await expect(page.getByText("Senha incorreta.")).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/login/);
});

/**
 * Daqui para baixo e a MESMA aba, de proposito.
 *
 * O `page` que os testes recebem por padrao nasce num contexto novo, sem
 * cookies — o que e o certo para testes independentes e inutil para uma sessao,
 * porque o login do teste anterior nao chegaria ao seguinte. Esta aba e criada
 * uma vez e atravessa o bloco; o fechamento e no `afterAll`.
 */
test.describe("com sessao de administrador", () => {
  let page: Page;

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    page = await (await browser.newContext()).newPage();
  });

  test.afterAll(async () => {
    await page.context().close();
  });

  test("senha certa entra e a fila aparece", async () => {
    await page.goto("/admin/login?next=%2Fadmin");
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar" }).click();

    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "Quem esta na fila." })).toBeVisible();

    /* O cadastro feito pela landing, com o status inicial. */
    const linha = page.getByRole("row").filter({ hasText: EMAIL });
    await expect(linha).toBeVisible();
    await expect(linha.getByText("Aguardando")).toBeVisible();
  });

  test("marcar convidado muda o chip e o filtro de convidados o lista", async () => {
    await page.goto("/admin");

    const linha = page.getByRole("row").filter({ hasText: EMAIL });
    await linha.getByRole("button", { name: "Marcar convidado" }).click();

    await expect(linha.getByText("Convidado")).toBeVisible();
    await expect(linha.getByRole("button", { name: "Voltar para pendente" })).toBeVisible();

    await page.getByRole("link", { name: "Convidados" }).click();
    await expect(page).toHaveURL(/status=invited/);
    await expect(page.getByRole("row").filter({ hasText: EMAIL })).toBeVisible();

    /* E sai do filtro de quem ainda aguarda — a prova de que mudou de fato, e
       nao so de que o chip foi repintado. */
    await page.goto("/admin?status=pending");
    await expect(page.getByRole("row").filter({ hasText: EMAIL })).toHaveCount(0);
  });

  test("a rota JSON responde com a fila para quem tem cookie", async () => {
    const response = await page.request.get("/api/admin/waitlist");
    expect(response.status()).toBe(200);
    const body = (await response.json()) as { items: { email: string }[]; counts: unknown };
    expect(body.items.some((item) => item.email === EMAIL)).toBe(true);
  });

  test("sair apaga a sessao", async () => {
    await page.goto("/admin");
    await page.getByRole("button", { name: "Sair" }).click();

    await expect(page).toHaveURL(/\/admin\/login/);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login\?next=%2Fadmin$/);
  });
});
