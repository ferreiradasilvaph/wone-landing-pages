/**
 * SÃO PAULO EM LUZ — o amostrador da MATÉRIA LUMINOSA da cidade (rodada L3).
 *
 * Pedido do dono: "o globo está perfeito, mas esses dois últimos zooms deixou
 * com um aspecto muito de formas geométricas". Os dois últimos zooms (a
 * contemplação do bairro e o retrato da torre) eram só ARAME. O globo, que ele
 * aprova, é HÍBRIDO: massa de partículas e o traço de luz por cima. Aqui a
 * cidade ganha a mesma receita: a MASSA é luz em pontos — janelas acesas nas
 * fachadas, telhados apagados, a luz difusa que vaza dos quarteirões para a
 * rua e as correntes de faróis e lanternas nas vias —, e o traço da
 * `SaoPauloTraco` fica como ACENTO (arestas da torre, contorno das avenidas,
 * letreiro).
 *
 * Reaproveita o amostrador da rodada h7-A (`cidadePontos.ts`, no git em
 * 45ba93a) — a grade de janelas de 3,2 × 3,7 m, os telhados em ladrilho, a
 * torre por vãos —, sem as texturas: as vias saem das MESMAS polilinhas que o
 * traço desenha (`spVias.ts`), então a corrente corre exatamente dentro do
 * contorno da avenida. Puro (sem DOM, sem three): roda num Web Worker
 * (`cidadeLuz.worker.ts`).
 *
 * Saída: dois lotes, em metros, no referencial tangente do mapa (o mesmo do
 * traço): `massa` (creme/frio, fora do brilho) e `energia` (âmbar/laranja, na
 * camada do bloom). Por ponto:
 *   pos    xyz;
 *   cor    rgb linear;
 *   info   tamanho (m), alfa, fase [0,1), banda (índice em `BANDAS`);
 *   extra  vias: direção xy, trecho (m), velocidade (m/s, com sinal);
 *          o resto: normal xyz e o alfa de costas.
 *
 * Determinístico (sorteio com semente fixa): a mesma cidade em toda visita.
 */

import dadosPredios from "./spPredios.json";
import { VIAS4_AVENIDAS, VIAS4_RUAS } from "./spVias";
import { polilinhas } from "./tracos";
import {
  COROA,
  EMBASAMENTO,
  FUSTES,
  linear,
  LOGO_FACHADA_Z,
  LOGO_LARGURA,
  MARQUISE,
  PE_DIREITO,
  REMATE,
  TORRE_X,
  TORRE_Y,
} from "./cidadeTraco";

/** As bandas de `BANDAS` (cidadeTraco) que cada família usa. */
const BANDA_VIAS = 1;
const BANDA_PREDIOS = 2;
const BANDA_TORRE = 3;

const VAO = 3.2;
const TORRE_TOPO = REMATE.z1;
const LOGO_ALTURA = (LOGO_LARGURA * 522) / 838;

/* ---------------------------------------------------------------- paleta */

type Rgb = readonly [number, number, number];
const CREME = linear("#ffffe3");
const FRIO = linear("#a9b6d2");
const AMBAR = linear("#ffbf73");
const LARANJA = linear("#ff7700");
const OURO = linear("#ffab4a");

function mix(a: Rgb, b: Rgb, t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function suave(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** A cor de repouso do planeta (`globoRepouso`), puxada para o creme. */
function repouso(h: number): [number, number, number] {
  let c = mix(AMBAR, FRIO, suave(0.15, 0.55, h));
  c = mix(c, CREME, suave(0.45, 0.95, h));
  return mix(c, CREME, 0.45);
}

function gerador(semente: number) {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(a: number, b: number, c: number, d: number) {
  let x = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b);
  x ^= Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  x ^= x >>> 13;
  x = Math.imul(x ^ Math.imul(c + 0x1b873593, 0xcc9e2d51), 0x85ebca6b);
  x ^= Math.imul(d + 0x27d4eb2f, 0x165667b1);
  x ^= x >>> 16;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}

/* ------------------------------------------------------------------ lote */

export type LoteLuz = {
  n: number;
  pos: Float32Array;
  cor: Float32Array;
  info: Float32Array;
  extra: Float32Array;
};

export type LuzCidade = { massa: LoteLuz; energia: LoteLuz; eixo: [number, number] };

class Acumula {
  n = 0;
  cap = 0;
  pos = new Float32Array(0);
  cor = new Float32Array(0);
  info = new Float32Array(0);
  extra = new Float32Array(0);

  private cresce() {
    const cap = Math.max(8192, this.cap * 2);
    const novo = (velho: Float32Array, k: number) => {
      const a = new Float32Array(cap * k);
      a.set(velho);
      return a;
    };
    this.pos = novo(this.pos, 3);
    this.cor = novo(this.cor, 3);
    this.info = novo(this.info, 4);
    this.extra = novo(this.extra, 4);
    this.cap = cap;
  }

  poe(x: number, y: number, z: number, c: Rgb, tam: number, alfa: number, fase: number, banda: number, e0: number, e1: number, e2: number, e3: number) {
    if (this.n >= this.cap) this.cresce();
    const i = this.n++;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.cor[i * 3] = c[0];
    this.cor[i * 3 + 1] = c[1];
    this.cor[i * 3 + 2] = c[2];
    this.info[i * 4] = tam;
    this.info[i * 4 + 1] = alfa;
    this.info[i * 4 + 2] = fase;
    this.info[i * 4 + 3] = banda;
    this.extra[i * 4] = e0;
    this.extra[i * 4 + 1] = e1;
    this.extra[i * 4 + 2] = e2;
    this.extra[i * 4 + 3] = e3;
  }

  fecha(): LoteLuz {
    return {
      n: this.n,
      pos: this.pos.slice(0, this.n * 3),
      cor: this.cor.slice(0, this.n * 3),
      info: this.info.slice(0, this.n * 4),
      extra: this.extra.slice(0, this.n * 4),
    };
  }
}

/* ------------------------------------------------------------- orçamento */

type Orcamento = { correntes: number; difuso: number; predios: number; torre: number };
/* ≈ 112 mil pontos no desktop e ≈ 43 mil no celular (o teto pedido: 120 e 45). */
const ORC_DESKTOP: Orcamento = { correntes: 24000, difuso: 5000, predios: 58000, torre: 1 };
const ORC_LEVE: Orcamento = { correntes: 9000, difuso: 2000, predios: 21000, torre: 0.5 };

/* ------------------------------------------------------------------ vias */

/** Peso de densidade por distância à torre (o quadro da contemplação). */
function pesoVia(d: number) {
  return 0.25 + 1 / (1 + (d * d) / (650 * 650));
}

/**
 * AS CORRENTES: faróis (creme) e lanternas (laranja) deslizando pelas vias.
 * Cada ponto mora num trecho da polilinha e, no shader, desliza por ele numa
 * janela senoidal de brilho — fluxo, não tracejado. Nas avenidas os dois
 * sentidos andam separados por meia pista (mão e contramão).
 */
function correntes(n: number, nDifuso: number, saida: { massa: Acumula; energia: Acumula }) {
  const rnd = gerador(7331);
  type Seg = { ax: number; ay: number; ux: number; uy: number; s: number; w: number; av: boolean };
  const segs: Seg[] = [];
  let soma = 0;
  const junta = (b64: string, av: boolean) => {
    for (const l of polilinhas(b64)) {
      for (let i = 2; i < l.length; i += 2) {
        const ax = l[i - 2];
        const ay = l[i - 1];
        const dx = l[i] - ax;
        const dy = l[i + 1] - ay;
        const s = Math.hypot(dx, dy);
        if (s < 0.5) continue;
        const d = Math.hypot(ax + dx / 2 - TORRE_X, ay + dy / 2 - TORRE_Y);
        if (d > 2100) continue;
        const w = s * pesoVia(d) * (av ? 2.6 : 1);
        soma += w;
        segs.push({ ax, ay, ux: dx / s, uy: dy / s, s, w: soma, av });
      }
    }
  };
  junta(VIAS4_AVENIDAS, true);
  junta(VIAS4_RUAS, false);
  if (!segs.length) return;
  const acha = (alvo: number) => {
    let lo = 0;
    let hi = segs.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (segs[m].w < alvo) lo = m + 1;
      else hi = m;
    }
    return segs[lo];
  };

  for (let k = 0; k < n; k += 1) {
    const g = acha(rnd() * soma);
    const t = rnd() * g.s;
    const sentido = rnd() < 0.5 ? -1 : 1;
    /* Mão e contramão: meia pista para cada lado do eixo da via. */
    const lado = (g.av ? 3.2 : 1.4) * sentido;
    const x = g.ax + g.ux * t - g.uy * lado;
    const y = g.ay + g.uy * t + g.ux * lado;
    const farol = sentido > 0;
    const cor = farol ? mix(CREME, AMBAR, 0.35 * rnd()) : mix(LARANJA, OURO, 0.35 * rnd());
    const alvo = farol ? saida.massa : saida.energia;
    alvo.poe(
      x,
      y,
      0.8,
      cor,
      (g.av ? 4.6 : 3) * (0.8 + rnd() * 0.4),
      g.av ? 0.95 : 0.6,
      rnd(),
      BANDA_VIAS,
      g.ux,
      g.uy,
      (g.av ? 70 : 34) * (0.7 + rnd() * 0.6),
      sentido * (g.av ? 16 : 8) * (0.6 + rnd() * 0.8),
    );
  }

  /* A LUZ DIFUSA da rua: manchas largas e fracas, paradas, ao longo das vias
     (o chão aceso pela iluminação pública). */
  for (let k = 0; k < nDifuso; k += 1) {
    const g = acha(rnd() * soma);
    const t = rnd() * g.s;
    const x = g.ax + g.ux * t + (rnd() - 0.5) * 6;
    const y = g.ay + g.uy * t + (rnd() - 0.5) * 6;
    saida.energia.poe(x, y, 0.3, mix(OURO, LARANJA, 0.4 * rnd()), g.av ? 22 : 13, g.av ? 0.22 : 0.1, rnd(), BANDA_VIAS, g.ux, g.uy, 1, 0);
  }
}

/* --------------------------------------------------------------- prédios */

type Anel = {
  pts: Float64Array;
  n: number;
  altura: number;
  semente: number;
  dist: number;
  perimetro: number;
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

const RAIO_CHEIO = 950;
const RAIO_BORDA = 1200;

function aneis(): Anel[] {
  const fonte = dadosPredios.predios as ReadonlyArray<{ c: number[][]; h: number | null }>;
  const saida: Anel[] = [];
  for (let i = 0; i < fonte.length; i += 1) {
    const c = fonte[i].c;
    let n = c.length;
    if (n > 3 && c[0][0] === c[n - 1][0] && c[0][1] === c[n - 1][1]) n -= 1;
    if (n < 3) continue;
    let dobro = 0;
    let cx = 0;
    let cy = 0;
    for (let k = 0, j = n - 1; k < n; j = k++) {
      dobro += c[j][0] * c[k][1] - c[k][0] * c[j][1];
      cx += c[k][0];
      cy += c[k][1];
    }
    const area = Math.abs(dobro) / 2;
    if (area < 12) continue;
    cx /= n;
    cy /= n;
    const dist = Math.hypot(cx, cy);
    if (dist < 52) continue;
    const corte = 1 - suave(RAIO_CHEIO, RAIO_BORDA, dist);
    if (corte <= 0.02) continue;
    /* A MESMA altura do arame (`predios` em cidadeTraco): o traço e a luz
       desenham o mesmo prédio. */
    let bruta = fonte[i].h;
    if (bruta == null) {
      const x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(7 + 0x632be5ab, 0xc2b2ae35);
      let y = x ^ (x >>> 13);
      y = Math.imul(y, 0xc2b2ae35);
      y ^= y >>> 16;
      bruta = 9 + 21 * suave(10, 63, Math.sqrt(area)) + ((y >>> 0) / 4294967296 - 0.5) * 4;
    }
    const altura = bruta * corte;
    if (altura < 2) continue;
    const pts = new Float64Array(n * 2);
    let perimetro = 0;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < n; k += 1) {
      /* Anti-horário sempre: a normal de fora é (dy, −dx). */
      const q = dobro >= 0 ? c[k] : c[n - 1 - k];
      pts[k * 2] = q[0];
      pts[k * 2 + 1] = q[1];
      minX = Math.min(minX, q[0]);
      minY = Math.min(minY, q[1]);
      maxX = Math.max(maxX, q[0]);
      maxY = Math.max(maxY, q[1]);
    }
    for (let k = 0; k < n; k += 1) {
      const m = (k + 1) % n;
      perimetro += Math.hypot(pts[m * 2] - pts[k * 2], pts[m * 2 + 1] - pts[k * 2 + 1]);
    }
    saida.push({ pts, n, altura, semente: i, dist, perimetro, area, minX, minY, maxX, maxY });
  }
  return saida;
}

function dentro(a: Anel, x: number, y: number) {
  let d = false;
  for (let k = 0, j = a.n - 1; k < a.n; j = k++) {
    const xk = a.pts[k * 2];
    const yk = a.pts[k * 2 + 1];
    const xj = a.pts[j * 2];
    const yj = a.pts[j * 2 + 1];
    if (yk > y !== yj > y && x < ((xj - xk) * (y - yk)) / (yj - yk) + xk) d = !d;
  }
  return d;
}

/** Mais luz perto da torre: é o quadro da contemplação e do retrato. */
function pesoPerto(d: number) {
  return 1 + 3 * (1 - suave(380, 620, d)) + 6 * (1 - suave(180, 420, d));
}

const GRADE_TELHADO = 3.4;

/**
 * OS PRÉDIOS COMO LUZ. 56% janelas (sempre no meio de uma célula de 3,2 × 3,7
 * m da fachada: acesa em âmbar/creme, apagada num creme frio quase sumido),
 * 14% quinas e contorno do topo (bem fracos — o desenho do prédio é do traço),
 * 18% telhados em ladrilho e 12% de LUZ DIFUSA no pé (a calçada acesa pela
 * vitrine, que é o que faz o quarteirão "vazar" luz na rua).
 */
function predios(total: number, saida: { massa: Acumula; energia: Acumula }) {
  const lista = aneis();
  const rnd = gerador(4127);
  let sParede = 0;
  let sAresta = 0;
  let sTelhado = 0;
  let sPe = 0;
  for (const a of lista) {
    const w = pesoPerto(a.dist);
    sParede += a.perimetro * a.altura * w;
    sAresta += a.perimetro * w;
    sTelhado += a.area * w;
    sPe += a.perimetro * w;
  }
  const qtd = (medida: number, soma: number, orc: number) => {
    const x = (medida / soma) * orc;
    const i = Math.floor(x);
    return i + (rnd() < x - i ? 1 : 0);
  };
  const usadas = new Set<string>();
  const ox = TORRE_X;
  const oy = TORRE_Y;
  for (const a of lista) {
    const w = pesoPerto(a.dist);
    /* Mais janelas acesas perto da torre: a noite do centro. */
    const pLuz = 0.26 + 0.28 * (1 - suave(280, 900, a.dist));
    const hRef = Math.max(a.altura, 24);

    /* JANELAS */
    const nP = qtd(a.perimetro * a.altura * w, sParede, total * 0.64);
    for (let q = 0; q < nP; q += 1) {
      let s = rnd() * a.perimetro;
      let k = 0;
      let ax = 0;
      let ay = 0;
      let dx = 0;
      let dy = 0;
      let comp = 0;
      for (; k < a.n; k += 1) {
        const m = (k + 1) % a.n;
        ax = a.pts[k * 2];
        ay = a.pts[k * 2 + 1];
        dx = a.pts[m * 2] - ax;
        dy = a.pts[m * 2 + 1] - ay;
        comp = Math.hypot(dx, dy);
        if (s <= comp || k === a.n - 1) break;
        s -= comp;
      }
      if (comp < 0.01) continue;
      const ux = dx / comp;
      const uy = dy / comp;
      const nx = uy;
      const ny = -ux;
      const z = rnd() * a.altura;
      const col = Math.floor(s / VAO);
      const lin = Math.floor(z / PE_DIREITO);
      const cz = (lin + 0.5) * PE_DIREITO;
      const cs = Math.min(comp - 0.6, (col + 0.5) * VAO);
      const chave = a.semente + ":" + k + ":" + col + ":" + lin;
      if (z <= 3 || cz >= a.altura - 0.8 || cs <= 0.6 || usadas.has(chave)) continue;
      usadas.add(chave);
      const sorte = hash(a.semente, k, col, lin);
      if (sorte < pLuz) {
        /* Acesa: a maioria âmbar, uma em cada cinco num creme de escritório. */
        const cor = sorte < pLuz * 0.2 ? mix(CREME, AMBAR, 0.3) : mix(AMBAR, LARANJA, rnd() * 0.4);
        saida.energia.poe(ox + ax + ux * cs + nx * 0.3, oy + ay + uy * cs + ny * 0.3, cz, cor, 3.4, 1, rnd(), BANDA_PREDIOS, nx, ny, 0, 0.2);
      } else {
        saida.massa.poe(ox + ax + ux * cs + nx * 0.2, oy + ay + uy * cs + ny * 0.2, cz, repouso(0.25 + 0.6 * (cz / hRef)), 2.1, 0.09, rnd(), BANDA_PREDIOS, nx, ny, 0, 0.3);
      }
    }

    /* QUINAS E TOPO, espaçados por igual e fracos. */
    /* Só o contorno do TOPO (as quinas verticais em pontos desenhavam caixas
       pontilhadas — o aspecto geométrico que saiu). */
    const nA = qtd(a.perimetro * w, sAresta, total * 0.06);
    if (nA > 0) {
      const passo = a.perimetro / nA;
      const nTopo = Math.round(a.perimetro / passo) || 1;
      const dS = a.perimetro / nTopo;
      let s = rnd() * dS;
      let k = 0;
      let base = 0;
      const topo = repouso(1);
      for (let i = 0; i < nTopo; i += 1, s += dS) {
        let m = (k + 1) % a.n;
        let c = Math.hypot(a.pts[m * 2] - a.pts[k * 2], a.pts[m * 2 + 1] - a.pts[k * 2 + 1]);
        while (s - base > c && k < a.n - 1) {
          base += c;
          k += 1;
          m = (k + 1) % a.n;
          c = Math.hypot(a.pts[m * 2] - a.pts[k * 2], a.pts[m * 2 + 1] - a.pts[k * 2 + 1]);
        }
        const t = c > 0 ? Math.min(1, (s - base) / c) : 0;
        const x = a.pts[k * 2] + (a.pts[m * 2] - a.pts[k * 2]) * t;
        const y = a.pts[k * 2 + 1] + (a.pts[m * 2 + 1] - a.pts[k * 2 + 1]) * t;
        saida.massa.poe(ox + x, oy + y, a.altura, topo, 2.2, 0.34, rnd(), BANDA_PREDIOS, 0, 0, 1, 1);
      }
    }

    /* TELHADOS em ladrilho. */
    const nT = qtd(a.area * w, sTelhado, total * 0.18);
    for (let q = 0; q < nT; q += 1) {
      for (let tentativa = 0; tentativa < 8; tentativa += 1) {
        const gx = Math.floor((rnd() * (a.maxX - a.minX)) / GRADE_TELHADO);
        const gy = Math.floor((rnd() * (a.maxY - a.minY)) / GRADE_TELHADO);
        const x = a.minX + (gx + 0.5) * GRADE_TELHADO;
        const y = a.minY + (gy + 0.5) * GRADE_TELHADO;
        if (!dentro(a, x, y)) continue;
        const chave = a.semente + ":t:" + gx + ":" + gy;
        if (usadas.has(chave)) continue;
        usadas.add(chave);
        saida.massa.poe(ox + x, oy + y, a.altura, repouso(0.7 + 0.3 * rnd()), 2.8, 0.13, rnd(), BANDA_PREDIOS, 0, 0, 1, 1);
        break;
      }
    }

    /* A LUZ DO PÉ: manchas largas e fracas na calçada, à frente das fachadas. */
    const nPe = qtd(a.perimetro * w, sPe, total * 0.12);
    for (let q = 0; q < nPe; q += 1) {
      let s = rnd() * a.perimetro;
      let k = 0;
      for (; k < a.n - 1; k += 1) {
        const m = (k + 1) % a.n;
        const c = Math.hypot(a.pts[m * 2] - a.pts[k * 2], a.pts[m * 2 + 1] - a.pts[k * 2 + 1]);
        if (s <= c) break;
        s -= c;
      }
      const m = (k + 1) % a.n;
      const dx = a.pts[m * 2] - a.pts[k * 2];
      const dy = a.pts[m * 2 + 1] - a.pts[k * 2 + 1];
      const c = Math.hypot(dx, dy) || 1;
      const t = Math.min(1, s / c);
      const fora = 2 + rnd() * 4;
      const x = a.pts[k * 2] + dx * t + (dy / c) * fora;
      const y = a.pts[k * 2 + 1] + dy * t - (dx / c) * fora;
      saida.energia.poe(ox + x, oy + y, 0.4, mix(OURO, AMBAR, rnd()), 8 + rnd() * 5, 0.1, rnd(), BANDA_PREDIOS, 0, 0, 1, 1);
    }
  }
}

/* ----------------------------------------------------------------- torre */

/**
 * A TORRE COMO LUZ: o corpo (creme frio, fraco), as janelas por vão em todos os
 * andares (metade acesas), a cinta da coroa, o remate, a vitrine do saguão, os
 * terraços dos recuos e as balizas das antenas. As ARESTAS e o letreiro ficam
 * com o traço — o retângulo do letreiro fica livre de luz, senão o ruído da
 * fachada come a marca.
 */
function torre(fracao: number, saida: { massa: Acumula; energia: Acumula }) {
  const rnd = gerador(9001);
  const ox = TORRE_X;
  const oy = TORRE_Y;
  const N = (x: number) => Math.max(1, Math.round(x * fracao));
  const FACES: [number, number, number, number][] = [
    [0, -1, 1, 0],
    [1, 0, 0, 1],
    [0, 1, -1, 0],
    [-1, 0, 0, -1],
  ];
  const noLetreiro = (face: number, u: number, z: number) =>
    face === 0 && Math.abs(u) < LOGO_LARGURA / 2 + 2 && Math.abs(z - LOGO_FACHADA_Z) < LOGO_ALTURA / 2 + 2;

  const corpo = (lado: number, z0: number, z1: number, n: number, ehFusteC = false) => {
    const h = lado / 2;
    for (let q = 0; q < n; q += 1) {
      const f = Math.floor(rnd() * 4);
      const [nx, ny, ux, uy] = FACES[f];
      const u = (rnd() - 0.5) * lado;
      const z = z0 + rnd() * (z1 - z0);
      if (ehFusteC && noLetreiro(f, u, z)) continue;
      saida.massa.poe(ox + nx * h + ux * u, oy + ny * h + uy * u, z, mix(FRIO, CREME, 0.35 + 0.4 * (z / TORRE_TOPO)), 1.3, 0.34, rnd(), BANDA_TORRE, nx, ny, 0, 0.22);
    }
  };

  const janelas = (lado: number, z0: number, z1: number, pLuz: number, ehFusteC = false) => {
    const h = lado / 2 + 0.25;
    const cols = Math.floor(lado / VAO);
    const margem = (lado - cols * VAO) / 2;
    for (let f = 0; f < 4; f += 1) {
      const [nx, ny, ux, uy] = FACES[f];
      for (let lin = 0; (lin + 1) * PE_DIREITO <= z1 - z0 - 0.5; lin += 1) {
        const z = z0 + 1 + (lin + 0.5) * PE_DIREITO;
        for (let c = 0; c < cols; c += 1) {
          const u = -lado / 2 + margem + (c + 0.5) * VAO;
          if (ehFusteC && noLetreiro(f, u, z)) continue;
          const sorte = hash(77, f * 1000 + lin, c, Math.round(z0));
          const x = ox + nx * h + ux * u;
          const y = oy + ny * h + uy * u;
          if (sorte < pLuz) {
            const cor = sorte < pLuz * 0.25 ? mix(CREME, AMBAR, 0.25) : mix(AMBAR, LARANJA, rnd() * 0.35);
            saida.energia.poe(x, y, z, cor, 3.1, 1, rnd(), BANDA_TORRE, nx, ny, 0, 0.16);
          } else if (rnd() < fracao) {
            saida.massa.poe(x, y, z, mix(FRIO, CREME, 0.3), 2.2, 0.3, rnd(), BANDA_TORRE, nx, ny, 0, 0.18);
          }
        }
      }
    }
  };

  const faixa = (lado: number, z0: number, z1: number, n: number, c: Rgb, tam: number, alfa: number, lados: number[] = [0, 1, 2, 3], lote: Acumula = saida.energia) => {
    const h = lado / 2;
    for (let q = 0; q < n; q += 1) {
      const f = lados[Math.floor(rnd() * lados.length)];
      const [nx, ny, ux, uy] = FACES[f];
      const u = (rnd() - 0.5) * lado;
      const z = z0 + rnd() * (z1 - z0);
      lote.poe(ox + nx * h + ux * u, oy + ny * h + uy * u, z, c, tam, alfa, rnd(), BANDA_TORRE, nx, ny, 0, 0.5);
    }
  };

  const terraco = (foraL: number, dentroL: number, z: number, n: number) => {
    for (let q = 0; q < n; q += 1) {
      const x = (rnd() - 0.5) * foraL;
      const y = (rnd() - 0.5) * foraL;
      if (Math.abs(x) < dentroL / 2 && Math.abs(y) < dentroL / 2) continue;
      saida.massa.poe(ox + x, oy + y, z, repouso(0.85), 1.4, 0.3, rnd(), BANDA_TORRE, 0, 0, 1, 1);
    }
  };

  corpo(EMBASAMENTO.lado, EMBASAMENTO.z0, EMBASAMENTO.z1, N(500));
  FUSTES.forEach((fu, i) => corpo(fu.lado, fu.z0, fu.z1, N([1800, 1200, 900][i]), i === 2));
  corpo(COROA.lado, COROA.z0, COROA.z1, N(500));

  FUSTES.forEach((fu, i) => janelas(fu.lado, fu.z0, fu.z1, [0.62, 0.66, 0.7][i], i === 2));
  janelas(COROA.lado, COROA.z0, COROA.z1 - 3, 0.3);

  const borda = mix(CREME, AMBAR, 0.25);
  FUSTES.forEach((fu) => faixa(fu.lado, fu.z1 - 0.6, fu.z1, N(420), borda, 1.2, 0.75));
  terraco(FUSTES[0].lado, FUSTES[1].lado, FUSTES[0].z1, N(240));
  terraco(FUSTES[1].lado, FUSTES[2].lado, FUSTES[1].z1, N(200));
  terraco(FUSTES[2].lado, COROA.lado, FUSTES[2].z1, N(160));

  faixa(COROA.lado, 276, 277.2, N(640), borda, 1.1, 0.95);
  faixa(REMATE.lado, REMATE.z0, REMATE.z1, N(1100), LARANJA, 1.3, 0.85);
  terraco(REMATE.lado, 0, TORRE_TOPO, N(220));

  /* A vitrine do saguão (sul e norte) e o contorno da marquise. */
  faixa(EMBASAMENTO.lado + 0.6, 0.3, 4.8, N(900), AMBAR, 1.4, 0.85, [0, 2]);
  faixa(MARQUISE.lado, MARQUISE.z - 0.4, MARQUISE.z, N(480), borda, 1.2, 0.7);

  /* As balizas das antenas (laranja — a marca não tem vermelho). */
  for (const [mx, my, alto] of [
    [-8, 0, 22],
    [9, 4, 16],
  ] as const) {
    for (let q = 0; q < 16; q += 1) {
      saida.energia.poe(ox + mx + (rnd() - 0.5) * 0.8, oy + my + (rnd() - 0.5) * 0.8, TORRE_TOPO + alto + rnd() * 0.8, LARANJA, 2.4, 1, rnd(), BANDA_TORRE, 0, 0, 1, 1);
    }
  }
}

/* ------------------------------------------------------------------ tudo */

export function geraLuzDaCidade(leve: boolean): LuzCidade {
  const orc = leve ? ORC_LEVE : ORC_DESKTOP;
  const saida = { massa: new Acumula(), energia: new Acumula() };
  correntes(orc.correntes, orc.difuso, saida);
  predios(orc.predios, saida);
  torre(orc.torre, saida);
  return { massa: saida.massa.fecha(), energia: saida.energia.fecha(), eixo: [TORRE_X, TORRE_Y] };
}

/** Os buffers para transferir do worker sem cópia. */
export function transferiveisLuz(l: LuzCidade): ArrayBuffer[] {
  return [l.massa, l.energia].flatMap((t) => [t.pos.buffer, t.cor.buffer, t.info.buffer, t.extra.buffer]) as ArrayBuffer[];
}
