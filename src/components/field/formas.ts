/**
 * AS QUATRO FORMAS DO CAMPO DE PARTÍCULAS — geração pura, sem DOM e sem three.
 *
 * Roda dentro do Web Worker (`formas.worker.ts`) e, se o worker não existir ou
 * falhar, no fio principal (`campo.ts`, fallback síncrono). Por isso nada aqui
 * toca `window`, `document` ou WebGL: só aritmética e `Float32Array`.
 *
 * Cada ponto tem UMA posição por forma, no mesmo índice. O shader mistura as
 * quatro pelos pesos do palco (`uPesos`), e é por isso que a troca de forma é
 * um voo de cada ponto e não um corte: o ponto 1.234 da marca é o ponto 1.234
 * do globo, só que em outro lugar.
 *
 * Unidades de mundo: a câmera fica em z = 7 com 35° de abertura, o que dá uns
 * 4,4 de altura visível no plano z = 0. As formas medem por volta de 3,4.
 *
 * PRNG com semente fixa (mulberry32): a mesma visita desenha a mesma nuvem, em
 * qualquer máquina, e a nuvem do worker é idêntica à do fallback.
 */

import { isLand } from "@/components/demos/landMask";
import { CAPITAIS } from "@/components/hero/globeMath";

/** Os sete países, NA ORDEM de `payments.table.countries` — é o índice do
 *  evento `wone:foco`. A chave é a moeda, como em todo o resto do site. */
export const PAISES_CAMPO = ["BRL", "MXN", "ARS", "COP", "USD", "EUR", "GBP"] as const;

/** Raio do globo, em unidades de mundo. */
export const RAIO_GLOBO = 1.55;

/** Máscara alfa da marca, já reduzida: 1 byte por pixel (0–255). */
export type MascaraMarca = { w: number; h: number; alfa: Uint8Array };

export type Formas = {
  n: number;
  marca: Float32Array;
  globo: Float32Array;
  funil: Float32Array;
  espaco: Float32Array;
  /** x = tamanho, y = alfa, z = fase (0–1, também o atraso de entrada), w = brasa (0/1). */
  rand: Float32Array;
  /** Sombreamento por face da marca: 0 = sombra, 1 = luz, até 1,2 no brilho. */
  sombra: Float32Array;
  /** Alfa do ponto quando ele está no globo (mar e grade apagados, terra cheia). */
  globoAlfa: Float32Array;
  /** 0 = nenhum; k+1 = aglomerado do país k; −(k+1) = feixe vertical do país k. */
  pais: Float32Array;
  /** Posição de cada capital na superfície do globo (para foco e pino). */
  paisPos: [number, number, number][];
};

/** mulberry32 — 32 bits de estado, período 2^32, mais que o bastante aqui. */
export function prng(semente: number) {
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

/** lat/lon → vetor na esfera. lon 0 olha para +z (a câmera). */
function esferaPadrao(lat: number, lon: number, r: number): [number, number, number] {
  const c = Math.cos(lat * RAD);
  return [c * Math.sin(lon * RAD) * r, Math.sin(lat * RAD) * r, c * Math.cos(lon * RAD) * r];
}

/** Gaussiana barata (Box–Muller). */
function gauss(rnd: () => number) {
  const u = Math.max(1e-6, rnd());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

/* --------------------------------------------------------------- a marca */

/**
 * A marca da Wone com volume: a silhueta vem da máscara alfa do PNG oficial
 * (`public/images/logo-icon.png`, lida no worker), extrudada em `PROF`.
 *
 * Três populações, e é a mistura delas que dá relevo:
 *  - a FACE da frente (55%): luz cheia, com um degradê leve de cima para baixo;
 *  - a PAREDE (33%): pontos na borda da silhueta, com z sorteado na espessura —
 *    o sombreamento sai da normal da borda (o gradiente da máscara) contra uma
 *    luz vinda de cima à esquerda, então um lado do chanfro acende e o outro
 *    apaga;
 *  - o FUNDO (12%): a face de trás, quase apagada, que só aparece quando a
 *    marca gira.
 */
const PROF = 0.34;
const LARGURA_MARCA = 3.5;

function marca(n: number, mascara: MascaraMarca | null, rnd: () => number, pos: Float32Array, sombra: Float32Array) {
  if (!mascara) {
    marcaSemMascara(n, rnd, pos, sombra);
    return;
  }
  const { w, h, alfa } = mascara;
  const cheio = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && alfa[y * w + x] > 127;

  /* Os pixels cheios e os de borda, uma vez. */
  const dentro: number[] = [];
  const borda: number[] = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (!cheio(x, y)) continue;
      dentro.push(y * w + x);
      if (!cheio(x + 1, y) || !cheio(x - 1, y) || !cheio(x, y + 1) || !cheio(x, y - 1)) {
        borda.push(y * w + x);
      }
    }
  }
  if (dentro.length === 0 || borda.length === 0) {
    marcaSemMascara(n, rnd, pos, sombra);
    return;
  }

  const escala = LARGURA_MARCA / w;
  const meioX = w / 2;
  const meioY = h / 2;
  /* Luz de estúdio: de cima, um pouco à esquerda. */
  const lx = -0.55;
  const ly = 0.83;

  for (let i = 0; i < n; i += 1) {
    const sorte = rnd();
    let px: number;
    let py: number;
    let z: number;
    let s: number;
    if (sorte < 0.33) {
      const k = borda[Math.floor(rnd() * borda.length)];
      px = k % w;
      py = Math.floor(k / w);
      /* Normal 2D pela diferença da máscara em volta (para fora do cheio). */
      const nx = (cheio(px - 1, py) ? 1 : 0) - (cheio(px + 1, py) ? 1 : 0);
      const ny = (cheio(px, py + 1) ? 1 : 0) - (cheio(px, py - 1) ? 1 : 0);
      const len = Math.hypot(nx, ny) || 1;
      /* y da imagem cresce para baixo; o do mundo, para cima. */
      const d = (nx / len) * lx + (-ny / len) * ly;
      s = Math.min(1.2, Math.max(0.05, 0.55 + d * 0.65));
      z = (rnd() - 0.5) * PROF;
    } else {
      const k = dentro[Math.floor(rnd() * dentro.length)];
      px = k % w;
      py = Math.floor(k / w);
      const frente = sorte < 0.88;
      z = frente ? PROF / 2 : -PROF / 2;
      s = frente ? 0.78 + (1 - py / h) * 0.28 : 0.18;
    }
    const j = i * 3;
    pos[j] = (px + rnd() - meioX) * escala;
    pos[j + 1] = -(py + rnd() - meioY) * escala;
    pos[j + 2] = z + (rnd() - 0.5) * 0.015;
    sombra[i] = s;
  }
}

/**
 * Sem a máscara (worker sem OffscreenCanvas e imagem que não carregou): dois
 * anéis entrelaçados, o desenho mais próximo da marca que se faz sem o arquivo.
 */
function marcaSemMascara(n: number, rnd: () => number, pos: Float32Array, sombra: Float32Array) {
  for (let i = 0; i < n; i += 1) {
    const lado = rnd() < 0.5 ? -1 : 1;
    const a = rnd() * Math.PI * 2;
    const r = 0.95 + (rnd() - 0.5) * 0.28;
    const j = i * 3;
    pos[j] = lado * 0.78 + Math.cos(a) * r;
    pos[j + 1] = Math.sin(a) * r;
    pos[j + 2] = (rnd() - 0.5) * PROF;
    sombra[i] = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(a));
  }
}

/* --------------------------------------------------------------- o globo */

/**
 * O globo pontilhado: continentes pela MÁSCARA DE TERRA da Wone (`landMask`, o
 * mesmo dado do globo do hero e da demo de checkout), mar quase apagado para a
 * esfera continuar se lendo, graticule tênue a cada 30°, halo fino e, sobre os
 * sete países, um aglomerado e um feixe vertical.
 */
/** Converte lat/lon/raio num vetor. O campo usa `esfera`; o hero passa a base
 *  da projeção dele (`globeMath.baseVector`), e a nuvem é a MESMA. */
export type Esfera = (lat: number, lon: number, r: number) => [number, number, number];

function globo(
  n: number,
  rnd: () => number,
  pos: Float32Array,
  alfaG: Float32Array,
  pais: Float32Array,
  esfera: Esfera = esferaPadrao,
  R: number = RAIO_GLOBO,
) {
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
  const porPais = Math.floor(nPais / PAISES_CAMPO.length);
  PAISES_CAMPO.forEach((code, k) => {
    const c = CAPITAIS[code];
    const ultimo = k === PAISES_CAMPO.length - 1;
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

/* ---------------------------------------------------------------- o funil */

/**
 * Espiral em funil: boca larga em cima, gargalo embaixo, cinco braços. O ponto
 * corre o braço com um pouco de ruído para a espiral não parecer arame.
 */
function funil(n: number, rnd: () => number, pos: Float32Array) {
  const BRACOS = 5;
  for (let i = 0; i < n; i += 1) {
    const j = i * 3;
    const solto = rnd() < 0.12;
    const t = Math.pow(rnd(), 0.8);
    const raio = 0.16 + Math.pow(t, 1.55) * 1.75;
    const braco = Math.floor(rnd() * BRACOS);
    const ang = t * Math.PI * 2 * 2.2 + (braco / BRACOS) * Math.PI * 2 + gauss(rnd) * (solto ? 0.6 : 0.07);
    const rr = raio * (1 + gauss(rnd) * (solto ? 0.18 : 0.035));
    pos[j] = Math.cos(ang) * rr;
    pos[j + 1] = -1.45 + t * 2.9 + gauss(rnd) * 0.025;
    pos[j + 2] = Math.sin(ang) * rr;
  }
}

/* ---------------------------------------------------------------- o espaço */

/** Poeira estelar em volta da câmera: um volume largo, com a maior parte à
 *  frente dela (z < 6) e uma parte passando bem perto, que vira ponto grande. */
function espaco(n: number, rnd: () => number, pos: Float32Array) {
  for (let i = 0; i < n; i += 1) {
    const j = i * 3;
    pos[j] = (rnd() * 2 - 1) * 9;
    pos[j + 1] = (rnd() * 2 - 1) * 5.5;
    pos[j + 2] = -11 + Math.pow(rnd(), 0.85) * 16.5;
  }
}

/* --------------------------------------------------------------- montagem */

/** x = tamanho, y = alfa, z = fase, w = brasa — o mesmo sorteio nos dois globos. */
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

export const SEMENTE_CAMPO = 20251015;

/**
 * SÓ O GLOBO, para o planeta do hero (reforma, etapa 2: "o globo do hero deve
 * ser igual ao globo na seção de pagamentos"). Mesmo gerador, mesma semente,
 * mesma composição (terra pela máscara, mar fraco, graticule, halo, aglomerados
 * e feixes) — só o sistema de coordenadas muda: raio 1 e a base da projeção do
 * hero, para os pinos, a rede e o mergulho continuarem colados.
 */
export function geraGlobo(n: number, esfera: Esfera, semente = SEMENTE_CAMPO) {
  const rand = geraRand(n, prng(semente));
  const pos = new Float32Array(n * 3);
  const alfa = new Float32Array(n);
  const pais = new Float32Array(n);
  globo(n, prng(semente + 2), pos, alfa, pais, esfera, 1);
  return { n, pos, rand, alfa, pais };
}

export function geraFormas(n: number, mascara: MascaraMarca | null, semente = SEMENTE_CAMPO): Formas {
  const rand = geraRand(n, prng(semente));
  const f: Formas = {
    n,
    marca: new Float32Array(n * 3),
    globo: new Float32Array(n * 3),
    funil: new Float32Array(n * 3),
    espaco: new Float32Array(n * 3),
    rand,
    sombra: new Float32Array(n),
    globoAlfa: new Float32Array(n),
    pais: new Float32Array(n),
    paisPos: PAISES_CAMPO.map((code) => esferaPadrao(CAPITAIS[code].lat, CAPITAIS[code].lon, RAIO_GLOBO)),
  };
  /* Cada forma com o seu próprio fio do PRNG: mudar uma não embaralha as outras. */
  marca(n, mascara, prng(semente + 1), f.marca, f.sombra);
  globo(n, prng(semente + 2), f.globo, f.globoAlfa, f.pais);
  funil(n, prng(semente + 3), f.funil);
  espaco(n, prng(semente + 4), f.espaco);
  return f;
}

/** Quantos pontos esta máquina aguenta: 42k; 26k com ≤ 4 núcleos; 15k abaixo de 700px. */
export function contaPontos(largura: number, nucleos: number | undefined) {
  if (largura < 700) return 15000;
  if ((nucleos ?? 8) <= 4) return 26000;
  return 42000;
}

/** Os buffers transferíveis de um `Formas` (para o `postMessage`). */
export function transferiveis(f: Formas): ArrayBuffer[] {
  return [f.marca, f.globo, f.funil, f.espaco, f.rand, f.sombra, f.globoAlfa, f.pais].map((a) => a.buffer as ArrayBuffer);
}
