/**
 * SÃO PAULO EM PARTÍCULAS — o amostrador (rodada h7-A).
 *
 * Pedido do dono: "TODOS os zooms no Globo, até chegar na torre, em sp, deve
 * ser no mesmo tema do globo atual. mesmos efeitos visuais (...) tudo deve
 * estar na mesma sintonia."
 *
 * O mergulho trocava de MATERIAL: o planeta é feito de pontos aditivos
 * creme/âmbar/laranja, e a cidade era malha sólida sombreada dentro de uma
 * janela redonda. Aqui a cidade inteira vira PONTOS, na mesma paleta do
 * planeta, e quem a desenha é `SaoPauloPontos` com o mesmo disco macio
 * (pow 1,6) e a mesma mistura aditiva dos pontos de terra.
 *
 * O QUE ESTE ARQUIVO FAZ: lê as fontes de dados que a cena sólida já usava —
 * as duas texturas noturnas (`sp-noite*.webp`), os contornos do OSM
 * (`spPredios.json`), o corte da torre e a marca (`logo-icon-novo.png`) — e
 * devolve DOIS lotes de pontos em METROS, no referencial tangente do mapa
 * (x leste, y norte, z para cima, origem no centro da textura de 22 km):
 *
 *   massa    creme/frio, sem brilho: corpo dos prédios e da torre, telhados;
 *   energia  âmbar/laranja, na camada do bloom: vias, janelas acesas, arestas
 *            da torre, letreiro.
 *
 * Cada ponto leva a CAMADA a que pertence (vias de 22 km, vias de 4 km,
 * prédios, torre, letreiro). A camada decide em que faixa de zoom o ponto se
 * monta (ver `BANDAS`), e a montagem é um redemoinho em volta do eixo da
 * torre, feito no shader a partir do zoom contínuo.
 *
 * Tudo determinístico (sorteio com semente fixa): a mesma cidade em toda
 * visita. Roda UMA vez por página, em fatias com folga entre elas, depois que
 * a cena 3D montou — nunca dentro do mergulho.
 */

import { Color, SRGBColorSpace } from "three";

import { SP_CENTRO, SP_MAPA } from "./spMapa";
import dadosPredios from "./spPredios.json";

/** Metros por unidade de esfera: o raio 1 do globo é o raio da Terra. */
export const RAIO_TERRA = 6_371_000;
/** O chão da cena, 30 m acima da esfera (higiene de profundidade, ver
 *  `ALTURA_CHAO_SP` em `mergulhoSP`). */
export const ALTURA_CHAO = 30;

/* --------------------------------------------------------------- camadas */

export const CAMADA = {
  vias22: 0,
  vias4: 1,
  predios: 2,
  torre: 3,
  logo: 4,
} as const;

/**
 * AS FAIXAS DE MONTAGEM, em escala de tela do mergulho (`cena().sp.zoom`).
 * Cada linha é [monta de, monta até, sai de, sai até] — `sai` 0 = nunca sai.
 *
 * As vias de 22 km se montam entre 14 e 110, que é exatamente a faixa em que
 * os 2.400 pontos do planeta que convergiram para São Paulo (`CIDADE_CEDE` no
 * `HeroGlobe3D`, 90–320) cedem a vez: a mesma luz trocando de dono. Prédios e
 * torre sobem na faixa em que a maquete da cena sólida subia (1.600–5.000), e
 * o letreiro acende entre 4.200 e 8.800.
 *
 * h7-C, A TROCA DOS MAPAS (as vias rareavam entre ~1.500 e ~3.000, nos dois
 * sentidos): as de 4 km se montavam de 800 a 2.600 — com o atraso por fase,
 * metade delas ainda fora em 1.500 — enquanto as de 22 km já saíam em 2.200.
 * Agora as de 4 km montam CEDO (500–2.000) e as de 22 km só saem de 3.200 a
 * 9.000: a faixa em que as duas redes estão acesas juntas vai de ~2.000 a
 * ~5.000, e a rede nunca fica só com metade de uma camada.
 */
export const BANDAS: readonly (readonly [number, number, number, number])[] = [
  [14, 110, 3200, 9000],
  [500, 2000, 0, 0],
  [1300, 4800, 0, 0],
  [1500, 5200, 0, 0],
  [4200, 8800, 0, 0],
];

/* --------------------------------------------------------------- paleta */

/* A paleta do CAMPO — as mesmas quatro cores dos pontos de terra. `Color` com
   hex já converte para o espaço linear de trabalho, que é o que o shader soma. */
const CREME = new Color("#ffffe3");
const FRIO = new Color("#a9b6d2");
const AMBAR = new Color("#ffbf73");
const LARANJA = new Color("#ff7700");

function suave(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const TMP_A = new Color();
const TMP_B = new Color();
/** `globoRepouso` do `glslGlobo`, em JS: âmbar embaixo, frio no meio, creme
 *  no alto, tudo puxado para o creme. É a cor do planeta em repouso. */
function repouso(h: number, saida: Color) {
  TMP_A.copy(AMBAR).lerp(FRIO, suave(0.15, 0.55, h));
  TMP_A.lerp(CREME, suave(0.45, 0.95, h));
  return saida.copy(TMP_A).lerp(CREME, 0.45);
}

/* ------------------------------------------------------------- o sorteio */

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

/** Ruído inteiro → [0,1), para decidir janela acesa por célula. */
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

/* ----------------------------------------------------------------- o lote */

/**
 * Um lote de pontos. Por ponto:
 *   pos    xyz em metros;
 *   cor    rgb linear;
 *   info   tamanho (m), alfa, fase [0,1), camada;
 *   extra  vias: direção xy, comprimento do trecho (m), velocidade (m/s, com
 *          sinal); o resto: normal xyz e o alfa de costas.
 */
export type Lote = {
  n: number;
  pos: Float32Array;
  cor: Float32Array;
  info: Float32Array;
  extra: Float32Array;
};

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

  poe(
    x: number,
    y: number,
    z: number,
    c: Color,
    tam: number,
    alfa: number,
    fase: number,
    camada: number,
    e0: number,
    e1: number,
    e2: number,
    e3: number,
  ) {
    if (this.n >= this.cap) this.cresce();
    const i = this.n++;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.cor[i * 3] = c.r;
    this.cor[i * 3 + 1] = c.g;
    this.cor[i * 3 + 2] = c.b;
    this.info[i * 4] = tam;
    this.info[i * 4 + 1] = alfa;
    this.info[i * 4 + 2] = fase;
    this.info[i * 4 + 3] = camada;
    this.extra[i * 4] = e0;
    this.extra[i * 4 + 1] = e1;
    this.extra[i * 4 + 2] = e2;
    this.extra[i * 4 + 3] = e3;
  }

  fecha(): Lote {
    return {
      n: this.n,
      pos: this.pos.slice(0, this.n * 3),
      cor: this.cor.slice(0, this.n * 3),
      info: this.info.slice(0, this.n * 4),
      extra: this.extra.slice(0, this.n * 4),
    };
  }
}

export type NuvemCidade = {
  massa: Lote;
  energia: Lote;
  /** O eixo da torre (xy em metros, no referencial do mapa): o centro do
   *  redemoinho de montagem. */
  eixo: [number, number];
};

/* -------------------------------------------------------------- orçamento */

type Orcamento = {
  vias22: number;
  vias4: number;
  predios: number;
  /** Fração dos pontos sorteados da torre (corpo, arestas, faixas). */
  torre: number;
  logo: number;
};

/* ≈150 mil pontos no desktop, ≈60 mil no celular (h7, desenho técnico).
   h7-C: o desktop passou 5 mil pontos para os prédios (arestas contínuas
   perto da torre) e tirou ~4,7 mil do corpo da torre (`CORPO_TORRE`); o
   celular passou 4 mil para as vias de 22 km (fracas em Z ≈ 400) e tirou 3
   mil dos prédios e 1 mil das vias de 4 km. Totais medidos no console de
   desenvolvimento: ver `monta`. */
const ORC_DESKTOP: Orcamento = { vias22: 30000, vias4: 34000, predios: 65000, torre: 1, logo: 9000 };
const ORC_LEVE: Orcamento = { vias22: 15000, vias4: 12000, predios: 19000, torre: 0.5, logo: 5000 };
/** Fração dos pontos de corpo (face aleatória, creme fraco) da torre. */
const CORPO_TORRE = 0.7;

/* -------------------------------------------------------- a torre (ficção) */

/* O corte da torre de `SaoPauloCena` (de 17 a 21/10), em metros, com a origem
   no pé dela: embasamento, três fustes com recuos de 8 m, coroa e remate. Os
   números são os mesmos — o que mudou é o material. */
const PE_DIREITO = 3.7;
const VAO = 3.2;
const EMBASAMENTO = { z0: 0, z1: 15, lado: 76 } as const;
const MARQUISE = { z: 14.4, lado: 88 } as const;
const FUSTES = [
  { z0: 15, z1: 108, lado: 58 },
  { z0: 108, z1: 180, lado: 50 },
  { z0: 180, z1: 240, lado: 42 },
] as const;
const COROA = { z0: 240, z1: 278, lado: 34 } as const;
const REMATE = { z0: 278, z1: 284, lado: 36 } as const;
const TORRE_TOPO = REMATE.z1;
/** O letreiro: 30 m na fachada do fuste C, centrado em 206 m; 28 m no terraço. */
/* 36 m e não os 30 da cena sólida: em pontilhado a marca precisa de mais
   pixels para ler, e sem a moldura de malha ela cabe entre as arestas
   laranja do fuste C (±21 m). */
const LOGO_LARGURA = 36;
const LOGO_ALTURA = (LOGO_LARGURA * 400) / 642;
const LOGO_FACHADA_Z = 206;
const LOGO_TELHADO = 28;
const LOGO_TELHADO_H = (LOGO_TELHADO * 400) / 642;

/* O deslocamento da torre contra o centro do mapa: 9,7 m a leste e 44 m ao
   sul, saído da própria projeção da textura (o mesmo de `SaoPauloCena`). */
const MEIO = SP_MAPA.lado / 2;
const TORRE_X = (SP_MAPA.torre.px - MEIO) * SP_MAPA.metrosPorPixel;
const TORRE_Y = -(SP_MAPA.torre.py - MEIO) * SP_MAPA.metrosPorPixel;

/* ---------------------------------------------------------------- imagens */

export async function pixels(url: string, lado: number, alto = lado) {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = lado;
  c.height = alto;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  /* h7-C, DESEMPENHO: lido em FAIXAS de 128 linhas, com a vez cedida entre
     elas. Um `getImageData` de 1024×1024 inteiro era uma tarefa só de ~54 ms
     (216 ms com a CPU limitada 4×) no meio do pouso do planeta.

     h7-D: o `drawImage` também vai por faixas. As texturas têm 2048² e são
     reduzidas aqui, e a redução inteira num `drawImage` só era outra tarefa de
     ~54 ms (perfil de produção, CPU 1×). Cada faixa desenha 2 linhas de folga
     acima e abaixo do que é lido: o filtro bilinear só olha o vizinho imediato
     da origem, então as linhas lidas saem idênticas às do desenho inteiro — a
     cidade é a mesma, ponto por ponto. */
  const saida = new Uint8ClampedArray(lado * alto * 4);
  const FAIXA = 128;
  const FOLGA = 2;
  const ky = img.naturalHeight / alto;
  for (let y = 0; y < alto; y += FAIXA) {
    const h = Math.min(FAIXA, alto - y);
    const y0 = Math.max(0, y - FOLGA);
    const y1 = Math.min(alto, y + h + FOLGA);
    ctx.drawImage(img, 0, y0 * ky, img.naturalWidth, (y1 - y0) * ky, 0, y0, lado, y1 - y0);
    saida.set(ctx.getImageData(0, y, lado, h).data, y * lado * 4);
    if (y + h < alto) await new Promise<void>((r) => window.setTimeout(r, 0));
  }
  return saida;
}

const folga = () =>
  new Promise<void>((r) => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => r(), { timeout: 400 });
    } else {
      window.setTimeout(r, 0);
    }
  });

/**
 * h7-C, DESEMPENHO: os laços grandes (30 mil vias, 65 mil pontos de prédio)
 * rodavam inteiros entre duas folgas — tarefas longas de 50–110 ms medidas na
 * carga, com o planeta já girando. Agora cada laço chama `cede()` a cada
 * ponto, e ele só devolve uma promessa (cede a vez ao navegador) depois de
 * ~6 ms de trabalho seguido; no resto das chamadas é um `performance.now()`.
 */
let ultimaCessao = 0;
function cede(): Promise<void> | null {
  const t = performance.now();
  if (t - ultimaCessao < 6) return null;
  /* `setTimeout` e não a folga ociosa: são dezenas de cessões, e cada uma
     esperando um período ocioso inteiro esticaria a montagem para segundos. */
  return new Promise<void>((r) => window.setTimeout(r, 0)).then(() => {
    ultimaCessao = performance.now();
  });
}
function comecaFatia() {
  ultimaCessao = performance.now();
}

/* ------------------------------------------------------------------ vias */

/**
 * AS VIAS COMO CORRENTES DE PARTÍCULAS. Sorteia `n` pixels da textura noturna
 * com peso lum^1,6 (o mesmo do `alvosDaCidade` do planeta, que é de onde vêm
 * os pontos que convergem), e dá a cada um a DIREÇÃO da via, tirada do tensor
 * de estrutura 7×7 em volta dele: o gradiente aponta para fora da via, e a via
 * corre no perpendicular. No shader o ponto desliza por esse trecho e acende
 * e apaga numa janela senoidal — fluxo, não tracejado.
 */
async function amostraVias(
  px: Uint8ClampedArray,
  R: number,
  ladoM: number,
  cx: number,
  cy: number,
  n: number,
  camada: number,
  tam: number,
  trecho: number,
  velocidade: number,
  pesoCentro: number,
  semente: number,
  saida: Acumula,
) {
  comecaFatia();
  const lum = new Float32Array(R * R);
  for (let i = 0; i < R * R; i += 1) {
    lum[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
  }
  const acum = new Float64Array(R * R);
  const mpp = ladoM / R;
  let soma = 0;
  for (let y = 0; y < R; y += 1) {
    const espera = cede();
    if (espera) await espera;
    const dy = ladoM / 2 - (y + 0.5) * mpp + cy - TORRE_Y;
    for (let x = 0; x < R; x += 1) {
      const i = y * R + x;
      const l = lum[i];
      /* No recorte de 4 km o expoente é menor: as ruas de bairro também
         ganham pontos, senão só as avenidas grandes desenham a cidade. */
      /* h7-C: 0,8 (era 1,05) — as duas avenidas da torre levavam quase todo
         o lote e a rede de bairro mal aparecia na troca dos mapas. */
      let w = l > 0.16 ? Math.pow(l, pesoCentro > 0 ? 0.8 : 1.6) : 0;
      if (w > 0 && pesoCentro > 0) {
        /* Densidade maior perto da torre: é lá que a câmera chega a 0,59 m/px. */
        const dx = (x + 0.5) * mpp - ladoM / 2 + cx - TORRE_X;
        const d2 = dx * dx + dy * dy;
        w *= 0.35 + 1 / (1 + d2 / (pesoCentro * pesoCentro));
      }
      soma += w;
      acum[i] = soma;
    }
  }
  if (soma <= 0) return;
  const rnd = gerador(semente);
  const cor = new Color();
  for (let k = 0; k < n; k += 1) {
    if ((k & 63) === 0) {
      const espera = cede();
      if (espera) await espera;
    }
    const alvo = rnd() * soma;
    let lo = 0;
    let hi = acum.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (acum[m] < alvo) lo = m + 1;
      else hi = m;
    }
    const ix = lo % R;
    const iy = (lo - ix) / R;
    /* O tensor de estrutura em volta do pixel (gradiente central, janela 7×7). */
    let jxx = 0;
    let jxy = 0;
    let jyy = 0;
    for (let oy = -3; oy <= 3; oy += 1) {
      const yy = iy + oy;
      if (yy < 1 || yy >= R - 1) continue;
      for (let ox = -3; ox <= 3; ox += 1) {
        const xx = ix + ox;
        if (xx < 1 || xx >= R - 1) continue;
        const j = yy * R + xx;
        const gx = lum[j + 1] - lum[j - 1];
        const gy = lum[j + R] - lum[j - R];
        jxx += gx * gx;
        jxy += gx * gy;
        jyy += gy * gy;
      }
    }
    /* Ângulo do gradiente dominante (imagem, y para baixo); a via corre a 90°. */
    const th = 0.5 * Math.atan2(2 * jxy, jxx - jyy) + Math.PI / 2;
    const dirX = Math.cos(th);
    const dirY = -Math.sin(th); // a imagem desce, o norte sobe
    const x = (ix + rnd()) * mpp - ladoM / 2 + cx;
    const y = ladoM / 2 - (iy + rnd()) * mpp + cy;

    const r = px[lo * 4] / 255;
    const g = px[lo * 4 + 1] / 255;
    const b = px[lo * 4 + 2] / 255;
    const l = lum[lo];
    /* A cor puxada para a paleta do planeta: núcleo claro vira creme, o resto
       fica entre o âmbar e o laranja pela razão verde/vermelho do pixel. */
    if (l > 0.62) cor.copy(CREME).lerp(AMBAR, 0.25);
    else cor.copy(LARANJA).lerp(AMBAR, suave(0.45, 0.8, g / Math.max(r, 1e-3)));
    TMP_B.setRGB(r, g, b, SRGBColorSpace);
    cor.lerp(TMP_B, 0.25);

    const sentido = rnd() < 0.5 ? -1 : 1;
    saida.poe(
      x,
      y,
      0,
      cor,
      tam * (0.75 + rnd() * 0.5),
      0.4 + 0.6 * Math.min(1, l * 1.25),
      rnd(),
      camada,
      dirX,
      dirY,
      trecho * (0.7 + rnd() * 0.6),
      sentido * velocidade * (0.6 + rnd() * 0.8),
    );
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

/** A régua do afunilamento da borda (a mesma da cena sólida): os prédios
 *  derretem entre 950 e 1.200 m da torre, para a ilha não ter borda. */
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
    /* O pé da torre (76 m de embasamento, 88 de marquise) não divide o chão
       com ninguém. */
    if (dist < 52) continue;
    const corte = 1 - suave(RAIO_CHEIO, RAIO_BORDA, dist);
    if (corte <= 0.02) continue;
    let bruta = fonte[i].h;
    if (bruta == null) {
      const t = suave(10, 63, Math.sqrt(area));
      bruta = 9 + 21 * t + (hash(i, 1, 2, 3) - 0.5) * 4;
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

/** Peso por distância à torre: 4× dentro de ~450 m, que é o quadro da
 *  contemplação e do retrato. */
function pesoPerto(d: number) {
  return 1 + 3 * (1 - suave(380, 620, d)) + 6 * (1 - suave(180, 420, d));
}

/**
 * h7-C: o peso das ARESTAS é muito mais concentrado que o das faces. No
 * retrato da torre (fase `fachada`, ~0,6 m/px) só os vizinhos a menos de
 * ~300 m entram no quadro, e eles liam como confete: 8 m entre pontos de
 * aresta são 13 px de vão. Com este peso os prédios a menos de 250 m ficam
 * com ~2,5 m entre pontos (contorno contínuo), e os de longe — que só
 * aparecem na contemplação, a 2–4 m/px, onde um prédio é um punhado de
 * pixels — com o mínimo.
 */
function pesoAresta(d: number) {
  return 1 + 30 * (1 - suave(200, 480, d));
}

/** Passo da grade dos telhados, em metros: o telhado é ladrilho, não poeira. */
const GRADE_TELHADO = 3.4;

async function amostraPredios(lista: Anel[], total: number, saida: { massa: Acumula; energia: Acumula }) {
  comecaFatia();
  const rnd = gerador(4127);
  const cor = new Color();
  /* h7-C: 20% paredes, 58% arestas (cantos e contorno do topo), 22% telhados
     (eram 32/42/26). Em pontilhado é o CONTORNO que diz "prédio" — e agora
     ele é ESPAÇADO POR IGUAL ao longo de cada aresta, não sorteado. As
     paredes são só a grade de janelas (cada ponto no centro de uma célula de
     3,2 × 3,7 m) e os telhados uma grade de 3,4 m: nenhum ponto de face cai
     em lugar aleatório, e é isso que tira o confete. */
  let sParede = 0;
  let sAresta = 0;
  let sTelhado = 0;
  for (const a of lista) {
    const w = pesoPerto(a.dist);
    sParede += a.perimetro * a.altura * w;
    sAresta += (a.n * a.altura + a.perimetro) * pesoAresta(a.dist);
    sTelhado += a.area * w;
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
    const espera = cede();
    if (espera) await espera;
    const w = pesoPerto(a.dist);
    const pLuz = 0.1 + 0.24 * (1 - suave(280, 900, a.dist));
    const hRef = Math.max(a.altura, 24);

    /* PAREDES: SEMPRE no meio de uma célula de janela (3,2 m × 3,7 m) — a
       acesa em âmbar, a apagada num creme fraco. Uma célula, um ponto. */
    const nP = qtd(a.perimetro * a.altura * w, sParede, total * 0.2);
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
      if (hash(a.semente, k, col, lin) < pLuz) {
        cor.copy(AMBAR).lerp(LARANJA, rnd() * 0.45);
        saida.energia.poe(
          ox + ax + ux * cs + nx * 0.3,
          oy + ay + uy * cs + ny * 0.3,
          cz,
          cor,
          3.0,
          1,
          rnd(),
          CAMADA.predios,
          nx,
          ny,
          0,
          0.22,
        );
      } else {
        repouso(0.25 + 0.6 * (cz / hRef), cor);
        saida.massa.poe(
          ox + ax + ux * cs + nx * 0.2,
          oy + ay + uy * cs + ny * 0.2,
          cz,
          cor,
          2.2,
          0.34,
          rnd(),
          CAMADA.predios,
          nx,
          ny,
          0,
          0.3,
        );
      }
    }

    /* ARESTAS: os cantos (verticais) e o contorno do topo, mais claros — é o
       que desenha o prédio quando ele é só um punhado de pontos. */
    /* h7-C: ESPAÇADAS POR IGUAL. O passo sai do orçamento do prédio (a
       mesma conta de antes), mas cada ponto vai para o seu lugar na linha —
       em vez de sorteado nela —, e a linha fica contínua onde o orçamento
       permite (perto da torre, ~2,5 m). */
    const nA = qtd((a.n * a.altura + a.perimetro) * pesoAresta(a.dist), sAresta, total * 0.58);
    if (nA > 0) {
      const passo = (a.n * a.altura + a.perimetro) / nA;
      /* Os cantos: cada um do chão ao topo, no mesmo passo. */
      const porCanto = Math.round(a.altura / passo);
      /* Um prédio com orçamento menor que um ponto por canto (os de longe)
         fica só com o contorno do topo — senão os ~3 mil de longe somariam
         dezenas de milhares de pontos além do orçamento. */
      if (porCanto >= 1) {
        for (let k = 0; k < a.n; k += 1) {
          const x = a.pts[k * 2];
          const y = a.pts[k * 2 + 1];
          for (let i = 0; i < porCanto; i += 1) {
            const z = ((i + 0.5) / porCanto) * a.altura;
            repouso(0.55 + 0.45 * (z / hRef), cor);
            saida.massa.poe(ox + x, oy + y, z, cor, 2.4, 0.8, rnd(), CAMADA.predios, 0, 0, 1, 1);
          }
        }
      }
      /* O contorno do topo, andando pelo perímetro no mesmo passo (com uma
         fase sorteada, para os prédios vizinhos não alinharem os pontos). */
      const nTopo = Math.round(a.perimetro / passo) || 1;
      const dS = a.perimetro / nTopo;
      let s = rnd() * dS;
      let k = 0;
      let base = 0;
      repouso(1, cor);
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
        saida.massa.poe(ox + x, oy + y, a.altura, cor, 2.4, 0.9, rnd(), CAMADA.predios, 0, 0, 1, 1);
      }
    }

    /* TELHADOS: numa grade de 3,4 m (sorteia-se a CÉLULA, não o ponto), por
       rejeição na caixa; uma célula, um ponto. */
    const nT = qtd(a.area * w, sTelhado, total * 0.22);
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
        repouso(0.7 + 0.3 * rnd(), cor);
        saida.massa.poe(ox + x, oy + y, a.altura, cor, 3.0, 0.5, rnd(), CAMADA.predios, 0, 0, 1, 1);
        break;
      }
    }
  }
}

/* ----------------------------------------------------------------- torre */

function amostraTorre(fracao: number, saida: { massa: Acumula; energia: Acumula }) {
  const rnd = gerador(9001);
  const cor = new Color();
  const ox = TORRE_X;
  const oy = TORRE_Y;
  const N = (x: number) => Math.max(1, Math.round(x * fracao));
  /* As quatro faces de uma caixa centrada no eixo: (normal, eixo u). */
  const FACES: [number, number, number, number][] = [
    [0, -1, 1, 0], // sul
    [1, 0, 0, 1], // leste
    [0, 1, -1, 0], // norte
    [-1, 0, 0, -1], // oeste
  ];
  /** O retângulo do letreiro nas fachadas sul e norte do fuste C fica livre de
   *  janela e corpo — senão o ruído da fachada come a marca. */
  const noLetreiro = (face: number, u: number, z: number) =>
    (face === 0 || face === 2) &&
    Math.abs(u) < LOGO_LARGURA / 2 + 1.5 &&
    Math.abs(z - LOGO_FACHADA_Z) < LOGO_ALTURA / 2 + 1.5;

  const corpo = (lado: number, z0: number, z1: number, n: number, ehFusteC = false) => {
    const h = lado / 2;
    for (let q = 0; q < n; q += 1) {
      const f = Math.floor(rnd() * 4);
      const [nx, ny, ux, uy] = FACES[f];
      const u = (rnd() - 0.5) * lado;
      const z = z0 + rnd() * (z1 - z0);
      if (ehFusteC && noLetreiro(f, u, z)) continue;
      cor.copy(FRIO).lerp(CREME, 0.35 + 0.4 * (z / TORRE_TOPO));
      saida.massa.poe(ox + nx * h + ux * u, oy + ny * h + uy * u, z, cor, 1.3, 0.42, rnd(), CAMADA.torre, nx, ny, 0, 0.25);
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
          const acesa = hash(77, f * 1000 + lin, c, Math.round(z0)) < pLuz;
          const x = ox + nx * h + ux * u;
          const y = oy + ny * h + uy * u;
          if (acesa) {
            cor.copy(AMBAR).lerp(LARANJA, rnd() * 0.35);
            saida.energia.poe(x, y, z, cor, 2.6, 1, rnd(), CAMADA.torre, nx, ny, 0, 0.18);
          } else if (rnd() < fracao) {
            cor.copy(FRIO).lerp(CREME, 0.3);
            saida.massa.poe(x, y, z, cor, 1.8, 0.4, rnd(), CAMADA.torre, nx, ny, 0, 0.2);
          }
        }
      }
    }
  };

  /** Arestas acesas: os quatro cantos verticais, em laranja, contínuas. */
  const cantos = (lado: number, z0: number, z1: number, passo: number, c: Color, tam: number) => {
    const h = lado / 2;
    for (let k = 0; k < 4; k += 1) {
      const sx = k === 0 || k === 3 ? -1 : 1;
      const sy = k < 2 ? -1 : 1;
      for (let z = z0; z <= z1; z += passo) {
        saida.energia.poe(ox + sx * h, oy + sy * h, z, c, tam, 0.9, rnd(), CAMADA.torre, 0, 0, 1, 1);
      }
    }
  };

  /** Uma faixa em volta da caixa (contorno de topo, cinta, remate, vitrine). */
  const faixa = (
    lado: number,
    z0: number,
    z1: number,
    n: number,
    c: Color,
    tam: number,
    alfa: number,
    lados: number[] = [0, 1, 2, 3],
    lote: Acumula = saida.energia,
  ) => {
    const h = lado / 2;
    for (let q = 0; q < n; q += 1) {
      const f = lados[Math.floor(rnd() * lados.length)];
      const [nx, ny, ux, uy] = FACES[f];
      const u = (rnd() - 0.5) * lado;
      const z = z0 + rnd() * (z1 - z0);
      lote.poe(ox + nx * h + ux * u, oy + ny * h + uy * u, z, c, tam, alfa, rnd(), CAMADA.torre, nx, ny, 0, 0.5);
    }
  };

  /** Um anel plano (terraço de recuo): de `dentroL` a `foraL`, na altura z. */
  const terraco = (foraL: number, dentroL: number, z: number, n: number) => {
    for (let q = 0; q < n; q += 1) {
      const x = (rnd() - 0.5) * foraL;
      const y = (rnd() - 0.5) * foraL;
      if (Math.abs(x) < dentroL / 2 && Math.abs(y) < dentroL / 2) continue;
      repouso(0.85, cor);
      saida.massa.poe(ox + x, oy + y, z, cor, 1.4, 0.32, rnd(), CAMADA.torre, 0, 0, 1, 1);
    }
  };

  // O corpo: denso o bastante para a silhueta ler como volume de luz.
  corpo(EMBASAMENTO.lado, EMBASAMENTO.z0, EMBASAMENTO.z1, N(1400 * CORPO_TORRE));
  FUSTES.forEach((fu, i) => corpo(fu.lado, fu.z0, fu.z1, N([6000, 4000, 2800][i] * CORPO_TORRE), i === 2));
  corpo(COROA.lado, COROA.z0, COROA.z1, N(1500 * CORPO_TORRE));

  // As janelas por vão, em todos os andares.
  FUSTES.forEach((fu, i) => janelas(fu.lado, fu.z0, fu.z1, [0.5, 0.55, 0.6][i], i === 2));
  janelas(COROA.lado, COROA.z0, COROA.z1 - 3, 0.3);

  // As arestas laranja da marca, do embasamento à coroa.
  const passo = fracao < 1 ? 0.75 : 0.5;
  FUSTES.forEach((fu) => cantos(fu.lado, fu.z0, fu.z1, passo, LARANJA, 1.6));
  cantos(COROA.lado, COROA.z0, COROA.z1, passo, LARANJA, 1.4);
  cantos(EMBASAMENTO.lado, EMBASAMENTO.z0, EMBASAMENTO.z1, passo * 1.5, AMBAR, 1.4);

  // Os recuos: contorno de topo creme e o terraço.
  const borda = TMP_A.copy(CREME).lerp(AMBAR, 0.25).clone();
  FUSTES.forEach((fu) => faixa(fu.lado, fu.z1 - 0.6, fu.z1, N(520), borda, 1.2, 0.8));
  terraco(FUSTES[0].lado, FUSTES[1].lado, FUSTES[0].z1, N(260));
  terraco(FUSTES[1].lado, FUSTES[2].lado, FUSTES[1].z1, N(220));
  terraco(FUSTES[2].lado, COROA.lado, FUSTES[2].z1, N(180));

  // A cinta de luz da coroa e o remate laranja.
  faixa(COROA.lado, 276, 277.2, N(700), borda, 1.1, 0.95);
  faixa(REMATE.lado, REMATE.z0, REMATE.z1, N(1400), LARANJA, 1.3, 0.9);
  terraco(REMATE.lado, 0, TORRE_TOPO, N(260));

  // A vitrine do saguão (sul e norte) e o contorno da marquise.
  faixa(EMBASAMENTO.lado + 0.6, 0.3, 4.8, N(900), AMBAR, 1.4, 0.85, [0, 2]);
  faixa(MARQUISE.lado, MARQUISE.z - 0.4, MARQUISE.z, N(520), borda, 1.2, 0.75);

  // O aro de luz no piso, raio 44–47 m.
  for (let q = 0; q < N(900); q += 1) {
    const ang = rnd() * Math.PI * 2;
    const r = 44 + rnd() * 3;
    cor.copy(AMBAR).lerp(LARANJA, 0.3);
    saida.energia.poe(ox + Math.cos(ang) * r, oy + Math.sin(ang) * r, 0.2, cor, 1.5, 0.75, rnd(), CAMADA.torre, 0, 0, 1, 1);
  }

  // Os dois mastros e as balizas (laranja — a marca não tem vermelho).
  for (const mx of [-12, 12]) {
    for (let z = TORRE_TOPO; z <= TORRE_TOPO + 16; z += 0.6) {
      saida.massa.poe(ox + mx, oy + 12, z, CREME, 0.8, 0.6, rnd(), CAMADA.torre, 0, 0, 1, 1);
    }
    for (let q = 0; q < 14; q += 1) {
      saida.energia.poe(
        ox + mx + (rnd() - 0.5) * 0.8,
        oy + 12 + (rnd() - 0.5) * 0.8,
        TORRE_TOPO + 16.5 + rnd() * 0.8,
        LARANJA,
        2.4,
        1,
        rnd(),
        CAMADA.torre,
        0,
        0,
        1,
        1,
      );
    }
  }
}

/* --------------------------------------------------------------- letreiro */

/**
 * O LETREIRO A PARTIR DA MÁSCARA DO LOGO: pontos sorteados no retângulo da
 * placa e aceitos onde a imagem tem alfa, com a cor do próprio pixel. Três
 * placas, como na cena sólida: fachada sul (a que a câmera olha), norte (com
 * o u invertido, senão sai espelhada) e o terraço.
 */
async function amostraLogo(n: number, saida: Acumula) {
  const W = 320;
  const H = 200;
  const px = await pixels("/images/logo-icon-novo.png", W, H);
  if (!px) return;
  const rnd = gerador(31337);
  const cor = new Color();
  const fuste = FUSTES[FUSTES.length - 1];
  const placas = [
    { n: Math.round(n * 0.5), tipo: 0 },
    { n: Math.round(n * 0.2), tipo: 1 },
    { n: Math.round(n * 0.3), tipo: 2 },
  ];
  for (const placa of placas) {
    let feitos = 0;
    let tentativas = 0;
    while (feitos < placa.n && tentativas < placa.n * 12) {
      tentativas += 1;
      const u = rnd();
      const v = rnd();
      const ix = Math.min(W - 1, Math.floor(u * W));
      const iy = Math.min(H - 1, Math.floor((1 - v) * H));
      const i = (iy * W + ix) * 4;
      if (px[i + 3] < 140) continue;
      cor.setRGB(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, SRGBColorSpace);
      let x: number;
      let y: number;
      let z: number;
      const nx = 0;
      let ny = 0;
      let nz = 0;
      if (placa.tipo === 0) {
        x = (u - 0.5) * LOGO_LARGURA;
        y = -(fuste.lado / 2 + 0.7);
        z = LOGO_FACHADA_Z + (v - 0.5) * LOGO_ALTURA;
        ny = -1;
      } else if (placa.tipo === 1) {
        x = (0.5 - u) * LOGO_LARGURA;
        y = fuste.lado / 2 + 0.7;
        z = LOGO_FACHADA_Z + (v - 0.5) * LOGO_ALTURA;
        ny = 1;
      } else {
        x = (u - 0.5) * LOGO_TELHADO;
        y = (v - 0.5) * LOGO_TELHADO_H;
        z = TORRE_TOPO + 0.5;
        nz = 1;
      }
      saida.poe(TORRE_X + x, TORRE_Y + y, z, cor, 0.62, 0.8, rnd(), CAMADA.logo, nx, ny, nz, nz > 0 ? 1 : 0);
      feitos += 1;
    }
  }
}

/* ------------------------------------------------------------------ total */

const CACHE = new Map<boolean, Promise<NuvemCidade | null>>();

/**
 * A nuvem de São Paulo, uma vez por página (por perfil). Devolve `null` se as
 * imagens não vierem — aí o mergulho fica só com os pontos do planeta.
 */
export function nuvemDaCidade(leve: boolean) {
  let p = CACHE.get(leve);
  if (!p) {
    p = monta(leve).catch(() => null);
    CACHE.set(leve, p);
  }
  return p;
}

async function monta(leve: boolean): Promise<NuvemCidade | null> {
  const orc = leve ? ORC_LEVE : ORC_DESKTOP;
  const massa = new Acumula();
  const energia = new Acumula();
  const lotes = { massa, energia };

  await folga();
  const p22 = await pixels(SP_MAPA.textura, 1024);
  if (!p22) return null;
  await folga();
  /* No celular há ~1/3 dos pontos num disco menor: cada um leva mais área
     (mais energia), senão as vias somem pela conservação de energia. */
  /* h7-C: no celular as vias de 22 km levam 2,2× o tamanho (eram 1,6×): a
     Z ≈ 400 o ponto de 74 m media 1,2 px no disco do celular e perdia 44% do
     alfa pela conservação de energia — a rede quase sumia. Com 101 m ele
     passa do piso de 1,6 px. As de 4 km ficam em 1,6×. */
  const k = leve ? 1.6 : 1;
  const k22 = leve ? 2.2 : 1;
  await amostraVias(p22, 1024, SP_MAPA.lado * SP_MAPA.metrosPorPixel, 0, 0, orc.vias22, CAMADA.vias22, 46 * k22, 150, 120, 0, 7331, energia);

  await folga();
  const p4 = await pixels(SP_CENTRO.arquivo, 1024);
  if (p4) {
    await folga();
    /* 9 m e não 6,5 (h7-C): a 800–1.500 de escala o ponto de 6,5 m media
       0,8–1,5 px e caía abaixo do piso — as vias de 4 km chegavam apagadas
       justo na troca dos mapas. */
    await amostraVias(p4, 1024, SP_CENTRO.larguraKm * 1000, TORRE_X, TORRE_Y, orc.vias4, CAMADA.vias4, 9 * k, 26, 14, 650, 1999, energia);
  }

  await folga();
  await amostraPredios(aneis(), orc.predios, lotes);
  await folga();
  amostraTorre(orc.torre, lotes);
  await folga();
  await amostraLogo(orc.logo, energia);

  if (process.env.NODE_ENV !== "production") {
    console.debug(`[cidadePontos] ${leve ? "leve" : "desktop"}: ${massa.n + energia.n} pontos (massa ${massa.n}, energia ${energia.n})`);
  }
  return { massa: massa.fecha(), energia: energia.fecha(), eixo: [TORRE_X, TORRE_Y] };
}
