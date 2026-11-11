import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

/**
 * Tres camadas, um comando: `pnpm test` roda `tests/unit`, `tests/integration`
 * e `tests/regression`. O ambiente padrao e `node` porque a maior parte do que
 * se testa e servidor (rotas, store, rate limit, sessao); os poucos arquivos
 * que renderizam componentes pedem o jsdom na primeira linha:
 *
 *   // @vitest-environment jsdom
 *
 * O e2e (Playwright) fica fora daqui, em `tests/e2e`, com configuracao propria.
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    /* O `@/` do tsconfig, resolvido pelo proprio Vite. */
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    include: ["tests/{unit,integration,regression}/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
    /* Os testes de integracao abrem arquivos SQLite temporarios proprios e
       trocam o store global por processo; isolar por arquivo evita que dois
       arquivos disputem o mesmo registro. */
    isolate: true,
    clearMocks: true,
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
  },
});
