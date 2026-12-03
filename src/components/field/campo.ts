/**
 * O CAMPO DE PARTÍCULAS — three.js puro, um `Points`, um `ShaderMaterial`.
 *
 * Este módulo é o pacote PESADO (traz o three) e só é importado por
 * `CampoHome`, por `import()` dinâmico, depois do `load`, do LCP assentado e de
 * um instante de ócio. Nada dele entra no caminho crítico.
 *
 * O que ele faz, de cima para baixo:
 *  1. as quatro formas (marca, globo, funil, espaço) moram em quatro atributos
 *     do MESMO ponto, e o vertex shader as mistura pelos pesos do palco;
 *  2. o PALCO lê os `[data-stage]` da página: o peso de cada um é a fração da
 *     janela que ele ocupa elevada a 1,6; o alvo é a média ponderada, e a cena
 *     persegue o alvo com amortecimento exponencial. Quando nenhuma forma
 *     domina, sobe o CAOS (um redemoinho), e é isso que faz a troca parecer viva;
 *  3. cada ponto chega do espaço com atraso próprio (a entrada);
 *  4. o mouse é um raio saindo da câmera: os pontos perto dele são empurrados e
 *     esquentam de creme para âmbar e para o laranja da marca; um segundo raio,
 *     mais lento, deixa rastro;
 *  5. `wone:foco` gira o globo até o país e o destaca; a projeção do país sai
 *     a cada quadro pela `ponte` (para um pino DOM).
 *
 * COR: o `ShaderMaterial` escreve num framebuffer sRGB. As cores entram como
 * `THREE.Color` (convertidas para linear pelo gerenciamento de cor do three) e
 * saem por `linearToOutputTexel` — sem isso o #FF7700 sai avermelhado, a lição
 * que este projeto já pagou uma vez.
 */
import * as THREE from "three";
import type { Formas } from "./formas";
import { emitirPino, temOuvintesDePino, EVENTO_FOCO } from "./ponte";
import { FORMA_CURSOR_PADRAO, GLSL_GLOBO } from "./glslGlobo";
import type { FormaPalco } from "./palco";

const ORDEM: FormaPalco[] = ["marca", "globo", "funil", "espaco"];

const VERT = /* glsl */ `
uniform vec4 uPesos;
uniform float uTempo;
uniform float uCaos;
uniform float uEntrada;
uniform float uPixel;
uniform float uTamanho;
uniform float uMouse;
uniform float uRaioMouse;
uniform float uFoco;
uniform float uForma;
uniform float uOndaT;
uniform vec3 uOndaO;
uniform vec3 uRaioO;
uniform vec3 uRaioD;
uniform vec3 uRaio2O;
uniform vec3 uRaio2D;
uniform vec3 uCreme;
uniform vec3 uFrio;
uniform vec3 uAmbar;
uniform vec3 uLaranja;
/* Etapa 3 (B2–B4). */
uniform float uEncaixe;  /* contração da marca no assentamento (−: encolhe) */
uniform float uSinal;    /* ângulo do brilho que percorre os anéis (rad) */
uniform float uSinalA;   /* força desse brilho, 0–1 */
uniform float uPerto;    /* 0–1: na troca de forma, uma fração passa rente à câmera */
uniform float uRastro;   /* 1 no desenho do rastro (o eco atrasado), 0 no principal */
uniform float uHaloK;    /* liga o halo (B4); 0 no modo de medição sem a etapa 3 */

attribute vec3 aGlobo;
attribute vec3 aFunil;
attribute vec3 aEspaco;
attribute vec4 aRand;
attribute float aSombra;
attribute float aGloboA;
attribute float aPais;

varying vec3 vCor;
varying float vAlfa;
varying float vHalo;

${GLSL_GLOBO}

/* Distância do ponto ao raio (semirreta) e o vetor que sai dele até o ponto. */
float distRaio(vec3 w, vec3 o, vec3 d, out vec3 fora) {
  vec3 v = w - o;
  float t = max(dot(v, d), 0.0);
  fora = w - (o + d * t);
  return length(fora);
}

void main() {
  float fase = aRand.z;

  vec3 p = position * uPesos.x + aGlobo * uPesos.y + aFunil * uPesos.z + aEspaco * uPesos.w;
  /* O ENCAIXE NA MARCA (B3): quando o fechamento entra, a marca passa um
     pouco do ponto (encolhe) e volta — uma mola amortecida, escrita na CPU. */
  p += position * uPesos.x * uEncaixe;

  /* A ENTRADA: cada ponto parte do fundo do espaço com atraso próprio. */
  float e = clamp((uEntrada - fase * 0.6) / 0.4, 0.0, 1.0);
  e = e * e * (3.0 - 2.0 * e);
  p = mix(aEspaco * 1.7 + vec3(0.0, 0.0, -7.0), p, e);

  /* O CAOS: redemoinho em torno do eixo vertical, mais forte perto do eixo,
     mais a ondulação. Sobe quando nenhuma forma domina e durante a entrada. */
  float caos = uCaos + (1.0 - e) * 0.45;
  float ang = caos * (1.7 - min(length(p.xz), 3.0) * 0.32) * (0.55 + fase);
  float ca = cos(ang);
  float sa = sin(ang);
  p.xz = mat2(ca, sa, -sa, ca) * p.xz;
  p += onda(p * 0.8 + fase * 5.0, uTempo * 0.5 + fase * 4.0) * caos * 0.4;
  /* Respiração mínima, sempre. */
  p += onda(p * 3.1, uTempo * 0.7) * 0.005;

  vec4 mundo = modelMatrix * vec4(p, 1.0);

  /* RENTE À CÂMERA (B2): na troca de forma ~6% dos pontos atravessam o
     espaço entre a cena e a câmera — vêm para z ≈ 5 e abrem para fora do
     centro, e o tamanho por distância os faz passar grandes e macios (o disco
     do fragmento, grande, lê como desfoque). Abrir para fora mantém o miolo da
     tela, onde está o texto, livre deles. */
  float rente = step(0.94, fract(fase * 13.7)) * uPerto;
  mundo.z += rente * 4.9;
  mundo.xy *= 1.0 + rente * (0.9 + fase * 0.6);

  /* O MOUSE: dois raios saindo da câmera. O rápido empurra; o lento, mais
     largo, só esquenta — é o rastro. */
  /* A distância ao raio é medida no plano da TELA (a câmera do campo não
     gira: direita = x, cima = y) e pela forma escolhida — losango por padrão
     (ver FORMA_CURSOR em glslGlobo). */
  vec3 fora1;
  distRaio(mundo.xyz, uRaioO, uRaioD, fora1);
  float d1 = distCursor(fora1.xy, uForma);
  float f1 = (1.0 - smoothstep(0.0, uRaioMouse, d1)) * uMouse;
  float emp = f1 * f1 * (3.0 - 2.0 * f1);
  mundo.xyz += normalize(fora1 + vec3(1e-4)) * emp * 0.18 - uRaioD * emp * 0.3;
  vec3 fora2;
  distRaio(mundo.xyz, uRaio2O, uRaio2D, fora2);
  float d2 = distCursor(fora2.xy, uForma);
  float f2 = (1.0 - smoothstep(0.0, uRaioMouse * 1.6, d2)) * uMouse;
  float aresta = arestaCursor(d1, uRaioMouse) * uMouse;
  /* O RASTRO do losango (raio lento) ESFRIA: ele só leva o ponto até perto do
     âmbar claro, e onde o raio rápido já passou o calor vem dele — laranja na
     ponta do cursor, creme no rastro. */
  float calor = clamp(f1 * 1.1 + aresta * 0.5, 0.0, 1.0);
  calor = max(calor, f2 * (1.0 - f1) * 0.38);

  /* COR EM REPOUSO: âmbar embaixo, um frio discreto no meio, creme no alto,
     tudo puxado para o creme — o campo é quente, não azul. */
  float h = clamp(p.y * 0.3 + 0.5 + (fase - 0.5) * 0.4, 0.0, 1.0);
  vec3 cor = globoRepouso(h);
  float alfa = aRand.y;
  float tam = aRand.x;

  /* A MARCA: sombreamento por face. Face clara em creme-âmbar, sombra em frio. */
  float sh = aSombra;
  vec3 corMarca = sh > 0.6 ? mix(uAmbar, uCreme, (sh - 0.6) / 0.6) : mix(uFrio * 0.7, uAmbar, sh / 0.6);
  cor = mix(cor, corMarca, uPesos.x * 0.85);
  alfa *= mix(1.0, 0.3 + sh * 1.1, uPesos.x);

  /* O GLOBO: mar e grade apagados, terra cheia. */
  alfa *= mix(1.0, aGloboA, uPesos.y);

  /* O SINAL NOS ANÉIS (B3): um brilho curto dá a volta nos dois anéis da
     marca, como o traço que corre pela logo do cabeçalho. Centros e raio dos
     anéis no sistema da marca (3,5 de largura): x = ±0,847, r = 0,954. */
  if (uSinalA > 0.001 && uPesos.x > 0.01) {
    float lado = position.x < 0.0 ? -1.0 : 1.0;
    vec2 q = position.xy - vec2(0.847 * lado, 0.0);
    float noAnel = 1.0 - smoothstep(0.1, 0.22, abs(length(q) - 0.954));
    /* Os dois anéis correm em sentidos opostos, defasados de meia volta. */
    float th = atan(q.y, q.x) * lado;
    float dth = abs(mod(th - uSinal + 3.14159, 6.28318) - 3.14159);
    float sinal = exp(-dth * dth * 9.0) * noAnel * uSinalA * uPesos.x;
    cor = mix(cor, mix(uCreme, uAmbar, 0.25), sinal);
    alfa += sinal * 1.4;
    tam *= 1.0 + sinal * 0.9;
  }

  /* Brasas laranja soltas. */
  cor = mix(cor, uLaranja, aRand.w * 0.9);

  /* Os sete países: pulsam em laranja; o feixe vai do âmbar ao laranja; o país
     em foco brilha e cresce. */
  globoPais(aPais, uFoco, fase, uTempo, uPesos.y, cor, alfa, tam);
  if (uOndaT < 2.0 && uPesos.y > 0.01) {
    aplicaOnda(globoOnda(normalize(aGlobo), uOndaO, uOndaT) * uPesos.y, cor, alfa, tam);
  }

  /* CALOR do mouse: creme → âmbar → laranja da marca. Nunca vermelho. */
  cor = globoCalor(cor, calor);

  vec4 mv = viewMatrix * mundo;
  gl_Position = projectionMatrix * mv;

  /* Profundidade: o que está atrás apaga (é o que dá a esfera do globo). */
  float prof = smoothstep(-12.0, -4.9, mv.z);
  vAlfa = alfa * prof * (0.75 + calor * 0.6);
  /* Os que passam rente à câmera vão a meia força: são profundidade, não
     informação, e não podem apagar a leitura do texto por onde passam. */
  vAlfa *= 1.0 - rente * 0.6;
  vCor = cor;

  /* O HALO (B4): brasas, feixes dos países e o calor do cursor ganham uma
     auréola macia no fragmento; o sprite cresce para ela caber e o miolo fica
     do tamanho de antes. */
  vHalo = clamp(max(aRand.w, step(0.5, -aPais) * uPesos.y) + calor * 0.6, 0.0, 1.0) * (1.0 - uRastro) * uHaloK;

  /* Perto da câmera o ponto cresce (atravessar a poeira), com teto. */
  gl_PointSize = min(uTamanho * tam * uPixel * (1.0 + calor * 0.8) * (1.0 + vHalo * 0.9) * (7.0 / max(0.6, -mv.z)), 24.0 * uPixel);
  /* O RASTRO (B4) é o mesmo campo desenhado de novo com o estado de ~50 ms
     atrás: menor e fraco, ele só aparece onde o ponto andou — nos rápidos. */
  gl_PointSize *= 1.0 - uRastro * 0.3;
  if (mv.z > -0.6) vAlfa = 0.0;
}
`;

const FRAG = /* glsl */ `
uniform float uOpacidade;
varying vec3 vCor;
varying float vAlfa;
varying float vHalo;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  if (r > 0.5) discard;
  float a = pow(clamp(1.0 - r * 2.0, 0.0, 1.0), 1.6);
  /* O HALO (B4): com o sprite 1,9× maior, o miolo encolhe na mesma razão
     (fica do tamanho de antes) e uma queda gaussiana larga e fraca o cerca. */
  if (vHalo > 0.001) {
    float rm = r * (1.0 + vHalo * 0.9);
    float miolo = pow(clamp(1.0 - rm * 2.0, 0.0, 1.0), 1.6);
    float aur = exp(-r * r * 18.0) * 0.32 * (1.0 - smoothstep(0.35, 0.5, r));
    a = mix(a, miolo + aur, vHalo);
  }
  gl_FragColor = vec4(vCor, a * vAlfa * uOpacidade);
  /* Linear → sRGB do framebuffer. Sem esta linha o laranja sai vermelho. */
  #include <colorspace_fragment>
}
`;

/** Amortecimento exponencial, independente da taxa de quadros. */
const amortece = (a: number, b: number, taxa: number, dt: number) => a + (b - a) * (1 - Math.exp(-taxa * dt));

/** Abaixo disto valem as variantes de celular (`data-stage-mx` etc.). */
const LARGURA_CELULAR = 1024;

type Alvo = { pesos: [number, number, number, number]; x: number; y: number; escala: number; opacidade: number };

/** Um quadro do passado, para o rastro (B4). */
type Pose = {
  t: number;
  pesos: [number, number, number, number];
  caos: number;
  tempo: number;
  encaixe: number;
  perto: number;
  pos: [number, number, number];
  rot: [number, number];
  escala: number;
};

/** Quanto o rastro fica atrás do campo (s). */
const RASTRO_S = 0.05;

type Estagio = {
  el: HTMLElement;
  forma: number;
  topo: number;
  altura: number;
  x: number;
  y: number;
  escala: number;
  opacidade: number;
  /** O centro vertical da âncora no documento (px), ou NaN sem âncora. */
  ancora: number;
  /** O centro HORIZONTAL da âncora, em fração da largura a partir do centro
   *  (0 = meio da tela), ou NaN sem âncora. */
  ancoraX: number;
  /** Meia altura da âncora (px), para saber quando ela saiu da tela. */
  ancoraMeia: number;
};

/** Degrau suave de 0 a 1 entre `a` e `b`. */
const degrau = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

const num =(v: string | undefined, padrao: number) => {
  const n = v === undefined || v === "" ? NaN : Number(v);
  return Number.isFinite(n) ? n : padrao;
};

/**
 * O PALCO: mede os `[data-stage]` uma vez (e de novo a cada mudança de tamanho
 * do documento) e, a cada quadro, só faz contas com o `scrollY`. Ler
 * `getBoundingClientRect` de treze seções por quadro forçaria layout no meio da
 * rolagem; com as posições em cache, o quadro não toca no DOM.
 */
class Palco {
  private estagios: Estagio[] = [];
  private obs: ResizeObserver | null = null;
  private sujo = true;
  /* h7-C (desempenho): `scrollY` e `innerHeight` em cache, renovados pelos
     eventos de rolagem e de tamanho. Lidos dentro do rAF, DEPOIS das escritas
     de estilo do hero (órbita, frase, cartão), forçavam estilo + layout
     síncronos do documento inteiro a cada quadro: o perfil com CPU 4× a
     1528×732 dava a linha `const topo = window.scrollY` como a mais cara de
     toda a página. No evento de rolagem a leitura sai de graça (o layout já
     está limpo ali). */
  topo = 0;
  vh = 1;
  private leRolagem = () => {
    this.topo = window.scrollY;
  };
  private leTamanho = () => {
    this.vh = window.innerHeight || 1;
    this.sujo = true;
  };

  constructor() {
    if (typeof ResizeObserver !== "undefined") {
      this.obs = new ResizeObserver(() => {
        this.sujo = true;
      });
      this.obs.observe(document.body);
    }
    this.topo = window.scrollY;
    this.vh = window.innerHeight || 1;
    window.addEventListener("scroll", this.leRolagem, { passive: true });
    window.addEventListener("resize", this.leTamanho, { passive: true });
  }

  invalida() {
    this.sujo = true;
  }

  private mede() {
    this.sujo = false;
    const celular = window.innerWidth < LARGURA_CELULAR;
    const y0 = window.scrollY;
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    this.estagios = Array.from(document.querySelectorAll<HTMLElement>("[data-stage]")).flatMap((el) => {
      const forma = ORDEM.indexOf(el.dataset.stage as FormaPalco);
      if (forma < 0) return [];
      const r = el.getBoundingClientRect();
      const d = el.dataset;
      const x = num(d.stageX, 0);
      const y = num(d.stageY, 0);
      const escala = num(d.stageScale, 1);
      const opacidade = num(d.stageOpacity, 1);
      let ancora = NaN;
      let ancoraX = NaN;
      let ancoraMeia = 0;
      let ajuste = 1;
      if (d.stageAncora) {
        const a = document.querySelector<HTMLElement>(d.stageAncora)?.getBoundingClientRect();
        if (a && a.height > 0) {
          ancora = a.top + y0 + a.height / 2;
          ancoraMeia = a.height / 2;
          /* ACABAMENTO S4: a âncora dá também o x. Uma fração fixa da janela
             não acompanha a régua de 80rem (a coluna esquerda do conteúdo cai
             em frações diferentes a 1280 e a 1920); o centro da âncora, sim. */
          ancoraX = (a.left + a.width / 2) / vw - 0.5;
          /* `data-stage-ajusta`: a escala passa a ser relativa à LARGURA da
             âncora (1 = a forma, de ~3,4 unidades, do tamanho da caixa). É o
             que deixa a forma caber na zona reservada a ela em qualquer janela. */
          if (d.stageAjusta !== undefined) {
            const visH = 2 * 7 * Math.tan((35 * Math.PI) / 360);
            const visW = (visH * vw) / vh;
            const pxPorUnidade = (vh / visH) * Math.min(1, visW / 4.6);
            ajuste = a.width / (3.4 * pxPorUnidade);
          }
        }
      }
      return [
        {
          el,
          forma,
          topo: r.top + y0,
          altura: r.height,
          x: celular ? num(d.stageMx, x) : x,
          y: celular ? num(d.stageMy, y) : y,
          escala: (celular ? num(d.stageMs, escala) : escala) * ajuste,
          opacidade: celular ? num(d.stageMo, opacidade) : opacidade,
          ancora,
          ancoraX,
          ancoraMeia,
        },
      ];
    });
  }

  /** O alvo da cena para a rolagem atual, ou `null` se nada está à vista. */
  alvo(): Alvo | null {
    if (this.sujo) this.mede();
    const vh = this.vh;
    const topo = this.topo;
    const pesos: [number, number, number, number] = [0, 0, 0, 0];
    let total = 0;
    let x = 0;
    let y = 0;
    let escala = 0;
    let opacidade = 0;
    for (const s of this.estagios) {
      const visivel = Math.min(topo + vh, s.topo + s.altura) - Math.max(topo, s.topo);
      if (visivel <= 0) continue;
      const w = Math.pow(Math.min(1, visivel / vh), 1.6);
      pesos[s.forma] += w;
      total += w;
      x += (Number.isNaN(s.ancoraX) ? s.x : s.ancoraX + s.x) * w;
      /* Com âncora, o y é o centro dela na tela (fração da altura, + para
         cima), com teto para a forma não fugir quando a âncora sai da tela. */
      const ys = Number.isNaN(s.ancora)
        ? s.y
        : Math.max(-0.7, Math.min(0.7, 0.5 - (s.ancora - topo) / vh + s.y));
      y += ys * w;
      escala += s.escala * w;
      /* ACABAMENTO P6 — A FORMA NÃO SAI DA ZONA DELA. Com âncora, a forma
         segue a zona reservada; quando a zona sai da tela, o teto de ±0,7
         segurava a forma na BORDA e ela ficava por cima do conteúdo vizinho
         (medido a 1024×768: o funil de "Como funciona" claro sobre o palco,
         porque o cabeçalho da seção — dono do palco do campo — continuava
         parcialmente à vista e, sozinho, tinha peso 1). Agora a opacidade
         acompanha quanto da ZONA está à vista: inteira, cheia; abaixo de 35%,
         nada. */
      let naZona = 1;
      if (!Number.isNaN(s.ancora) && s.ancoraMeia > 0) {
        const vis =
          Math.min(topo + vh, s.ancora + s.ancoraMeia) - Math.max(topo, s.ancora - s.ancoraMeia);
        naZona = degrau(0.35, 0.9, Math.max(0, vis) / (2 * s.ancoraMeia));
      }
      opacidade += s.opacidade * naZona * w;
    }
    if (total <= 1e-5) return null;
    /* E A NÉVOA ENTRE DUAS FORMAS (acabamento P6). Quando duas formas
       concretas (marca, globo, funil) dividem a tela, cada ponto fica a meio
       caminho entre os dois lugares — é a "nuvem difusa" medida no celular na
       passagem de Segurança (marca) para Prêmios (funil). O `espaco` não
       conta: misturar uma forma com as estrelas é ela se montando, e isso é
       de propósito. A opacidade cai com a disputa: uma forma dominando (85%
       das concretas), cheia; meio a meio, apagada. */
    const concretas = pesos[0] + pesos[1] + pesos[2];
    let disputa = 1;
    if (concretas > 1e-5) {
      const domina = Math.max(pesos[0], pesos[1], pesos[2]) / concretas;
      const parte = concretas / total;
      disputa = 1 - parte * (1 - degrau(0.6, 0.85, domina));
    }
    return {
      pesos: pesos.map((p) => p / total) as Alvo["pesos"],
      x: x / total,
      y: y / total,
      escala: escala / total,
      opacidade: (opacidade / total) * disputa,
    };
  }

  destroi() {
    this.obs?.disconnect();
    window.removeEventListener("scroll", this.leRolagem);
    window.removeEventListener("resize", this.leTamanho);
  }
}

export type OpcoesCampo = {
  canvas: HTMLCanvasElement;
  formas: Formas;
  /** `prefers-reduced-motion`: quadro estático, sem mouse. */
  reduzido: boolean;
  /** Chamado depois do primeiro quadro desenhado (para o fade do canvas). */
  aoPrimeiroQuadro?: () => void;
};

export class Campo {
  private renderer: THREE.WebGLRenderer;
  private cena = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.1, 60);
  private grupo = new THREE.Group();
  private grupoRastro = new THREE.Group();
  private material: THREE.ShaderMaterial;
  private materialRastro: THREE.ShaderMaterial;
  /** O histórico curto da pose e dos uniformes do tempo, para o rastro. */
  private historico: Pose[] = [];
  /** Rolagem: a última posição, a velocidade suavizada (px/s) e o atraso. */
  private rolagem = { y: 0, vel: 0, atraso: 0, pronta: false };
  /** O encaixe na marca: quando começou (s) e se a marca já dominava. */
  private encaixe = { t0: -99, dentro: false };
  private geometria: THREE.BufferGeometry;
  private palco = new Palco();
  private formas: Formas;
  private reduzido: boolean;
  private aoPrimeiroQuadro?: () => void;

  private atual: Alvo = { pesos: [0, 0, 0, 1], x: 0, y: 0, escala: 1, opacidade: 0 };
  private alvoCena: Alvo = { pesos: [0, 0, 0, 1], x: 0, y: 0, escala: 1, opacidade: 0 };
  private mouse = { x: 0, y: 0, lx: 0, ly: 0, tx: 0, ty: 0, liga: 0, ligaAlvo: 0 };
  private giro = { x: 0, y: 0, globo: 0.6, funil: 0 };
  private foco = -1;
  /** A onda do país: qual foco a disparou e quando (s). */
  private ondaFoco = -1;
  private ondaT0 = -99;
  private pesoFoco = 0;
  private latFoco = 0;
  private raf = 0;
  private rodando = false;
  private t0 = performance.now();
  private ultimo = performance.now();
  private w = 1;
  private h = 1;
  private v = new THREE.Vector3();
  private desenhou = false;
  /** h7-D: os shaders já estão prontos no driver? */
  private compilado = false;
  private pinoAtivo = false;
  private soltas: (() => void)[] = [];

  constructor(op: OpcoesCampo) {
    this.formas = op.formas;
    this.reduzido = op.reduzido;
    this.aoPrimeiroQuadro = op.aoPrimeiroQuadro;

    this.renderer = new THREE.WebGLRenderer({
      canvas: op.canvas,
      antialias: false,
      alpha: true,
      powerPreference: "default",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    /* h7-D: sem as leituras síncronas de log de shader em produção (ver o
       mesmo ajuste no `HeroGlobe3D`). */
    if (process.env.NODE_ENV === "production") this.renderer.debug.checkShaderErrors = false;
    this.renderer.setClearColor(0x000000, 0);
    this.camera.position.set(0, 0, 7);

    const f = op.formas;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(f.marca, 3));
    g.setAttribute("aGlobo", new THREE.BufferAttribute(f.globo, 3));
    g.setAttribute("aFunil", new THREE.BufferAttribute(f.funil, 3));
    g.setAttribute("aEspaco", new THREE.BufferAttribute(f.espaco, 3));
    g.setAttribute("aRand", new THREE.BufferAttribute(f.rand, 4));
    g.setAttribute("aSombra", new THREE.BufferAttribute(f.sombra, 1));
    g.setAttribute("aGloboA", new THREE.BufferAttribute(f.globoAlfa, 1));
    g.setAttribute("aPais", new THREE.BufferAttribute(f.pais, 1));
    /* A nuvem anda pela tela inteira (o espaço passa por trás da câmera): sem
       recorte por frustum. */
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
    this.geometria = g;

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPesos: { value: new THREE.Vector4(0, 0, 0, 1) },
        uTempo: { value: 0 },
        uCaos: { value: 0 },
        uEntrada: { value: op.reduzido ? 1 : 0 },
        uPixel: { value: this.renderer.getPixelRatio() },
        uTamanho: { value: 3 },
        uMouse: { value: 0 },
        uRaioMouse: { value: 0.48 },
        uFoco: { value: -1 },
        uForma: { value: FORMA_CURSOR_PADRAO },
        uOndaT: { value: 9 },
        uOndaO: { value: new THREE.Vector3(0, 0, 1) },
        uOpacidade: { value: 0 },
        uRaioO: { value: new THREE.Vector3() },
        uRaioD: { value: new THREE.Vector3(0, 0, -1) },
        uRaio2O: { value: new THREE.Vector3() },
        uRaio2D: { value: new THREE.Vector3(0, 0, -1) },
        uCreme: { value: new THREE.Color("#ffffe3") },
        uFrio: { value: new THREE.Color("#a9b6d2") },
        uAmbar: { value: new THREE.Color("#ffbf73") },
        uLaranja: { value: new THREE.Color("#ff7700") },
        uEncaixe: { value: 0 },
        uSinal: { value: 0 },
        uSinalA: { value: 0 },
        uPerto: { value: 0 },
        uRastro: { value: 0 },
        uHaloK: { value: 1 },
      },
    });

    /* O RASTRO (B4): o MESMO campo, outro material que divide os uniformes
       (mouse, cores, foco) e só troca os do TEMPO — pesos, caos, relógio — pelos
       de ~50 ms atrás, num grupo próprio com a pose de então. Só é desenhado
       quando a cena anda (troca de forma, rolagem rápida). */
    const u0 = this.material.uniforms;
    this.materialRastro = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        ...u0,
        uPesos: { value: new THREE.Vector4(0, 0, 0, 1) },
        uCaos: { value: 0 },
        uTempo: { value: 0 },
        uEncaixe: { value: 0 },
        uPerto: { value: 0 },
        uOpacidade: { value: 0 },
        uRastro: { value: 1 },
      },
    });
    const rastro = new THREE.Points(g, this.materialRastro);
    rastro.frustumCulled = false;
    this.grupoRastro.add(rastro);
    this.grupoRastro.visible = false;
    this.cena.add(this.grupoRastro);

    const pontos = new THREE.Points(g, this.material);
    pontos.frustumCulled = false;
    this.grupo.add(pontos);
    this.cena.add(this.grupo);

    this.redimensiona();
    this.liga();

    /* h7-D: os dois programas (o campo e o rastro) compilam em PARALELO no
       driver (`KHR_parallel_shader_compile`, pelo `compileAsync` do three) e o
       laço não desenha antes disso. O primeiro `render` compilava na thread
       principal: 135 ms de tarefa longa medidos no desktop a CPU 1×. O campo
       nasce invisível (`uOpacidade` e `uEntrada` em zero), então esperar uns
       quadros não aparece. */
    this.renderer
      .compileAsync(this.cena, this.camera)
      .catch(() => undefined)
      .then(() => {
        this.compilado = true;
        this.pedeQuadro();
      });
  }

  /* ------------------------------------------------------------ eventos */

  private liga() {
    const ouve = <K extends keyof WindowEventMap>(tipo: K, fn: (e: WindowEventMap[K]) => void, op?: AddEventListenerOptions) => {
      window.addEventListener(tipo, fn, op);
      this.soltas.push(() => window.removeEventListener(tipo, fn, op));
    };

    ouve("resize", () => {
      this.redimensiona();
      this.palco.invalida();
      this.pedeQuadro();
    }, { passive: true });

    /* Com movimento reduzido não há laço: cada rolagem pede UM quadro. */
    ouve("scroll", () => this.pedeQuadro(), { passive: true });

    ouve(EVENTO_FOCO as keyof WindowEventMap, ((e: CustomEvent<number>) => {
      const i = Number(e.detail);
      this.foco = Number.isInteger(i) && i >= 0 && i < this.formas.paisPos.length ? i : -1;
      this.pedeQuadro();
    }) as unknown as (e: Event) => void);

    /* O mouse só existe em ponteiro fino e sem movimento reduzido. */
    const fino = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (fino && !this.reduzido) {
      ouve("pointermove", (e: PointerEvent) => {
        this.mouse.tx = (e.clientX / this.w) * 2 - 1;
        this.mouse.ty = -(e.clientY / this.h) * 2 + 1;
        this.mouse.ligaAlvo = 1;
      }, { passive: true });
      const sai = () => {
        this.mouse.ligaAlvo = 0;
      };
      document.documentElement.addEventListener("pointerleave", sai);
      this.soltas.push(() => document.documentElement.removeEventListener("pointerleave", sai));
      ouve("blur", sai);
    }

    const visibilidade = () => {
      if (document.hidden) this.para();
      else this.comeca();
    };
    document.addEventListener("visibilitychange", visibilidade);
    this.soltas.push(() => document.removeEventListener("visibilitychange", visibilidade));
  }

  private redimensiona() {
    this.w = window.innerWidth || 1;
    this.h = window.innerHeight || 1;
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
    this.material.uniforms.uTamanho.value = this.w < 700 ? 2.6 : 3.0;
  }

  /** Largura e altura visíveis no plano z = 0. */
  private visivel() {
    const h = 2 * this.camera.position.z * Math.tan((this.camera.fov * Math.PI) / 360);
    return { w: h * this.camera.aspect, h };
  }

  /* ------------------------------------------------------------ laço */

  comeca() {
    if (this.rodando || document.hidden) return;
    this.rodando = true;
    this.ultimo = performance.now();
    if (this.reduzido) {
      this.pedeQuadro();
      return;
    }
    const passo = () => {
      if (!this.rodando) return;
      this.raf = requestAnimationFrame(passo);
      this.quadro();
    };
    this.raf = requestAnimationFrame(passo);
  }

  para() {
    this.rodando = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Só no modo reduzido: um quadro por pedido. No modo normal o laço já roda. */
  private pedeQuadro() {
    if (!this.reduzido || !this.rodando || this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.quadro();
    });
  }

  private raioDe(x: number, y: number, origem: THREE.Vector3, direcao: THREE.Vector3) {
    origem.copy(this.camera.position);
    direcao.set(x, y, 0.5).unproject(this.camera).sub(origem).normalize();
  }

  private quadro() {
    if (!this.compilado) return;
    const agora = performance.now();
    const dt = Math.min(0.05, (agora - this.ultimo) / 1000);
    this.ultimo = agora;
    const t = (agora - this.t0) / 1000;
    const u = this.material.uniforms;
    const red = this.reduzido;

    const alvo = this.palco.alvo();
    if (alvo) this.alvoCena = alvo;
    else this.alvoCena = { ...this.alvoCena, opacidade: 0 };

    /* Persegue o alvo. No modo reduzido o salto é imediato: sem viagem. */
    const taxa = 3.2;
    const a = this.atual;
    const b = this.alvoCena;
    for (let i = 0; i < 4; i += 1) a.pesos[i] = red ? b.pesos[i] : amortece(a.pesos[i], b.pesos[i], taxa, dt);
    a.x = red ? b.x : amortece(a.x, b.x, taxa * 0.9, dt);
    a.y = red ? b.y : amortece(a.y, b.y, taxa * 0.9, dt);
    a.escala = red ? b.escala : amortece(a.escala, b.escala, taxa * 0.9, dt);
    a.opacidade = red ? b.opacidade : amortece(a.opacidade, b.opacidade, taxa, dt);

    const soma = a.pesos[0] + a.pesos[1] + a.pesos[2] + a.pesos[3] || 1;
    const p = a.pesos.map((x) => x / soma);
    (u.uPesos.value as THREE.Vector4).set(p[0], p[1], p[2], p[3]);
    const dominante = Math.max(p[0], p[1], p[2], p[3]);

    /* A INÉRCIA DA ROLAGEM (B2): a velocidade da rolagem, suavizada, vira um
       ATRASO do campo (ele fica para trás do conteúdo e alcança quando a mão
       para) e um sopro a mais de caos — rolar rápido agita o enxame. */
    const ro = this.rolagem;
    const sy = this.palco.topo;
    if (!ro.pronta) {
      ro.y = sy;
      ro.pronta = true;
    }
    const velBruta = dt > 0 ? (sy - ro.y) / dt : 0;
    ro.y = sy;
    /* B2–B4 desligados no movimento reduzido. */
    const semB = red;
    ro.vel = semB ? 0 : amortece(ro.vel, Math.max(-6000, Math.min(6000, velBruta)), 8, dt);
    const vRel = ro.vel / this.h;
    ro.atraso = semB ? 0 : amortece(ro.atraso, Math.max(-0.16, Math.min(0.16, -vRel * 0.05)), 5, dt);

    const caosForma = Math.min(1, Math.max(0, (1 - dominante) * 2.2));
    u.uCaos.value = red ? 0 : Math.min(1, caosForma + Math.min(0.3, Math.abs(vRel) * 0.07));
    /* Rente à câmera só na troca de forma de verdade, não na rolagem lenta. */
    u.uPerto.value = semB ? 0 : Math.min(1, Math.max(0, (u.uCaos.value - 0.18) / 0.45));

    /* O ENCAIXE NA MARCA E O SINAL NOS ANÉIS (B3). Quando a marca passa a
       dominar, uma mola amortecida contrai e solta a marca (ultrapassa e
       volta) e, logo depois, um brilho dá a volta nos anéis; enquanto ela
       domina, o sinal volta a cada 5,2 s, mais fraco — o mesmo passo do traço
       da logo do cabeçalho. */
    const enc = this.encaixe;
    const marcaDomina = p[0] > 0.72;
    if (!semB && marcaDomina && !enc.dentro && t - enc.t0 > 3) enc.t0 = t;
    if (p[0] < 0.4) enc.dentro = false;
    else if (marcaDomina) enc.dentro = true;
    const te = t - enc.t0;
    u.uEncaixe.value = semB || te > 3 ? 0 : -0.1 * Math.exp(-te * 3.4) * Math.sin(te * 7.8);
    let sinalA = 0;
    let sinal = 0;
    if (!semB && p[0] > 0.5) {
      const ts = te - 0.35;
      if (ts > 0 && ts < 1.3) {
        sinalA = Math.sin((Math.PI * ts) / 1.3);
        sinal = -Math.PI / 2 + (ts / 1.3) * Math.PI * 2;
      } else if (ts >= 1.3) {
        const c = (ts - 1.3) % 5.2;
        if (c > 3.9) {
          const k = (c - 3.9) / 1.3;
          sinalA = 0.55 * Math.sin(Math.PI * k);
          sinal = -Math.PI / 2 + k * Math.PI * 2;
        }
      }
    }
    u.uSinalA.value = sinalA * p[0];
    u.uSinal.value = sinal;
    u.uOpacidade.value = a.opacidade;
    u.uTempo.value = red ? 0 : t;
    if (!red) u.uEntrada.value = Math.min(1, u.uEntrada.value + dt / 2.6);

    /* Mouse: o raio rápido e o lento. */
    const m = this.mouse;
    m.x = amortece(m.x, m.tx, 9, dt);
    m.y = amortece(m.y, m.ty, 9, dt);
    m.lx = amortece(m.lx, m.tx, 2.2, dt);
    m.ly = amortece(m.ly, m.ty, 2.2, dt);
    m.liga = amortece(m.liga, m.ligaAlvo, 4, dt);
    u.uMouse.value = red ? 0 : m.liga;
    this.raioDe(m.x, m.y, u.uRaioO.value, u.uRaioD.value);
    this.raioDe(m.lx, m.ly, u.uRaio2O.value, u.uRaio2D.value);

    /* Posição e escala do grupo: frações da área visível. A escala encolhe com
       a janela estreita para a forma caber de lado a lado. */
    const vis = this.visivel();
    this.grupo.position.set(a.x * vis.w, (a.y + ro.atraso) * vis.h, 0);
    this.grupo.scale.setScalar(a.escala * Math.min(1, vis.w / 4.6));

    /* GIRO. Marca e espaço balançam com o mouse; o globo gira sozinho (ou até o
       país em foco); o funil roda sem parar. */
    const balancoY = red ? 0 : m.lx * 0.5 + Math.sin(t * 0.31) * 0.18;
    const balancoX = red ? 0 : -m.ly * 0.3 + Math.sin(t * 0.23) * 0.05;
    this.giro.y = amortece(this.giro.y, balancoY, 2.5, dt);
    this.giro.x = amortece(this.giro.x, balancoX, 2.5, dt);
    this.pesoFoco = red ? (this.foco >= 0 ? 1 : 0) : amortece(this.pesoFoco, this.foco >= 0 ? 1 : 0, 3, dt);
    if (this.foco >= 0) {
      const c = this.formas.paisPos[this.foco];
      /* O giro que traz a capital de frente para a câmera, pelo caminho curto. */
      let falta = -Math.atan2(c[0], c[2]) - this.giro.globo;
      falta = Math.atan2(Math.sin(falta), Math.cos(falta));
      this.giro.globo += red ? falta : falta * (1 - Math.exp(-3.2 * dt));
      this.latFoco = Math.asin(Math.max(-1, Math.min(1, c[1] / Math.hypot(c[0], c[1], c[2]))));
    } else if (!red) {
      this.giro.globo += dt * 0.1;
    }
    if (!red) this.giro.funil += dt * 0.32;

    const giroY =
      this.giro.y * (p[0] + p[3]) + (this.giro.globo + this.giro.y * 0.3) * p[1] + (this.giro.funil + this.giro.y * 0.4) * p[2];
    const inclinaGlobo = 0.22 * (1 - this.pesoFoco) + this.latFoco * 0.85 * this.pesoFoco;
    const giroX = this.giro.x * (p[0] + p[3]) + (inclinaGlobo + this.giro.x * 0.4) * p[1] + (0.34 + this.giro.x * 0.4) * p[2];
    this.grupo.rotation.set(giroX, giroY, 0);
    u.uFoco.value = this.foco >= 0 ? this.foco + 1 : -1;
    /* A ONDA nasce no país quando o foco troca (ver `globoOnda`). */
    if (this.foco !== this.ondaFoco) {
      this.ondaFoco = this.foco;
      if (this.foco >= 0 && !red) {
        const c = this.formas.paisPos[this.foco];
        (u.uOndaO.value as THREE.Vector3).set(c[0], c[1], c[2]).normalize();
        this.ondaT0 = t;
      } else this.ondaT0 = -99;
    }
    u.uOndaT.value = t - this.ondaT0;

    this.poseRastro(t, p, a.opacidade, vis.h);

    if (a.opacidade > 0.002) this.renderer.render(this.cena, this.camera);
    else this.renderer.clear();

    if (!this.desenhou) {
      this.desenhou = true;
      this.aoPrimeiroQuadro?.();
    }

    this.publicaPino(p[1] * a.opacidade);
  }

  /**
   * O RASTRO (B4): guarda a pose deste quadro e põe no grupo do rastro a de
   * ~50 ms atrás. Ele só é desenhado quando a cena ANDOU nesse intervalo — o
   * quanto andou (pesos e posição) dá a força dele. Parada, a cena não paga o
   * segundo desenho.
   */
  private poseRastro(t: number, p: number[], opacidade: number, visH: number) {
    const u = this.material.uniforms;
    const g = this.grupo;
    /* Sem rastro no movimento reduzido nem no celular (o celular barato não
       paga o segundo desenho dos pontos). */
    if (this.reduzido || this.w < 700) {
      this.grupoRastro.visible = false;
      return;
    }
    const h = this.historico;
    h.push({
      t,
      pesos: [p[0], p[1], p[2], p[3]],
      caos: u.uCaos.value,
      tempo: u.uTempo.value,
      encaixe: u.uEncaixe.value,
      perto: u.uPerto.value,
      pos: [g.position.x, g.position.y, g.position.z],
      rot: [g.rotation.x, g.rotation.y],
      escala: g.scale.x,
    });
    while (h.length > 2 && h[1].t <= t - RASTRO_S) h.shift();
    const v = h[0];
    const anda =
      Math.abs(v.pesos[0] - p[0]) + Math.abs(v.pesos[1] - p[1]) + Math.abs(v.pesos[2] - p[2]) + Math.abs(v.pesos[3] - p[3]) +
      Math.hypot(v.pos[0] - g.position.x, v.pos[1] - g.position.y) / visH +
      Math.abs(v.escala - g.scale.x) +
      Math.abs(v.caos - u.uCaos.value) * 0.5;
    const forca = Math.min(1, Math.max(0, (anda - 0.006) * 14));
    const ur = this.materialRastro.uniforms;
    if (forca <= 0.01 || opacidade <= 0.002) {
      this.grupoRastro.visible = false;
      return;
    }
    this.grupoRastro.visible = true;
    (ur.uPesos.value as THREE.Vector4).set(v.pesos[0], v.pesos[1], v.pesos[2], v.pesos[3]);
    ur.uCaos.value = v.caos;
    ur.uTempo.value = v.tempo;
    ur.uEncaixe.value = v.encaixe;
    ur.uPerto.value = v.perto;
    ur.uOpacidade.value = opacidade * 0.38 * forca;
    this.grupoRastro.position.set(v.pos[0], v.pos[1], v.pos[2]);
    this.grupoRastro.rotation.set(v.rot[0], v.rot[1], 0);
    this.grupoRastro.scale.setScalar(v.escala);
  }

  /** A projeção do país em foco, para um pino DOM (ver `ponte.ts`). */
  private publicaPino(peso: number) {
    if (!temOuvintesDePino()) return;
    if (this.foco < 0 || peso < 0.01) {
      if (this.pinoAtivo) emitirPino(null);
      this.pinoAtivo = false;
      return;
    }
    const c = this.formas.paisPos[this.foco];
    this.grupo.updateMatrixWorld();
    this.v.set(c[0] * 1.02, c[1] * 1.02, c[2] * 1.02).applyMatrix4(this.grupo.matrixWorld);
    const frente = this.v.clone().sub(this.grupo.position).normalize().z > 0.1;
    this.v.project(this.camera);
    emitirPino({
      indice: this.foco,
      x: (this.v.x * 0.5 + 0.5) * this.w,
      y: (-this.v.y * 0.5 + 0.5) * this.h,
      frente,
      peso,
    });
    this.pinoAtivo = true;
  }

  destroi() {
    this.para();
    this.soltas.forEach((s) => s());
    this.palco.destroi();
    this.geometria.dispose();
    this.material.dispose();
    this.materialRastro.dispose();
    this.renderer.dispose();
    if (this.pinoAtivo) emitirPino(null);
  }
}
