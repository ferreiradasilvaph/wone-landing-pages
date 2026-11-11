import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * O e2e: um `next dev` proprio, numa porta propria, com um banco descartavel.
 *
 * Tres decisoes aqui existem para o e2e nao tocar a maquina de quem o roda:
 *
 * 1. `DATA_DIR` em pasta temporaria. Sem isto, o teste gravaria no
 *    `./data/wone.db` do projeto — misturando cadastros de teste com os de
 *    quem esta desenvolvendo, e deixando a suite dependente do que ja havia no
 *    banco (o "a tabela mostra o e-mail cadastrado" passaria ou falharia
 *    conforme a sujeira anterior).
 * 2. Porta 3100, nao 3000, e `reuseExistingServer: false`. A porta de
 *    desenvolvimento costuma estar ocupada, e reusar um servidor que subiu com
 *    OUTRO ambiente e o jeito mais rapido de ver um teste verde mentindo:
 *    aquele servidor nao teria as credenciais de teste.
 * 3. `WAITLIST_WEBHOOK_URL` vazia de proposito: o cadastro do teste nao sai
 *    para a internet.
 *
 * Chromium so: o que se testa aqui e o fluxo (sessao, cookie, Server Action),
 * nao renderizacao entre motores — e a landing carrega uma cena 3D que faz de
 * cada navegador extra um minuto a mais por corrida.
 *
 * `next dev` e nao `next build && next start` porque a maquina deste projeto
 * nao aguenta o build (o Turbopack falha ao criar o worker do PostCSS); o
 * README registra isso.
 */

const PORT = 3100;

/* Uma pasta por corrida. Playwright avalia este arquivo uma vez por execucao,
   entao o `webServer` e os testes veem o mesmo caminho. */
const DATA_DIR = mkdtempSync(join(tmpdir(), "wone-e2e-"));

export default defineConfig({
  testDir: "tests/e2e",
  /* A suite conta uma historia em ordem (cadastra, entra, convida), entao nao
     ha paralelismo entre arquivos: dois workers disputariam o mesmo banco. */
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 15_000 },

  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },

  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],

  webServer: {
    command: `pnpm exec next dev -p ${PORT}`,
    /* Espera pelo LOGIN, nao pela home: a home sobe uma cena 3D e demora muito
       mais para ficar pronta, e o que precisa estar de pe antes do primeiro
       teste e o servidor, nao a cena. */
    url: `http://localhost:${PORT}/admin/login`,
    timeout: 180_000,
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR,
      ADMIN_PASSWORD: "senha-de-teste-123456",
      ADMIN_SESSION_SECRET: "x".repeat(48),
      WAITLIST_WEBHOOK_URL: "",
    },
  },
});
