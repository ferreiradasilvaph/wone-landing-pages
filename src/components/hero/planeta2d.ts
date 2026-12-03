/**
 * O PLANETA DE PARTÍCULAS NO 2D, sem DOM (rodada 3, 03/12).
 *
 * Tudo o que o canvas 2D do hero precisa para pintar o MESMO planeta que o 3D
 * — a paleta, os dados da nuvem e o rasterizador — mora aqui, num módulo puro,
 * por dois leitores: o `HeroGlobe`, que pinta o canvas por quadro, e o script
 * `scripts/gerar-planeta.mjs`, que pinta o MESMO primeiro quadro numa imagem
 * estática para o HTML do servidor (o planeta aparece no primeiro paint, antes
 * da hidratação). Uma conta, dois pintores: se a cor ou o sprite mudarem aqui,
 * rode o script de novo e a imagem continua igual ao canvas.
 */

import { nuvemDoPlaneta } from "./planeta";
import { BORDA_DENTRO, BORDA_FORA } from "./cena";

const LARANJA = "#ff7700";

/* --------------------------------------------------------------------------
   A PALETA DO PLANETA DE PARTÍCULAS NO 2D (03/12)

   O shader do 3D pinta cada ponto com `globoRepouso(h)` (âmbar embaixo, um frio
   discreto no meio, creme no alto, tudo puxado para o creme), as brasas em
   laranja, os aglomerados dos sete países em laranja cheio e os feixes do
   âmbar ao laranja (ver `field/glslGlobo.ts`). Aqui a mesma conta é feita UMA
   vez por ponto, em espaço linear como no three, e a cor cai num de dez
   baldes: seis degraus de altura, a brasa, o aglomerado e dois tons de feixe.
   O alfa, que muda com o giro (profundidade, borda, pulso), cai em oito
   níveis por quadro. Dez cores × oito níveis = no máximo 80 `fill` por quadro,
   e na prática uns 40 — contra um `fill` por ponto.
   -------------------------------------------------------------------------- */

/** As quatro cores do campo, as mesmas uniformes do 3D. */
const CAMPO_CREME = "#ffffe3";
const CAMPO_FRIO = "#a9b6d2";
const CAMPO_AMBAR = "#ffbf73";

type Rgb = [number, number, number];

/** sRGB (hex) → linear, como o `Color` do three faz com um hex. */
function linear(hex: string): Rgb {
  const v = parseInt(hex.slice(1), 16);
  const c = (x: number) => {
    const s = x / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return [c((v >> 16) & 255), c((v >> 8) & 255), c(v & 255)];
}

/** Linear → sRGB em 0–255, a saída do `linearToOutputTexel`. */
function saida([r, g, b]: Rgb): Rgb {
  const c = (x: number) => {
    const s = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, s)) * 255);
  };
  return [c(r), c(g), c(b)];
}

function mistura(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function degrau(a: number, b: number, x: number) {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/** `globoRepouso(h)` do shader, em linear. */
function repouso(h: number): Rgb {
  const creme = linear(CAMPO_CREME);
  let cor = mistura(linear(CAMPO_AMBAR), linear(CAMPO_FRIO), degrau(0.15, 0.55, h));
  cor = mistura(cor, creme, degrau(0.45, 0.95, h));
  return mistura(cor, creme, 0.45);
}

/** Degraus de altura da cor de repouso (o shader faz a conta contínua). */
const DEGRAUS_H = 12;
const LARANJA_LIN = linear(LARANJA);
const AMBAR_LIN = linear(CAMPO_AMBAR);
/** Os baldes de cor: doze de altura, brasa, aglomerado, quatro de feixe. */
const COR_BRASA = DEGRAUS_H;
const COR_AGLOMERADO = DEGRAUS_H + 1;
const COR_FEIXE = DEGRAUS_H + 2;
const FEIXE_TONS = 4;
const CORES_2D: Rgb[] = [
  ...Array.from({ length: DEGRAUS_H }, (_, k) => saida(repouso((k + 0.5) / DEGRAUS_H))),
  saida(mistura(repouso(0.5), LARANJA_LIN, 0.9)),
  saida(LARANJA_LIN),
  ...Array.from({ length: FEIXE_TONS }, (_, k) =>
    saida(mistura(AMBAR_LIN, LARANJA_LIN, (k + 0.5) / FEIXE_TONS)),
  ),
];

/**
 * O SPRITE DO 3D, O MESMO, NO 2D (03/12, rodada 3: "2D ≠ 3D no brilho").
 *
 * Até aqui o 2D desenhava um DISCO SÓLIDO de 0,4 do diâmetro do sprite do 3D,
 * metade dos pontos, e o alfa caía em nove níveis arredondados PARA BAIXO —
 * medido, a região do planeta saía com 22,9 de brilho médio contra 28,2 do 3D,
 * granulada e sem o anel do limbo (onde a face de trás e a da frente se somam).
 *
 * Agora o ponto do 2D É o ponto do 3D, rasterizado como a GPU o rasteriza: o
 * laço SOMA a luz de cada ponto num acumulador de ponto flutuante, pixel a
 * pixel — em cada pixel cujo centro cai no sprite de `gl_PointSize`, o alfa do
 * fragment shader, `(1 − 2r)^1,6` —, e entrega o quadro com um `putImageData`.
 * Todos os pontos da nuvem, não metade, com o alfa EXATO de cada um.
 *
 * POR QUE NÃO `drawImage` DE UM SPRITE, que foi a primeira tentativa: 30 mil
 * `drawImage` com `globalAlpha` por ponto mediram 106 ms por quadro no Chromium
 * de medição (contra 8 ms dos baldes de antes). A soma em JavaScript faz o
 * mesmo desenho com uns 300 mil acessos de memória e um envio de textura só.
 *
 * `ALFA_2D` é o ajuste fino contra o 3D, calibrado lado a lado no navegador no
 * MESMO quadro (ver o relatório da rodada 3).
 */
const ALFA_2D = 1;

/**
 * O GANHO DO DESKTOP (acabamento P6). Com a soma linear o 2D ainda saía um
 * degrau abaixo do 3D: medido a 1528×732 no pouso (1,35×), as duas camadas
 * pintando a MESMA câmera e fotografadas alternadamente, 26,8 contra 27,4 de
 * luminância média no disco — 4,2% a menos de luz própria (descontado o
 * fundo, 13,0). O ganho entra em luz LINEAR, antes da codificação sRGB, por
 * isso é maior que a diferença medida em sRGB. Só no desktop: o celular soma
 * em sRGB contra o 3D leve, outra conta.
 */
const ALFA_2D_LINEAR = 1.09;

/** As cores do 2D em sRGB de 0 a 1, para o acumulador do celular. */
const CORES_2D_UM = CORES_2D.map(([r, g, b]) => [r / 255, g / 255, b / 255] as Rgb);

/**
 * As mesmas cores em LINEAR, para o acumulador do desktop. Lá o 3D desenha
 * dentro do compositor, num alvo sRGB de 8 bits: a GPU soma a luz em espaço
 * LINEAR e só codifica no fim — e é isso que deixa os pontos fracos (o lado de
 * trás, o limbo) mais acesos no 3D do que numa soma em sRGB. Medido: somando em
 * sRGB, o 2D saía com 29,6 de brilho médio no disco contra 43,6 do 3D, e a
 * diferença crescia para a borda. O celular não tem compositor (o 3D leve
 * pinta direto no canvas, em sRGB), e lá a soma continua em sRGB.
 */
const CORES_2D_LIN = CORES_2D_UM.map(
  (c) =>
    c.map((x) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))) as Rgb,
);

/** Linear (0–1) → sRGB (0–255), tabelado. */
const SRGB_N = 4096;
const SRGB = Uint8ClampedArray.from({ length: SRGB_N }, (_, i) => {
  const x = i / (SRGB_N - 1);
  return Math.round((x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055) * 255);
});
/** A mesma tabela já dividida por 255 (a conversão por pixel não divide). */
const SRGB_UM = Float32Array.from(SRGB, (v) => v / 255);

/**
 * O PERFIL DO SPRITE tabelado em r² (r em fração do diâmetro, de 0 a 0,5):
 * `NUCLEO[q · NUCLEO_ESCALA]` = `(1 − 2√q)^1,6`.
 */
const NUCLEO_N = 2048;
const NUCLEO_ESCALA = (NUCLEO_N - 1) / 0.25;
const NUCLEO = Float32Array.from({ length: NUCLEO_N }, (_, i) =>
  Math.pow(Math.max(0, 1 - 2 * Math.sqrt(i / NUCLEO_ESCALA)), 1.6),
);

/** O desktop desenha a nuvem inteira, como o 3D. */
const PASSO_2D = 1;

/**
 * A GAMA DO ALFA TABELADA (acabamento P6, custo do 2D). `Math.pow` por ponto
 * era a conta mais cara do laço de pontos — 30 mil por quadro no desktop. A
 * tabela tem 4.097 degraus em [0, 1] (erro < 0,001 de alfa, abaixo do degrau
 * de 8 bits) e é refeita só se o expoente mudar (ele é fixo por montagem).
 */
const POT_N = 4096;
let potExpo = NaN;
const POT = new Float32Array(POT_N + 1);
function tabelaPot(expo: number) {
  if (expo === potExpo) return POT;
  potExpo = expo;
  for (let i = 0; i <= POT_N; i += 1) POT[i] = Math.pow(i / POT_N, expo);
  return POT;
}

/**
 * AS LINHAS SUJAS (acabamento P6). A janela do acumulador é o quadrado do
 * halo (1,5 do raio), mas a luz cobre só uma parte dele — a 1528×732 a janela
 * tem 668² = 446 mil pixels e o disco, ~140 mil. Zerar o acumulador inteiro e
 * convertê-lo inteiro custava quase metade do quadro. Agora cada linha guarda
 * o trecho [ini, fim] que algum ponto tocou NESTE quadro e no ANTERIOR (o que
 * acendeu no anterior precisa ser apagado), e só ele é convertido e zerado —
 * o acumulador sai sempre zerado para o quadro seguinte, sem `fill`.
 */
type Sujas = { lado: number; ini: Int32Array; fim: Int32Array; iniAnt: Int32Array; fimAnt: Int32Array };
const SUJAS = new WeakMap<Float32Array, Sujas>();
function sujasDe(soma: Float32Array, lado: number): Sujas {
  let s = SUJAS.get(soma);
  if (!s || s.lado !== lado) {
    /* Primeiro quadro desta janela: a linha inteira conta como "suja no
       anterior", para o `ImageData` (que pode vir de outro tamanho) sair
       limpo. */
    s = {
      lado,
      ini: new Int32Array(lado).fill(lado),
      fim: new Int32Array(lado).fill(-1),
      iniAnt: new Int32Array(lado).fill(0),
      fimAnt: new Int32Array(lado).fill(lado - 1),
    };
    soma.fill(0);
    SUJAS.set(soma, s);
  }
  return s;
}

/** O planeta, pronto para o laço do 2D: só o que ele lê por quadro. */
export type Planeta2D = {
  n: number;
  pos: Float32Array;
  /** |p|: os pontos do halo e dos feixes estão acima da superfície. */
  raio: Float32Array;
  alfa0: Float32Array;
  tam0: Float32Array;
  fase: Float32Array;
  /** k+1 do país (aglomerado OU feixe), 0 = nenhum. */
  pais: Uint8Array;
  cor: Uint8Array;
};

const PLANETA_2D: { cheio: Planeta2D | null; leve: Planeta2D | null } = {
  cheio: null,
  leve: null,
};

/**
 * A nuvem do 3D (`planeta.ts`), subamostrada e com a cor de cada ponto já
 * resolvida. Uma vez por variante e por página: a primeira montagem paga
 * (~10 ms para gerar os 30 mil pontos no desktop), e a cena 3D, quando chega,
 * recebe a mesma nuvem memorizada.
 */
export function dadosDoPlaneta(leve: boolean): Planeta2D {
  const chave = leve ? "leve" : "cheio";
  const pronto = PLANETA_2D[chave];
  if (pronto) return pronto;
  const nuvem = nuvemDoPlaneta(leve);
  const passo = leve ? 1 : PASSO_2D;
  const n = Math.floor(nuvem.n / passo);
  const p: Planeta2D = {
    n,
    pos: new Float32Array(n * 3),
    raio: new Float32Array(n),
    alfa0: new Float32Array(n),
    tam0: new Float32Array(n),
    fase: new Float32Array(n),
    pais: new Uint8Array(n),
    cor: new Uint8Array(n),
  };
  for (let k = 0; k < n; k += 1) {
    const i = k * passo;
    const x = nuvem.pos[i * 3];
    const y = nuvem.pos[i * 3 + 1];
    const z = nuvem.pos[i * 3 + 2];
    p.pos[k * 3] = x;
    p.pos[k * 3 + 1] = y;
    p.pos[k * 3 + 2] = z;
    p.raio[k] = Math.hypot(x, y, z) || 1;
    const fase = nuvem.rand[i * 4 + 2];
    p.fase[k] = fase;
    p.alfa0[k] = nuvem.rand[i * 4 + 1] * nuvem.alfa[i];
    p.tam0[k] = nuvem.rand[i * 4];
    const marca = nuvem.pais[i];
    p.pais[k] = Math.abs(marca);
    if (marca > 0) p.cor[k] = COR_AGLOMERADO;
    else if (marca < 0)
      p.cor[k] = COR_FEIXE + Math.min(FEIXE_TONS - 1, Math.floor(fase * FEIXE_TONS));
    else if (nuvem.rand[i * 4 + 3] > 0.5) p.cor[k] = COR_BRASA;
    else {
      /* A altura do shader: `position.y · 0,465 + 0,5`, com o desvio da fase. */
      const h = Math.min(1, Math.max(0, y * 0.465 + 0.5 + (fase - 0.5) * 0.4));
      p.cor[k] = Math.min(DEGRAUS_H - 1, Math.floor(h * DEGRAUS_H));
    }
  }
  PLANETA_2D[chave] = p;
  return p;
}

/* --------------------------------------------------------------------------
   O RASTERIZADOR
   -------------------------------------------------------------------------- */

/**
 * A JANELA DO ACUMULADOR, em px de DISPOSITIVO: o quadrado que cabe o planeta
 * com halo e feixes (1,5 do raio) e o maior sprite — o resto da caixa é vazio
 * e não paga conversão nem envio. `x0` vale para os dois eixos (a caixa é
 * quadrada e o planeta centrado).
 */
export function janelaDoPlaneta(R: number, rp: number, dpr: number, larguraCanvas: number) {
  const meio = Math.min(R, rp * 1.5 + 14);
  const x0 = Math.max(0, Math.floor((R - meio) * dpr));
  const lado = Math.max(1, Math.min(larguraCanvas - x0, Math.ceil(2 * meio * dpr) + 2));
  return { x0, lado };
}

/** O quadro que se pede ao rasterizador. */
export type QuadroPlaneta = {
  planeta: Planeta2D;
  /** Cosseno e seno da guinada e da inclinação. */
  cy: number;
  sy: number;
  cp: number;
  sp: number;
  /** Meia caixa, em px de CSS, e o raio do planeta na tela (`K · escala · R`). */
  R: number;
  rp: number;
  dpr: number;
  escala: number;
  /** O relógio da cena, em s (o pulso dos sete países). */
  tempo: number;
  /** O país da vez na ordem de `PAISES_CAMPO`, +1 (o `uFoco` do 3D). */
  foco1: number;
  /** A gama do alfa do 3D (ver `GAMA_SRGB`). */
  expoAlfa: number;
  /** Somar a luz em linear, como o compositor do 3D (ver `CORES_2D_LIN`). */
  somaLinear: boolean;
  ganho: number;
  /** A onda de entrada: o front e a crista em px da caixa (0 = sem onda). */
  front: number;
  crista: number;
};

/**
 * PINTA O PLANETA num acumulador de luz e entrega os pixels (RGBA não
 * premultiplicado, como o `ImageData`) da janela `janela`.
 *
 * Cada ponto da nuvem é o ponto do 3D, rasterizado como a GPU o rasteriza: o
 * diâmetro de `gl_PointSize` (teto de 24 px de CSS, piso de 1 px de
 * dispositivo) e, em cada pixel cujo CENTRO cai no disco, o alfa `(1 − 2r)^1,6`
 * do fragment shader — tabelado em r² para não pagar raiz nem potência por
 * pixel. A cor é SOMADA (mistura aditiva).
 */
export function rasterizaPlaneta(
  o: QuadroPlaneta,
  janela: { x0: number; lado: number },
  soma: Float32Array,
  px8: Uint8ClampedArray,
) {
  const { planeta: pl, cy, sy, cp, sp, R, rp, dpr, tempo, foco1, expoAlfa, ganho, front, crista } = o;
  const { x0, lado } = janela;
  const n = pl.n;
  /* `uGrao` do 3D: as partículas crescem devagar com a escala. */
  const graoP = Math.min(1.8, Math.max(0.8, Math.sqrt(o.escala / 1.35)));
  const ganhoOnda = front > 0 || crista > 0;
  const paleta = o.somaLinear ? CORES_2D_LIN : CORES_2D_UM;
  const pot = expoAlfa === 1 ? null : tabelaPot(expoAlfa);
  const sujas = sujasDe(soma, lado);
  const { ini, fim } = sujas;
  /* `ndc > BORDA_DENTRO` comparado ao quadrado: a raiz só para quem está na
     faixa da borda. */
  const kNdc = rp / R;
  const bordaDentro2 = (BORDA_DENTRO * BORDA_DENTRO) / (kNdc * kNdc);
  const alfaFinal = ALFA_2D * (o.somaLinear ? ALFA_2D_LINEAR : 1) * ganho;

  for (let i = 0; i < n; i += 1) {
    const x = pl.pos[i * 3];
    const y = pl.pos[i * 3 + 1];
    const z = pl.pos[i * 3 + 2];
    const x1 = cy * x + sy * z;
    const z1 = -sy * x + cy * z;
    const y2 = cp * y - sp * z1;
    const z2 = sp * y + cp * z1;
    const sx = R + x1 * rp;
    const sv = R - y2 * rp;
    if (ganhoOnda && sv < front) continue;
    const nz = z2 / pl.raio[i];

    let a = pl.alfa0[i];
    let tam = pl.tam0[i];
    const m = pl.pais[i];
    if (m !== 0) {
      const foco = m === foco1 ? 1 : 0;
      const pulso = 0.5 + 0.5 * Math.sin(tempo * 2.2 - pl.fase[i] * 6 + m);
      a = (0.6 + pulso * 0.4) * (1 + foco * 0.9);
      tam *= 1.1 + foco * 0.7;
    }
    /* PROFUNDIDADE: o lado de trás apaga até 28% (a mesma rampa do 3D). */
    let u = (nz + 0.6) / 1.15;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    a *= (0.28 + 0.72 * u * u * (3 - 2 * u)) * 0.75;
    /* A BORDA DO CANVAS, como no shader: RADIAL (ver `BORDA_DENTRO`). */
    const r2 = x1 * x1 + y2 * y2;
    if (r2 > bordaDentro2) {
      const ndc = Math.sqrt(r2) * kNdc;
      let b = (ndc - BORDA_DENTRO) / (BORDA_FORA - BORDA_DENTRO);
      b = b > 1 ? 1 : b;
      a *= 1 - b * b * (3 - 2 * b);
    }
    if (a > 1) a = 1;
    a = (pot ? pot[(a * POT_N + 0.5) | 0] : a) * alfaFinal;
    if (ganhoOnda && sv < front + crista) a *= 1.8;
    if (a < 0.002) continue;
    if (a > 1) a = 1;

    let d = 3 * tam * graoP * (0.85 + 0.25 * nz);
    if (d > 24) d = 24;
    let D = d * dpr;
    if (D < 1) D = 1;
    const h = D * 0.5;
    const px = sx * dpr - x0;
    const py = sv * dpr - x0;
    const ix0 = Math.max(0, Math.ceil(px - h - 0.5));
    const ix1 = Math.min(lado - 1, Math.floor(px + h - 0.5));
    const iy0 = Math.max(0, Math.ceil(py - h - 0.5));
    const iy1 = Math.min(lado - 1, Math.floor(py + h - 0.5));
    if (ix0 > ix1 || iy0 > iy1) continue;
    const inv = 1 / (D * D);
    const c = paleta[pl.cor[i]];
    const cr = c[0] * a;
    const cg = c[1] * a;
    const cb = c[2] * a;
    for (let yy = iy0; yy <= iy1; yy += 1) {
      const dy = yy + 0.5 - py;
      const v = dy * dy * inv;
      if (v >= 0.25) continue;
      if (ix0 < ini[yy]) ini[yy] = ix0;
      if (ix1 > fim[yy]) fim[yy] = ix1;
      let idx = (yy * lado + ix0) * 3;
      for (let xx = ix0; xx <= ix1; xx += 1, idx += 3) {
        const dx = xx + 0.5 - px;
        const q = dx * dx * inv + v;
        if (q >= 0.25) continue;
        const w = NUCLEO[(q * NUCLEO_ESCALA) | 0];
        soma[idx] += cr * w;
        soma[idx + 1] += cg * w;
        soma[idx + 2] += cb * w;
      }
    }
  }

  /* Luz somada → pixel: o canal mais aceso vira o alfa, e a cor é desfeita
     dele (não-premultiplicado). Composto sobre o fundo da página, isto é a
     soma aditiva que o canvas 3D entrega. */
  const topo = SRGB_N - 1;
  const linear = o.somaLinear;
  /* Um pixel, uma escrita de 32 bits (RGBA em little-endian, que é a ordem
     de memória de toda plataforma onde isto roda) em vez de quatro de 8. */
  const px32 = vista32(px8);
  const { iniAnt, fimAnt } = sujas;
  for (let yy = 0; yy < lado; yy += 1) {
    /* O trecho desta linha: o que acendeu agora OU no quadro anterior. */
    const a0 = ini[yy] < iniAnt[yy] ? ini[yy] : iniAnt[yy];
    const a1 = fim[yy] > fimAnt[yy] ? fim[yy] : fimAnt[yy];
    iniAnt[yy] = ini[yy];
    fimAnt[yy] = fim[yy];
    ini[yy] = lado;
    fim[yy] = -1;
    if (a1 < a0) continue;
    const pFim = yy * lado + a1;
    for (let p = yy * lado + a0, j = p * 3; p <= pFim; p += 1, j += 3) {
      let r = soma[j];
      let g = soma[j + 1];
      let b = soma[j + 2];
      /* O vazio é a maior parte da janela: sai antes de qualquer conta. */
      if (r === 0 && g === 0 && b === 0) {
        px32[p] = 0;
        continue;
      }
      /* Lido, zerado: o acumulador sai limpo para o próximo quadro. */
      soma[j] = 0;
      soma[j + 1] = 0;
      soma[j + 2] = 0;
      if (linear) {
        /* Codifica a soma linear em sRGB, como o alvo do compositor faz. */
        r = SRGB_UM[r >= 1 ? topo : (r * topo) | 0];
        g = SRGB_UM[g >= 1 ? topo : (g * topo) | 0];
        b = SRGB_UM[b >= 1 ? topo : (b * topo) | 0];
      }
      let mx = r > g ? r : g;
      if (b > mx) mx = b;
      if (mx < 0.002) {
        px32[p] = 0;
        continue;
      }
      if (mx > 1) {
        r = r > 1 ? 1 : r;
        g = g > 1 ? 1 : g;
        b = b > 1 ? 1 : b;
        mx = 1;
      }
      const k = 255 / mx;
      px32[p] =
        (((mx * 255 + 0.5) | 0) << 24) |
        (((b * k + 0.5) | 0) << 16) |
        (((g * k + 0.5) | 0) << 8) |
        ((r * k + 0.5) | 0);
    }
  }
}

/** A vista de 32 bits do `ImageData`, uma por buffer (ver a conversão). */
const VISTAS = new WeakMap<ArrayBufferLike, Uint32Array>();
function vista32(px8: Uint8ClampedArray) {
  let v = VISTAS.get(px8.buffer);
  if (!v) {
    v = new Uint32Array(px8.buffer, px8.byteOffset, px8.length >> 2);
    VISTAS.set(px8.buffer, v);
  }
  return v;
}
