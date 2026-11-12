#!/usr/bin/env node
/**
 * Exporta a landing como página estática para a raiz do wone.bot.
 *
 *   pnpm exportar-raiz            # → ./out
 *   pnpm exportar-raiz --webpack  # se o Turbopack morrer por memória
 *
 * O painel da Wone (repo kwbot-web) serve o `out/` daqui na raiz do domínio e
 * fica com `/login` e o resto. Para isso o Next precisa buildar em
 * `output: "export"` (ver `next.config.ts`, chave `WONE_EXPORT`) — e o export
 * não aceita o que só existe com servidor: as rotas de `src/app/api`, a área
 * `src/app/admin` (Server Actions, cookies) e o `src/proxy.ts`. Essas peças
 * continuam no deploy do pedrinho; aqui elas ficam FORA do build.
 *
 * Como ficam fora sem mexer na árvore de trabalho: o script copia o projeto
 * para uma pasta temporária SEM essas peças (e sem `tests/`, porque o
 * `next build` faz o typecheck do `tsconfig.json` inteiro, e os testes de
 * integração importam justamente o que saiu), instala o `node_modules` dela
 * com `pnpm install --prefer-offline` (os pacotes vêm da store local; só metadados que faltarem vão à rede),
 * builda lá e traz só o `out/` de volta. A árvore principal não é tocada, e
 * o `.next/` do dev não é destruído.
 *
 * Por que um `node_modules` de verdade e não uma junção para o daqui: o
 * Turbopack toma como raiz a pasta do `pnpm-lock.yaml` mais próximo e recusa
 * um `node_modules` que aponte para fora dela — e, com a raiz sendo este
 * repo, ele enxergava o `src/proxy.ts` REAL e o build caía. Com o lockfile
 * copiado, a raiz é a própria pasta temporária.
 *
 * Variáveis:
 *   NEXT_PUBLIC_SITE_URL     padrão https://wone.bot (canônica, OG, sitemap)
 *   NEXT_PUBLIC_TELEGRAM_URL repassada se existir (README: botão do Telegram)
 *   WONE_EXPORT_MANTER_TMP   se o build falhar, deixa a cópia no lugar para inspeção
 *
 * O resultado leva `out/wone-export.json` com o commit de origem, para o
 * importador do painel registrar de onde veio.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DESTINO = path.join(RAIZ, "out");
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://wone.bot";
const WEBPACK = process.argv.includes("--webpack");

/** O que entra no build do export. Tudo relativo à raiz do repo. `tests/` fica de fora POR NÃO ESTAR AQUI
    (não por exclusão): o `next build` faz o typecheck do `tsconfig.json` inteiro, e os testes de integração
    importam o admin, a API e o proxy, que a cópia não tem. Não acrescente `tests` a esta lista. */
const ENTRAM = [
  "src",
  "public",
  "next.config.ts",
  "tsconfig.json",
  "postcss.config.mjs",
  "package.json",
  "pnpm-workspace.yaml",
  "pnpm-lock.yaml",
];

/** O que fica de fora (prefixos relativos, com `/`). */
const SAEM = [
  "src/app/admin",
  "src/app/api",
  "src/proxy.ts",
  "src/lib/admin",
  /* `robots.ts` e `sitemap.ts` são rotas de metadata: no export o Next exige `dynamic = "force-static"`
     nelas, e esse export, nesta versão (16.3.7), derruba a pré-renderização de TODAS as páginas com
     "Invariant: Expected workStore to be initialized" (medido: o build limpo passa; com a linha, cai).
     Na cópia elas saem e entram como arquivos estáticos em `public/`, gerados abaixo com o mesmo
     conteúdo — a fonte continua sendo `src/app/robots.ts` e `src/app/sitemap.ts`. */
  "src/app/robots.ts",
  "src/app/sitemap.ts",
  "public/referencia-fluxos",
];

function foraDoExport(rel) {
  const r = rel.split(path.sep).join("/");
  return SAEM.some((s) => r === s || r.startsWith(`${s}/`));
}

function copiar(origem, destino, rel = "") {
  const st = fs.lstatSync(origem);
  if (st.isSymbolicLink()) return; // nada de seguir links dentro do repo
  if (st.isDirectory()) {
    fs.mkdirSync(destino, { recursive: true });
    for (const nome of fs.readdirSync(origem)) {
      const r = rel ? `${rel}/${nome}` : nome;
      if (foraDoExport(r)) continue;
      copiar(path.join(origem, nome), path.join(destino, nome), r);
    }
    return;
  }
  fs.copyFileSync(origem, destino);
}

function git(...args) {
  const r = spawnSync("git", args, { cwd: RAIZ, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "";
}

/* A pasta temporária fica FORA do repo (na temp do sistema): com o `pnpm-lock.yaml` copiado a raiz do
   Turbopack é ela mesma, e fora do repo o `next dev` de quem estiver trabalhando não a enxerga — dentro
   do repo o watcher dele segurava arquivos da cópia e o `rm` final caía em EPERM. */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wone-export-"));
let codigo = 1;

try {
  console.log(`[export] copiando o projeto para ${tmp} (sem admin, api, proxy e tests)`);
  for (const item of ENTRAM) {
    const origem = path.join(RAIZ, item);
    if (!fs.existsSync(origem)) continue;
    copiar(origem, path.join(tmp, item), item);
  }
  /* robots.txt e sitemap.xml estáticos — o espelho de `src/app/robots.ts` e `src/app/sitemap.ts`. */
  fs.writeFileSync(
    path.join(tmp, "public", "robots.txt"),
    `User-Agent: *
Allow: /
Disallow: /api/
Disallow: /admin/

Sitemap: ${SITE_URL}/sitemap.xml
`,
  );
  fs.writeFileSync(
    path.join(tmp, "public", "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>${SITE_URL}</loc><lastmod>${new Date().toISOString()}</lastmod><changefreq>weekly</changefreq><priority>1</priority></url>
</urlset>
`,
  );

  console.log("[export] pnpm install --prefer-offline (tarballs da store local)");
  const inst = spawnSync("pnpm", ["install", "--prefer-offline", "--frozen-lockfile", "--ignore-scripts"], {
    cwd: tmp,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (inst.status !== 0) throw new Error(`pnpm install --offline saiu com ${inst.status}`);

  const env = {
    ...process.env,
    WONE_EXPORT: "1",
    NEXT_PUBLIC_SITE_URL: SITE_URL,
    NEXT_TELEMETRY_DISABLED: "1",
    NODE_ENV: "production",
  };
  /* O `next` da CÓPIA (o que o pnpm acabou de instalar pelo lockfile copiado), não o daqui. */
  const bin = path.join(tmp, "node_modules", "next", "dist", "bin", "next");
  const args = [bin, "build", ...(WEBPACK ? ["--webpack"] : [])];
  console.log(`[export] next build (${WEBPACK ? "webpack" : "turbopack"}) com NEXT_PUBLIC_SITE_URL=${SITE_URL}`);
  const r = spawnSync(process.execPath, args, { cwd: tmp, env, stdio: "inherit" });
  if (r.status !== 0) {
    if (process.env.WONE_EXPORT_MANTER_TMP) {
      console.log(`[export] build falhou; mantendo ${tmp} para inspeção`);
      process.exit(1);
    }
    throw new Error(`next build saiu com ${r.status}`);
  }

  const out = path.join(tmp, "out");
  if (!fs.existsSync(path.join(out, "index.html"))) {
    throw new Error("o build terminou sem out/index.html — o output: export não entrou?");
  }

  const commit = git("rev-parse", "HEAD");
  const sujo = git("status", "--porcelain") !== "";
  fs.writeFileSync(
    path.join(out, "wone-export.json"),
    `${JSON.stringify({ commit, dirty: sujo, siteUrl: SITE_URL, exportedAt: new Date().toISOString() }, null, 2)}\n`,
  );

  fs.rmSync(DESTINO, { recursive: true, force: true });
  fs.cpSync(out, DESTINO, { recursive: true });
  const n = fs.readdirSync(DESTINO).length;
  console.log(`[export] pronto: ${DESTINO} (${n} entradas; commit ${commit.slice(0, 7)}${sujo ? ", árvore suja" : ""})`);
  codigo = 0;
} finally {
  /* Com tentativas: no Windows o rm pode pegar um arquivo que o build acabou de soltar (EPERM). Se mesmo
     assim não der, a cópia fica (está no .gitignore) e o aviso diz o que apagar — a limpeza nunca pode
     mascarar o resultado do build, que é o que o código de saída informa. */
  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 30, retryDelay: 1000 });
  } catch (e) {
    console.warn(`[export] não consegui apagar ${tmp} (${e.code ?? e}); apague à mão: rm -rf "${tmp}"`);
  }
}

process.exit(codigo);
