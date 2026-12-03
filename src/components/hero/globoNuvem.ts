/**
 * A NUVEM DE PONTOS DO PLANETA DO HERO — geração pura, sem DOM e sem three.
 *
 * Até a rodada L2 isto morava no campo de partículas de página inteira
 * (`field/formas.ts`, que também gerava a marca e o céu de estrelas). O campo
 * saiu (fora do hero não há mais partículas: o fio da Wone tomou o lugar), e o
 * que o hero usava veio para cá, LETRA POR LETRA: mesmo gerador, mesmas
 * sementes, mesma ordem de sorteio — o globo híbrido aprovado desenha
 * exatamente a mesma nuvem de antes.
 *
 * PRNG com semente fixa (mulberry32): a mesma visita desenha a mesma nuvem, em
 * qualquer máquina.
 */

import { isLand } from "@/components/demos/landMask";
import { CAPITAIS } from "@/components/hero/globeMath";

/** Os sete países, NA ORDEM de `payments.table.countries`. A chave é a
 *  moeda, como em todo o resto do site; o índice + 1 é o `uFoco` do shader. */
export const PAISES_GLOBO = ["BRL", "MXN", "ARS", "COP", "USD", "EUR", "GBP"] as const;

/** mulberry32 — 32 bits de estado, período 2^32, mais que o bastante aqui. */
function prng(semente: number) {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RAD = Math.PI / 180;

/** Gaussiana barata (Box–Muller). */
function gauss(rnd: () => number) {
  const u = Math.max(1e-6, rnd());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

/** Converte lat/lon/raio num vetor — a base da projeção do hero
 *  (`globeMath.baseVector`), para pinos, rede e mergulho ficarem colados. */
export type Esfera = (lat: number, lon: number, r: number) => [number, number, number];

/**
 * O globo pontilhado: continentes pela MÁSCARA DE TERRA da Wone (`landMask`),
 * mar quase apagado para a esfera continuar se lendo, graticule tênue a cada
 * 30°, halo fino e, sobre os sete países, um aglomerado e um feixe vertical.
 */
function globo(n: number, rnd: () => number, pos: Float32Array, alfaG: Float32Array, pais: Float32Array, esfera: Esfera, R: number) {
  const nPais = Math.floor(n * 0.12);
  const nHalo = Math.floor(n * 0.08);
  const nGrade = Math.floor(n * 0.07);
  const nMar = Math.floor(n * 0.1);
  const nTerra = n - nPais - nHalo - nGrade - nMar;
  let i = 0;

  const poe = (v: [number, number, number], alfa: number, marcaPais = 0) => {
    const j = i * 3;
    pos[j] = v[0];
    pos[j + 1] = v[1];
    pos[j + 2] = v[2];
    alfaG[i] = alfa;
    pais[i] = marcaPais;
    i += 1;
  };

  /* Terra: sorteio uniforme na esfera, peneirado pela máscara. */
  let tentativas = 0;
  while (i < nTerra && tentativas < nTerra * 40) {
    tentativas += 1;
    const lat = Math.asin(rnd() * 2 - 1) / RAD;
    const lon = rnd() * 360 - 180;
    if (!isLand(lat, lon)) continue;
    poe(esfera(lat, lon, R * (1 + (rnd() - 0.5) * 0.008)), 1);
  }
  while (i < nTerra) poe(esfera(Math.asin(rnd() * 2 - 1) / RAD, rnd() * 360 - 180, R), 0.3);

  /* Mar: poucos e fracos — é o que mantém a esfera inteira no escuro. */
  for (let k = 0; k < nMar; k += 1) {
    const lat = Math.asin(rnd() * 2 - 1) / RAD;
    const lon = rnd() * 360 - 180;
    poe(esfera(lat, lon, R), isLand(lat, lon) ? 0.6 : 0.22);
  }

  /* Graticule: meridianos e paralelos a cada 30°. */
  for (let k = 0; k < nGrade; k += 1) {
    if (rnd() < 0.5) {
      const lon = Math.floor(rnd() * 12) * 30 - 180;
      poe(esfera(rnd() * 170 - 85, lon, R * 1.002), 0.28);
    } else {
      const lat = (Math.floor(rnd() * 5) - 2) * 30;
      poe(esfera(lat, rnd() * 360 - 180, R * 1.002), 0.28);
    }
  }

  /* Halo: uma casca fina por fora, mais densa perto da superfície. */
  for (let k = 0; k < nHalo; k += 1) {
    const lat = Math.asin(rnd() * 2 - 1) / RAD;
    const lon = rnd() * 360 - 180;
    const r = R * (1.03 + Math.pow(rnd(), 2.2) * 0.22);
    poe(esfera(lat, lon, r), 0.3);
  }

  /* Os sete países: 60% aglomerado em volta da capital, 40% feixe vertical. */
  const porPais = Math.floor(nPais / PAISES_GLOBO.length);
  PAISES_GLOBO.forEach((code, k) => {
    const c = CAPITAIS[code];
    const ultimo = k === PAISES_GLOBO.length - 1;
    const total = ultimo ? n - i : porPais;
    for (let q = 0; q < total; q += 1) {
      if (rnd() < 0.6) {
        const lat = c.lat + gauss(rnd) * 1.6;
        const lon = c.lon + gauss(rnd) * 1.6;
        poe(esfera(lat, lon, R * 1.004), 1, k + 1);
      } else {
        /* O feixe sobe da capital: denso no pé, rarefeito no alto. */
        const alt = 1.0 + Math.pow(rnd(), 1.8) * 0.42;
        const v = esfera(c.lat + gauss(rnd) * 0.25, c.lon + gauss(rnd) * 0.25, R * alt);
        poe(v, 1, -(k + 1));
      }
    }
  });
}

/** x = tamanho, y = alfa, z = fase, w = brasa. */
function geraRand(n: number, rnd: () => number) {
  const rand = new Float32Array(n * 4);
  for (let i = 0; i < n; i += 1) {
    const k = i * 4;
    rand[k] = 0.55 + Math.pow(rnd(), 3) * 1.35;
    rand[k + 1] = 0.35 + rnd() * 0.65;
    rand[k + 2] = rnd();
    /* ~7% de brasas laranja soltas. */
    rand[k + 3] = rnd() < 0.07 ? 1 : 0;
  }
  return rand;
}

/** A semente de sempre (era a do campo): muda-la mudaria o desenho aprovado. */
export const SEMENTE_GLOBO = 20251015;

/** A nuvem do planeta, em raio 1, na base de projeção que o hero passar. */
export function geraGlobo(n: number, esfera: Esfera, semente = SEMENTE_GLOBO) {
  const rand = geraRand(n, prng(semente));
  const pos = new Float32Array(n * 3);
  const alfa = new Float32Array(n);
  const pais = new Float32Array(n);
  globo(n, prng(semente + 2), pos, alfa, pais, esfera, 1);
  return { n, pos, rand, alfa, pais };
}
