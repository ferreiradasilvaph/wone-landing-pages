/**
 * Gera a IMAGEM ESTÁTICA do planeta de partículas do hero — o MESMO primeiro
 * quadro que o canvas 2D pinta na hidratação (rodada 3, item 3: "antes da
 * hidratação não há partículas").
 *
 *   node scripts/gerar-planeta.mjs
 *
 * Escreve `public/images/planeta-hero.webp` (desktop) e
 * `public/images/planeta-hero-celular.webp` (abaixo de 1024). O desenho NÃO é
 * copiado: o script importa `src/components/hero/planeta2d.ts` — a nuvem, a
 * paleta e o rasterizador que o `HeroGlobe` usa por quadro — e pede o quadro de
 * repouso (guinada 0, inclinação 0, escala 1, o Brasil em foco, relógio da cena
 * em 0). Mudou o planeta? Rode de novo.
 *
 * A imagem cobre a CAIXA inteira do globo (`.hero-globo`), quadrada, com o
 * planeta no mesmo raio (`PLANETA_K`). Ela é OPACA sobre preto e entra na
 * página com `mix-blend-mode: screen` (ver `.globe-foto` em `hero.css`): preto
 * não soma nada, e o resto soma luz como o canvas — sem canal alfa, que numa
 * nuvem de pontos dobraria o peso do arquivo.
 *
 * O `sharp` é o que vem com o Next (o mesmo de `gerar-icones.mjs`). O `.ts` é
 * lido pelo próprio Node (remoção de tipos, Node 23.6+); o gancho abaixo só
 * resolve o atalho `@/` e os imports sem extensão do projeto.
 */
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const sharp = require(require.resolve("sharp", { paths: [require.resolve("next/package.json")] }));

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(raiz, "src");

registerHooks({
  resolve(especificador, contexto, proximo) {
    let alvo = null;
    if (especificador.startsWith("@/")) {
      alvo = path.join(src, especificador.slice(2));
    } else if (
      (especificador.startsWith("./") || especificador.startsWith("../")) &&
      contexto.parentURL?.startsWith("file:") &&
      !path.extname(especificador)
    ) {
      alvo = path.resolve(path.dirname(fileURLToPath(contexto.parentURL)), especificador);
    }
    if (alvo) {
      for (const ext of [".ts", ".tsx", "/index.ts"]) {
        const arq = alvo + ext;
        if (existsSync(arq) && statSync(arq).isFile()) {
          return { url: pathToFileURL(arq).href, shortCircuit: true };
        }
      }
    }
    return proximo(especificador, contexto);
  },
});

const hero = (arq) => pathToFileURL(path.join(src, "components", "hero", arq)).href;
const { dadosDoPlaneta, janelaDoPlaneta, rasterizaPlaneta } = await import(hero("planeta2d.ts"));
const { EUROPEUS, PLANETA_K, PLANETA_K_LEVE, rede, REDE_PASSOS, REDE_PERNAS } = await import(
  hero("globeMath.ts"),
);
const { GAMA_SRGB } = await import(hero("cena.ts"));
const { PAISES_CAMPO } = await import(
  pathToFileURL(path.join(src, "components", "field", "formas.ts")).href
);

/**
 * As duas variantes, com os MESMOS números do `HeroGlobe` (ver `mede()` e o
 * começo do efeito de desenho): no celular a nuvem leve, K maior, ganho 0,85,
 * alfa sem gama e soma em sRGB; no desktop a nuvem cheia, gama de 35% e soma
 * em linear.
 *
 * O LADO é o da caixa em px de CSS, a dpr 1. No celular é a caixa de verdade
 * (`min(34rem, 100vw)` = 390 num telefone de 390). No desktop a caixa varia de
 * ~880 (1280×720) a ~1120 (1440×900); 1000 é o meio, e a imagem é esticada
 * para a caixa — vale por menos de um segundo, até o canvas pintar.
 *
 * O FORMATO E A QUALIDADE são medidos contra o alvo de ~25 kB do desktop:
 * WebP a 1000 px passava de 30 kB em qualquer qualidade que ainda mostrasse
 * pontos; AVIF q40 a 1000 px dá ~20 kB e é, a olho, o mesmo quadro. O WebP de
 * 800 px é o reserva para navegador sem AVIF (`image-set` em `hero.css`). No
 * celular o WebP é menor que o AVIF.
 */
/* A COMPENSAÇÃO por variante (ver o comentário no laço). No desktop ela subiu
   de 1,08 para 1,15 no acabamento P6: o 2D ganhou 9% de alfa linear para
   empatar com o 3D (`ALFA_2D_LINEAR`), e a imagem saía 3,5% abaixo do
   primeiro quadro do canvas — medido a 1528×732, luz própria no disco 21,7
   (imagem) contra 24,0 (canvas), descontado o fundo de 14,7. 1,19 passou do
   ponto (+3,2%, medido); 1,15 é o ajuste fino dessa segunda medida. */
const COMPENSA_DESKTOP = 1.15;
const COMPENSA_CELULAR = 1.08;

const VARIANTES = [
  { arquivo: "planeta-hero.avif", lado: 1000, leve: false, formato: "avif", qualidade: 40 },
  { arquivo: "planeta-hero.webp", lado: 800, leve: false, formato: "webp", qualidade: 50 },
  { arquivo: "planeta-hero-celular.webp", lado: 390, leve: true, formato: "webp", qualidade: 60 },
];

/**
 * A REDE, como o `malha()` do `HeroGlobe` a traça no quadro de repouso: as
 * sete pernas no laranja da marca, 1,9 px, 0,14 de alfa nas das Américas e
 * 0,30 nas que tocam a Europa, só o trecho da face da frente (z > 0).
 */
function redeSvg(L, R, rp, ganho) {
  const pts = rede();
  const n = REDE_PASSOS + 1;
  const caminhos = { fraca: "", forte: "" };
  REDE_PERNAS.forEach((perna, p) => {
    let d = "";
    let caneta = false;
    for (let s = 0; s < n; s += 1) {
      const i = (p * n + s) * 3;
      if (pts[i + 2] <= 0) {
        caneta = false;
        continue;
      }
      const x = (R + pts[i] * rp).toFixed(1);
      const y = (R - pts[i + 1] * rp).toFixed(1);
      d += `${caneta ? "L" : "M"}${x} ${y}`;
      caneta = true;
    }
    const europa = EUROPEUS.has(perna[0]) || EUROPEUS.has(perna[1]);
    caminhos[europa ? "forte" : "fraca"] += d;
  });
  const linha = (d, alfa) =>
    `<path d="${d}" fill="none" stroke="#ff7700" stroke-width="1.9" stroke-opacity="${(alfa * ganho).toFixed(3)}" stroke-linejoin="round"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="${L}">${linha(caminhos.fraca, 0.14)}${linha(caminhos.forte, 0.3)}</svg>`;
}

for (const v of VARIANTES) {
  const L = v.lado;
  const R = L / 2;
  const k = v.leve ? PLANETA_K_LEVE : PLANETA_K;
  const rp = R * k;
  const janela = janelaDoPlaneta(R, rp, 1, L);
  const soma = new Float32Array(janela.lado * janela.lado * 3);
  const px = new Uint8ClampedArray(janela.lado * janela.lado * 4);
  rasterizaPlaneta(
    {
      planeta: dadosDoPlaneta(v.leve),
      cy: 1,
      sy: 0,
      cp: 1,
      sp: 0,
      R,
      rp,
      dpr: 1,
      escala: 1,
      tempo: 0,
      foco1: PAISES_CAMPO.indexOf("BRL") + 1,
      expoAlfa: v.leve ? 1 : 1 + (GAMA_SRGB - 1) * 0.35,
      somaLinear: !v.leve,
      ganho: v.leve ? 0.85 : 1,
      front: 0,
      crista: 0,
    },
    janela,
    soma,
    px,
  );

  /* Sobre PRETO (premultiplicado): é a luz que o canvas soma à página.
     COMPENSAÇÃO de 8%, medida: a compressão (AVIF q40) e a reamostragem para
     a caixa real apagam os pontos finos, e a 1528×732 a imagem saía 7% mais
     escura que o primeiro quadro do canvas (35,1 contra 37,8 de luminância
     média no disco). */
  const COMPENSA = v.leve ? COMPENSA_CELULAR : COMPENSA_DESKTOP;
  const rgb = Buffer.alloc(L * L * 3);
  for (let y = 0; y < janela.lado; y += 1) {
    for (let x = 0; x < janela.lado; x += 1) {
      const i = (y * janela.lado + x) * 4;
      const a = px[i + 3] / 255;
      const o = ((y + janela.x0) * L + x + janela.x0) * 3;
      rgb[o] = Math.min(255, Math.round(px[i] * a * COMPENSA));
      rgb[o + 1] = Math.min(255, Math.round(px[i + 1] * a * COMPENSA));
      rgb[o + 2] = Math.min(255, Math.round(px[i + 2] * a * COMPENSA));
    }
  }

  const destino = path.join(raiz, "public", "images", v.arquivo);
  await sharp(rgb, { raw: { width: L, height: L, channels: 3 } })
    .composite([{ input: Buffer.from(redeSvg(L, R, rp, v.leve ? 0.85 : 1)), blend: "over" }])
    [v.formato](
      v.formato === "avif"
        ? { quality: v.qualidade, effort: 9 }
        : { quality: v.qualidade, effort: 6, smartSubsample: true },
    )
    .toFile(destino);
  console.log(`${v.arquivo}: ${L}×${L}, ${(statSync(destino).size / 1024).toFixed(1)} kB`);
}
