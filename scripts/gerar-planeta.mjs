/**
 * Gera a IMAGEM ESTÁTICA do planeta em traço do hero — o MESMO primeiro quadro
 * que o canvas 2D pinta na hidratação (L1, "traço de luz").
 *
 *   node scripts/gerar-planeta.mjs
 *
 * Escreve `public/images/planeta-hero.avif` e `.webp` (desktop) e
 * `public/images/planeta-hero-celular.webp` (abaixo de 1024). O desenho NÃO é
 * copiado: o script importa `src/components/hero/tracos.ts` — as costas, o
 * graticulado, as cores e o pintor que o `HeroGlobe` usa por quadro — e o
 * chama com um PINCEL que escreve SVG no lugar do canvas, no quadro de
 * repouso (guinada 0, inclinação 0, escala 1, o Brasil em foco, relógio em 0).
 * Mudou o traço? Rode de novo.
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
const { pintaPlaneta } = await import(hero("tracos.ts"));
const { EUROPEUS, PLANETA_K, PLANETA_K_LEVE, rede, REDE_PASSOS, REDE_PERNAS } = await import(hero("globeMath.ts"));

/**
 * As variantes, com os MESMOS números do `HeroGlobe`: no celular K maior e
 * ganho 0,85. O LADO é o da caixa em px de CSS; no desktop a caixa varia de
 * ~880 a ~1120 e 1000 é o meio (a imagem é esticada, e vale por menos de um
 * segundo, até o canvas pintar). Traço fino comprime bem: AVIF no desktop,
 * WebP de reserva e no celular.
 */
const VARIANTES = [
  { arquivo: "planeta-hero.avif", lado: 1000, leve: false, formato: "avif", qualidade: 50 },
  { arquivo: "planeta-hero.webp", lado: 800, leve: false, formato: "webp", qualidade: 70 },
  { arquivo: "planeta-hero-celular.webp", lado: 780, leve: true, formato: "webp", qualidade: 70 },
];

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
  /* O lado em px de CSS da caixa (o celular é desenhado a 2×, como o canvas). */
  const css = v.leve ? 390 : v.lado;
  const escala = v.lado / css;
  const R = css / 2;
  const rp = R * (v.leve ? PLANETA_K_LEVE : PLANETA_K);
  const ganho = v.leve ? 0.85 : 1;
  const p = pincelSvg(escala);
  pintaPlaneta(p, { cy: 1, sy: 0, cp: 1, sp: 0, R, rp, ativo: "BRL", ganho, tempo: 0 });
  const L = v.lado;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="${L}"><rect width="100%" height="100%" fill="#000"/>${p.svg()}${redeSvg(R, rp, ganho, escala)}</svg>`;
  const destino = path.join(raiz, "public", "images", v.arquivo);
  await sharp(Buffer.from(svg))
    .flatten({ background: "#000" })
    [v.formato](
      v.formato === "avif" ? { quality: v.qualidade, effort: 9 } : { quality: v.qualidade, effort: 6, smartSubsample: true },
    )
    .toFile(destino);
  console.log(`${v.arquivo}: ${L}×${L}, ${(statSync(destino).size / 1024).toFixed(1)} kB`);
}
