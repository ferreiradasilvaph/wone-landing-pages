/**
 * Gera os TRAÇOS do hero (rodada L1, "traço de luz"): as linhas de costa do
 * planeta e a malha de vias de São Paulo, a partir dos dados que já moram no
 * repositório — nada vem da rede.
 *
 *   node scripts/gerar-tracos.mjs
 *
 * Escreve dois módulos:
 *
 *   src/components/hero/costas.ts  as costas, em polilinhas de lat/lon. Saem da
 *     MESMA máscara de terra 1° × 1° que o planeta sempre usou
 *     (`demos/landMask`, do land-110m do Natural Earth): a máscara é borrada
 *     (gaussiana de 0,65 célula), cortada em 0,5 por quadrados marchantes com
 *     interpolação linear, suavizada por Chaikin (duas passadas) e
 *     simplificada por Douglas-Peucker. O borrão é o que tira a escada de 1°.
 *
 *   src/components/hero/spVias.ts  as vias de São Paulo, em metros no
 *     referencial do mapa (x leste, y norte, origem no centro de `SP_MAPA`). Saem
 *     das DUAS texturas noturnas que o mergulho sempre usou (`sp-noite.webp`,
 *     22 km, e `sp-noite-centro.webp`, 4 km em volta da torre): limiar por
 *     brilho em duas classes (as avenidas acesas e as ruas fracas), afinamento
 *     de Zhang-Suen até um pixel, rastreio do esqueleto em polilinhas e
 *     Douglas-Peucker.
 *
 * Os dois vão como Int16 em base64 (centésimos de grau; metros): um formato
 * de texto que o bundler não reinterpreta e que o cliente lê com um `atob`.
 * Mudou a máscara ou uma textura? Rode de novo.
 */
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { existsSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const sharp = require(require.resolve("sharp", { paths: [require.resolve("next/package.json")] }));

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(raiz, "src");

registerHooks({
  resolve(especificador, contexto, proximo) {
    let alvo = null;
    if (especificador.startsWith("@/")) alvo = path.join(src, especificador.slice(2));
    else if (
      (especificador.startsWith("./") || especificador.startsWith("../")) &&
      contexto.parentURL?.startsWith("file:") &&
      !path.extname(especificador)
    ) {
      alvo = path.resolve(path.dirname(fileURLToPath(contexto.parentURL)), especificador);
    }
    if (alvo) {
      for (const ext of [".ts", ".tsx", "/index.ts"]) {
        const arq = alvo + ext;
        if (existsSync(arq) && statSync(arq).isFile()) return { url: pathToFileURL(arq).href, shortCircuit: true };
      }
    }
    return proximo(especificador, contexto);
  },
});

const { isLand, MASK_W, MASK_H } = await import(pathToFileURL(path.join(src, "components", "demos", "landMask.ts")).href);
const { SP_MAPA, SP_CENTRO } = await import(pathToFileURL(path.join(src, "components", "hero", "spMapa.ts")).href);

/* ------------------------------------------------------------ utilidades */

/** Douglas-Peucker sobre [x0,y0,x1,y1,...]. */
function simplifica(pts, tol) {
  const n = pts.length / 2;
  if (n <= 2) return pts.slice();
  const fica = new Uint8Array(n);
  fica[0] = 1;
  fica[n - 1] = 1;
  const pilha = [[0, n - 1]];
  while (pilha.length) {
    const [a, b] = pilha.pop();
    const ax = pts[a * 2];
    const ay = pts[a * 2 + 1];
    const dx = pts[b * 2] - ax;
    const dy = pts[b * 2 + 1] - ay;
    const L = Math.hypot(dx, dy);
    let pior = -1;
    let dmax = 0;
    for (let i = a + 1; i < b; i += 1) {
      /* Laço fechado (pontas coincidentes): a distância é ao ponto. */
      const d =
        L < 1e-9
          ? Math.hypot(pts[i * 2] - ax, pts[i * 2 + 1] - ay)
          : Math.abs((pts[i * 2] - ax) * dy - (pts[i * 2 + 1] - ay) * dx) / L;
      if (d > dmax) {
        dmax = d;
        pior = i;
      }
    }
    if (dmax > tol && pior > 0) {
      fica[pior] = 1;
      pilha.push([a, pior], [pior, b]);
    }
  }
  const saida = [];
  for (let i = 0; i < n; i += 1) if (fica[i]) saida.push(pts[i * 2], pts[i * 2 + 1]);
  return saida;
}

/** Chaikin numa polilinha fechada. */
function chaikin(pts) {
  const n = pts.length / 2;
  const s = [];
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const x0 = pts[i * 2];
    const y0 = pts[i * 2 + 1];
    const x1 = pts[j * 2];
    const y1 = pts[j * 2 + 1];
    s.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1, 0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
  }
  return s;
}

function base64Int16(lista) {
  const total = lista.reduce((s, l) => s + 1 + l.length, 0);
  const arr = new Int16Array(total);
  let k = 0;
  for (const l of lista) {
    arr[k++] = l.length / 2;
    for (const v of l) arr[k++] = v;
  }
  return { b64: Buffer.from(arr.buffer).toString("base64"), vertices: (total - lista.length) / 2 };
}

/* ---------------------------------------------------------------- costas */

function costas() {
  const W = MASK_W;
  const H = MASK_H;
  /* A máscara com uma linha de mar em cima (o polo norte) e a última linha
     repetida embaixo (a Antártida não tem costa em -90°). */
  const linhas = H + 2;
  /* A MÁSCARA TEM DEFEITOS DE LINHA, medidos (a nuvem de pontos os escondia;
     um traço contínuo os desenha como riscos retos atravessando oceanos):
     a linha de −16,5° vem inteira de terra, as de 68,5° a 65,5° vêm
     deslocadas em longitude, e a de −85,5° vem vazia. Conserto: as
     deslocadas voltam pelo deslocamento que melhor casa com a de cima (já
     consertada), a cheia copia a vizinha, e a Antártida funda é terra. */
  const g = [];
  for (let r = 0; r < H; r += 1) {
    const linha = new Uint8Array(W);
    for (let c = 0; c < W; c += 1) linha[c] = isLand(90 - r - 0.5, -180 + c + 0.5) ? 1 : 0;
    g.push(linha);
  }
  const difere = (a, b, s = 0) => {
    let t = 0;
    for (let i = 0; i < W; i += 1) t += a[(i + s + W) % W] !== b[i] ? 1 : 0;
    return t;
  };
  /* Linha RUIM: cheia de terra, ou diferente demais das duas vizinhas boas.
     As ruins de cada trecho viram cópia da boa mais próxima (a metade de cima
     copia a de cima, a de baixo copia a de baixo) — a 1° por linha, e com o
     desfoque logo abaixo, o degrau não aparece. */
  const conserto = [];
  const ruim = new Uint8Array(H);
  for (let r = 1; r < 170; r += 1) {
    const soma = g[r].reduce((s, v) => s + v, 0);
    if (soma >= W - 2) ruim[r] = 1;
  }
  for (let r = 1; r < 170; r += 1) {
    if (ruim[r]) continue;
    let cima = r - 1;
    while (cima > 0 && ruim[cima]) cima -= 1;
    if (difere(g[r], g[cima]) < 120) continue;
    /* Diferente da de cima: o trecho ruim vai até a primeira linha que
       volta a casar com `cima` (no máximo 8). */
    let fim = -1;
    for (let b = r + 1; b <= Math.min(169, r + 8); b += 1) {
      if (difere(g[b], g[cima]) < 120) {
        fim = b;
        break;
      }
    }
    if (fim < 0) continue;
    for (let i = r; i < fim; i += 1) ruim[i] = 1;
  }
  for (let r = 1; r < 170; r += 1) {
    if (!ruim[r]) continue;
    let a = r;
    while (a > 0 && ruim[a]) a -= 1;
    let b = r;
    while (b < H - 1 && ruim[b]) b += 1;
    const fonte = r - a <= b - r ? a : b;
    g[r] = g[fonte].slice();
    conserto.push(`${r}←${fonte}`);
  }
  for (let r = 170; r < H; r += 1) g[r].fill(1);
  console.log(`máscara: ${conserto.join("; ") || "sem conserto"}`);
  const bruto = new Float32Array(linhas * W);
  for (let r = 1; r < linhas; r += 1) {
    const rr = Math.min(H - 1, r - 1);
    for (let c = 0; c < W; c += 1) bruto[r * W + c] = g[rr][c];
  }
  /* O borrão gaussiano, separável, periódico em longitude. */
  const sigma = 0.65;
  const raioK = 2;
  const kern = [];
  let somaK = 0;
  for (let i = -raioK; i <= raioK; i += 1) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kern.push(v);
    somaK += v;
  }
  for (let i = 0; i < kern.length; i += 1) kern[i] /= somaK;
  const tmp = new Float32Array(linhas * W);
  const F = new Float32Array(linhas * W);
  for (let r = 0; r < linhas; r += 1)
    for (let c = 0; c < W; c += 1) {
      let s = 0;
      for (let i = -raioK; i <= raioK; i += 1) s += kern[i + raioK] * bruto[r * W + ((c + i + W) % W)];
      tmp[r * W + c] = s;
    }
  for (let r = 0; r < linhas; r += 1)
    for (let c = 0; c < W; c += 1) {
      let s = 0;
      for (let i = -raioK; i <= raioK; i += 1) s += kern[i + raioK] * tmp[Math.min(linhas - 1, Math.max(0, r + i)) * W + c];
      F[r * W + c] = s;
    }

  /* Quadrados marchantes. Cada vértice de contorno mora numa ARESTA da grade:
     "h r c" (entre (r,c) e (r,c+1)) ou "v r c" (entre (r,c) e (r+1,c)). */
  const T = 0.5;
  const f = (r, c) => F[r * W + ((c + W) % W)];
  const pos = new Map();
  const viz = new Map();
  const ponto = (chave, rr, cc) => {
    if (!pos.has(chave)) pos.set(chave, [rr, cc]);
    return chave;
  };
  const arestaH = (r, c) => {
    const a = f(r, c);
    const b = f(r, c + 1);
    return ponto(`h${r},${(c + W) % W}`, r, c + (T - a) / (b - a));
  };
  const arestaV = (r, c) => {
    const a = f(r, c);
    const b = f(r + 1, c);
    return ponto(`v${r},${(c + W) % W}`, r + (T - a) / (b - a), c);
  };
  const liga = (a, b) => {
    if (!viz.has(a)) viz.set(a, []);
    if (!viz.has(b)) viz.set(b, []);
    viz.get(a).push(b);
    viz.get(b).push(a);
  };
  for (let r = 0; r < linhas - 1; r += 1) {
    for (let c = 0; c < W; c += 1) {
      const tl = f(r, c) > T ? 1 : 0;
      const tr = f(r, c + 1) > T ? 1 : 0;
      const br = f(r + 1, c + 1) > T ? 1 : 0;
      const bl = f(r + 1, c) > T ? 1 : 0;
      const caso = tl * 8 + tr * 4 + br * 2 + bl;
      if (caso === 0 || caso === 15) continue;
      const topo = () => arestaH(r, c);
      const base = () => arestaH(r + 1, c);
      const esq = () => arestaV(r, c);
      const dir = () => arestaV(r, c + 1);
      const centro = (f(r, c) + f(r, c + 1) + f(r + 1, c) + f(r + 1, c + 1)) / 4 > T;
      switch (caso) {
        case 1: case 14: liga(esq(), base()); break;
        case 2: case 13: liga(base(), dir()); break;
        case 3: case 12: liga(esq(), dir()); break;
        case 4: case 11: liga(topo(), dir()); break;
        case 6: case 9: liga(topo(), base()); break;
        case 7: case 8: liga(esq(), topo()); break;
        case 5:
          if (centro) { liga(esq(), topo()); liga(base(), dir()); }
          else { liga(esq(), base()); liga(topo(), dir()); }
          break;
        case 10:
          if (centro) { liga(topo(), dir()); liga(esq(), base()); }
          else { liga(esq(), topo()); liga(base(), dir()); }
          break;
      }
    }
  }
  /* Junta os segmentos em laços. */
  const visto = new Set();
  const lacos = [];
  for (const inicio of viz.keys()) {
    if (visto.has(inicio)) continue;
    const laco = [inicio];
    visto.add(inicio);
    let ant = null;
    let atual = inicio;
    for (;;) {
      const prox = viz.get(atual).find((v) => v !== ant && !visto.has(v));
      if (!prox) break;
      visto.add(prox);
      laco.push(prox);
      ant = atual;
      atual = prox;
    }
    if (laco.length >= 4) lacos.push(laco);
  }
  /* Para lat/lon, desenrolando a longitude (um laço que cruza 180° segue em
     190°: o vetor 3D é o mesmo). */
  const saida = [];
  let antes = 0;
  for (const laco of lacos) {
    let pts = [];
    let lonAnt = null;
    for (const k of laco) {
      const [rr, cc] = pos.get(k);
      const lat = 90 - (rr - 1) - 0.5;
      let lon = -180 + cc + 0.5;
      if (lonAnt !== null) {
        while (lon - lonAnt > 180) lon -= 360;
        while (lon - lonAnt < -180) lon += 360;
      }
      lonAnt = lon;
      pts.push(lat, lon);
    }
    antes += pts.length / 2;
    pts = chaikin(chaikin(pts));
    pts.push(pts[0], pts[1]);
    pts = simplifica(pts, 0.09);
    if (pts.length < 8) continue;
    /* Lasca: um laço achatado de uma linha só da máscara (largo e com menos
       de 1,5° de altura) é defeito da borda polar, não costa. */
    let latMin = 90;
    let latMax = -90;
    let lonMin = 1e9;
    let lonMax = -1e9;
    for (let i = 0; i < pts.length; i += 2) {
      latMin = Math.min(latMin, pts[i]);
      latMax = Math.max(latMax, pts[i]);
      lonMin = Math.min(lonMin, pts[i + 1]);
      lonMax = Math.max(lonMax, pts[i + 1]);
    }
    if (latMax - latMin < 1.5 && lonMax - lonMin > 12) continue;
    saida.push(pts.map((v) => Math.round(v * 100)));
  }
  const { b64, vertices } = base64Int16(saida);
  console.log(`costas: ${lacos.length} laços, ${antes} vértices brutos → ${saida.length} polilinhas, ${vertices} vértices, ${(b64.length / 1024).toFixed(1)} kB de base64`);
  return b64;
}

/* ----------------------------------------------------------------- vias */

async function lePixels(arquivo, lado) {
  const { data, info } = await sharp(path.join(raiz, "public", arquivo.replace(/^\//, "")))
    .resize(lado, lado, { kernel: "lanczos3" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 3) throw new Error("esperava RGB");
  return data;
}

/** Afinamento de Zhang-Suen, no lugar. */
function afina(img, W, H) {
  const p = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : img[y * W + x]);
  let mudou = true;
  const apaga = [];
  while (mudou) {
    mudou = false;
    for (let passo = 0; passo < 2; passo += 1) {
      apaga.length = 0;
      for (let y = 0; y < H; y += 1) {
        for (let x = 0; x < W; x += 1) {
          if (!img[y * W + x]) continue;
          const p2 = p(x, y - 1), p3 = p(x + 1, y - 1), p4 = p(x + 1, y), p5 = p(x + 1, y + 1);
          const p6 = p(x, y + 1), p7 = p(x - 1, y + 1), p8 = p(x - 1, y), p9 = p(x - 1, y - 1);
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let A = 0;
          for (let i = 0; i < 8; i += 1) if (!seq[i] && seq[i + 1]) A += 1;
          if (A !== 1) continue;
          if (passo === 0) {
            if (p2 * p4 * p6) continue;
            if (p4 * p6 * p8) continue;
          } else {
            if (p2 * p4 * p8) continue;
            if (p2 * p6 * p8) continue;
          }
          apaga.push(y * W + x);
        }
      }
      if (apaga.length) mudou = true;
      for (const i of apaga) img[i] = 0;
    }
  }
}

/** O esqueleto em polilinhas (em px). */
function rastreia(img, W, H) {
  const N8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const grau = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1)
    for (let x = 0; x < W; x += 1) {
      if (!img[y * W + x]) continue;
      let g = 0;
      for (const [dx, dy] of N8) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H && img[yy * W + xx]) g += 1;
      }
      grau[y * W + x] = g;
    }
  const usada = new Set();
  const chave = (a, b) => (a < b ? a * W * H + b : b * W * H + a);
  /* Vizinhança m (mista): a diagonal só conta quando nenhum dos dois vizinhos
     de quina a cobre — sem isso cada degrau da escada vira um nó de grau 3 e
     a via sai picada em pedaços de dois pixels. */
  const tem = (x, y) => x >= 0 && y >= 0 && x < W && y < H && img[y * W + x] === 1;
  const vizinhos = (i) => {
    const x = i % W;
    const y = (i / W) | 0;
    const v = [];
    for (const [dx, dy] of N8) {
      if (!tem(x + dx, y + dy)) continue;
      if (dx !== 0 && dy !== 0 && (tem(x + dx, y) || tem(x, y + dy))) continue;
      v.push((y + dy) * W + x + dx);
    }
    return v;
  };
  for (let i = 0; i < W * H; i += 1) if (img[i]) grau[i] = vizinhos(i).length;
  const linhas = [];
  const anda = (de, para) => {
    const l = [de, para];
    usada.add(chave(de, para));
    let ant = de;
    let atual = para;
    while (grau[atual] === 2) {
      const prox = vizinhos(atual).find((v) => v !== ant && !usada.has(chave(atual, v)));
      if (prox === undefined) break;
      usada.add(chave(atual, prox));
      l.push(prox);
      ant = atual;
      atual = prox;
    }
    linhas.push(l);
  };
  for (let i = 0; i < W * H; i += 1) {
    if (!img[i] || grau[i] === 2) continue;
    for (const v of vizinhos(i)) if (!usada.has(chave(i, v))) anda(i, v);
  }
  for (let i = 0; i < W * H; i += 1) {
    if (!img[i]) continue;
    for (const v of vizinhos(i)) if (!usada.has(chave(i, v))) anda(i, v);
  }
  return linhas.map((l) => {
    const pts = [];
    for (const i of l) pts.push(i % W, (i / W) | 0);
    return pts;
  });
}

async function vias(arquivo, lado, ladoM, cx, cy, classes) {
  const px = await lePixels(arquivo, lado);
  const mpp = ladoM / lado;
  const resultado = [];
  /* UMA rede só (tudo o que acende acima do piso), afinada uma vez; a classe
     de cada polilinha é o brilho MÉDIO da textura ao longo dela. Duas faixas de
     limiar separadas picavam as avenidas (a borda delas caía na faixa fraca). */
  const luz = new Float32Array(lado * lado);
  for (let i = 0; i < lado * lado; i += 1) luz[i] = Math.max(px[i * 3], px[i * 3 + 1] * 1.2, px[i * 3 + 2] * 1.5);
  const img = new Uint8Array(lado * lado);
  for (let i = 0; i < lado * lado; i += 1) img[i] = luz[i] >= classes.piso ? 1 : 0;
  afina(img, lado, lado);
  const todas = rastreia(img, lado, lado);
  for (const cl of classes.lista) {
    const brutas = todas.filter((l) => {
      let s = 0;
      for (let k = 0; k < l.length; k += 2) s += luz[l[k + 1] * lado + l[k]];
      const media = s / (l.length / 2);
      return media >= cl.de && media < cl.ate;
    });
    const saida = [];
    for (const l of brutas) {
      const s = simplifica(l, cl.tol);
      let comp = 0;
      for (let k = 2; k < s.length; k += 2) comp += Math.hypot(s[k] - s[k - 2], s[k + 1] - s[k - 1]);
      if (comp < cl.minimo) continue;
      const m = [];
      for (let k = 0; k < s.length; k += 2) {
        m.push(Math.round((s[k] + 0.5) * mpp - ladoM / 2 + cx), Math.round(ladoM / 2 - (s[k + 1] + 0.5) * mpp + cy));
      }
      saida.push(m);
    }
    const { b64, vertices } = base64Int16(saida);
    console.log(`${arquivo} [${cl.nome}]: ${saida.length} polilinhas, ${vertices} vértices, ${(b64.length / 1024).toFixed(1)} kB`);
    resultado.push(b64);
    /* PREVIA=<pasta>: uma imagem de conferência de cada classe. */
    if (process.env.PREVIA) {
      let d = "";
      for (const m of saida) {
        for (let k = 0; k < m.length; k += 2) {
          const x = ((m[k] - cx + ladoM / 2) / mpp).toFixed(1);
          const y = ((ladoM / 2 - (m[k + 1] - cy)) / mpp).toFixed(1);
          d += `${k ? "L" : "M"}${x} ${y}`;
        }
      }
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}"><rect width="100%" height="100%" fill="#000"/><path d="${d}" fill="none" stroke="#ffb070" stroke-width="1"/></svg>`;
      await sharp(Buffer.from(svg)).png().toFile(path.join(process.env.PREVIA, `${path.basename(arquivo, ".webp")}-${cl.nome}.png`));
    }
  }
  return resultado;
}

/* ------------------------------------------------------------------ main */

const costasB64 = costas();
writeFileSync(
  path.join(src, "components", "hero", "costas.ts"),
  `/* GERADO por \`scripts/gerar-tracos.mjs\` — não edite à mão. */\n\n` +
    `/** As costas do planeta: Int16 em base64, [n, lat·100, lon·100 × n] por polilinha. */\n` +
    `export const COSTAS_B64 =\n  ${JSON.stringify(costasB64)};\n`,
);

const MEIO = SP_MAPA.lado / 2;
const TORRE_X = (SP_MAPA.torre.px - MEIO) * SP_MAPA.metrosPorPixel;
const TORRE_Y = -(SP_MAPA.torre.py - MEIO) * SP_MAPA.metrosPorPixel;
const ladoM22 = SP_MAPA.lado * SP_MAPA.metrosPorPixel;
const [v22a, v22b] = await vias(SP_MAPA.textura, 1024, ladoM22, 0, 0, {
  piso: Number(process.env.PISO22 || 50),
  lista: [
    { nome: "avenidas", de: 140, ate: 999, tol: 0.9, minimo: 6 },
    { nome: "ruas", de: 0, ate: 140, tol: 0.9, minimo: 12 },
  ],
});
const [v4a, v4b] = await vias(SP_CENTRO.arquivo, 1024, SP_CENTRO.larguraKm * 1000, TORRE_X, TORRE_Y, {
  piso: Number(process.env.PISO4 || 36),
  lista: [
    { nome: "avenidas", de: 120, ate: 999, tol: 0.8, minimo: 6 },
    /* O piso de 36 pega a grade fina do centro e também a borda de alguns
       quarteirões: o comprimento mínimo de 18 px (35 m) tira esse ruído. */
    { nome: "ruas", de: 0, ate: 120, tol: 0.8, minimo: 18 },
  ],
});
writeFileSync(
  path.join(src, "components", "hero", "spVias.ts"),
  `/* GERADO por \`scripts/gerar-tracos.mjs\` — não edite à mão. */\n\n` +
    `/** Vias de São Paulo: Int16 em base64, [n, x, y × n] por polilinha, em metros
 *  (x leste, y norte, origem no centro de \`SP_MAPA\`). */\n` +
    `export const VIAS22_AVENIDAS = ${JSON.stringify(v22a)};\n` +
    `export const VIAS22_RUAS = ${JSON.stringify(v22b)};\n` +
    `export const VIAS4_AVENIDAS = ${JSON.stringify(v4a)};\n` +
    `export const VIAS4_RUAS = ${JSON.stringify(v4b)};\n`,
);
