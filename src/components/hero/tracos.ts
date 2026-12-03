/**
 * O PLANETA EM TRAÇO DE LUZ (rodada L1).
 *
 * Pedido: o hero lembrava demais a referência de partículas. A linguagem nova
 * nasce do próprio logo da Wone — anéis em traço contínuo, chevrons, "wone" em
 * traço único e um SINAL claro correndo pelo anel. Aqui o planeta inteiro é
 * isso: costas em fio creme, um graticulado quase apagado, o aro do limbo com
 * um sinal dando a volta, e os sete países atendidos com a costa em âmbar (o
 * da vez em laranja, com um halo fino).
 *
 * Este módulo é a FONTE ÚNICA das três camadas:
 *   · a imagem estática de antes da hidratação (`scripts/gerar-planeta.mjs`
 *     chama `pintaPlaneta` com um pincel que escreve SVG);
 *   · o canvas 2D do `HeroGlobe` (o mesmo `pintaPlaneta`, num contexto 2D);
 *   · a cena 3D (`HeroGlobe3D`), que monta `LineSegments2` com as mesmas
 *     polilinhas, as mesmas cores e as mesmas larguras em px.
 * Mudou um traço aqui, mudou nos três — e rode `node scripts/gerar-planeta.mjs`.
 *
 * As costas saem da máscara de terra 1° × 1° do repositório (ver
 * `scripts/gerar-tracos.mjs`, que escreve `costas.ts`).
 */
import { COSTAS_B64 } from "./costas";
import { baseVector } from "./globeMath";

/* ------------------------------------------------------------- a paleta */

export const COR = {
  creme: "#ffffe3",
  ambar: "#ffab4a",
  laranja: "#ff7700",
  fundo: "#f25200",
} as const;

/** Alfas e larguras (px de CSS) — os mesmos no 2D e no 3D. */
export const TRACO = {
  costaFrente: { alfa: 0.62, fio: 1.05 },
  costaTras: { alfa: 0.085, fio: 0.8 },
  pais: { alfa: 0.9, fio: 1.35 },
  ativo: { alfa: 1, fio: 1.9 },
  ativoHalo: { alfa: 0.16, fio: 6 },
  grade: { alfa: 0.075, fio: 0.75 },
  aro: { alfa: 0.34, fio: 1 },
  aroHalo: { alfa: 0.05, fio: 7 },
  /** O sinal do aro: um arco claro de ~0,55 rad, uma volta a cada ~18 s. */
  sinal: { alfa: 0.75, fio: 1.6, arco: 0.55, vel: 0.35 },
} as const;

/* ----------------------------------------------- os países atendidos */

/**
 * Onde a costa de cada país atendido mora, em caixas de lat/lon (sul, norte,
 * oeste, leste). Grosseiro de propósito: a máscara é de 1°, e a caixa só
 * precisa separar a costa do país da dos vizinhos (Chile × Argentina,
 * Venezuela e Panamá × Colômbia, Peru × Equador, Texas × México, Irlanda ×
 * Reino Unido, Espanha × Portugal).
 */
const CAIXAS: Record<string, readonly (readonly [number, number, number, number])[]> = {
  BRL: [[-33.8, 4.4, -74, -34.5]],
  ARS: [
    [-46, -21.5, -69, -53.5],
    [-55.5, -46, -69.5, -63],
  ],
  MXN: [
    [14.5, 32.6, -118.5, -97.2],
    [18, 25.9, -97.2, -92.5],
    [17.8, 21.7, -92.5, -86.5],
  ],
  COP: [
    [-4.3, 7.2, -79.2, -66.8],
    [7.2, 12.6, -77.4, -71.2],
  ],
  USD: [[-3.5, 1.5, -81.2, -75.1]],
  EUR: [[36.9, 42.2, -9.6, -7.4]],
  GBP: [[49.8, 59, -6.3, 1.9]],
};

/** A ordem dos países nas etiquetas (`Costas.pais`): índice + 1; 0 = nenhum. */
export const PAISES_TRACO = ["BRL", "ARS", "MXN", "COP", "USD", "EUR", "GBP"] as const;

function paisDe(lat: number, lon: number) {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  for (let i = 0; i < PAISES_TRACO.length; i += 1) {
    for (const [s, n, o, e] of CAIXAS[PAISES_TRACO[i]]) {
      if (lat >= s && lat <= n && l >= o && l <= e) return i + 1;
    }
  }
  return 0;
}

export const indicePais = (code: string) => PAISES_TRACO.indexOf(code as (typeof PAISES_TRACO)[number]) + 1;

/* ------------------------------------------------------------ os dados */

export type Costas = {
  /** Vetores da base (x, y, z), todas as polilinhas em fila. */
  v: Float32Array;
  /** Início de cada polilinha em `v` (em vértices) e o fim da última. */
  inicio: Uint32Array;
  /** País de cada vértice (ver `PAISES_TRACO`). */
  pais: Uint8Array;
};

function int16(b64: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

/** Lê polilinhas no formato [n, a, b × n] de `gerar-tracos.mjs`. */
export function polilinhas(b64: string) {
  const d = int16(b64);
  const saida: Int16Array[] = [];
  let k = 0;
  while (k < d.length) {
    const n = d[k];
    saida.push(d.subarray(k + 1, k + 1 + n * 2));
    k += 1 + n * 2;
  }
  return saida;
}

let COSTAS: Costas | null = null;

/** O passo máximo entre dois vértices, em graus: acima disso o trecho é
 *  subdividido, senão a CORDA reta corta por dentro do globo (os trechos
 *  longos são as costas retas das bordas polares da máscara). */
const PASSO_MAX = 2.5;

export function costas(): Costas {
  if (COSTAS) return COSTAS;
  const linhas = polilinhas(COSTAS_B64).map((l) => {
    const s: number[] = [l[0] / 100, l[1] / 100];
    for (let i = 2; i < l.length; i += 2) {
      const la0 = l[i - 2] / 100;
      const la1 = l[i] / 100;
      const lo0 = l[i - 1] / 100;
      /* A longitude pelo caminho curto (as polilinhas vêm desenroladas). */
      const dlo = ((((l[i + 1] / 100 - lo0) % 360) + 540) % 360) - 180;
      const passos = Math.max(1, Math.ceil(Math.max(Math.abs(la1 - la0), Math.abs(dlo)) / PASSO_MAX));
      for (let p = 1; p <= passos; p += 1) s.push(la0 + ((la1 - la0) * p) / passos, lo0 + (dlo * p) / passos);
    }
    return s;
  });
  let total = 0;
  for (const l of linhas) total += l.length / 2;
  const v = new Float32Array(total * 3);
  const pais = new Uint8Array(total);
  const inicio = new Uint32Array(linhas.length + 1);
  let k = 0;
  linhas.forEach((l, j) => {
    inicio[j] = k;
    for (let i = 0; i < l.length; i += 2) {
      const lat = l[i];
      const lon = ((((l[i + 1] + 180) % 360) + 360) % 360) - 180;
      const b = baseVector(lat, lon);
      v[k * 3] = b[0];
      v[k * 3 + 1] = b[1];
      v[k * 3 + 2] = b[2];
      pais[k] = paisDe(lat, lon);
      k += 1;
    }
  });
  inicio[linhas.length] = k;
  COSTAS = { v, inicio, pais };
  return COSTAS;
}

let GRADE: Costas | null = null;

/** O graticulado: paralelos de 30 em 30° e meridianos de 30 em 30°. */
export function grade(): Costas {
  if (GRADE) return GRADE;
  const linhas: number[][] = [];
  for (const lat of [-60, -30, 0, 30, 60]) {
    const l: number[] = [];
    for (let lon = -180; lon <= 180; lon += 4) l.push(lat, lon);
    linhas.push(l);
  }
  for (let lon = -180; lon < 180; lon += 30) {
    const l: number[] = [];
    for (let lat = -78; lat <= 78; lat += 4) l.push(lat, lon);
    linhas.push(l);
  }
  let total = 0;
  for (const l of linhas) total += l.length / 2;
  const v = new Float32Array(total * 3);
  const inicio = new Uint32Array(linhas.length + 1);
  let k = 0;
  linhas.forEach((l, j) => {
    inicio[j] = k;
    for (let i = 0; i < l.length; i += 2) {
      const b = baseVector(l[i], l[i + 1]);
      v.set(b, k * 3);
      k += 1;
    }
  });
  inicio[linhas.length] = k;
  GRADE = { v, inicio, pais: new Uint8Array(total) };
  return GRADE;
}

/* --------------------------------------------------- o pintor do 2D */

/** O pedaço do `CanvasRenderingContext2D` que o pintor usa (o SVG do gerador
 *  da imagem estática implementa o mesmo). */
export type Pincel = {
  globalAlpha: number;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  stroke(): void;
};

export type QuadroPlaneta = {
  cy: number;
  sy: number;
  cp: number;
  sp: number;
  /** Meio lado da caixa e raio do planeta na tela, em px de CSS. */
  R: number;
  rp: number;
  /** País da vez (código de moeda). */
  ativo: string;
  /** Multiplicador geral de alfa (o celular é um degrau abaixo). */
  ganho: number;
  /** Relógio da cena, em s (o sinal do aro). */
  tempo: number;
  /**
   * Quanto as costas creme cedem quando o traço vai POR CIMA das partículas
   * (o globo híbrido): 1 = o traço sozinho. O 3D usa o mesmo número.
   */
  sobre?: number;
};

/** O fator das costas no globo híbrido (partículas + traço), 2D e 3D. */
export const TRACO_SOBRE = 0.7;

/* Projeções do quadro, reusadas: zero alocação por quadro. */
let PX = new Float32Array(0);
let PY = new Float32Array(0);
let PZ = new Float32Array(0);

function projeta(d: Costas, q: QuadroPlaneta) {
  const n = d.v.length / 3;
  if (PX.length < n) {
    PX = new Float32Array(n);
    PY = new Float32Array(n);
    PZ = new Float32Array(n);
  }
  const { cy, sy, cp, sp, R, rp } = q;
  for (let i = 0; i < n; i += 1) {
    const x = d.v[i * 3];
    const y = d.v[i * 3 + 1];
    const z = d.v[i * 3 + 2];
    const x1 = cy * x + sy * z;
    const z1 = -sy * x + cy * z;
    PX[i] = R + x1 * rp;
    PY[i] = R - (cp * y - sp * z1) * rp;
    PZ[i] = sp * y + cp * z1;
  }
}

/**
 * Traça os segmentos que passam no filtro, numa passada só (um `stroke`).
 * `quer(i)` decide o segmento que vai do vértice `i` ao `i+1`.
 */
function traca(c: Pincel, d: Costas, quer: (i: number) => boolean) {
  c.beginPath();
  let desenhou = false;
  for (let j = 0; j + 1 < d.inicio.length; j += 1) {
    const a = d.inicio[j];
    const b = d.inicio[j + 1];
    let caneta = false;
    for (let i = a; i < b - 1; i += 1) {
      if (!quer(i)) {
        caneta = false;
        continue;
      }
      if (!caneta) c.moveTo(PX[i], PY[i]);
      c.lineTo(PX[i + 1], PY[i + 1]);
      caneta = true;
      desenhou = true;
    }
  }
  return desenhou;
}

function risca(c: Pincel, cor: string, alfa: number, fio: number) {
  c.strokeStyle = cor;
  c.globalAlpha = Math.min(1, alfa);
  c.lineWidth = fio;
  c.stroke();
}

/**
 * Um quadro do planeta em traço: graticulado, costas de trás, costas da frente,
 * países atendidos, o da vez, o aro e o sinal do aro. ~2.900 vértices
 * projetados e oito `stroke`.
 */
export function pintaPlaneta(c: Pincel, q: QuadroPlaneta) {
  const g = q.ganho;
  const k = q.sobre ?? 1;
  c.lineCap = "round";
  c.lineJoin = "round";

  /* O AURA do limbo primeiro (fica por baixo de tudo). */
  c.beginPath();
  c.arc(q.R, q.R, q.rp, 0, Math.PI * 2);
  risca(c, COR.laranja, TRACO.aroHalo.alfa * g, TRACO.aroHalo.fio);

  /* O graticulado, só a face da frente. */
  const gr = grade();
  projeta(gr, q);
  if (traca(c, gr, (i) => PZ[i] > 0 && PZ[i + 1] > 0)) risca(c, COR.creme, TRACO.grade.alfa * g, TRACO.grade.fio);

  const d = costas();
  projeta(d, q);
  const ativo = indicePais(q.ativo);

  /* A face de trás, quase apagada: dá a espessura do globo sem disputar. */
  if (traca(c, d, (i) => PZ[i] <= 0 || PZ[i + 1] <= 0)) risca(c, COR.creme, TRACO.costaTras.alfa * g * k, TRACO.costaTras.fio);
  /* A frente, em creme. */
  if (traca(c, d, (i) => PZ[i] > 0 && PZ[i + 1] > 0 && d.pais[i] === 0)) {
    risca(c, COR.creme, TRACO.costaFrente.alfa * g * k, TRACO.costaFrente.fio * (k < 1 ? 0.9 : 1));
  }
  /* Os países atendidos, em âmbar. */
  if (traca(c, d, (i) => PZ[i] > 0 && PZ[i + 1] > 0 && d.pais[i] > 0 && d.pais[i] !== ativo)) {
    risca(c, COR.ambar, TRACO.pais.alfa * g, TRACO.pais.fio);
  }
  /* O da vez: halo largo e fraco, e o fio laranja por cima. */
  if (ativo > 0 && traca(c, d, (i) => PZ[i] > 0 && PZ[i + 1] > 0 && d.pais[i] === ativo)) {
    risca(c, COR.laranja, TRACO.ativoHalo.alfa * g, TRACO.ativoHalo.fio);
    risca(c, COR.laranja, TRACO.ativo.alfa * g, TRACO.ativo.fio);
  }

  /* O aro do limbo, e o SINAL correndo nele (o mesmo gesto do logo). */
  c.beginPath();
  c.arc(q.R, q.R, q.rp, 0, Math.PI * 2);
  risca(c, COR.creme, TRACO.aro.alfa * g, TRACO.aro.fio);
  const a0 = -2.2 + q.tempo * TRACO.sinal.vel;
  c.beginPath();
  c.arc(q.R, q.R, q.rp, a0, a0 + TRACO.sinal.arco);
  risca(c, COR.creme, TRACO.sinal.alfa * g, TRACO.sinal.fio);
  c.globalAlpha = 1;
}

/* ------------------------------------------------ o letreiro em vetor */

/**
 * A marca da Wone (`WoneMark.tsx`, viewBox 838×522) em polilinhas: os dois
 * anéis abertos e os dois chevrons. Os anéis têm raio 228,5 e centros em
 * (252, 261) e (586, 261); a abertura de cada um é a corda vertical de 105,2
 * a 416,8 do `path` original (±137° do centro). Devolve [x, y] em unidades do
 * viewBox, com y para baixo.
 */
export function marcaWone() {
  const aneis: number[][] = [];
  const meia = Math.acos((84.9 - 252) / 228.5);
  const PASSOS = 48;
  /* Anel A: abre à esquerda — de +meia a -meia passando pelo 0 (direita). */
  const a: number[] = [];
  for (let s = 0; s <= PASSOS; s += 1) {
    const t = meia - (2 * meia * s) / PASSOS;
    a.push(252 + 228.5 * Math.cos(t), 261 - 228.5 * Math.sin(t));
  }
  /* Anel B: abre à direita (espelho). */
  const b: number[] = [];
  for (let s = 0; s <= PASSOS; s += 1) {
    const t = Math.PI - meia + (2 * meia * s) / PASSOS;
    b.push(586 + 228.5 * Math.cos(t), 261 - 228.5 * Math.sin(t));
  }
  aneis.push(a, b);
  const quad = (p0: number[], p1: number[], p2: number[], saida: number[]) => {
    for (let s = 1; s <= 8; s += 1) {
      const t = s / 8;
      const u = 1 - t;
      saida.push(u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]);
    }
  };
  const chevron = (m: number) => {
    const x = (v: number) => (m < 0 ? 838 - v : v);
    const c: number[] = [x(14), 160, x(170), 198];
    quad([x(170), 198], [x(222), 212], [x(222), 261], c);
    quad([x(222), 261], [x(222), 310], [x(170), 324], c);
    c.push(x(12), 350);
    return c;
  };
  return { aneis, chevrons: [chevron(1), chevron(-1)] };
}
