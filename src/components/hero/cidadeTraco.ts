/**
 * SÃO PAULO EM TRAÇO DE LUZ — os dados (rodada L1, no lugar das partículas).
 *
 * Tudo em SEGMENTOS, em metros, no referencial tangente do mapa (x leste, y
 * norte, z para cima, origem no centro da textura de 22 km — o mesmo da cena
 * sólida e da cidade de partículas que esta substitui):
 *
 *   vias      as polilinhas que `scripts/gerar-tracos.mjs` tirou das duas
 *             texturas noturnas (`spVias.ts`), avenidas e ruas;
 *   prédios   ARAME — o contorno do telhado e as quinas verticais — a partir
 *             dos contornos do OSM que o repositório já tinha (`spPredios.json`);
 *   torre     as arestas do corte da torre (embasamento, três fustes, coroa,
 *             remate), os pavimentos de quatro em quatro e as duas antenas;
 *   letreiro  a marca da Wone em VETOR (os anéis e os chevrons de `WoneMark`,
 *             via `tracos.marcaWone`) nas fachadas sul e norte do fuste C.
 *
 * Cada segmento leva também uma DISTÂNCIA normalizada ao longo da sua
 * polilinha (0 a 1000): é com ela que o `LineMaterial` tracejado DESENHA a
 * linha do começo para o fim (a revelação do mergulho) e faz o SINAL correr.
 *
 * Determinístico (sem `Math.random`): a mesma cidade em toda visita.
 */

import { SP_MAPA } from "./spMapa";
import dadosPredios from "./spPredios.json";
import { VIAS22_AVENIDAS, VIAS22_RUAS, VIAS4_AVENIDAS, VIAS4_RUAS } from "./spVias";
import { marcaWone, polilinhas } from "./tracos";

/** Metros por unidade de esfera: o raio 1 do globo é o raio da Terra. */
export const RAIO_TERRA = 6_371_000;
/** O chão da cena, 30 m acima da esfera (higiene de profundidade). */
export const ALTURA_CHAO = 30;

/**
 * AS FAIXAS DE MONTAGEM, em escala de tela do mergulho (`cena().sp.zoom`):
 * [monta de, monta até, sai de, sai até] — `sai` 0 = nunca sai. As mesmas da
 * cidade de partículas: vias de 22 km, vias de 4 km, prédios, torre, letreiro.
 */
export const BANDAS: readonly (readonly [number, number, number, number])[] = [
  /* L2: [14, 110] → [7, 60], cruzando com os pontos do planeta (que cedem
     de 9 a 36, `LIMIAR.pontos`): sem buraco no meio do mergulho. */
  [7, 60, 3200, 9000],
  [500, 2000, 0, 0],
  [1300, 4800, 0, 0],
  [1500, 5200, 0, 0],
  [4200, 8800, 0, 0],
];

/* A torre (ficção), em metros, com a origem no pé dela — o corte de sempre. */
/* Exportados desde a L3: a cidade em LUZ (`cidadeLuz.ts`) põe as janelas na
   mesma torre, e a torre tem uma medida só. */
export const PE_DIREITO = 3.7;
export const EMBASAMENTO = { z0: 0, z1: 15, lado: 76 } as const;
export const MARQUISE = { z: 14.4, lado: 88 } as const;
export const FUSTES = [
  { z0: 15, z1: 108, lado: 58 },
  { z0: 108, z1: 180, lado: 50 },
  { z0: 180, z1: 240, lado: 42 },
] as const;
export const COROA = { z0: 240, z1: 278, lado: 34 } as const;
export const REMATE = { z0: 278, z1: 284, lado: 36 } as const;
export const LOGO_LARGURA = 36;
export const LOGO_FACHADA_Z = 206;

const MEIO = SP_MAPA.lado / 2;
export const TORRE_X = (SP_MAPA.torre.px - MEIO) * SP_MAPA.metrosPorPixel;
export const TORRE_Y = -(SP_MAPA.torre.py - MEIO) * SP_MAPA.metrosPorPixel;
/** O centro da torre a meia altura do fuste A (o alvo do retrato). */
export const TORRE_TOPO = REMATE.z1;

/** Um lote de segmentos: posições (6 por segmento), cores (6) e distâncias (2). */
export type Lote = { pos: Float32Array; cor: Float32Array; dist: Float32Array; n: number };

class Junta {
  pos: number[] = [];
  cor: number[] = [];
  dist: number[] = [];
  seg(ax: number, ay: number, az: number, bx: number, by: number, bz: number, c: readonly number[], d0 = 0, d1 = 1000) {
    this.pos.push(ax, ay, az, bx, by, bz);
    this.cor.push(c[0], c[1], c[2], c[0], c[1], c[2]);
    this.dist.push(d0, d1);
  }
  fecha(): Lote {
    return {
      pos: new Float32Array(this.pos),
      cor: new Float32Array(this.cor),
      dist: new Float32Array(this.dist),
      n: this.dist.length / 2,
    };
  }
}

/** Uma cor sRGB "#rrggbb" vezes um alfa, já em LINEAR (o que o shader soma). */
export function linear(hex: string, alfa = 1): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  const f = (c: number) => {
    const s = (c / 255) * alfa;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return [f((v >> 16) & 255), f((v >> 8) & 255), f(v & 255)];
}

function hash(a: number, b: number) {
  let x = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b);
  x ^= Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function suave(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/* ----------------------------------------------------------------- vias */

/**
 * As vias de um mapa: a distância de cada segmento é a fração da polilinha
 * (0–1000) — para o REVELAR — e, em `fase`, a mesma fração deslocada por uma
 * fase própria de cada via — para os SINAIS não correrem em uníssono.
 */
function vias(b64: string, cor: readonly number[], semente: number, fase: boolean) {
  const j = new Junta();
  const linhas = polilinhas(b64);
  linhas.forEach((l, k) => {
    let total = 0;
    for (let i = 2; i < l.length; i += 2) total += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]);
    if (total <= 0) return;
    const desloca = fase ? hash(semente, k) * 1000 : 0;
    let feito = 0;
    for (let i = 2; i < l.length; i += 2) {
      const s = Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]);
      const d0 = (feito / total) * 1000 + desloca;
      feito += s;
      const d1 = (feito / total) * 1000 + desloca;
      j.seg(l[i - 2], l[i - 1], 0, l[i], l[i + 1], 0, cor, d0, d1);
    }
  });
  return j.fecha();
}

export type Vias = {
  avenidas: Lote;
  ruas: Lote;
  /** As avenidas de novo, com a fase dos sinais. */
  sinais: Lote;
};

export function vias22(): Vias {
  return {
    avenidas: vias(VIAS22_AVENIDAS, linear("#ff8a1f", 0.85), 1, false),
    ruas: vias(VIAS22_RUAS, linear("#ffab4a", 0.4), 2, false),
    sinais: vias(VIAS22_AVENIDAS, linear("#ffffe3", 1), 3, true),
  };
}

export function vias4(): Vias {
  return {
    avenidas: vias(VIAS4_AVENIDAS, linear("#ff8a1f", 0.9), 4, false),
    ruas: vias(VIAS4_RUAS, linear("#ffab4a", 0.42), 5, false),
    sinais: vias(VIAS4_AVENIDAS, linear("#ffffe3", 1), 6, true),
  };
}

/* -------------------------------------------------------------- prédios */

/** A régua do afunilamento da borda: os prédios somem entre 950 e 1.200 m. */
const RAIO_CHEIO = 950;
const RAIO_BORDA = 1200;

/**
 * Os prédios em ARAME: o contorno do telhado e as quinas verticais (só onde o
 * contorno dobra mais de 25°, senão uma fachada curva vira grade). A cor vai do
 * frio no pé da altura ao creme no alto, e apaga com a distância à torre.
 */
export function predios(): Lote {
  const j = new Junta();
  const fonte = dadosPredios.predios as ReadonlyArray<{ c: number[][]; h: number | null }>;
  const frio = [0xa9 / 255, 0xb6 / 255, 0xd2 / 255];
  const creme = [1, 1, 0xe3 / 255];
  for (let i = 0; i < fonte.length; i += 1) {
    const c = fonte[i].c;
    let n = c.length;
    if (n > 3 && c[0][0] === c[n - 1][0] && c[0][1] === c[n - 1][1]) n -= 1;
    if (n < 3) continue;
    let dobro = 0;
    let cx = 0;
    let cy = 0;
    for (let k = 0, m = n - 1; k < n; m = k++) {
      dobro += c[m][0] * c[k][1] - c[k][0] * c[m][1];
      cx += c[k][0];
      cy += c[k][1];
    }
    const area = Math.abs(dobro) / 2;
    if (area < 12) continue;
    cx /= n;
    cy /= n;
    const dist = Math.hypot(cx, cy);
    /* O pé da torre não divide o chão com ninguém. */
    if (dist < 52) continue;
    const corte = 1 - suave(RAIO_CHEIO, RAIO_BORDA, dist);
    if (corte <= 0.02) continue;
    let bruta = fonte[i].h;
    if (bruta == null) bruta = 9 + 21 * suave(10, 63, Math.sqrt(area)) + (hash(i, 7) - 0.5) * 4;
    const h = bruta * corte;
    if (h < 2) continue;
    /* Alfa: perto da torre mais aceso; os altos um pouco mais. */
    const a = (0.16 + 0.22 * (1 - suave(250, 1100, dist))) * corte * (0.8 + 0.2 * suave(10, 80, h));
    const t = suave(5, 90, h);
    const cor = [0, 1, 2].map((q) => frio[q] + (creme[q] - frio[q]) * (0.35 + 0.65 * t));
    const lin = linear(
      "#" + cor.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join(""),
      a,
    );
    const ox = TORRE_X;
    const oy = TORRE_Y;
    for (let k = 0; k < n; k += 1) {
      const p = c[k];
      const q = c[(k + 1) % n];
      const o = c[(k + n - 1) % n];
      /* O telhado. */
      j.seg(ox + p[0], oy + p[1], h, ox + q[0], oy + q[1], h, lin);
      /* A quina, se o contorno dobra aqui. */
      const ax = p[0] - o[0];
      const ay = p[1] - o[1];
      const bx = q[0] - p[0];
      const by = q[1] - p[1];
      const cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
      if (n <= 6 || cos < Math.cos((25 * Math.PI) / 180)) {
        j.seg(ox + p[0], oy + p[1], 0, ox + p[0], oy + p[1], h, lin);
      }
    }
  }
  return j.fecha();
}

/* ---------------------------------------------------------------- torre */

export type Torre = { arestas: Lote; pavimentos: Lote; anel: Lote };

/** A torre em arestas âmbar, os pavimentos de 4 em 4 e o anel de luz do pé. */
export function torre(): Torre {
  const arestas = new Junta();
  const pav = new Junta();
  const anel = new Junta();
  const ox = TORRE_X;
  const oy = TORRE_Y;
  const laranja = linear("#ff7700", 1);
  const ambar = linear("#ffab4a", 0.75);
  const creme = linear("#ffffe3", 0.9);
  const andar = linear("#ffab4a", 0.28);

  const quadrado = (j: Junta, lado: number, z: number, cor: readonly number[]) => {
    const h = lado / 2;
    const P = [
      [-h, -h],
      [h, -h],
      [h, h],
      [-h, h],
    ];
    for (let k = 0; k < 4; k += 1) {
      const a = P[k];
      const b = P[(k + 1) % 4];
      j.seg(ox + a[0], oy + a[1], z, ox + b[0], oy + b[1], z, cor);
    }
  };
  const caixa = (lado: number, z0: number, z1: number, cor: readonly number[]) => {
    const h = lado / 2;
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      arestas.seg(ox + sx * h, oy + sy * h, z0, ox + sx * h, oy + sy * h, z1, cor);
    }
    quadrado(arestas, lado, z0, cor);
    quadrado(arestas, lado, z1, cor);
    /* Os pavimentos, de quatro em quatro andares. */
    for (let z = z0 + PE_DIREITO * 4; z < z1 - 1; z += PE_DIREITO * 4) quadrado(pav, lado, z, andar);
  };

  caixa(EMBASAMENTO.lado, EMBASAMENTO.z0, EMBASAMENTO.z1, ambar);
  quadrado(arestas, MARQUISE.lado, MARQUISE.z, ambar);
  for (const f of FUSTES) caixa(f.lado, f.z0, f.z1, laranja);
  caixa(COROA.lado, COROA.z0, COROA.z1, laranja);
  caixa(REMATE.lado, REMATE.z0, REMATE.z1, creme);
  /* As antenas. */
  arestas.seg(ox - 8, oy, REMATE.z1, ox - 8, oy, REMATE.z1 + 22, creme);
  arestas.seg(ox + 9, oy + 4, REMATE.z1, ox + 9, oy + 4, REMATE.z1 + 16, creme);

  /* O ANEL do pé: um círculo de luz no chão em volta da torre, com a
     distância normalizada para o sinal correr nele. */
  const N = 72;
  const r = 64;
  for (let k = 0; k < N; k += 1) {
    const a0 = (k / N) * Math.PI * 2;
    const a1 = ((k + 1) / N) * Math.PI * 2;
    anel.seg(
      ox + r * Math.cos(a0),
      oy + r * Math.sin(a0),
      0.5,
      ox + r * Math.cos(a1),
      oy + r * Math.sin(a1),
      0.5,
      ambar,
      (k / N) * 1000,
      ((k + 1) / N) * 1000,
    );
  }
  return { arestas: arestas.fecha(), pavimentos: pav.fecha(), anel: anel.fecha() };
}

/* ------------------------------------------------------------- letreiro */

export type Letreiro = { aneis: Lote; chevrons: Lote };

/**
 * A marca na fachada sul (a que a câmera olha) do fuste C, centrada em
 * 206 m (o eixo u da norte, se um dia voltar, é invertido). Os anéis no
 * gradiente âmbar → laranja fundo do logo; os chevrons em creme.
 */
export function letreiro(): Letreiro {
  const aneis = new Junta();
  const chevrons = new Junta();
  const { aneis: A, chevrons: C } = marcaWone();
  const escala = LOGO_LARGURA / 838;
  const fuste = FUSTES[FUSTES.length - 1];
  const ox = TORRE_X;
  const oy = TORRE_Y;
  const gradiente = (x: number) => {
    const t = x / 838;
    const a = linear("#ffab4a", 1);
    const b = linear("#ff7700", 1);
    const c = linear("#f25200", 1);
    return t < 0.45
      ? a.map((v, i) => v + (b[i] - v) * (t / 0.45))
      : b.map((v, i) => v + (c[i] - v) * ((t - 0.45) / 0.55));
  };
  const creme = linear("#ffffe3", 1);
  /* Só a fachada SUL: o traço não tem oclusão (aditivo, sem profundidade), e
     com as duas a marca de trás aparecia através do prédio, como um segundo
     logo empilhado (medido na captura L1 da fachada). */
  for (const face of [-1]) {
    const y = oy + face * (fuste.lado / 2 + 0.6);
    /* u: sul olha para -y, e o leste fica à direita de quem olha. */
    const u = (x: number) => ox + (face < 0 ? 1 : -1) * (x - 419) * escala;
    const z = (yy: number) => LOGO_FACHADA_Z + (261 - yy) * escala;
    const poe = (j: Junta, l: number[], cor: (x: number) => readonly number[]) => {
      let total = 0;
      for (let i = 2; i < l.length; i += 2) total += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]);
      let feito = 0;
      for (let i = 2; i < l.length; i += 2) {
        const s = Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]);
        const d0 = (feito / total) * 1000;
        feito += s;
        j.seg(u(l[i - 2]), y, z(l[i - 1]), u(l[i]), y, z(l[i + 1]), cor(l[i]), d0, (feito / total) * 1000);
      }
    };
    for (const l of A) poe(aneis, l, gradiente);
    for (const l of C) poe(chevrons, l, () => creme);
  }
  return { aneis: aneis.fecha(), chevrons: chevrons.fecha() };
}
