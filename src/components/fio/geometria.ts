/**
 * A GEOMETRIA DO FIO DA WONE — só aritmética, sem DOM (roda no servidor e no
 * cliente, uma vez, na importação do módulo).
 *
 * Tudo aqui devolve strings de `d` para `<path>`. As figuras usam
 * `pathLength="1"`, então o desenho e o sinal não precisam saber o comprimento
 * real de nada: 0 é o começo do traço e 1 é o fim, em qualquer escala.
 */

type P = readonly [number, number];

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Polilinha → `d`. `inteiro`: coordenadas sem casa decimal (o globo, que
 *  nunca passa de 500 px na tela num `viewBox` de 500 — o décimo não aparece
 *  e pesava no HTML). */
export function linha(pts: readonly P[], inteiro = false) {
  const r = inteiro ? Math.round : r1;
  return pts.map(([x, y], i) => `${i ? "L" : "M"}${r(x)} ${r(y)}`).join("");
}

/**
 * Curva suave pelos pontos (Catmull–Rom amostrada), e a FRAÇÃO do comprimento
 * em que cada ponto de controle cai — é o que deixa um nó (um passo, um mês)
 * ser alcançado pelo traço exatamente quando ele passa por ali.
 */
export function curva(pts: readonly P[], passos = 14) {
  const amostra: P[] = [];
  const indice: number[] = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    indice.push(amostra.length);
    for (let k = 0; k < passos; k += 1) {
      const t = k / passos;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      amostra.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  indice.push(amostra.length);
  amostra.push(pts[n - 1]);
  const acum = [0];
  for (let i = 1; i < amostra.length; i += 1) {
    acum.push(acum[i - 1] + Math.hypot(amostra[i][0] - amostra[i - 1][0], amostra[i][1] - amostra[i - 1][1]));
  }
  const total = acum[acum.length - 1] || 1;
  return { d: linha(amostra), frac: indice.map((i) => acum[i] / total) };
}

/** Arco de círculo de `a0` a `a1` (radianos, sentido de tela), como `d`. */
export function arco(cx: number, cy: number, r: number, a0: number, a1: number) {
  const x0 = cx + r * Math.cos(a0);
  const y0 = cy + r * Math.sin(a0);
  const x1 = cx + r * Math.cos(a1);
  const y1 = cy + r * Math.sin(a1);
  const grande = Math.abs(a1 - a0) > Math.PI ? 1 : 0;
  const sentido = a1 > a0 ? 1 : 0;
  return `M${r1(x0)} ${r1(y0)}A${r1(r)} ${r1(r)} 0 ${grande} ${sentido} ${r1(x1)} ${r1(y1)}`;
}

/** Círculo inteiro começando no alto (o sinal parte do meio-dia). */
export function circulo(cx: number, cy: number, r: number) {
  return `M${r1(cx)} ${r1(cy - r)}A${r1(r)} ${r1(r)} 0 1 1 ${r1(cx)} ${r1(cy + r)}A${r1(r)} ${r1(r)} 0 1 1 ${r1(cx)} ${r1(cy - r)}`;
}

/* ---------------------------------------------------------------- a marca */

/**
 * OS ANÉIS DA MARCA, no sistema 838×522 do `WoneMark` (o mesmo desenho:
 * centros em x 252 e 586, y 261, raio médio 228,5, abertos 86° do lado do
 * chevron). Aqui eles viram CONTORNO — a borda de dentro e a de fora da faixa
 * de 65 do logotipo, como num desenho técnico — e a linha do meio é por onde o
 * sinal corre.
 */
export const MARCA = { cxA: 252, cxB: 586, cy: 261, r: 228.5, meia: 32.5 } as const;
const ABERTURA = Math.atan2(105.2 - 261, 84.9 - 252); // ≈ −137°, a ponta de cima do anel A

/** Anel A (abre à esquerda) ou B (abre à direita), no raio `r`. */
export function anel(lado: "A" | "B", r: number = MARCA.r) {
  /* A: de −137° (ponta de cima, à esquerda) a +137°, dando a volta pela
     direita — ângulos crescentes. */
  if (lado === "A") return arco(MARCA.cxA, MARCA.cy, r, ABERTURA, -ABERTURA);
  /* B, o espelho: de −43° (ponta de cima, à direita) dando a volta pela
     esquerda até +43° (−317°) — ângulos decrescentes. */
  const a0 = -(Math.PI + ABERTURA);
  return arco(MARCA.cxB, MARCA.cy, r, a0, a0 - (2 * Math.PI - 2 * -a0));
}

/** Os chevrons da marca (linha do meio do traço de 54). */
export const CHEVRONS = [
  "M14 160L170 198Q222 212 222 261Q222 310 170 324L12 350",
  "M824 160L668 198Q616 212 616 261Q616 310 668 324L826 350",
] as const;

/* ---------------------------------------------------------------- o globo */

const RAD = Math.PI / 180;

export type Projecao = { lon0: number; lat0: number };

/** Ortográfica: lat/lon → [x, y, z] com raio 1 (y para BAIXO, z > 0 = de frente). */
export function projeta(lat: number, lon: number, { lon0, lat0 }: Projecao, alt = 1): [number, number, number] {
  const f = lat * RAD;
  const l = (lon - lon0) * RAD;
  const f0 = lat0 * RAD;
  const x = Math.cos(f) * Math.sin(l);
  const y = Math.cos(f0) * Math.sin(f) - Math.sin(f0) * Math.cos(f) * Math.cos(l);
  const z = Math.sin(f0) * Math.sin(f) + Math.cos(f0) * Math.cos(f) * Math.cos(l);
  return [x * alt, -y * alt, z];
}

/** Uma linha na esfera (lista de lat/lon), só o trecho de frente, como `d`. */
export function naEsfera(pts: readonly P[], proj: Projecao, raio: number) {
  let d = "";
  let caneta = false;
  for (const [lat, lon] of pts) {
    const [x, y, z] = projeta(lat, lon, proj);
    if (z < 0.02) {
      caneta = false;
      continue;
    }
    d += `${caneta ? "L" : "M"}${Math.round(x * raio)} ${Math.round(y * raio)}`;
    caneta = true;
  }
  return d;
}

/** Meridianos e paralelos de `passo` em `passo` graus. A amostra é de 8°
 *  (era 4°): a 31rem a corda de 8° fica a menos de 1 px do círculo, e a
 *  grade em metade dos pontos (com as rotas em inteiros) tirou 2,3 kB
 *  comprimidos do HTML (L2, Parte D: a seção foi de 9,6 a 7,3 kB). */
export function graticula(proj: Projecao, raio: number, passo = 20) {
  const linhas: string[] = [];
  for (let lon = -180; lon < 180; lon += passo) {
    const pts: P[] = [];
    for (let lat = -80; lat <= 80; lat += 8) pts.push([lat, lon]);
    const d = naEsfera(pts, proj, raio);
    if (d) linhas.push(d);
  }
  for (let lat = -60; lat <= 60; lat += passo) {
    const pts: P[] = [];
    for (let lon = -180; lon <= 180; lon += 8) pts.push([lat, lon]);
    const d = naEsfera(pts, proj, raio);
    if (d) linhas.push(d);
  }
  return linhas;
}

/**
 * O ARCO entre duas cidades: o grande círculo entre elas, levantado da
 * superfície no meio (até `1 + altura`) — a rota de um pagamento, em linha.
 * Devolve o `d` e o ponto de chegada projetado.
 */
export function rota(de: { lat: number; lon: number }, para: { lat: number; lon: number }, proj: Projecao, raio: number, altura = 0.22) {
  const v = (c: { lat: number; lon: number }) => {
    const f = c.lat * RAD;
    const l = c.lon * RAD;
    return [Math.cos(f) * Math.cos(l), Math.cos(f) * Math.sin(l), Math.sin(f)];
  };
  const a = v(de);
  const b = v(para);
  const dot = Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const om = Math.acos(dot);
  const pts: P[] = [];
  const N = 24;
  for (let i = 0; i <= N; i += 1) {
    const t = i / N;
    const s = Math.sin(om) || 1;
    const k0 = Math.sin((1 - t) * om) / s;
    const k1 = Math.sin(t * om) / s;
    const x = a[0] * k0 + b[0] * k1;
    const y = a[1] * k0 + b[1] * k1;
    const z = a[2] * k0 + b[2] * k1;
    const lat = Math.asin(Math.max(-1, Math.min(1, z))) / RAD;
    const lon = Math.atan2(y, x) / RAD;
    const alt = 1 + altura * Math.sin(Math.PI * t) * Math.min(1, om / 0.9);
    const [px, py] = projeta(lat, lon, proj, alt);
    pts.push([px * raio, py * raio]);
  }
  const d = linha(pts, true);
  const fim = pts[pts.length - 1];
  return { d, fim };
}
