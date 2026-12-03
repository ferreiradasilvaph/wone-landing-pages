/**
 * Gera a IMAGEM ESTÁTICA do planeta híbrido do hero (partículas + traço de
 * luz) — o MESMO primeiro quadro que o canvas 2D pinta na hidratação.
 *
 *   node scripts/gerar-planeta.mjs
 *
 * Escreve `public/images/planeta-hero.avif` e `.webp` (desktop) e
 * `public/images/planeta-hero-celular.webp` (abaixo de 1024). O desenho NÃO é
 * copiado: o script importa `planeta2d.ts` (a nuvem, a paleta e o
 * rasterizador das partículas) e `tracos.ts` (as costas, o graticulado e o
 * pintor do traço, chamado com um PINCEL que escreve SVG no lugar do canvas),
 * no quadro de repouso (guinada 0, inclinação 0, escala 1, o Brasil em foco,
 * relógio em 0). As partículas vão por baixo e o traço por cima, somado em
 * `screen` — a mesma ordem do canvas. Mudou o planeta? Rode de novo.
 *
 * A imagem cobre a CAIXA inteira do globo (`.hero-globo`), quadrada, com o
 * planeta no mesmo raio (`PLANETA_K`). Ela é OPACA sobre preto e entra na
 * página com `mix-blend-mode: screen` (ver `.globe-foto` em `hero.css`).
 *
 * O `sharp` é o que vem com o Next. O `.ts` é lido pelo próprio Node (remoção
 * de tipos); o gancho abaixo só resolve o atalho `@/` e os imports sem extensão.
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
const { pintaPlaneta, TRACO_SOBRE } = await import(hero("tracos.ts"));
const { dadosDoPlaneta, janelaDoPlaneta, rasterizaPlaneta } = await import(hero("planeta2d.ts"));
const { EUROPEUS, PLANETA_K, PLANETA_K_LEVE, rede, REDE_PASSOS, REDE_PERNAS } = await import(hero("globeMath.ts"));
const { GAMA_SRGB } = await import(hero("cena.ts"));
const { PAISES_CAMPO } = await import(pathToFileURL(path.join(src, "components", "field", "formas.ts")).href);

/**
 * As variantes, com os MESMOS números do `HeroGlobe`: no celular a nuvem
 * leve, K maior, ganho 0,85, alfa sem gama e soma em sRGB; no desktop a nuvem
 * cheia, gama de 35% e soma em linear. O LADO é o da caixa em px de CSS, a
 * dpr 1; no desktop a caixa varia de ~880 a ~1120 e 1000 é o meio (a imagem é
 * esticada, e vale por menos de um segundo, até o canvas pintar).
 */
const VARIANTES = [
  { arquivo: "planeta-hero.avif", lado: 1000, leve: false, formato: "avif", qualidade: 40 },
  { arquivo: "planeta-hero.webp", lado: 800, leve: false, formato: "webp", qualidade: 50 },
  { arquivo: "planeta-hero-celular.webp", lado: 390, leve: true, formato: "webp", qualidade: 60 },
];

/* A COMPENSAÇÃO das partículas (medida no acabamento P6): a compressão e a
   reamostragem para a caixa real apagam os pontos finos. */
const COMPENSA_DESKTOP = 1.15;
const COMPENSA_CELULAR = 1.08;

/** O pincel SVG: o pedaço do canvas 2D que `pintaPlaneta` usa. */
function pincelSvg(escala) {
  let d = "";
  const partes = [];
  const n = (v) => (v * escala).toFixed(2);
  return {
    globalAlpha: 1,
    strokeStyle: "#000",
    lineWidth: 1,
    lineCap: "round",
    lineJoin: "round",
    beginPath() {
      d = "";
    },
    moveTo(x, y) {
      d += `M${n(x)} ${n(y)}`;
    },
    lineTo(x, y) {
      d += `L${n(x)} ${n(y)}`;
    },
    arc(x, y, r, a0, a1) {
      const cheio = Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6;
      if (cheio) {
        d += `M${n(x + r)} ${n(y)}A${n(r)} ${n(r)} 0 1 1 ${n(x - r)} ${n(y)}A${n(r)} ${n(r)} 0 1 1 ${n(x + r)} ${n(y)}`;
        return;
      }
      const grande = a1 - a0 > Math.PI ? 1 : 0;
      d += `M${n(x + r * Math.cos(a0))} ${n(y + r * Math.sin(a0))}A${n(r)} ${n(r)} 0 ${grande} 1 ${n(x + r * Math.cos(a1))} ${n(y + r * Math.sin(a1))}`;
    },
    stroke() {
      if (!d) return;
      partes.push(
        `<path d="${d}" fill="none" stroke="${this.strokeStyle}" stroke-opacity="${this.globalAlpha.toFixed(3)}" stroke-width="${(this.lineWidth * escala).toFixed(2)}" stroke-linecap="${this.lineCap}" stroke-linejoin="${this.lineJoin}"/>`,
      );
    },
    svg() {
      return partes.join("");
    },
  };
}

/** A rede, como o `malha()` do `HeroGlobe` a traça no repouso. */
function redeSvg(R, rp, ganho, escala) {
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
      d += `${caneta ? "L" : "M"}${((R + pts[i] * rp) * escala).toFixed(1)} ${((R - pts[i + 1] * rp) * escala).toFixed(1)}`;
      caneta = true;
    }
    const europa = EUROPEUS.has(perna[0]) || EUROPEUS.has(perna[1]);
    caminhos[europa ? "forte" : "fraca"] += d;
  });
  const linha = (d, alfa) =>
    `<path d="${d}" fill="none" stroke="#ff7700" stroke-width="${(1.9 * escala).toFixed(2)}" stroke-opacity="${(alfa * ganho).toFixed(3)}" stroke-linejoin="round"/>`;
  return linha(caminhos.fraca, 0.14) + linha(caminhos.forte, 0.3);
}

for (const v of VARIANTES) {
  const L = v.lado;
  const R = L / 2;
  const rp = R * (v.leve ? PLANETA_K_LEVE : PLANETA_K);
  const ganho = v.leve ? 0.85 : 1;

  /* AS PARTÍCULAS, sobre preto (premultiplicado), como o canvas as soma. */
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
      ganho,
      front: 0,
      crista: 0,
    },
    janela,
    soma,
    px,
  );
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

  /* O TRAÇO por cima (e a rede), em SVG transparente, na ordem do canvas. */
  const p = pincelSvg(1);
  pintaPlaneta(p, { cy: 1, sy: 0, cp: 1, sp: 0, R, rp, ativo: "BRL", ganho, tempo: 0, sobre: TRACO_SOBRE });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="${L}">${p.svg()}${redeSvg(R, rp, ganho, 1)}</svg>`;
  const destino = path.join(raiz, "public", "images", v.arquivo);
  await sharp(rgb, { raw: { width: L, height: L, channels: 3 } })
    .composite([{ input: Buffer.from(svg), blend: "over" }])
    [v.formato](
      v.formato === "avif" ? { quality: v.qualidade, effort: 9 } : { quality: v.qualidade, effort: 6, smartSubsample: true },
    )
    .toFile(destino);
  console.log(`${v.arquivo}: ${L}×${L}, ${(statSync(destino).size / 1024).toFixed(1)} kB`);
}
