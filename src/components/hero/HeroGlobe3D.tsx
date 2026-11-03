"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  type Group,
  type Mesh,
  type Object3D,
  type OrthographicCamera,
  type Points,
  type ShaderMaterial,
  Vector3,
} from "three";
/* As linhas de espessura em PIXEL vêm dos exemplos do próprio three — nada
   novo no `package.json`, e exatamente os mesmos três módulos que as placas de
   Prêmios já importam (`AwardPlaque3D.tsx`). O `lineBasicMaterial` do core
   desenha sempre UM pixel de dispositivo, porque o WebGL ignora `gl.lineWidth`
   desde o core profile; o `LineSegments2` desenha cada segmento como um
   quadrilátero em espaço de tela, com largura em px de CSS e borda suavizada no
   próprio shader. É o que mantém o arco na mesma escala de fios do resto da
   página, perto ou longe. */
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";

import {
  ARCO_PASSOS,
  CAMADA_BRILHO,
  GAMA_SRGB,
  cena,
  type Cena,
  CHEGOU_DENTRO,
  CHEGOU_FORA,
  COSTA,
  PAIS_BORDA,
  PAIS_NUCLEO,
  PULSO_MS,
  TERRA,
  VIGIA_DENTRO,
  VIGIA_FORA,
  ZOOM_ANEL,
  type Nuvem,
} from "./cena";
import {
  alvo,
  EUROPEUS,
  naPerna,
  rede,
  REDE_PASSOS,
  REDE_PERNAS,
  solXYZ,
} from "./globeMath";
import { ZOOM_TORRE } from "./mergulhoSP";
import SaoPauloCena from "./SaoPauloCena";
import SaoPauloLuzes from "./SaoPauloLuzes";

/* --------------------------------------------------------------------------
   ETAPA 5 — O PÓS-PROCESSAMENTO, NUM CHUNK PRÓPRIO E SÓ NO DESKTOP

   `postprocessing` e `@react-three/postprocessing` são as ÚNICAS bibliotecas
   novas das seis etapas, e elas entram por aqui — `next/dynamic` com
   `ssr: false` — para que o celular não baixe o chunk. Não é só não EXECUTAR:
   o pedido é explícito ("o chunk não deve nem baixar lá"), e um import estático
   o traria junto com a cena mesmo com o componente nunca renderizado.

   O `loading` é `null` e não um esqueleto: o que carrega é um efeito sobre uma
   cena que já está desenhada. Enquanto o chunk não chega, o planeta aparece sem
   brilho — que é exatamente o fallback certo.
   -------------------------------------------------------------------------- */
/**
 * As nuvens, adiadas: elas só existem no desktop, e no celular nem o módulo
 * é pedido.
 */
const HeroGlobeNuvens = dynamic(() => import("./HeroGlobeNuvens"), {
  ssr: false,
});

const HeroGlobePos = dynamic(() => import("./HeroGlobePos"), {
  ssr: false,
  loading: () => null,
});

/* --------------------------------------------------------------------------
   O PLANETA EM 3D — ETAPAS 1, 2 E 3

   Pedido do dono, 17/10: "quero que o globo do hero tenha um visual IMPACTANTE,
   de nível premiado (Awwwards / Stripe / Vercel / GitHub globe). Hoje ele é um
   canvas 2D de pontos; está correto, mas plano."

   O QUE ESTÁ AQUI, POR ETAPA:
     1. a base — a esfera que esconde o lado de trás, os 5.458 pontos de terra
        num `Points` só, a câmera ortográfica e o relógio emprestado do 2D;
     2. a atmosfera e a luz — o fresnel na borda do disco, a luz quente de
        cima-à-esquerda, o preenchimento frio no lado escuro, e o tamanho e o
        alfa de cada ponto caindo com a inclinação, tudo no SHADER;
     3. os arcos e o cometa — as sete pernas da rede erguidas da superfície e a
        bolinha com rastro e partículas, que saíram do canvas 2D.

   O QUE AINDA NÃO ESTÁ: os pinos e os rótulos continuam DOM, posicionados pelo
   laço do 2D (etapa 4); não há pós-processamento (etapa 5); e no celular nada
   disto monta (etapa 6).

   NENHUMA BIBLIOTECA NOVA. `three`, `@react-three/fiber` e os três módulos de
   linha dos exemplos do three já estavam no projeto desde as placas de Prêmios.

   QUEM MANDA É O LAÇO DO 2D. `frameloop` é `demand` e ninguém chama
   `invalidate()`: quem desenha é `entrega()` (em `cena.ts`), chamada pelo laço
   do `HeroGlobe` dentro do MESMO `requestAnimationFrame` em que o 2D acabou de
   se desenhar. Um relógio, um estado — e pausa de graça: sem laço do 2D (aba
   oculta, hero fora da tela, movimento reduzido) o 3D desenha zero quadros.

   A GEOMETRIA É A DO 2D, LETRA POR LETRA. A derivação está em `cena.ts`: um
   `Group` com `rotation = (pitch, yaw, 0)` na ordem XYZ do three mais uma
   `OrthographicCamera` de frustum ±1 com `zoom = Z` põem cada ponto da
   superfície no mesmo pixel em que a projeção do canvas 2D o desenha. É por
   isso que os PINOS, que continuam sendo DOM posicionado pelo 2D, ficam
   colados na esfera 3D sem uma linha de recálculo — medido em 0,13 px de
   desvio máximo. Nenhuma `PerspectiveCamera`: é ela que descolaria os dois.
   -------------------------------------------------------------------------- */

/**
 * O RAIO DA ESFERA, contra a unidade dos pontos.
 *
 * Ela faz o que o 2D faz com `z2 <= 0`: esconde o hemisfério de trás. No 2D
 * isso é um `if` por ponto; aqui é o buffer de profundidade, que é a mesma
 * verdade escrita em hardware — e que vale de graça para os ARCOS e para o
 * COMETA da etapa 3, em vez de um `if` novo por objeto.
 *
 * 0,9985 e não 1: com os dois raios iguais os pontos do meio do disco
 * disputariam a mesma profundidade da superfície embaixo deles e piscariam.
 * A 1,5 milésimo de folga o ponto central está ~2.500 unidades à frente num
 * buffer de 24 bits. E a coroa `r > 0,9985`, onde a esfera deixaria de cobrir
 * os pontos de trás, JAMAIS aparece: a vigia mostra o pedaço `r < 1/Z` da
 * esfera, e o voo nunca desce de Z = 1,112 (a perna de Londres a São Paulo, a
 * mais longa das sete), ou seja nunca mostra além de `r = 0,90`.
 */
const RAIO_ESFERA = 0.9985;

/* --------------------------------------------------------------------------
   A POEIRA DE FUNDO FOI CORTADA, E ESTE É O LUGAR ONDE ELA ENTRARIA.

   O pedido era um campo de 300 a 400 pontos minúsculos ATRÁS do planeta,
   "concentrados na coroa entre o limbo e a borda do disco, nunca sobre a
   terra". Essa coroa não existe, e a conta é de uma linha: a vigia tem 317 px
   de raio e a esfera tem raio 1 em espaço de mundo, de modo que a silhueta
   dela na tela mede raio × escala. Na escala do voo (1,35) isso dá 428 px —
   a esfera TRANSBORDA a vigia em 111 px, e o limbo nem chega a entrar no
   quadro. Mesmo na escala 1 do servidor a silhueta coincide exatamente com a
   borda do disco: a coroa tem largura zero.

   O anel escuro que se vê na borda não é coroa vazia, é a queda de `limbo`
   dos próprios pontos de terra (smoothstep até z₂ = 0,18), e ela só começa em
   r = 0,984 do raio — 5 px. Pôr estrelas ali seria pô-las sobre a terra, que
   é justamente o que o pedido proibia.

   Então não há poeira. O planeta já tem um céu: é o preto da página.
   -------------------------------------------------------------------------- */


/* --------------------------------------------------------------------------
   A GAMA DO ALFA — o preço do compositor, pago em um número

   Dentro do `EffectComposer` (etapa 5) a cena é desenhada num RENDER TARGET, e
   o three trata todo alvo como LINEAR: `linearToOutputTexel()` vira a
   identidade lá dentro, e a conversão para sRGB passa a acontecer no fim da
   cadeia. A cor final de um pixel OPACO é a mesma — mas a MISTURA ALFA deixa
   de acontecer em sRGB e passa a acontecer em linear, e isso muda tudo o que é
   translúcido, que neste planeta é tudo.

   A conta: em sRGB, uma camada de alfa `a` sobre preto aparece como `a·sRGB(L)`;
   em linear, como `sRGB(a·L)`. Como sRGB(x) ≈ 1,055·x^(1/2,4), a segunda é a
   primeira com o alfa elevado a 1/2,4 — ou seja muito maior para alfa baixo.
   Medido: a atmosfera, laranja a 26% de alfa, saltava de 0,156 para 0,33 de
   luminância, e o fio da borda do disco virava uma faixa acesa de 76 px. Um
   halo de néon que o pedido proíbe com todas as letras — e que aparecia com o
   bloom em ZERO, o que foi o que entregou a causa.

   O conserto é a inversa exata, aplicada ao ALFA e num lugar só por shader:
   com o compositor de pé `uGamaAlfa` vale 2,4 e o alfa sai elevado a isso antes
   da mistura; sem ele vale 1 e nada muda. Os dois caminhos passam a mostrar o
   MESMO planeta — o que importa porque o celular não tem compositor nenhum.
   -------------------------------------------------------------------------- */
/* GAMA_SRGB mora em cena.ts: as nuvens, num chunk tardio, precisam do mesmo. */

/** A duração do crossfade, igual à do `.globe-tres` em `hero.css`. */
const FADE_MS = 600;

/**
 * Segmentos da esfera: 64×48 no desktop, para o fresnel não facetar perto da
 * borda; 32×24 no celular (etapa 6), onde a borda tem metade dos pixels e a
 * faceta de 11° some na própria suavização do fresnel. 3.072 triângulos contra
 * 768.
 */
const ESFERA_SEG = [64, 48] as const;
const ESFERA_SEG_LEVE = [32, 24] as const;

/* --------------------------------------------------------------------------
   ETAPA 2 — A ATMOSFERA

   Pedido: "shader de atmosfera FRESNEL na esfera: borda acesa em laranja/âmbar
   da marca, decaindo para o centro; intensidade modesta — a página não tem
   glow, isto é a única exceção autorizada, e tem de ler como atmosfera, não
   como halo de botão."

   ELA É BORDA, NÃO CORPO — e este é o veredito do dono em 17/10, vendo a
   primeira versão rodar: "tire a opacidade do globo, deixe apenas nos
   continentes". A primeira versão era o fresnel clássico, `(1 − N·V)^k`, e ele
   acendia o DISCO INTEIRO: numa ortográfica `N·V` é o `z₂` do 2D, e com a vigia
   mostrando só o calote `r < 1/Z` a rampa inteira do fresnel cai DENTRO do que
   se vê. O planeta virou um prato quente sobre a página — exatamente o que a
   landing não faz em lugar nenhum.

   A conta aqui é outra, e sai da geometria da VIGIA. A borda que o olho lê como
   "borda do planeta" não é a silhueta da esfera (z₂ → 0, que nunca está em
   cena: o zoom nunca desce de 1,112, então o que se vê acaba em r = 0,90): é o
   recorte circular. E o recorte está sempre em `r = 1/Z`. Então o shader
   multiplica o raio pelo zoom — `rs = r·Z`, que vale 1 na borda em QUALQUER
   enquadramento — e acende só os últimos 24% dele. O corpo do disco recebe
   zero tinta e zero alfa, e por ele se vê a página, o oceano em CSS e a marca
   d'água, que é o elemento de LCP desta página.

   Isso também mata, de graça, o defeito da versão anterior: ela abria junto com
   o zoom (a mesma faixa de esfera ficava 1,41 vez mais inclinada no meio de uma
   perna longa do que no pouso, e o fresnel ali era o dobro). Ancorada na vigia,
   a atmosfera é a MESMA no pouso e no meio da travessia.

   A INTENSIDADE é 0,26 na borda e cai a 12% dela um décimo de raio para dentro.
   O fio de `.globe-air`, que já desenha a circunferência em CSS, está em 22%: a
   atmosfera acompanha essa borda e não compete com ela. É o teto do que esta
   página admite de brilho, e é a única exceção à regra de a landing não ter
   glow.
   -------------------------------------------------------------------------- */
const ATM_EXP = 1.6;
const ATM_FORCA = 0.26;
/**
 * O PÉ DA RAMPA DA TERRA, no 3D: um âmbar VIVO, e não o braseiro #8A3F0A do
 * canvas 2D.
 *
 * Pedido do dono, 17/10: "deixe o globo mais vívido em cores (...) puxe o pé da
 * rampa para um âmbar vivo e o topo para o #FF7700 puro". O braseiro do 2D é
 * um marrom — matiz 25°, saturação 87%, LUZ 29% —, e sobre o preto da página,
 * a 9% de alfa, ele devolve um cinza-terroso. A referência que o dono aprovou
 * (`public/images/sp-noite.webp`) mostra o contrário: as vias fracas do mapa
 * noturno são LARANJA fracas, não marrons. Este #D4600A tem a mesma matiz e
 * 13 pontos de luz a mais, então o lado da sombra continua escuro (o alfa é que
 * manda nisso) e para de ser sujo.
 */
const TERRA_PE = "#d4600a";

/** O âmbar da atmosfera: o laranja da marca puxado para a luz. */
const ATM_COR = "#ff9a3c";

const atmosferaVert = /* glsl */ `
  varying vec3 vP;
  void main() {
    /* O NORMAL em espaço de câmera. Numa ortográfica com a câmera em +Z ele é
       a própria posição na esfera unitária já girada: vP.z é o z2 do 2D, e
       length(vP.xy) é a distância ao centro do disco, em raios de esfera. */
    vP = normalize((modelViewMatrix * vec4(normal, 0.0)).xyz);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const atmosferaFrag = /* glsl */ `
  uniform vec3 uCor;
  uniform float uForca;
  uniform float uExp;
  uniform float uZoom;
  /* A VELA: 1 fora do mergulho em São Paulo, 0 no fundo dele. O nome é o da
     coisa — é a cortina que fecha sobre o planeta para a cidade entrar. */
  uniform float uVela;
  uniform float uGamaAlfa;
  varying vec3 vP;
  void main() {
    /* rs = 1 EXATAMENTE na borda da vigia, em qualquer zoom: a vigia mostra o
       pedaço r < 1/Z da esfera, então multiplicar o raio por Z põe a borda em
       1. É o que faz a atmosfera ser BORDA e não corpo — e, de quebra, o que a
       mantém idêntica no pouso e no meio da perna mais longa, que foi o defeito
       da primeira versão (ela abria com o zoom e lavava o planeta). */
    float rs = length(vP.xy) * uZoom;
    float b = smoothstep(0.76, 1.0, rs);
    #ifdef LEVE
      /* No celular o expoente é 2, que é uma multiplicação — pow é a única
         função cara deste shader, e ele roda em cada fragmento do disco. A
         curva muda de 1,6 para 2,0: a atmosfera fica um fio mais contida, o
         que num disco de 340 px é exatamente o que se quer. */
      float f = b * b * uForca;
    #else
      float f = pow(b, uExp) * uForca;
    #endif
    f = pow(f * uVela, uGamaAlfa);
    /* SEM discard: o fragmento descartado não escreve PROFUNDIDADE, e é a
       profundidade desta esfera que esconde o hemisfério de trás. No corpo do
       disco ele escreve (0,0,0,0) — zero tinta, zero alfa — e a página
       continua aparecendo inteira por baixo do canvas. */
    vec3 c = linearToOutputTexel(vec4(uCor, 1.0)).rgb;
    /* PREMULTIPLICADO, e a conversão vem ANTES do alfa: o canvas é entregue
       premultiplicado ao compositor, e sRGB(cor)·a não é o mesmo que
       sRGB(cor·a). */
    gl_FragColor = vec4(c * f, f);
  }
`;

/* --------------------------------------------------------------------------
   ETAPA 2 — OS PONTOS DE TERRA, COM LUZ E PROFUNDIDADE

   Pedido: "pontos com profundidade: tamanho e alfa caindo com a inclinação em
   relação à câmera (o 2D já faz isso com 0,62 + 0,38·z₂) — replique no shader
   dos `Points` via atributo/uniform, não em JS por quadro".

   É o que está abaixo, e é a conta do `HeroGlobe` copiada LINHA POR LINHA para
   GLSL: o fator de volume, a luz de cima-à-esquerda, o realce de estúdio, a
   queda do alfa no limbo, a rampa dos dez baldes, o creme dos sete países e o
   degrau e meio do país da vez. O que no 2D é um laço de 5.458 iterações em
   JavaScript por quadro, aqui é o vertex shader — e por isso ele pode ser
   EXATO em vez de uma média: a luz é fixa em espaço de CÂMERA (ela não gira com
   o planeta), e era justamente isso que não cabia num atributo de vértice.

   A RAMPA DOS BALDES, SEM OS BALDES. O 2D quantiza o alfa calculado em seis
   degraus (`balde = (alfa·13,04)|0`, depois `ALFA[balde]`), e essa tabela NÃO é
   a identidade: ela multiplica por ~1,56 e soma 0,09. Ignorar isso foi o que
   deixou a primeira versão da nuvem 3D pálida ao lado da 2D. Aqui a mesma
   transformação é aplicada de forma contínua — mesmos extremos (0,09 e 0,70),
   sem os degraus, ou seja sem o faixamento que os seis níveis produzem numa
   terra firme agora muito mais acesa.

   O PAÍS DA VEZ É UM `uniform`, não um buffer reescrito: `uAtivo` é o índice da
   cidade, e o vértice compara com o seu próprio (`aPonto.w`). Sete trocas por
   volta deixaram de custar um envio de 87 kB à GPU.
   -------------------------------------------------------------------------- */

/**
 * A LUZ DE PREENCHIMENTO, fria e fraca (etapa 2).
 *
 * Direção oposta à principal e um pouco abaixo, para pegar o lado que a luz
 * quente abandona. A cor é um azul de madrugada muito dessaturado, e a força é
 * 0,10: o bastante para o continente do lado escuro continuar sendo um
 * continente — e não um buraco — sem roubar o laranja da marca, que é a cor
 * desta página. Acima de ~0,15 ela começa a cinzar a silhueta, que é o defeito
 * que uma luz de preenchimento existe para evitar.
 */
const FRIA_DIR = [0.52, -0.38, 0.33];
const FRIA_COR = "#3d5878";
const FRIA_FORCA = 0.1;

/**
 * O TAMANHO DO SPRITE contra o raio que o 2D desenha.
 *
 * O `PointsMaterial` desenhava quadrados; aqui o fragment recorta um DISCO com
 * a borda suavizada entre 0,34 e 0,50 do sprite. A área coberta por esse disco
 * equivale à de um círculo cheio de raio 0,42·S, então para o ponto ter na tela
 * o mesmo raio que o `arc()` do canvas 2D desenha, o sprite precisa de
 * `S = raio / 0,42 = 2,4·raio`. Em px de DISPOSITIVO, daí o `uDpr`.
 *
 * O disco suavizado no shader é também o que permitiu DESLIGAR o MSAA do
 * canvas: a única aresta da cena eram as bordas dos pontos, e elas agora são
 * resolvidas por um `smoothstep` de dois fragmentos em vez de pelo resolve de
 * um framebuffer inteiro.
 */
const SPRITE = 2.65;

const pontosVert = /* glsl */ `
  attribute vec4 aPonto;        /* rb, ac (costa), tingimento, índice do país */
  uniform float uDpr;
  uniform float uGrao;          /* Z^0,6: o grao do 2D, do outro lado da conta */
  uniform float uAtivo;
  uniform vec3 uBraseiro;
  uniform vec3 uLaranja;
  uniform vec3 uCosta;
  uniform vec3 uPaisBorda;
  uniform vec3 uPaisNucleo;
  uniform vec3 uFria;
  uniform vec3 uFriaDir;
  uniform float uFriaForca;
  uniform float uVela;
  uniform float uGamaAlfa;
  /* O SOL, em espaço LOCAL da esfera: ele gira em volta da geografia, não
     da tela, e por isso o terminador atravessa os continentes em vez de
     ficar parado num canto do disco. Uma volta em 150 s. */
  uniform vec3 uSol;
  uniform float uTempo;     /* segundos, independente do voo */
  uniform float uNoite;     /* 0 desliga o terminador e as luzes */
  uniform float uHover;     /* índice do país sob o ponteiro, ou -1 */
  uniform float uHoverK;    /* a subida do realce, 0 a 1 em ~200 ms */
  varying vec4 vCor;

  void main() {
    /* (x₁, y₂, z₂): o vetor JÁ GIRADO, em espaço de câmera. Com w = 0 a
       matriz aplica só a rotação — e como o ponto é unitário, o resultado
       também é. São as mesmas três variáveis do laço do 2D. */
    vec3 p = (modelViewMatrix * vec4(position, 0.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);

    float z2 = p.z;
    /* VOLUME: z2 é o cosseno do ângulo ao centro do disco, então este fator
       vale 1 no meio da bola e 0,62 no limbo, e multiplica ALFA e RAIO. É o que
       separa uma esfera de um adesivo. */
    float vol = 0.62 + 0.38 * z2;
    float lit = clamp((-0.55 * p.x + 0.62 * p.y + 0.56 * p.z) * 0.55 + 0.45, 0.0, 1.0);
    float realce = max(0.0, lit - 0.74) * 1.4;
    float u = clamp(z2 / 0.18, 0.0, 1.0);
    float limbo = u * u * (3.0 - 2.0 * u);

    float rb = aPonto.x;
    float ac = aPonto.y;
    float t  = aPonto.z;
    /* 1,0 quando este ponto pertence à cidade da vez. aPonto.w é 255 para
       "nenhum país", e 255 nunca empata com um índice de 0 a 6. */
    float aceso = 1.0 - step(0.5, abs(aPonto.w - uAtivo));

    /* O TERMINADOR. A variável position é o ponto na esfera NÃO girada, e este
       produto escalar é a latitude solar dele: 1 ao meio-dia, -1 à
       meia-noite. A faixa de ±0,22 é um arco de ±12,7°, ou seja os ~25° de
       transição pedidos — larga o bastante para a passagem do dia para a
       noite ser um gradiente e não uma linha desenhada. */
    float dia = dot(normalize(position), uSol);
    float sol = mix(1.0, smoothstep(-0.22, 0.22, dia), uNoite);

    /* 1 quando este ponto é o país sob o ponteiro. Mesmo truque do aceso:
       os pontos de terra têm w = 255 e nunca empatam com -1..6. */
    float sobHover = (1.0 - step(0.5, abs(aPonto.w - uHover))) * uHoverK;

    vec3 cor;
    float alfa;
    float extra = 1.0;

    if (t > 0.02) {
      /* Os sete países em creme, e o da vez meio passo acima — a queda até o
         limbo é mais branda aqui (0,75 a 1,0) porque são eles que carregam a
         informação da tela. Os três degraus subiram com o pedido de 17/10
         ("países marcados em creme mais luminoso"): 0,26/0,50/0,86 viraram
         0,32/0,64/0,98. */
      /* O HOVER SOBE O PAÍS INTEIRO UM DEGRAU, e é o convite para clicar
         (pedido do dono, 17/10). Ele multiplica o MESMO s que já separa
         borda de núcleo, então o país não ganha cor nova: ele sobe na
         própria escada — a borda vira núcleo, o núcleo satura. 1,75 é o que
         leva o balde de baixo (0,30) acima do limiar do de cima (1,2) nos
         pontos de tingimento alto, sem acender a franja do vizinho. */
      float s = t * mix(1.0, 1.6, aceso) * mix(1.0, 1.75, sobHover) * (0.75 + 0.25 * z2);
      alfa = s >= 1.2 ? 0.90 : (s >= 0.6 ? 0.60 : 0.30);
      cor = s >= 1.2 ? uPaisNucleo : uPaisBorda;
      extra = 1.18 + 0.16 * sobHover;
    } else {
      float bruto = (0.06 + 0.32 * lit + 0.1 * realce + ac) * limbo * vol;
      /* A RAMPA, mais vívida (pedido do dono, 17/10). Era a tabela de baldes
         do 2D escrita de forma contínua — 0,09 a 0,70 —, e o que mudou foi o
         TOPO, não o pé: 0,90 no lado do sol contra os mesmos 0,09 no lado da
         sombra. A razão entre os dois passou de 7,8 para 10, e é ESSA razão que
         é a vivacidade — o pedido diz com todas as letras que "o contraste
         claro/escuro é a vivacidade, não um brilho uniforme". Levantar o pé
         junto teria clareado o planeta e achatado o volume. */
      alfa = clamp(0.09 + 2.3 * bruto, 0.09, 0.84);
      /* A COR SAI DA LUZ, nao do alfa. No 2D as duas coisas eram a mesma — o
         balde escolhia cor E alfa —, e isso funcionava porque la o alfa
         saturava rapido. Aqui o alfa quase nunca chega ao teto, entao amarrar
         a cor a ele deixava o continente inteiro num meio-termo avermelhado:
         nenhum ponto chegava ao #FF7700, que e justamente a cor da marca e o
         que o pedido de 17/10 manda ver no lado do sol. Com a luz no comando,
         todo o quadrante iluminado e laranja CHEIO, e e o ALFA que diz o quao
         forte ele aparece. Duas variaveis, dois trabalhos. */
      cor = mix(uBraseiro, uLaranja, smoothstep(0.30, 0.78, lit));
      /* O NÚCLEO CREME nos pontos de sol a pino, e é a referência que o dono
         aprovou (public/images/sp-noite.webp, o mapa noturno de São Paulo):
         as vias mais fortes não são "mais laranja", elas têm um FIO CREME por
         dentro do laranja. Aqui o mesmo: só o topo da luz (acima de 0,88, uns
         6% dos pontos acesos) puxa até 30% para o creme da marca. Pouco de
         propósito — o creme CHEIO é a cor dos sete países, e ela não pode ser
         diluída num planeta de terra laranja. */
      cor = mix(cor, uPaisNucleo, smoothstep(0.88, 1.0, lit) * 0.3);
      /* A costa só vira laranja claro ONDE HÁ LUZ: um fio claro no lado da
         sombra desenharia um litoral que o sol não está mostrando. O corte é o
         mesmo do 2D (balde >= 4, ou seja bruto >= 4/13,04). */
      if (ac > 0.0 && bruto >= 0.3067) {
        cor = uCosta;
        alfa = 0.68;
      }

      /* O DIA UM DEGRAU MAIS QUENTE, A NOITE UM DEGRAU MAIS APAGADA.

         Só no ramo da TERRA: os sete países são informação, e um país que
         some porque o sol passou seria o planeta escondendo o que a página
         está afirmando. O alfa é quem carrega quase tudo (0,58 contra
         1,06), porque é ele que o olho lê como presença; a cor anda pouco,
         12% na direção do laranja cheio, para o lado do sol não ficar só
         mais forte e sim mais QUENTE. */
      alfa *= mix(0.58, 1.06, sol);
      cor = mix(cor, uLaranja, sol * 0.12);

      /* AS LUZES DE CIDADE, no lado da noite.

         7% dos pontos de terra, sorteados por um hash da própria posição
         — ou seja determinístico e sem um atributo a mais no buffer: o
         mesmo ponto é luz em toda aba e em todo deploy. Elas são creme (a
         cor da página), um pouco maiores, e cintilam com um seno de
         período 3 a 6 s e fase própria, o que é o bastante para o olho ler
         VIDA sem ler pisca-pisca.

         É ILUMINAÇÃO, NÃO DADO: nenhuma cidade nova é afirmada aqui. As
         sete que a página afirma são os pinos, e continuam sendo os únicos
         com nome.

         O piso de 0,40 é multiplicado por limbo e por vol de propósito: sem
         isso uma luz no limbo ressuscitaria um ponto que a curvatura já
         tinha apagado, e o planeta ganharia uma borda granulada. */
      float dado = fract(
        sin(dot(position.xy, vec2(12.9898, 78.233)) + position.z * 41.137) *
          43758.5453
      );
      float ehLuz = step(dado, 0.07) * (1.0 - sol) * uNoite;
      if (ehLuz > 0.001) {
        float per = 3.0 + 3.0 * fract(dado * 17.0);
        float cintila = 0.86 + 0.14 * sin(uTempo * 6.2831853 / per + dado * 6.2831853);
        cor = mix(cor, uPaisNucleo, 0.8 * ehLuz);
        alfa = mix(alfa, max(alfa, 0.40 * limbo * vol) * cintila, ehLuz);
        extra *= 1.0 + 0.3 * ehLuz;
      }
    }

    /* O PREENCHIMENTO FRIO, só onde a luz quente não chega. */
    float frio = max(0.0, dot(normalize(p), normalize(uFriaDir))) * (1.0 - lit);
    cor += uFria * frio * uFriaForca;

    float raio = rb * (0.72 + 0.4 * lit + 0.12 * realce) * vol * extra * uGrao;
    gl_PointSize = raio * uDpr * ${SPRITE.toFixed(2)};
    vCor = vec4(cor, pow(alfa * uVela, uGamaAlfa));
  }
`;

const pontosFrag = /* glsl */ `
  varying vec4 vCor;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float m = 1.0 - smoothstep(0.40, 0.5, d);
    if (m <= 0.002) discard;
    /* Linear para sRGB: ver PARA_SRGB, acima. O alfa é direto — a mistura
       normal do three multiplica por ele no blend. */
    gl_FragColor = vec4(linearToOutputTexel(vec4(vCor.rgb, 1.0)).rgb, vCor.a * m);
  }
`;

/* --------------------------------------------------------------------------
   ETAPA 3 — O COMETA: BOLINHA, RASTRO E PARTÍCULAS

   Pedido: "a bolinha como ponto emissivo creme na posição `bola` do estado
   compartilhado, elevada o mesmo tanto da perna; atrás dela um rastro luminoso
   (segmentos com alfa decrescente) e partículas discretas (poucas dezenas,
   `Points`, vida curta) — tem de continuar lendo como a mesma bolinha de hoje,
   só com volume."

   UM `Points` SÓ, e é o que torna isto barato: 96 vértices num `drawcall`,
   reescritos por quadro a partir do arco que o estado compartilhado publica. O
   vértice 0 é a CABEÇA (creme, grande), 1 a 63 são o RASTRO (alfa e raio
   caindo para trás) e 64 a 95 são as PARTÍCULAS — sorteadas uma vez, em volta
   da linha, com vida curta e ciclo próprio.

   O RASTRO É UMA FILEIRA DE PONTOS, E NÃO UMA LINHA, porque luminosidade aqui é
   SOMA: os sprites se sobrepõem com mistura aditiva e o que o olho lê é um
   traço que brilha mais onde há mais deles — ou seja, logo atrás da cabeça.
   Uma polilinha de alfa decrescente daria a mesma geometria e nenhum brilho.
   63 pontos sobre os ~150 px de rastro caem a 2,4 px um do outro, e o sprite
   tem 3: não há conta de contas a fazer, a linha é contínua.

   A ALTURA é `REDE_SOBE`, a mesma das pernas da rede — a bolinha viaja POR
   CIMA do planeta, dentro do próprio arco, e não raspando o chão como no 2D.
   É o "com volume" do pedido, e é a única coisa que muda de LUGAR na migração.
   -------------------------------------------------------------------------- */

/** Vértices do cometa: 1 cabeça + 63 de rastro + 32 partículas. */
/**
 * A LUZ NO CHÃO (etapa 4): um disco emissivo discreto na superfície, sob o
 * pino que pousou.
 *
 * Ela é o VÉRTICE 0 deste mesmo `Points`, e não um objeto novo — o fragmento
 * de disco macio e a mistura aditiva que o rastro já usa são exatamente o que
 * um "disco emissivo" quer dizer. Zero `drawcall` a mais.
 *
 * 26 px de raio e 0,42 de alfa: o bastante para o olho entender que a cidade
 * ACENDEU quando a bolinha para nela, e pouco o bastante para não virar um
 * holofote — a 1,35× de escala isso é um halo de 52 px num disco de 634, uns
 * 8% do diâmetro. Sobe em 450 ms com o pouso (mais lento que o pulso, que é o
 * gesto rápido da chegada) e cai em 300 ms quando a câmera parte.
 */
const LUZ_RAIO = 26;
const LUZ_ALFA = 0.42;
const LUZ_SOBE_MS = 450;
const LUZ_CAI_MS = 300;

const COMETA_LUZ = 1;
const COMETA_CABECA = 2;
const COMETA_RASTRO = 63;
const COMETA_PARTICULAS = 32;
/**
 * AS MICROFAÍSCAS DA REDE (pedido do dono, 17/10: mais criatividade).
 *
 * Uma ou duas por vez percorrendo as pernas DECORATIVAS do anel, a 30% do
 * brilho do cometa, sem cauda. A história é a da própria página: a rede não
 * para quando a bolinha para — ela está transacionando o tempo todo, e entre
 * dois pousos continua havendo dinheiro andando nela.
 *
 * São os dois ÚLTIMOS vértices deste mesmo Points, e não um objeto novo:
 * mistura aditiva, sprite macio e cor da cabeça são exatamente o que uma
 * faísca quer dizer. Zero draw call a mais.
 */
const COMETA_FAISCAS = 2;
const COMETA_N =
  COMETA_LUZ +
  COMETA_CABECA +
  COMETA_RASTRO +
  COMETA_PARTICULAS +
  COMETA_FAISCAS;
/** Onde as faíscas começam dentro do buffer. */
const FAISCA_BASE =
  COMETA_LUZ + COMETA_CABECA + COMETA_RASTRO + COMETA_PARTICULAS;
/** Fração da perna por segundo: a perna inteira em ~2,4 s. */
const FAISCA_VEL = 0.42;
/** Raio em px de CSS e alfa de pico — 30% do da cabeça do cometa. */
const FAISCA_RAIO = 3.4;
const FAISCA_ALFA = 0.3;

/**
 * O comprimento do rastro, em fração da perna.
 *
 * 0,34 e não 1: o 2D traçava o arco INTEIRO desde a origem, porque lá o rastro
 * era um fio fino de 1,25 px. Aqui ele é luminoso, e um fio luminoso do
 * tamanho da perna é um risco atravessando o planeta, não um cometa. Um terço
 * da perna são 28° de arco na perna mais longa e 2,2° na mais curta — de novo a
 * mesma leitura do 2D, onde "a bolinha vira cometa só quando há viagem para
 * isso".
 */
const COMETA_COMPRIMENTO = 0.34;
/** Raio da cabeça e da ponta do rastro, em px de CSS. */
const COMETA_RAIO = 5.2;
const RASTRO_RAIO = 2.6;
/** Quanto tempo o rastro leva para apagar depois do pouso, em ms. */
const RASTRO_SOME_MS = 1000;

const cometaVert = /* glsl */ `
  attribute vec3 aPeso;   /* raio em px de CSS, alfa, mistura cabeça↔rastro */
  uniform float uDpr;
  uniform float uGrao;
  uniform vec3 uCabeca;
  uniform vec3 uRastro;
  uniform float uVela;
  uniform float uGamaAlfa;
  varying vec4 vCor;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aPeso.x * uDpr * uGrao * ${SPRITE.toFixed(2)};
    vCor = vec4(mix(uRastro, uCabeca, aPeso.z), pow(aPeso.y * uVela, uGamaAlfa));
  }
`;

const cometaFrag = /* glsl */ `
  varying vec4 vCor;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    /* Mais macio que o dos pontos de terra: a queda começa no centro, e é ela
       que faz o sprite ler como BRILHO e não como disco. */
    float m = 1.0 - smoothstep(0.0, 0.5, d);
    m *= m;
    if (m <= 0.002) discard;
    /* Linear para sRGB, e SEM premultiplicar: a mistura aditiva do three ja
       entra com blendFunc(SRC_ALPHA, ONE), ou seja ela mesma multiplica o rgb
       pelo alfa. Premultiplicar aqui multiplicaria duas vezes, e o cometa
       saia com um quarto do brilho que o numero pedia. */
    vec3 c = linearToOutputTexel(vec4(vCor.rgb, 1.0)).rgb;
    gl_FragColor = vec4(c, vCor.a * m);
  }
`;

/* --------------------------------------------------------------------------
   ETAPA 3 — OS ARCOS DA REDE

   As sete pernas de `REDE_PERNAS`, que até agora o canvas 2D traçava rente ao
   chão, erguidas 3,5% do raio no meio do caminho e desenhadas como LINHAS DE
   VERDADE, com largura em px de tela.

   UM `drawcall` para as sete, e as três forças do 2D preservadas assim: a
   LARGURA e o ALFA são do material (iguais para todas), e a diferença entre
   "perna das Américas" e "perna que toca a Europa" vai na COR DO VÉRTICE —
   sobre um planeta quase preto, modular brilho e modular alfa dão a mesma
   leitura, e esta forma cabe num `drawcall` só. O FLASH da chegada à Europa
   (pedido de 15/10: "quando um ponto ligar no outro, mostre mais os países do
   continente europeu") é um SEGUNDO objeto, com as duas pernas da cidade da
   vez, que só existe enquanto ela é Lisboa ou Londres e desaparece em 1 s.
   -------------------------------------------------------------------------- */

/** Largura do fio da rede, em px de CSS — a escala de fios da página. */
const REDE_FIO = 1.9;
/** Alfa da rede, e o brilho relativo das pernas que não tocam a Europa. */
const REDE_ALFA = 0.3;
const REDE_FRACA = 0.47;
/** O núcleo creme por dentro do arco: fio fino, alfa alto. */
const NUCLEO_FIO = 0.85;
const NUCLEO_ALFA = 0.26;
/** Largura e alfa do flash. */
const FLASH_FIO = 2.2;
const FLASH_MS = 1000;

/**
 * A nuvem de terra virada em geometria: UM `BufferGeometry`, UM `drawcall`.
 *
 * `position` são os vetores da base da projeção — os mesmos `bx/by/bz` que o 2D
 * gira por quadro, sem nenhuma conversão: a base do 2D JÁ é a base do 3D.
 * `aPonto` leva os quatro números que o shader precisa e que não dependem do
 * quadro: o raio base do ponto, o acréscimo de costa, a força do tingimento e
 * de qual dos sete países ele é.
 */
function geometriaDaTerra(nuvem: Nuvem, salto: number) {
  /* O SALTO é a versão leve do celular (etapa 6): 2 toma um ponto sim, um
     não, e a nuvem cai de 5.458 para 2.729. É o MESMO `salto` que o canvas 2D
     já usava lá desde sempre, e é o jeito certo de ralear uma espiral de
     Fibonacci — ela é uniforme por construção, então metade dela continua
     uniforme. Peneirar por região deixaria buracos; sortear deixaria grumos. */
  const n = Math.ceil(nuvem.bx.length / salto);
  const pos = new Float32Array(n * 3);
  const dado = new Float32Array(n * 4);
  for (let k = 0; k < n; k += 1) {
    const i = k * salto;
    pos[k * 3] = nuvem.bx[i];
    pos[k * 3 + 1] = nuvem.by[i];
    pos[k * 3 + 2] = nuvem.bz[i];
    dado[k * 4] = nuvem.rb[i];
    dado[k * 4 + 1] = nuvem.ac[i];
    dado[k * 4 + 2] = nuvem.tingimento[i];
    dado[k * 4 + 3] = nuvem.pais[i];
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("aPonto", new BufferAttribute(dado, 4));
  /* A esfera de contorno é conhecida (raio 1 na origem): varrer 5.458 vértices
     devolveria o mesmo número por 0,1 ms. */
  g.computeBoundingSphere();
  g.boundingSphere!.radius = 1;
  return g;
}

/** Uma polilinha de `n` pontos virada em segmentos para o `LineSegments2`. */
function emSegmentos(pts: Float32Array, inicio: number, n: number) {
  const out = new Float32Array((n - 1) * 6);
  for (let s = 0; s < n - 1; s += 1) {
    const a = (inicio + s) * 3;
    out[s * 6] = pts[a];
    out[s * 6 + 1] = pts[a + 1];
    out[s * 6 + 2] = pts[a + 2];
    out[s * 6 + 3] = pts[a + 3];
    out[s * 6 + 4] = pts[a + 4];
    out[s * 6 + 5] = pts[a + 5];
  }
  return out;
}

/**
 * O PLANETA: a esfera com a atmosfera e a nuvem de terra, dentro do grupo que
 * gira.
 *
 * O GRUPO É O QUE GIRA, e a câmera fica parada — exatamente como no 2D, onde o
 * giro é aplicado aos vetores e a tela nunca se move. `rotation = (pitch, yaw,
 * 0)` na ordem padrão `XYZ` do three dá a matriz `Rx(pitch)·Ry(yaw)`, ou seja Y
 * PRIMEIRO e X depois: a ordem do laço do 2D, letra por letra. Trocar a ordem
 * aqui desencaixaria os pinos do planeta em pleno voo, e seria invisível em
 * repouso — o tipo de defeito que só aparece na captura.
 */
function Planeta({
  aoDesenhar,
  aoBrilhar,
  aoCidade,
  composto,
  leve,
}: {
  aoDesenhar: () => void;
  /** Os objetos que o bloom da etapa 5 ilumina. Avisado uma vez, na montagem. */
  aoBrilhar: (objetos: Object3D[]) => void;
  /** Avisa o compositor quando a cidade entra e sai (ver o SMAA). */
  aoCidade: (dentro: boolean) => void;
  /** O compositor da etapa 5 está de pé? Ver `GAMA_SRGB`. */
  composto: boolean;
  leve: boolean;
}) {
  /**
   * AS VISIBILIDADES DA CIDADE (cinco) E A ESCALA, e elas são o ÚNICO estado de
   * React desta cena — tudo o mais é escrito direto em uniformes e matrizes,
   * por quadro.
   *
   * Aqui não dá para fugir: `SaoPauloCena` é um componente, e o que ele monta
   * (o chão, os prédios, as placas da marca, e desde 18/10 o detalhe de perto)
   * depende dessas props. Mas o preço está contido por DEGRAUS: o estado só é
   * reescrito quando um dos números muda mais de 1/64, o que dá no máximo ~64
   * renders por sinal ao longo dos 17,7 segundos da parada — contra os ~1.060
   * quadros que ela tem. Na esmagadora maioria dos quadros o React não é
   * incomodado.
   *
   * 1/64 e não 1/256: o que estes números controlam é opacidade de chão, altura
   * de prédio e opacidade de marca, e um degrau de 1,6% em qualquer um deles é
   * menos que o ruído do próprio mapa noturno.
   *
   * `zoomLog` É A EXCEÇÃO, e tem degrau próprio. Ele é o LOGARITMO da escala, e
   * existe porque as peças de perto precisam saber o tamanho de um metro em
   * PIXELS (os postes da cidade são sprites, e sprite tem tamanho em px, não em
   * metros). O degrau dele é 1/16 de nat, ou seja 6,5% de escala: é a resolução
   * em que um sprite de 1,8 m muda menos de meio pixel entre dois degraus no
   * fundo do mergulho, e são ~162 degraus pelos 10,13 nats da subida inteira
   * se a cena atravessar todos — mas só os de dentro da fase `fachada` custam
   * render, porque fora dela o componente devolve `null`.
   *
   * Em LOGARITMO e não na escala crua porque o degrau tem de ser RELATIVO: um
   * limiar absoluto de 1/64 sobre um número que vai de 1,35 a 34.000 dispararia
   * um render por quadro na metade de cima do mergulho.
   */
  const [cidadeSP, setCidadeSP] = useState({
    mapa: 0,
    predios: 0,
    logo: 0,
    detalhe: 0,
    fachada: 0,
    zoomLog: LN_TORRE_SP,
  });
  const ultimaSP = useRef({
    mapa: 0,
    predios: 0,
    logo: 0,
    detalhe: 0,
    fachada: 0,
    zoomLog: LN_TORRE_SP,
  });
  const grupo = useRef<Group>(null);
  const terra = useRef<Points>(null);
  const cometaNo = useRef<Points>(null);
  const marcasNo = useRef<Points>(null);
  const esferaNo = useRef<Mesh>(null);
  const redeNo = useRef<LineSegments2>(null);
  const nucleoNo = useRef<LineSegments2>(null);
  const flashNo = useRef<LineSegments2>(null);
  const avanca = useThree((estado) => estado.advance);

  /**
   * TUDO O QUE A CENA TEM, montado UMA vez.
   *
   * Num só `useMemo` de propósito: geometrias, materiais e os objetos de
   * `uniforms` são o MESMO fato — "a cena existe" — e separá-los em cinco
   * memos daria cinco oportunidades de um deles se refazer sozinho e zerar os
   * uniformes que o `useFrame` escreve.
   */
  const cena3d = useMemo(() => {
    const q = cena();
    const cores = {
      braseiro: new Color(TERRA_PE),
      laranja: new Color(TERRA[TERRA.length - 1]),
      costa: new Color(COSTA),
      paisBorda: new Color(PAIS_BORDA),
      paisNucleo: new Color(PAIS_NUCLEO),
      fria: new Color(FRIA_COR),
      atm: new Color(ATM_COR),
    };

    /* ------------------------------------------------------- a terra firme */
    const geoTerra = q.nuvem ? geometriaDaTerra(q.nuvem, leve ? 2 : 1) : null;
    const uTerra = {
      uDpr: { value: 1 },
      uGrao: { value: 1 },
      uAtivo: { value: -1 },
      uBraseiro: { value: cores.braseiro },
      uLaranja: { value: cores.laranja },
      uCosta: { value: cores.costa },
      uPaisBorda: { value: cores.paisBorda },
      uPaisNucleo: { value: cores.paisNucleo },
      uFria: { value: cores.fria },
      uFriaDir: { value: FRIA_DIR },
      uFriaForca: { value: FRIA_FORCA },
      uVela: { value: 1 },
      uGamaAlfa: { value: 1 },
      uSol: { value: new Vector3(1, 0.31, 0).normalize() },
      uTempo: { value: 0 },
      uNoite: { value: 1 },
      uHover: { value: -1 },
      uHoverK: { value: 0 },
    };

    /* ----------------------------------------------------------- a esfera */
    /* `defines` é um objeto memorizado como os uniformes: trocá-lo por um
       literal a cada render faria o three recompilar o shader por quadro. */
    const defines = leve ? { LEVE: "" } : {};
    const uAtm = {
      uCor: { value: cores.atm },
      uForca: { value: ATM_FORCA },
      uExp: { value: ATM_EXP },
      uZoom: { value: 1 },
      uVela: { value: 1 },
      uGamaAlfa: { value: 1 },
    };

    /* ------------------------------------------------------- os arcos (3) */
    const pts = rede();
    const n = REDE_PASSOS + 1;
    const seg = (n - 1) * REDE_PERNAS.length;
    const posRede = new Float32Array(seg * 6);
    const corRede = new Float32Array(seg * 6);
    let k = 0;
    for (let p = 0; p < REDE_PERNAS.length; p += 1) {
      const forca = REDE_PERNAS[p].some((c) => EUROPEUS.has(c)) ? 1 : REDE_FRACA;
      posRede.set(emSegmentos(pts, p * n, n), k * 6);
      for (let s = 0; s < n - 1; s += 1) {
        for (let v = 0; v < 3; v += 1) {
          const i = (k + s) * 6 + v * 3;
          corRede[i] = cores.laranja.r * forca;
          corRede[i + 1] = cores.laranja.g * forca;
          corRede[i + 2] = cores.laranja.b * forca;
        }
      }
      k += n - 1;
    }
    const gRede = new LineSegmentsGeometry();
    gRede.setPositions(posRede);
    gRede.setColors(corRede);
    const mRede = new LineMaterial({
      linewidth: REDE_FIO,
      vertexColors: true,
      transparent: true,
      opacity: REDE_ALFA,
      depthWrite: false,
    });
    const linhaRede = new LineSegments2(gRede, mRede);
    /* A caixa de contorno é a da esfera erguida: calculá-la varrendo os
       segmentos daria o mesmo número, e o `frustumCulled` nunca corta nada
       aqui — a cena inteira cabe no quadro por construção. */
    linhaRede.frustumCulled = false;

    /* O NÚCLEO CREME do arco — a referência que o dono aprovou em 17/10 é o
       mapa noturno de São Paulo (`public/images/sp-noite.webp`): nas Marginais
       a via não é "um laranja mais forte", é um corpo laranja largo com um FIO
       CREME por dentro. Duas linhas sobre a MESMA polilinha, então: o corpo
       com 1,9 px no laranja da marca e o núcleo com 0,7 px no creme, cada um
       com o seu alfa. Duas chamadas de desenho, e é o preço exato do que a
       referência mostra — um shader que pintasse o gradiente ao longo da
       largura da linha custaria o mesmo em fragmentos e um `onBeforeCompile`
       em cima de um material dos exemplos do three. */
    const corNucleo = new Float32Array(seg * 6);
    for (let i = 0; i < seg * 6; i += 3) {
      /* O MESMO perfil de força do corpo (a perna que toca a Europa é mais
         forte), só que no creme: o núcleo não pode igualar pernas que o corpo
         separa. A razão entre os dois canais verdes dá a força de volta. */
      const forca = corRede[i + 1] / cores.laranja.g;
      corNucleo[i] = cores.paisNucleo.r * forca;
      corNucleo[i + 1] = cores.paisNucleo.g * forca;
      corNucleo[i + 2] = cores.paisNucleo.b * forca;
    }
    const gNucleo = new LineSegmentsGeometry();
    gNucleo.setPositions(posRede);
    gNucleo.setColors(corNucleo);
    const mNucleo = new LineMaterial({
      linewidth: NUCLEO_FIO,
      vertexColors: true,
      transparent: true,
      opacity: NUCLEO_ALFA,
      depthWrite: false,
    });
    const linhaNucleo = new LineSegments2(gNucleo, mNucleo);
    linhaNucleo.frustumCulled = false;
    /* NO CELULAR O NÚCLEO NÃO EXISTE (etapa 6): são sete linhas de 22 segmentos
       cada desenhadas uma segunda vez, e num disco de 340 px o fio creme de
       0,85 px já não se separa do corpo laranja. Paga-se um `drawcall` e uma
       passada de fragmentos por uma diferença que a tela não mostra. */
    linhaNucleo.visible = !leve;

    const gFlash = new LineSegmentsGeometry();
    gFlash.setPositions(new Float32Array((n - 1) * 2 * 6));
    const mFlash = new LineMaterial({
      color: cores.laranja.getHex(),
      linewidth: FLASH_FIO,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const linhaFlash = new LineSegments2(gFlash, mFlash);
    linhaFlash.frustumCulled = false;
    linhaFlash.visible = false;

    /* ---------------------------------------------------------- o cometa */
    const posCometa = new Float32Array(COMETA_N * 3);
    const pesoCometa = new Float32Array(COMETA_N * 3);
    const gCometa = new BufferGeometry();
    gCometa.setAttribute("position", new BufferAttribute(posCometa, 3));
    gCometa.setAttribute("aPeso", new BufferAttribute(pesoCometa, 3));
    gCometa.setDrawRange(0, 0);
    gCometa.boundingSphere = null;
    const uCometa = {
      uDpr: { value: 1 },
      uGrao: { value: 1 },
      uCabeca: { value: cores.paisNucleo },
      uRastro: { value: cores.costa },
      uVela: { value: 1 },
      uGamaAlfa: { value: 1 },
    };
    /* Sorteio determinístico das faíscas: a mesma cena em todo recarregamento,
       sem `Math.random` — a mesma regra do resto do globo. */
    const semente = new Float32Array(COMETA_PARTICULAS * 3);
    const ruido = (x: number) => {
      const v = Math.sin(x * 12.9898) * 43758.5453;
      return v - Math.floor(v);
    };
    for (let i = 0; i < COMETA_PARTICULAS; i += 1) {
      semente[i * 3] = ruido(i + 0.11);
      semente[i * 3 + 1] = ruido(i + 0.37) - 0.5;
      semente[i * 3 + 2] = ruido(i + 0.73) - 0.5;
    }

    /* ------------------------------------------- os aneis (etapa 4) */
    const posMarcas = new Float32Array(3 * 3);
    const marcas = new Float32Array(3 * 3);
    const gMarcas = new BufferGeometry();
    gMarcas.setAttribute("position", new BufferAttribute(posMarcas, 3));
    gMarcas.setAttribute("aMarca", new BufferAttribute(marcas, 3));
    const uMarcas = {
      uDpr: { value: 1 },
      uFio: { value: ANEL_FIO },
      uFolga: { value: ANEL_FOLGA },
      /* O TETO do `gl_PointSize` desta GPU, perguntado ao driver no
         `onCreated` do `Canvas`. O padrão só garante 1 px; na prática um
         desktop dá 255 ou mais e um celular costuma dar 63 a 1024. O pulso
         chega a 30 px de raio, ou seja 66 px de sprite a dpr 1 — colado no
         piso de um Android antigo, e por isso o número é perguntado em vez de
         suposto. */
      uTeto: { value: 64 },
      uCor: { value: cores.laranja },
      uVela: { value: 1 },
      uGamaAlfa: { value: 1 },
    };

    return {
      geoTerra,
      uTerra,
      uAtm,
      defines,
      uCometa,
      uMarcas,
      gMarcas,
      marcas,
      linhaRede,
      linhaNucleo,
      linhaFlash,
      gFlash,
      pts,
      n,
      gCometa,
      posCometa,
      pesoCometa,
      semente,
    };
  }, [leve]);

  /* A PONTE: o laço do 2D passa a ter como desenhar esta cena. Registrada em
     efeito porque é um fato de ciclo de vida — ao desmontar, o 2D volta a
     pintar tudo sozinho, e é isso que faz o fallback e a volta para o celular
     não terem código próprio. */
  useEffect(() => {
    const atual = cena();
    atual.avanca = avanca;
    atual.marcos.montou = performance.now();
    return () => {
      atual.avanca = null;
      atual.pronto = false;
      atual.nasceu = 0;
      atual.espia3d = null;
    };
  }, [avanca]);

  useEffect(
    () => () => {
      cena3d.geoTerra?.dispose();
      cena3d.linhaRede.geometry.dispose();
      cena3d.linhaRede.material.dispose();
      cena3d.linhaNucleo.geometry.dispose();
      cena3d.linhaNucleo.material.dispose();
      cena3d.linhaFlash.geometry.dispose();
      cena3d.linhaFlash.material.dispose();
      cena3d.gCometa.dispose();
      cena3d.gMarcas.dispose();
    },
    [cena3d],
  );

  const escala = useRef(0);
  /** A última gama de alfa aplicada (ver `GAMA_SRGB`). */
  const gama = useRef(-1);
  /** A última "vela" aplicada: 1 fora do mergulho, 0 no fundo dele. */
  const vela = useRef(1);
  const cidade = useRef(-1);
  const quadros = useRef(0);
  const tela = useRef(0);

  /* O MODO CINEMA. `cineM` é o lado do canvas enquanto ele dura (0 = fora),
     `cineBase` o lado da caixa do globo no instante em que ele começou, e
     `cineAlvo` o centro de destino em coordenadas dessa caixa. Os três são
     medidos UMA vez, na entrada: medir por quadro leria o layout no meio do
     quadro e pagaria um reflow síncrono sessenta vezes por segundo. */
  /** O realce do país sob o ponteiro, perseguido em ~200 ms. */
  const hoverK = useRef(0);
  /** O sol, reusado: um `Vector3` novo por quadro é lixo por quadro. */
  const solDir = useRef(new Vector3(1, 0.31, 0).normalize());
  const solCru = useRef<[number, number, number]>([1, 0, 0]);

  /** O último aviso de cidade dado ao compositor, para não repetir. */
  const naCidade = useRef(false);

  const cineM = useRef(0);
  const cineBase = useRef(0);
  const cineAlvo = useRef<[number, number]>([0, 0]);

  /* A câmera e o `gl` vêm do ARGUMENTO do `useFrame`, não de `useThree`: os
     dois são objetos que este laço MUTA, e mutar o retorno de um hook é o que o
     compilador do React proíbe — com razão, porque ele guarda esse retorno
     entre renders. Pelo argumento, o objeto é o do quadro. */
  useFrame((estado, dtQuadro) => {
    const camera = estado.camera as OrthographicCamera;
    const q = cena();
    const g = grupo.current;
    const rede3d = redeNo.current;
    const flash3d = flashNo.current;
    const cometa3d = cometaNo.current;
    const marcas3d = marcasNo.current;
    if (!g || !rede3d || !flash3d || !cometa3d || !marcas3d) return;

    /* ------------------------------------------- a câmera do quadro

       DUAS CÂMERAS, E O MERGULHO MANDA QUANDO EXISTE. Fora da parada em São
       Paulo valem `yaw`, `pitch` e `escala` do voo — os mesmos três números que
       o `desenha()` do canvas 2D acabou de usar, e é essa igualdade que mantém
       os pinos colados na esfera. Durante os 17,7 s de São Paulo, o enquadre
       vem de `enquadraSP`: rotação E TRANSLAÇÃO.

       A translação é o que o roteiro não previa e sem a qual a cena fica preta
       (está medido em `mergulhoSP.ts`): o grupo gira em torno do CENTRO DA
       TERRA, então tombá-lo 55° leva São Paulo 6.115 km para fora do quadro —
       em zoom 34.000, onde o disco mostra 375 m, são dezesseis mil larguras de
       tela. `position` devolve a torre ao meio do disco, e o resultado é uma
       órbita em volta DELA — agora em volta do MEIO do prédio, porque na fase
       `fachada` o alvo sobe 130 m (ver `alturaAlvo`). */
    const mergulho = q.sp.ativo;
    const zoom = mergulho ? q.sp.zoom : q.escala;
    if (mergulho) {
      g.rotation.set(q.sp.pitch, q.sp.yaw, 0);
      g.position.set(q.sp.x, q.sp.y, 0);
    } else {
      g.rotation.set(q.pitch, q.yaw, 0);
      g.position.set(0, 0, 0);
    }

    /* ------------------------------------------------ O MODO CINEMA

       O PLANETA CRESCE SEM O BUFFER DE DESENHO SER REALOCADO POR QUADRO.

       O caminho óbvio — animar a largura da caixa — é o errado: o r3f observa
       essa caixa e chama `setSize` a cada mudança, e `setSize` realoca o
       framebuffer E todos os alvos de render do compositor. Numa rampa de ~1 s
       a 60 fps isso são duzentas realocações, e cada uma é uma pausa de driver.

       O que se faz aqui é o contrário: no primeiro quadro de cinema a caixa
       salta DE UMA VEZ para o tamanho final (uma única `setSize`, feita pelo
       r3f como sempre) e o crescimento vira CÂMERA. Com a ortográfica de
       frustum ±1, multiplicar `zoom` por `k = aparente/final` faz a borda da
       vigia cair exatamente em `aparente/2` px do centro — ou seja, o disco
       desenhado tem o tamanho da rampa dentro de um canvas que já é o maior.
       Durante a rampa a cena está SUPERAMOSTRADA (desenhada em mais pixels do
       que ocupa), que é o melhor defeito possível; no fim ela é 1:1.

       O deslocamento para o meio da janela é `transform: translate`, que não
       muda a caixa de layout e portanto não acorda o observador de tamanho.

       NADA DE TEXTO MORA NESTE CANVAS, e é por isso que escalar por câmera é
       legítimo aqui e não seria numa caixa com rótulos: a rampa só começa em
       zoom 60, quando pinos e rótulos já foram embora há muito. */
    /* A CAIXA DE FORA, não a de dentro. O r3f monta DOIS divs em volta do
       canvas: o de fora leva a classe e o estilo que esta componente passa
       (é ele o .globe-tres, e é dele o recorte circular e um overflow
       hidden que o próprio r3f escreve inline), e o de dentro é 100%×100%
       e é o que o observador de tamanho mede. Estilar o de dentro — que foi
       o que a primeira versão fez — crescia o canvas por baixo de um
       recorte que continuava do tamanho antigo: a cidade aparecia cortada
       em dois lados retos, que foi exatamente o que a medição mostrou. */
    const divCine = estado.gl.domElement.closest(".globe-tres") as HTMLElement | null;
    if (divCine) {
      if (q.cine > 0 && cineM.current === 0) {
        const caixa = divCine.parentElement as HTMLElement | null;
        const base = caixa?.clientWidth ?? 0;
        if (caixa && base > 0) {
          /* O TETO É A JANELA, não um número de arte: 78% da largura e a altura
             menos 130 px (o cabeçalho de 65 e um respiro igual embaixo). Quem
             manda quase sempre é a altura — a 1440×900 dá 770 contra os 634 de
             repouso, 21% maior. */
          /* O TETO DO CRESCIMENTO É A BANDA ABAIXO DA BARRA, e não a
             janela inteira menos um número redondo.

             A primeira versão usava `innerHeight - 130`, e isso parecia
             generoso até a medição numa janela de laptop: a 1528x732 o
             globo em repouso já é `min(44vw, 100svh - 140)` = 592 px, e o
             teto dava 602. O disco crescia DEZ PIXELS — 1,7% — e o dono
             leu exatamente o que estava acontecendo: só o mapa dava zoom.
             Numa janela alta o número enganava, porque lá o teto subia
             junto e a diferença ficava grande.

             Agora a conta é geométrica: a barra ocupa os primeiros 65 px,
             sobra a banda de `innerHeight - 65`, e o disco usa essa banda
             inteira menos 18 px de respiro em cima e embaixo. A 1528x732
             isso dá 631 (+6,6%); a 1440x900, 799 (+26%); a 1920x1080, 979
             (+16%). O crescimento deixa de depender de a janela ter sobra
             vertical acidental e passa a ser o maior disco que cabe.

             E o que carrega a leitura não é mais só ele: desde esta
             correção a CAIXA INTEIRA do globo viaja (ver abaixo), então o
             que o olho segue é o disco atravessando a tela. */
          const BARRA = 65;
          const RESPIRO = 18;
          const M = Math.round(
            Math.min(
              window.innerWidth * 0.82,
              window.innerHeight - BARRA - RESPIRO * 2,
            ),
          );
          cineBase.current = base;
          cineM.current = Math.max(base, M);
          const rc = caixa.getBoundingClientRect();
          /* O destino é o meio da BANDA, não o meio da janela: com a barra
             ocupando 65 px no topo, centrar na janela empurraria o disco
             para debaixo dela. */
          cineAlvo.current = [
            window.innerWidth / 2 - rc.left,
            BARRA + (window.innerHeight - BARRA) / 2 - rc.top,
          ];
          /* O CANTO SUPERIOR ESQUERDO NÃO PODE SE MEXER, e isto é CLS.

             A instabilidade de layout conta um elemento quando o PONTO DE
             PARTIDA do retângulo dele muda entre dois quadros — e ignora
             deslocamento por `transform`, que não é layout. Crescer a caixa
             a partir do canto, portanto, não conta; recolocá-la, sim.

             A primeira versão punha `left`/`top` em −68 px para manter o
             centro no lugar, e o observador registrou 0,0149 de CLS numa
             página que tinha zero desde o primeiro dia. Agora o canto fica
             onde está, a caixa cresce para a direita e para baixo, e TODO o
             recentramento — inclusive os −68 px — vive no `transform`.

             O resultado na tela é o mesmo pixel; o que muda é de que lado
             da fronteira entre layout e composição a conta acontece. */
          divCine.style.inset = "auto";
          divCine.style.left = "0px";
          divCine.style.top = "0px";
          divCine.style.width = cineM.current + "px";
          divCine.style.height = cineM.current + "px";
        }
      } else if (q.cine === 0 && q.mergulho === 0 && cineM.current !== 0) {
        cineM.current = 0;
        /* A ORDEM IMPORTA: inset é atalho das quatro bordas, então limpar
           left e top DEPOIS de escrevê-lo deixa right e bottom órfãos e a
           caixa ancorada pelo canto errado — foi o que a primeira medição
           mostrou no estilo que sobrou. Limpa-se tudo primeiro, escreve-se o
           atalho por último. */
        divCine.style.width = "";
        divCine.style.height = "";
        divCine.style.transform = "";
        divCine.style.inset = "0";
        /* E a caixa do globo volta para o lugar dela. */
        const caixaFora = divCine.parentElement as HTMLElement | null;
        if (caixaFora) caixaFora.style.transform = "";
        q.cineLado = 0;
        q.cineX = 0;
        q.cineY = 0;
      }
    }
    let kCine = 1;
    if (cineM.current > 0 && divCine) {
      const base = cineBase.current;
      const M = cineM.current;
      /* O CRESCIMENTO É DO MERGULHO, A VIAGEM É DO CINE.

         Na fase `chegada` o zoom está parado, logo `mergulho` vale zero e
         `aparente` vale `base`: o disco atravessa a tela do tamanho que
         sempre teve, inteiro. Só quando a descida começa é que ele cresce
         — e aí o texto já saiu e as camadas CSS do planeta já estão
         apagando pela mesma variável. */
      const aparente = base + (M - base) * q.mergulho;
      /* DUAS RAMPAS, E NÃO UMA: o tamanho sobe desde o começo, a POSIÇÃO só
         depois de 35%.

         O halo, o oceano e o limbo do planeta em repouso são CSS, moram na
         caixa do globo e não acompanham esta caixa — eles apagam com a
         mesma variável, mas no lugar onde sempre estiveram. Movendo a cena
         3D desde o primeiro quadro, havia um trecho em que o disco escuro
         do planeta ainda estava aceso de um lado e o mapa já tinha saído do
         centro dele pelo outro: dois planetas na tela. Medido na captura de
         meia-rampa.

         Era esse o remendo: adiar o deslocamento do canvas 3D para depois
         de o CSS ter apagado. Ele resolvia os dois planetas e criava outro
         defeito, que é o que o dono viu — durante a rampa o planeta se
         dissolvia PARADO de um lado e a cidade aparecia do outro, de modo
         que nada nunca VIAJAVA. Lido de fora, isso é um mapa dando zoom,
         que foi a palavra dele.

         AGORA QUEM VIAJA É A CAIXA DO GLOBO INTEIRA. O halo, o oceano, o
         fio de atmosfera, a marca d'água, o limbo e o canvas 2D são todos
         filhos de `.hero-globo`; uma translação nela leva os seis junto com
         a cena 3D, e o que atravessa a tela é o DISCO, não uma camada dele.
         Eles continuam apagando no caminho — a cena 3D cresce além deles e
         precisa ficar sozinha no fim —, mas apagam VIAJANDO.

         Nenhum texto é escalado por isto: a translação não tem escala, e a
         rampa só começa em zoom 60, quando pinos e rótulos já se foram.
         E translação é COMPOSIÇÃO, não layout: o CLS continua sendo zero
         pela mesma razão de antes. */
      /* A viagem é `cine` DIRETO, sem janela: a fase inteira da chegada é
         a viagem, e a curva dela já é um smoothstep em `linhaSP`. Pôr uma
         segunda janela aqui seria amassar a curva duas vezes. */
      const mv = q.cine;
      const cx = base / 2 + (cineAlvo.current[0] - base / 2) * mv;
      const cy = base / 2 + (cineAlvo.current[1] - base / 2) * mv;
      const caixaGlobo = divCine.parentElement as HTMLElement | null;
      if (caixaGlobo) {
        caixaGlobo.style.transform =
          "translate(" +
          (cx - base / 2).toFixed(1) +
          "px," +
          (cy - base / 2).toFixed(1) +
          "px)";
      }
      /* A caixa do 3D nasce no canto (0,0) com lado M dentro de uma caixa
         de lado `base`: centrar uma na outra é uma constante, e é tudo o
         que resta para ela fazer agora que o pai viaja. */
      divCine.style.transform =
        "translate(" +
        ((base - M) / 2).toFixed(1) +
        "px," +
        ((base - M) / 2).toFixed(1) +
        "px)";
      kCine = aparente / M;
      /* O disco aparente, para quem trata o ponteiro (ver `cena.cineLado`).

         O CENTRO É `base/2`, E NÃO `cx`: o ponteiro mede a posição contra o
         retângulo da caixa do globo, e `getBoundingClientRect` já inclui a
         translação que esta caixa acabou de receber. Publicar `cx` (que é o
         centro em coordenadas da caixa PARADA) contaria a viagem duas
         vezes, e o arraste no cinema erraria o disco por até 320 px. A
         caixa do 3D está centrada na do globo, e o disco no meio do 3D. */
      q.cineLado = aparente;
      q.cineX = base / 2;
      q.cineY = base / 2;
    }

    /* O ZOOM pela `zoom` da câmera ortográfica, que é precisamente o que a
       matriz do canvas 2D faz: com o frustum em ±1, `zoom = Z` recorta o
       frustum para ±1/Z, e um ponto em `x₁` cai em `R + Z·R·x₁` — a conta do
       2D, sem um fator de ajuste. `updateProjectionMatrix` só quando muda:
       durante o pouso a escala é constante por 1,8 s.

       `kCine` é o único fator que já existiu nesta linha, e ele vale 1 fora do
       cinema — a igualdade com o 2D que mantém os pinos colados continua exata
       em todo quadro em que há pino para colar. */
    const zoomCam = zoom * kCine;
    if (zoomCam !== escala.current) {
      escala.current = zoomCam;
      camera.zoom = zoomCam;
      camera.updateProjectionMatrix();
      /* `grao` = Z^0,6: o ponto cresce por MENOS que a escala, então os vãos
         entre eles ABREM e aproximar REVELA a nuvem em vez de só ampliá-la. É
         a mesma curva do canvas 2D, escrita do outro lado da conta. */
      const grao = Math.pow(zoomCam, 0.6);
      const mt = terra.current?.material as ShaderMaterial | undefined;
      const mc = cometa3d.material as ShaderMaterial;
      if (mt) mt.uniforms.uGrao.value = grao;
      mc.uniforms.uGrao.value = grao;
      /* A atmosfera precisa do zoom para saber ONDE fica a borda da vigia. */
      const ma = esferaNo.current?.material as ShaderMaterial | undefined;
      if (ma) ma.uniforms.uZoom.value = zoomCam;
    }

    /* ------------------------------------------- o planeta cede a vez

       As quatro camadas do globo — os pontos de terra, os dois fios dos arcos,
       o cometa e a atmosfera — desvanecem por `pontos`, que `mergulhoSP`
       deriva da ESCALA e não do tempo. Por isso elas somem na descida e voltam
       na subida no MESMO zoom, sem uma segunda tabela de instantes e sem o
       degrau clássico de "apagou num momento e acendeu noutro".

       E somem porque TÊM de sumir: a espiral de Fibonacci da terra tem 1,4° de
       passo, ou seja 156 km entre vizinhos. Em zoom 14 esse passo já mede 108
       px — meia dúzia de pontos soltos no disco, que é constelação e não
       planeta. É nessa faixa que eles dão lugar ao chão de verdade. */
    /* A GAMA DO ALFA (ver `GAMA_SRGB`), escrita quando o compositor entra ou
       sai. Daqui e não de um efeito: são os MESMOS materiais que este laço
       muta, e tocá-los nos dois lugares é o que o compilador do React proíbe —
       com razão, porque a ordem entre efeito e quadro não é garantida. */
    const gamaAlvo = composto ? GAMA_SRGB : 1;
    if (gamaAlvo !== gama.current) {
      gama.current = gamaAlvo;
      const mt = terra.current?.material as ShaderMaterial | undefined;
      const ma = esferaNo.current?.material as ShaderMaterial | undefined;
      if (mt) mt.uniforms.uGamaAlfa.value = gamaAlvo;
      if (ma) ma.uniforms.uGamaAlfa.value = gamaAlvo;
      (cometa3d.material as ShaderMaterial).uniforms.uGamaAlfa.value = gamaAlvo;
      (marcas3d.material as ShaderMaterial).uniforms.uGamaAlfa.value = gamaAlvo;
    }

    const velaGlobo = mergulho ? q.sp.pontos : 1;
    if (velaGlobo !== vela.current) {
      vela.current = velaGlobo;
      const mt = terra.current?.material as ShaderMaterial | undefined;
      if (mt) mt.uniforms.uVela.value = velaGlobo;
      (cometa3d.material as ShaderMaterial).uniforms.uVela.value = velaGlobo;
      const ma = esferaNo.current?.material as ShaderMaterial | undefined;
      if (ma) ma.uniforms.uVela.value = velaGlobo;
      (rede3d.material as LineMaterial).opacity = REDE_ALFA * velaGlobo;
      const mn = nucleoNo.current?.material as LineMaterial | undefined;
      if (mn) mn.opacity = NUCLEO_ALFA * velaGlobo;
      (marcas3d.material as ShaderMaterial).uniforms.uVela.value = velaGlobo;
      rede3d.visible = velaGlobo > 0.004;
      if (nucleoNo.current) {
        nucleoNo.current.visible = !leve && velaGlobo > 0.004;
      }
    }

    /* O PAÍS DA VEZ: um `uniform`, não um buffer reescrito. */
    if (q.cidade !== cidade.current) {
      cidade.current = q.cidade;
      const mt = terra.current?.material as ShaderMaterial | undefined;
      if (mt) mt.uniforms.uAtivo.value = q.cidade;
      montaFlash(q, cena3d, flash3d);
    }

    /* A RESOLUÇÃO das linhas de espessura em pixel. Só na mudança de tamanho —
       é a única coisa aqui que depende da caixa. */
    if (estado.size.width !== tela.current) {
      tela.current = estado.size.width;
      const mr = rede3d.material as LineMaterial;
      const mf = flash3d.material as LineMaterial;
      mr.resolution.set(estado.size.width, estado.size.height);
      mf.resolution.set(estado.size.width, estado.size.height);
      const mn = nucleoNo.current?.material as LineMaterial | undefined;
      mn?.resolution.set(estado.size.width, estado.size.height);
      const mt = terra.current?.material as ShaderMaterial | undefined;
      const mc = cometa3d.material as ShaderMaterial;
      if (mt) mt.uniforms.uDpr.value = estado.viewport.dpr;
      mc.uniforms.uDpr.value = estado.viewport.dpr;
      const mm = marcas3d.material as ShaderMaterial;
      mm.uniforms.uDpr.value = estado.viewport.dpr;
      mm.uniforms.uTeto.value = TETO_SPRITE.valor;
    }

    /* O FLASH da chegada à Europa: 1 s de laranja cheio nas duas pernas da
       cidade da vez, e só no POUSO. */
    const ativo = q.codigos[q.cidade] ?? "";
    const aceso =
      EUROPEUS.has(ativo) && q.fase === "pouso" && q.msFase < FLASH_MS
        ? 1 - q.msFase / FLASH_MS
        : 0;
    (flash3d.material as LineMaterial).opacity = 0.7 * aceso;
    flash3d.visible = aceso > 0.004;

    /* ------------------------------------------ O PLANETA ESTÁ VIVO

       O SOL, O RELÓGIO E O REALCE DO PAÍS. Três uniformes escritos por
       quadro no material da terra, e nenhum objeto novo: o terminador, as
       luzes de cidade e o hover moram todos no shader que já desenha os
       5.458 pontos.

       O sol dá UMA VOLTA EM 150 s, e a volta é em volta do eixo Y da
       esfera NÃO girada — ou seja da geografia, não da tela. É por isso
       que o terminador atravessa os continentes mesmo com o voo parado num
       pouso, e é por isso que ele não depende do voo para existir. A
       inclinação fixa de 0,31 em Y tira o terminador de cima dos polos: um
       terminador exatamente meridiano lê como uma fatia cortada, não como
       um planeta. */
    const mTerra = terra.current?.material as ShaderMaterial | undefined;
    if (mTerra) {
      solXYZ(q.tempo, solCru.current);
      const d = solDir.current;
      d.set(solCru.current[0], solCru.current[1], solCru.current[2]);
      mTerra.uniforms.uSol.value = d;
      mTerra.uniforms.uTempo.value = q.tempo;

      /* As nuvens leem O MESMO sol — e tinham de ler: duas direções de luz
         num planeta só é a definição de um quadro que não fecha. A deriva
         delas é em UV, no sentido contrário, e a 0,2°/s contra os 2,4°/s do
         sol: elas andam, mas o terminador passa por cima delas. */

      /* O HOVER SOBE E DESCE EM ~200 ms. Perseguição exponencial, a mesma
         do cursor: o índice muda num quadro, o realce leva um quinto de
         segundo — e é essa diferença que faz o país parecer responder em
         vez de piscar. */
      const alvoHover = q.hover >= 0 ? 1 : 0;
      const kh = 1 - Math.exp(-Math.min(0.1, dtQuadro) / 0.2);
      hoverK.current += (alvoHover - hoverK.current) * kh;
      if (q.hover >= 0) mTerra.uniforms.uHover.value = q.hover;
      mTerra.uniforms.uHoverK.value = hoverK.current;
    }

    desenhaCometa(q, cena3d, cometa3d);
    desenhaMarcas(q, marcas3d, cena3d.marcas);

    /* A cidade, em degraus de 1/64 — e a escala, em degraus de 1/16 de nat
       (ver `cidadeSP`). */
    const alvoSP = mergulho
      ? {
          mapa: q.sp.mapa,
          predios: q.sp.predios,
          logo: q.sp.logo,
          detalhe: q.sp.detalhe,
          fachada: q.sp.fachada,
          zoomLog: Math.log(q.sp.zoom),
        }
      : ZERO_SP;
    const u = ultimaSP.current;
    if (
      Math.abs(alvoSP.mapa - u.mapa) > DEGRAU_SP ||
      Math.abs(alvoSP.predios - u.predios) > DEGRAU_SP ||
      Math.abs(alvoSP.logo - u.logo) > DEGRAU_SP ||
      Math.abs(alvoSP.detalhe - u.detalhe) > DEGRAU_SP ||
      Math.abs(alvoSP.fachada - u.fachada) > DEGRAU_SP ||
      /* A escala só vale render ENQUANTO O DETALHE DE PERTO EXISTE: fora da
         fase `fachada` ninguém lê o `zoom` (os postes nem são montados), e
         deixar o degrau de escala disparar sozinho poria ~90 renders de React
         no mergulho inteiro em troca de nada. Os dois lados do `||` olham o
         sinal — o alvo e o último publicado —, senão a última escala do
         retrato ficaria congelada quando ele se apaga. */
      ((alvoSP.fachada > 0 || u.fachada > 0) &&
        Math.abs(alvoSP.zoomLog - u.zoomLog) > DEGRAU_SP_LN) ||
      (alvoSP.mapa === 0) !== (u.mapa === 0)
    ) {
      ultimaSP.current = alvoSP;
      setCidadeSP(alvoSP);
    }

    /* O AVISO DO ANTISSERRILHAMENTO sobe junto, pelo mesmo degrau: o compositor
       recompilar a cadeia de efeitos quando a lista muda, e isso é caro o
       bastante para não poder depender de um número contínuo. Duas vezes por
       mergulho, na entrada e na saída do mapa. */
    const dentro = alvoSP.mapa > 0.5;
    if (dentro !== naCidade.current) {
      naCidade.current = dentro;
      aoCidade(dentro);
    }

    /* AS MATRIZES, ATUALIZADAS À MÃO — e só então os pinos.

       O `useFrame` roda ANTES do `gl.render`, e é o `render` que normalmente
       recompõe `matrixWorld` e `matrixWorldInverse`. Posicionar os pinos sem
       isto seria usar a matriz do quadro ANTERIOR: o atraso de 16,7 ms que a
       etapa 1 evitou ao trocar `invalidate()` por `advance()`, reintroduzido
       pela porta dos fundos. Duas composições de 4×4 por quadro. */
    g.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    posicionaPinos(q, camera, g);
    rotulaTorre(q);

    q.chamadas = estado.gl.info.render.calls;
    q.pontos = estado.gl.info.render.points;
    q.geometrias = estado.gl.info.memory.geometries;
    q.texturas = estado.gl.info.memory.textures;
    /* As matrizes DE VERDADE, para a conferência pino×esfera (ver `cena.ts`). */
    if (!q.espia3d) q.espia3d = { camera, grupo: g };

    /* O CROSSFADE começa no SEGUNDO quadro: no primeiro o `render` do r3f ainda
       não aconteceu (este callback roda antes dele), e acender a opacidade de
       um canvas que não desenhou nada seria um piscar de preto sobre o planeta
       2D. */
    quadros.current += 1;
    if (quadros.current === 2) {
      aoDesenhar();
      /* A SELEÇÃO DO BRILHO (etapa 5), avisada UMA vez — daqui e não de um
         efeito porque é AQUI que os nós já existem com certeza, e porque tocar
         estes mesmos refs num efeito e mutá-los neste laço é o que o
         compilador do React (com razão) não deixa.

         São os quatro objetos que o pedido nomeia e que vivem nesta cena: o
         cometa (cabeça, rastro e faíscas), os dois anéis do pouso e o fio creme
         por dentro dos arcos. A marca da torre é o quinto, e entra na camada
         por conta própria lá dentro do `SaoPauloCena`. */
      if (!leve) {
        const alvos: Object3D[] = [cometa3d, marcas3d];
        const fio = nucleoNo.current;
        if (fio) alvos.push(fio);
        aoBrilhar(alvos);
      }
    }
  });

  if (!cena3d.geoTerra) return null;

  return (
    <group ref={grupo}>
      {/* A ESFERA, com a atmosfera (etapa 2).

          Ela faz DUAS coisas, e a ordem importa: escreve PROFUNDIDADE — é o que
          esconde o hemisfério de trás, os pontos dele, os arcos dele e o cometa
          quando ele passa por lá — e pinta o fresnel da atmosfera, que vai a
          ZERO no meio do disco. Esse zero é o que mantém o oceano, o halo e a
          MARCA D'ÁGUA (CSS, pintados pelo servidor, debaixo deste canvas)
          aparecendo inteiros pelo canal alfa.

          `transparent: false` de propósito: materiais opacos desenham ANTES dos
          transparentes e com `NoBlending`, ou seja o fragmento substitui o que
          está no buffer. É exatamente o que esta esfera quer — ela é a primeira
          coisa do quadro, e o alfa que ela escreve é o da atmosfera. */}
      <mesh ref={esferaNo}>
        <sphereGeometry
          args={
            leve
              ? [RAIO_ESFERA, ESFERA_SEG_LEVE[0], ESFERA_SEG_LEVE[1]]
              : [RAIO_ESFERA, ESFERA_SEG[0], ESFERA_SEG[1]]
          }
        />
        <shaderMaterial
          vertexShader={atmosferaVert}
          fragmentShader={atmosferaFrag}
          uniforms={cena3d.uAtm}
          defines={cena3d.defines}
        />
      </mesh>

      {/* AS NUVENS, num chunk SÓ DELAS (ver `HeroGlobeNuvens`).

          Elas são desktop puro: o gerador de ruído, os dois shaders e a
          esfera somam ~1,6 kB gzip que o celular baixaria para nunca montar.
          Num import tardio, o celular não os pede — e o que sobra no chunk
          compartilhado é só o que ele de fato usa, que é o terminador dentro
          do shader dos pontos de terra.

          `composto` entra como prop porque a gama do alfa muda quando o
          compositor está de pé (ver GAMA_SRGB), e quem sabe disso é o pai. */}
      {!leve ? <HeroGlobeNuvens composto={composto} /> : null}
      {/* A TERRA FIRME: 5.458 vértices, um `drawcall`.

          `depthWrite: false` e `depthTest: true`: os pontos são TESTADOS contra
          a esfera (é assim que o lado de trás desaparece) mas não escrevem
          profundidade entre si — dois pontos quase coincidentes somam alfa em
          vez de um recortar o outro, que é o que o `fill` do 2D faz. */}
      <points ref={terra} geometry={cena3d.geoTerra}>
        <shaderMaterial
          vertexShader={pontosVert}
          fragmentShader={pontosFrag}
          transparent
          depthWrite={false}
          uniforms={cena3d.uTerra}
        />
      </points>

      {/* OS ARCOS DA REDE (etapa 3), e o flash da chegada à Europa. */}
      <primitive ref={redeNo} object={cena3d.linhaRede} />
      <primitive ref={nucleoNo} object={cena3d.linhaNucleo} />
      <primitive ref={flashNo} object={cena3d.linhaFlash} />

      {/* O ANEL DE ALVO E O PULSO (etapa 4): dois sprites, um `drawcall`.

          Depois dos pontos e dos arcos, antes do cometa: eles são do CHÃO, e o
          cometa passa por cima deles. `depthTest` ligado, como todo o resto —
          um anel na cidade que está do outro lado da bola não aparece. */}
      <points ref={marcasNo} geometry={cena3d.gMarcas} frustumCulled={false}>
        <shaderMaterial
          vertexShader={marcasVert}
          fragmentShader={marcasFrag}
          transparent
          depthWrite={false}
          uniforms={cena3d.uMarcas}
        />
      </points>

      {/* SÃO PAULO, no fundo do mergulho (pedido do dono, 17/10).

          DENTRO do grupo que gira, como irmã dos pontos de terra: a cidade é um
          pedaço da superfície do planeta, não um objeto por cima dele. O
          componente devolve `null` enquanto `mapa` é zero, então fora da parada
          em São Paulo ele não custa um `drawcall` nem um triângulo.

          As visibilidades vêm todas da ESCALA (ver `visibilidades`), e por isso
          a cidade aparece na subida no mesmo zoom em que apareceu na descida.
          Desde 03/11 elas chegam INTEIRAS em toda largura: o celular também
          desce até o retrato da torre (ver `mergulha`, no `HeroGlobe`). O que
          `leve` ainda decide aqui é só o que é orçamento de desenho — o bloom
          e a textura que só ele pede. */}
      <SaoPauloCena
        mapa={cidadeSP.mapa}
        predios={cidadeSP.predios}
        logo={cidadeSP.logo}
        detalhe={cidadeSP.detalhe}
        /* O DETALHE DE PERTO (18/10): 0 em todo o mergulho até 9.200, 1 no
           fundo da fase `fachada`. É o sinal que acende as janelas por vão, a
           caixa de luz do letreiro, a cinta da coroa, as balizas e a vitrine. */
        fachada={cidadeSP.fachada}
        /* A ESCALA, por DEGRAUS de 1/16 de nat (ver `cidadeSP`) e já desfeita
           do logaritmo aqui, para a cena receber a grandeza com que ela pensa.
           Quem a lê são as peças cujo tamanho é em PIXELS e não em metros. */
        zoom={Math.exp(cidadeSP.zoomLog)}
        /* A textura de detalhe (214 kB) é baixada em toda largura desde
           03/11: a câmera do celular passou a ir aos 34.000 da fachada, e sem
           o recorte de 4 km o chão do retrato seria o mapa de 22 km ampliado
           58× — quadrados de cor, não uma cidade. Ela só é pedida quando a
           cena monta, que é depois do LCP e do primeiro gesto. */
        querDetalhe
        /* A marca na fachada é o quinto objeto do bloom da etapa 5. No celular
           não há compositor nenhum, e a camada não é pedida — a placa aparece
           pela própria cor, sem o halo. */
        camadaBrilho={leve ? undefined : CAMADA_BRILHO}
      />

      {/* OS POSTES DAS RUAS, logo depois da cena e dentro do mesmo grupo que
          gira — eles são a continuação dela por outros meios.

          POR QUE UM COMPONENTE SEPARADO e não mais uma malha lá dentro: o
          `SaoPauloCena` é geometria em METROS, construída de dados (o OSM e a
          ficção da torre) e desenhada com cor de vértice; isto aqui é um campo
          de SPRITES em pixels, colhido de uma IMAGEM e desenhado com mistura
          aditiva. São duas naturezas, dois ciclos de vida (a cena nasce com o
          canvas, as lâmpadas nascem quando a textura decodifica) e dois
          orçamentos. Juntá-los só porque ocupam o mesmo lugar no espaço seria
          pagar o acoplamento sem comprar um draw call.

          EM TODA LARGURA desde 03/11, pelo mesmo motivo dos prédios: o
          celular também chega ao retrato da torre, `fachada` sobe lá e a
          textura de detalhe passou a ser baixada — há de onde colher. Só o
          bloom continua desktop: sem compositor, a camada não é pedida. */}
      <SaoPauloLuzes
        fachada={cidadeSP.fachada}
        zoom={Math.exp(cidadeSP.zoomLog)}
        camadaBrilho={leve ? undefined : CAMADA_BRILHO}
      />

      {/* O COMETA (etapa 3): cabeça, rastro e partículas num `Points` só.

          Mistura ADITIVA, e é a única da cena: um rastro luminoso é luz SOMADA
          ao que está atrás, não tinta sobreposta — é por isso que ele brilha
          mais onde os sprites se sobrepõem, logo atrás da cabeça. */}
      <points ref={cometaNo} geometry={cena3d.gCometa} frustumCulled={false}>
        <shaderMaterial
          vertexShader={cometaVert}
          fragmentShader={cometaFrag}
          transparent
          depthWrite={false}
          blending={AdditiveBlending}
          uniforms={cena3d.uCometa}
        />
      </points>
    </group>
  );
}

/** As duas pernas da cidade da vez, para o flash da chegada à Europa. */
function montaFlash(
  q: Cena,
  cena3d: { gFlash: LineSegmentsGeometry; pts: Float32Array; n: number },
  no: LineSegments2,
) {
  const code = q.codigos[q.cidade] ?? "";
  if (!EUROPEUS.has(code)) return;
  const n = cena3d.n;
  const saida = new Float32Array((n - 1) * 2 * 6);
  let k = 0;
  for (let p = 0; p < REDE_PERNAS.length && k < 2; p += 1) {
    if (!REDE_PERNAS[p].includes(code)) continue;
    saida.set(emSegmentos(cena3d.pts, p * n, n), k * (n - 1) * 6);
    k += 1;
  }
  cena3d.gFlash.setPositions(saida);
  no.geometry = cena3d.gFlash;
}

/**
 * O COMETA do quadro: a cabeça na posição da bolinha, o rastro atrás dela e as
 * partículas em volta.
 *
 * Tudo sai do ARCO que o estado compartilhado publica (23 pontos já elevados,
 * remontados pelo 2D uma vez por perna): aqui só se interpola entre dois
 * vértices dele. Nenhum `slerp` por quadro, nenhuma alocação.
 */
/**
 * O ESTADO DAS DUAS FAÍSCAS.
 *
 * No módulo, como o SOBRE dos pinos: é estado de DESENHO, não de cena. E usa
 * Math.random, ao contrário da cidade de São Paulo, de propósito — lá a
 * reprodutibilidade era o requisito (as janelas não podem piscar a cada
 * remontagem), aqui o requisito é o oposto: dois visitantes não precisam ver
 * a mesma faísca, e PRECISAM não ver um padrão.
 */
const FAISCAS = [
  { perna: -1, ultima: -1, t: 0, espera: 1.4 },
  { perna: -1, ultima: -1, t: 0, espera: 4.2 },
];
const FAISCA_RELOGIO = { ultimo: -1 };
const FAISCA_PT: [number, number, number] = [0, 0, 0];

/**
 * As faíscas correm pelo relógio da CENA, não pelo do voo: elas existem
 * durante o pouso, durante o voo e durante a espera, que é a coisa toda. O
 * dt sai da diferença de cena.tempo e tem o mesmo teto de 100 ms do laço —
 * voltar de uma aba oculta não pode teletransportar a faísca.
 */
function desenhaFaiscas(q: Cena, pos: Float32Array, peso: Float32Array) {
  /* NÃO NO CELULAR. Elas não custam draw call (são dois vértices de um Points
     que já é desenhado), mas o pedido do dono é explícito: abaixo de 1024 o
     planeta recebe só o terminador e as luzes de cidade, que moram dentro do
     shader que ele já roda. Dois pontos a mais num quadro de 390 px de largura
     seriam decoração sem lugar para ser vista. */
  if (q.leve) {
    peso[FAISCA_BASE * 3 + 1] = 0;
    peso[(FAISCA_BASE + 1) * 3 + 1] = 0;
    return;
  }
  const dt =
    FAISCA_RELOGIO.ultimo < 0
      ? 0
      : Math.max(0, Math.min(0.1, q.tempo - FAISCA_RELOGIO.ultimo));
  FAISCA_RELOGIO.ultimo = q.tempo;

  for (let i = 0; i < COMETA_FAISCAS; i += 1) {
    const f = FAISCAS[i];
    const o = (FAISCA_BASE + i) * 3;

    if (f.perna < 0) {
      f.espera -= dt;
      if (f.espera > 0) {
        peso[o + 1] = 0;
        continue;
      }
      /* NUNCA A MESMA PERNA DUAS VEZES SEGUIDAS: com sete pernas e sorteio
         livre, uma repetição em cada sete lê como a faísca ter ficado presa
         — e o que se quer afirmar é o contrário, que a rede inteira está
         viva. O desvio para a seguinte custa uma soma. */
      let nova = Math.floor(Math.random() * REDE_PERNAS.length);
      if (nova === f.ultima) nova = (nova + 1) % REDE_PERNAS.length;
      f.perna = nova;
      f.ultima = nova;
      f.t = 0;
    }

    f.t += dt * FAISCA_VEL;
    if (f.t >= 1) {
      f.perna = -1;
      f.espera = 2 + Math.random() * 4;
      peso[o + 1] = 0;
      continue;
    }

    naPerna(f.perna, f.t, FAISCA_PT);
    pos[o] = FAISCA_PT[0];
    pos[o + 1] = FAISCA_PT[1];
    pos[o + 2] = FAISCA_PT[2];
    peso[o] = FAISCA_RAIO;
    /* O seno apaga a faísca nas duas pontas: ela nasce num pino e morre no
       outro sem aparecer nem sumir de uma vez, que é o que a faria ler como
       um defeito de desenho em vez de uma passagem. */
    peso[o + 1] = FAISCA_ALFA * Math.sin(Math.PI * f.t);
    peso[o + 2] = 1;
  }
}

function desenhaCometa(
  q: Cena,
  cena3d: {
    gCometa: BufferGeometry;
    posCometa: Float32Array;
    pesoCometa: Float32Array;
    semente: Float32Array;
  },
  no: Points,
) {
  const pos = cena3d.posCometa;
  const peso = cena3d.pesoCometa;
  const geo = no.geometry;

  const noVoo = q.fase === "voo";

  /* AS FAÍSCAS PRIMEIRO, e fora de qualquer condição do cometa: elas não
     dependem de haver perna montada nem de o rastro estar vivo. */
  desenhaFaiscas(q, pos, peso);

  /* A LUZ NO CHÃO (etapa 4), no vértice 0, e ela é desenhada SEMPRE — o que
     muda é o alfa. Ela não segue o cometa: fica na cidade em que se pousou,
     acende enquanto a câmera está parada ali e apaga quando ela parte. */
  const cidade = alvo(q.codigos[q.cidade] ?? "");
  pos[0] = cidade[0];
  pos[1] = cidade[1];
  pos[2] = cidade[2];
  peso[0] = LUZ_RAIO;
  peso[1] =
    LUZ_ALFA *
    (noVoo
      ? Math.max(0, 1 - q.msFase / LUZ_CAI_MS)
      : Math.min(1, q.msFase / LUZ_SOBE_MS)) *
    (q.mergulhou ? 1 : 0);
  peso[2] = 0;

  /* Sem perna montada (antes do primeiro voo), ou com o rastro já apagado: o
     cometa inteiro sai com alfa zero e o fragmento o descarta. A luz no chão
     continua, e é por isso que isto deixou de ser um `drawRange` curto. */
  const vivo = q.temRastro && (noVoo || q.msFase < RASTRO_SOME_MS);
  if (!vivo) {
    for (let i = COMETA_LUZ; i < FAISCA_BASE; i += 1) peso[i * 3 + 1] = 0;
    geo.setDrawRange(0, COMETA_N);
    (geo.getAttribute("position") as BufferAttribute).needsUpdate = true;
    (geo.getAttribute("aPeso") as BufferAttribute).needsUpdate = true;
    return;
  }

  const cabeca = noVoo ? q.u : 1;
  const vida = noVoo ? 1 : Math.max(0, 1 - q.msFase / RASTRO_SOME_MS);

  /* Um ponto do arco, por interpolação linear entre dois vértices da
     polilinha. A 23 pontos o erro contra o grande círculo é meio pixel. */
  const emU = (u: number, saida: Float32Array, off: number) => {
    const f = Math.max(0, Math.min(1, u)) * (ARCO_PASSOS - 1);
    const i0 = Math.min(ARCO_PASSOS - 1, f | 0);
    const i1 = Math.min(ARCO_PASSOS - 1, i0 + 1);
    const w = f - i0;
    saida[off] = q.arco[i0 * 3] + (q.arco[i1 * 3] - q.arco[i0 * 3]) * w;
    saida[off + 1] =
      q.arco[i0 * 3 + 1] + (q.arco[i1 * 3 + 1] - q.arco[i0 * 3 + 1]) * w;
    saida[off + 2] =
      q.arco[i0 * 3 + 2] + (q.arco[i1 * 3 + 2] - q.arco[i0 * 3 + 2]) * w;
  };

  /* A CABEÇA, EM DOIS SPRITES — o halo e o núcleo.

     É a mesma leitura das Marginais no mapa noturno que o dono aprovou
     (`public/images/sp-noite.webp`): um corpo largo e quente por fora, um fio
     CREME por dentro. Aqui, com mistura aditiva, isso é literalmente uma soma:
     um sprite grande no laranja do rastro a alfa baixo, e em cima dele um
     sprite pequeno no creme da marca a alfa cheio. O resultado satura no meio
     e esfria para a borda, que é como uma luz de verdade se comporta — e é o
     que a ÚNICA bolinha chapada do 2D não tinha jeito de fazer. */
  const halo = COMETA_LUZ * 3;
  const nucleo = (COMETA_LUZ + 1) * 3;
  emU(cabeca, pos, halo);
  peso[halo] = COMETA_RAIO;
  peso[halo + 1] = 0.5 * vida;
  peso[halo + 2] = 0.15;
  pos[nucleo] = pos[halo];
  pos[nucleo + 1] = pos[halo + 1];
  pos[nucleo + 2] = pos[halo + 2];
  peso[nucleo] = COMETA_RAIO * 0.42;
  peso[nucleo + 1] = vida;
  peso[nucleo + 2] = 1;

  /* O RASTRO: 63 pontos sobre o terço de perna atrás da cabeça, com raio e
     alfa caindo até zero. A curva do alfa é quadrática porque a soma dos
     sprites já é linear — com queda linear a cauda ficaria chapada. */
  for (let s = 0; s < COMETA_RASTRO; s += 1) {
    const k = (s + 1) / COMETA_RASTRO;
    const u = cabeca - k * COMETA_COMPRIMENTO;
    const i = (COMETA_LUZ + COMETA_CABECA + s) * 3;
    if (u < 0) {
      peso[i + 1] = 0;
      continue;
    }
    emU(u, pos, i);
    const cai = 1 - k;
    peso[i] = RASTRO_RAIO * (0.45 + 0.55 * cai);
    peso[i + 1] = 0.85 * cai * cai * vida;
    peso[i + 2] = cai * cai;
  }

  /* AS PARTÍCULAS: 32 faíscas com vida curta, sorteadas uma vez e presas ao
     arco por uma fase própria. Elas nascem perto da cabeça, caem para trás e
     somem — e o deslocamento é um empurrão em três eixos, o bastante para não
     virarem uma segunda linha em cima da primeira. */
  /* METADE DAS FAÍSCAS NO CELULAR (etapa 6). As que sobram não somem de vez:
     elas saem com alfa zero e o fragmento as descarta, o que custa um vértice
     e nenhum fragmento — mais barato que mexer no `drawRange` e perder os
     vértices do rastro, que vêm depois delas na ordem. */
  const faiscas = q.leve ? COMETA_PARTICULAS >> 1 : COMETA_PARTICULAS;
  for (let s = 0; s < COMETA_PARTICULAS; s += 1) {
    const i = (COMETA_LUZ + COMETA_CABECA + COMETA_RASTRO + s) * 3;
    if (s >= faiscas) {
      peso[i + 1] = 0;
      continue;
    }
    /* `fase` percorre 0→1 várias vezes ao longo da perna: cada faísca tem o
       seu próprio relógio, deslocado pela semente. */
    const fase = (cabeca * 6 + cena3d.semente[s * 3]) % 1;
    const u = cabeca - fase * COMETA_COMPRIMENTO * 1.3;
    if (u < 0 || fase > 0.9) {
      peso[i + 1] = 0;
      continue;
    }
    emU(u, pos, i);
    const espalha = fase * 0.012;
    pos[i] += cena3d.semente[s * 3 + 1] * espalha;
    pos[i + 1] += cena3d.semente[s * 3 + 2] * espalha;
    pos[i + 2] += (cena3d.semente[s * 3] - 0.5) * espalha;
    const cai = 1 - fase / 0.9;
    peso[i] = 1.6 * cai;
    peso[i + 1] = 0.72 * cai * cai * vida;
    peso[i + 2] = 0.3;
  }

  geo.setDrawRange(0, COMETA_N);
  (geo.getAttribute("position") as BufferAttribute).needsUpdate = true;
  (geo.getAttribute("aPeso") as BufferAttribute).needsUpdate = true;
}

/* --------------------------------------------------------------------------
   ETAPA 4 — OS PINOS E OS RÓTULOS, POSICIONADOS PELA CENA

   Pedido do dono, 17/10: "os pinos e rótulos continuam DOM (legibilidade e
   PT/EN exigem isso), mas passam a ser posicionados PELA CENA 3D: projete o
   ponto da superfície pela câmera 3D e escreva o `transform` no mesmo
   `requestAnimationFrame` em que entrega o quadro — um relógio, zero
   descolamento."

   É o que esta função faz, e a diferença com o que havia antes é sutil e
   importante. O canvas 2D projetava os pinos com a SUA conta (as quatro linhas
   de seno e cosseno do laço) e a esfera 3D era desenhada com a matriz da
   câmera. As duas concordavam — medimos 0,13 px de desvio máximo em 1.400
   amostras —, mas eram DUAS CONTAS. Agora é uma: o mesmo `matrixWorld` do grupo
   e a mesma `projectionMatrix` que acabaram de desenhar os 5.458 pontos põem o
   alfinete no lugar. Não há mais como divergirem, porque não há mais duas.

   AS MATRIZES SÃO ATUALIZADAS À MÃO AQUI, e é por isso que o desvio é zero e
   não "um quadro": o `useFrame` roda ANTES do `gl.render`, e é o `render` que
   normalmente atualiza `matrixWorld` e `matrixWorldInverse`. Sem o
   `updateMatrixWorld` abaixo, os pinos seriam posicionados pela matriz do
   quadro ANTERIOR — exatamente o atraso de 16,7 ms que a etapa 1 evitou ao
   trocar `invalidate()` por `advance()`. Duas composições de 4×4 por quadro é o
   preço, e ele é ridículo perto do que compra.
   -------------------------------------------------------------------------- */

/** Vetor de trabalho da projeção: um só, reusado — zero alocação por quadro. */
const PROJ = new Vector3();

/**
 * A PROFUNDIDADE DO PINO (etapa 4): o mesmo fator de volume dos pontos de
 * terra, `0,62 + 0,38·z₂`.
 *
 * Vale 1 no meio da bola e 0,62 no limbo, e multiplica o TAMANHO do ponto (por
 * `--pino-vol`, em CSS) e a OPACIDADE do alfinete. Antes da etapa 4 o pino era
 * chapado: do mesmo tamanho no centro e na beira, num planeta cujos pontos já
 * encolhiam. Era o único objeto da cena que não participava do volume.
 */
function volume(z2: number) {
  return 0.62 + 0.38 * z2;
}

function posicionaPinos(q: Cena, camera: OrthographicCamera, grupo: Group) {
  const pinos = q.pinos;
  /* ABAIXO DE 1024 NÃO HÁ PINO: os `CountryTag` existem no DOM mas o nó que os
     embrulha é `hidden lg:block`, e sete caixas de texto não cabem em 370 px
     (quem nomeia o país da vez lá é a `StageStatus`). Escrever `transform` em
     nós dentro de um `display: none` é trabalho que nunca vira pixel. */
  if (q.leve || !pinos.length || !q.lado) return;
  const lado = q.lado;
  const R = lado / 2;
  const MG = grupo.matrixWorld;
  const atual = q.cidade;
  const noPouso = q.fase === "pouso";

  /* ------------------------------- os pinos no mergulho em São Paulo

     Eles somem com os pontos de terra, pela mesma razão e no mesmo zoom: um
     alfinete de cidade sobre um quadro que mostra 910 metros é um alfinete
     apontando para um quarteirão. A EXCEÇÃO é São Paulo, que fica até o chão da
     cidade encher metade da sua opacidade (mapa > 0,5, por volta de zoom 29) —
     é ele que diz ONDE se está chegando enquanto a câmera desce, e entregá-lo
     junto com os outros deixaria a descida sem legenda. Na subida a ordem se
     inverte sozinha, porque as duas visibilidades saem da ESCALA e não do
     tempo. */
  const mergulho = q.sp.ativo;
  const veuPinos = mergulho ? q.sp.pontos : 1;
  /* UMA RAMPA, E NÃO UM DEGRAU, em volta do 0,5 que o pedido fixou. Medido na
     integração: com o corte seco o pino de São Paulo ia de 1 a 0 em UM quadro,
     por volta de zoom 29 — um estalo no meio de uma descida que é toda
     contínua. A faixa de 0,42 a 0,58 de `mapa` é atravessada em ~0,18 s, o que
     dá onze quadros de desvanecimento e mantém o limiar onde ele foi pedido. */
  const veuSP = mergulho ? 1 - suavinha(q.sp.mapa, 0.42, 0.58) : 1;

  for (let j = 0; j < pinos.length; j += 1) {
    const el = pinos[j];
    if (!el) continue;
    const base = alvo(q.codigos[j] ?? "");
    PROJ.set(base[0], base[1], base[2]).applyMatrix4(MG);
    /* `z₂` é a componente z em espaço de MUNDO, e numa cena em que a câmera
       está em +Z sem rotação isso é exatamente o cosseno do ângulo ao centro
       do disco — o mesmo `z₂` do canvas 2D. Lido ANTES de projetar, porque a
       projeção o troca pela profundidade normalizada. */
    const z2 = PROJ.z;
    PROJ.project(camera);
    const px = ((PROJ.x + 1) / 2) * lado;
    const py = ((1 - PROJ.y) / 2) * lado;

    /* O PINO SOME NO LIMBO, e some por opacidade, nunca por `hidden` binário:
       com o giro livre todos cruzam o limbo o tempo todo, e cortar o nó de uma
       vez faria o rótulo PISCAR na borda do disco, sete vezes por volta. */
    const borda = (z2 - 0.05) / 0.25;
    const visivel = z2 <= 0 ? 0 : borda >= 1 ? 1 : borda <= 0 ? 0 : borda;

    /* A VIGIA VALE PARA O DOM TAMBÉM: o canvas corta o que sai do círculo, o
       HTML não é cortado por nada, e no zoom os pinos longe do centro saem do
       disco. E a régua da coluna de texto tira quem está longe do meio — é ela
       que impede um rótulo de 240px de cruzar a borda esquerda do `<h1>`. */
    const rad = Math.hypot(px - R, py - R) / R;
    const naVigia =
      rad >= VIGIA_FORA
        ? 0
        : rad <= VIGIA_DENTRO
          ? 1
          : (VIGIA_FORA - rad) / (VIGIA_FORA - VIGIA_DENTRO);
    const chegou =
      rad <= CHEGOU_DENTRO
        ? 1
        : rad >= CHEGOU_FORA
          ? 0
          : (CHEGOU_FORA - rad) / (CHEGOU_FORA - CHEGOU_DENTRO);

    const foco = q.focos[j] ?? 0;
    const vol = volume(z2);
    const veu =
      q.codigos[j] === CIDADE_MERGULHO ? Math.max(veuPinos, veuSP) : veuPinos;

    /* DUAS OPACIDADES, E É O QUE TORNA O PAÍS CLICÁVEL (ver `.hero-rotulo`).

       O ALFINETE obedece só à geometria — hemisfério, vigia, volume — e a um
       PISO: longe do meio do disco ele desvanece até `PISO_PONTO` e para ali,
       em vez de sumir. É um ponto de 6 px: ele não briga com o `<h1>` e não
       polui o planeta, e é o que dá ao visitante um alvo para escolher o país.
       O RÓTULO, que é a caixa de texto capaz de invadir a coluna do título,
       continua com a régua inteira. */
    const texto = chegou * (q.rotulos + (1 - q.rotulos) * foco);
    const efetiva =
      Math.min(visivel, naVigia) *
      Math.max(chegou, PISO_PONTO) *
      /* A queda de volume entra NA OPACIDADE junto com o tamanho: no limbo o
         pino não é só menor, é mais fraco — é esse par que o olho lê como
         curvatura, e é o mesmo par que os 5.458 pontos de terra usam. */
      vol *
      veu;

    /* Apagado é apagado: sem transform, sem variável, sem opacidade. No fundo
       do mergulho a projeção devolve coordenadas de milhares de pixels (o disco
       mostra 910 m), e escrever isso num nó que ninguém vê é pagar invalidação
       de estilo por quadro para não desenhar nada. */
    if (efetiva <= 0.004) {
      if (!el.hidden) el.hidden = true;
      continue;
    }
    el.hidden = false;
    /* O PAÍS SOB O PONTEIRO VAI A PLENO (pedido do dono, 17/10). O
       alfinete sobe na hora — um alvo de 30 px que responde devagar lê
       como atraso, não como suavidade —, e quem suaviza é o RÓTULO, pela
       transição de 300 ms que ele já tem. */
    const sobre = j === q.hover;
    const op = sobre ? 1 : efetiva;
    el.style.opacity = op >= 0.999 ? "" : op.toFixed(3);
    /* A opacidade do rótulo é RELATIVA à do alfinete (o CSS a multiplica pela
       herdada), então o que se escreve aqui é só o que FALTA. */
    el.style.setProperty(
      "--rotulo-op",
      sobre
        ? "1"
        : (efetiva > 0.001 ? Math.min(1, texto / efetiva) : 0).toFixed(3),
    );
    el.style.transform = `translate3d(${(px - q.repousoX[j]).toFixed(1)}px, ${(py - q.repousoY[j]).toFixed(1)}px, 0)`;
    /* `--pino-vol` é lido só pelo PONTO (ver `.hero-ponto`, em `hero.css`): o
       rótulo não escala, porque um texto que encolhe perto do limbo é um texto
       que se lê pior. Arredondado a três casas para não invalidar estilo por
       um milésimo que ninguém vê. */
    el.style.setProperty("--pino-vol", vol.toFixed(3));

    /* O DESTAQUE do rótulo da cidade em que se pousou, escrito só na VIRADA:
       tocar o `classList` 60 vezes por segundo paga invalidação de estilo de
       graça. */
    const destaque = noPouso && j === atual;
    if (q.destacado[j] !== (destaque ? 1 : 0)) {
      q.destacado[j] = destaque ? 1 : 0;
      el.classList.toggle("hero-pino--foco", destaque);
    }

    /* A posição projetada volta para o estado compartilhado: é dela que saem o
       anel de alvo e o pulso, logo abaixo, e é ela que a medição no navegador
       compara com a esfera. */
    q.telaPinos[j * 3] = px;
    q.telaPinos[j * 3 + 1] = py;
    q.telaPinos[j * 3 + 2] = z2;
  }

  /* A CLASSE DO HOVER, só na virada (ver `SOBRE`). Ela é quem levanta o
     rótulo 2 px — e o levantamento é CSS, com transição própria, porque
     dois pixels escritos por quadro seriam dois pixels de invalidação de
     estilo por quadro para não se mexer. */
  if (SOBRE.indice !== q.hover) {
    const antes = pinos[SOBRE.indice];
    if (antes) antes.classList.remove("hero-pino--sobre");
    const agora = pinos[q.hover];
    if (agora) agora.classList.add("hero-pino--sobre");
    SOBRE.indice = q.hover;
  }
}

/** Smoothstep entre dois limites — a mesma curva da casa. */
function suavinha(x: number, a: number, b: number) {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/**
 * O PISO do alfinete: quanto do ponto sobra quando a régua da coluna de texto
 * manda o rótulo embora.
 *
 * 0,38 é medido contra o fundo: o ponto é creme a 60% de alfa no país inativo,
 * e a 0,38 disso ele fica em 23% sobre o oceano do globo — visível quando se
 * procura, invisível quando se lê o título. Abaixo de ~0,25 ele some de
 * verdade e o país volta a não ter alvo; acima de ~0,55 os sete pontos
 * aparecem com o mesmo peso e o planeta perde o foco que o voo está afirmando.
 */
const PISO_PONTO = 0.38;

/**
 * O ÚLTIMO pino que estava sob o ponteiro.
 *
 * Mora no módulo, e não no contrato, porque é estado de DESENHO e não de
 * cena: serve só para tocar o `classList` na virada em vez de sessenta
 * vezes por segundo. `cena.hover` continua sendo a verdade.
 */
const SOBRE = { indice: -1 };

/** Onde o rótulo da torre fica, em px de tela a partir do centro do disco. */
const ROTULO_TORRE_X = 76;
const ROTULO_TORRE_Y = -44;
/**
 * QUANTO O RÓTULO SE AFASTA NO RETRATO DA TORRE (fase `fachada`, 18/10).
 *
 * Os 76/−44 de cima foram medidos para a torre de 58 px de altura e 40 de
 * fachada da contemplação: ali o rótulo nasce encostado no topo do prédio, à
 * direita. No retrato o mesmo prédio ocupa 71% de um disco de 375 m a
 * 0,59 m/px, ou seja ~450 px de altura e ~98 px de fachada, e o centro do disco
 * já não é o pé dele: o alvo subiu 130 m (ver `alturaAlvo` em `mergulhoSP`), de
 * modo que o remate fica 126 m acima do centro — 213 px — e a esquina direita
 * da fachada, a ~50 px do eixo.
 *
 * Então o rótulo sai de perto: +110 px para a direita (186 no total, ~136 px de
 * folga da esquina) e −240 px para cima (−284 no total, 71 px acima do remate e
 * ainda 32 px dentro da meia-altura do disco, que é 316 px a 1440×900).
 *
 * MEDIDO NO OLHO, NÃO NO NAVEGADOR: a tarefa T só liga o fio. Conferir no
 * fundo da fase — o texto tem de ficar legível, fora da fachada e dentro do
 * quadro no cinema, onde o disco cresce para ~799 px.
 */
const ROTULO_FACHADA_X = 110;
const ROTULO_FACHADA_Y = -240;

/**
 * O RÓTULO DE FICÇÃO DA TORRE: acende com a marca e some com ela.
 *
 * A POSIÇÃO É O CENTRO DA CAIXA mais um deslocamento fixo, e isso é exato, não
 * aproximado: enquadraSP existe para manter a TORRE no meio do disco durante a
 * contemplação — é a translação que devolve o alvo ao centro depois de
 * inclinar. O meio do disco É a base da torre em todo quadro da contemplação.
 *
 * O MEIO DO DISCO DEIXOU DE SER O PÉ DA TORRE na fase `fachada`: lá o alvo sobe
 * 130 m para o prédio caber no quadro. A âncora continua exata — ela só mudou
 * de ponto da torre —, e é por isso que o deslocamento tem de acompanhar: ver
 * `ROTULO_FACHADA_X`/`_Y`.
 *
 * +76 e −44 px: na contemplação a torre mede 58 px de altura e 40 de fachada,
 * então o rótulo nasce encostado no topo dela, à direita, sem cobrir a marca.
 * Em px de TELA, não de mundo: é legenda, não geometria.
 *
 * A opacidade só começa a subir quando a marca passa de 0,5 — a régua que o
 * pedido fixou —, para o texto não aparecer junto com um borrão laranja que
 * ainda não se lê como logotipo. E ela NÃO sobe mais no retrato: o rótulo de
 * SIMULAÇÃO é obrigação de honestidade, não ênfase; ele já está inteiro quando
 * a aproximação começa.
 */
function rotulaTorre(q: Cena) {
  const el = q.rotuloSP;
  if (!el) return;
  const aceso = q.sp.ativo ? Math.max(0, (q.sp.logo - 0.5) * 2) : 0;
  if (aceso <= 0.01) {
    if (!el.hidden) el.hidden = true;
    return;
  }
  /* O afastamento é CONTÍNUO em `fachada`, não um salto na troca de fase: o
     rótulo desliza para o canto junto com a aproximação, e volta junto com a
     subida — pelo mesmo sinal, de modo que a ida e a volta usam o mesmo
     caminho sem uma segunda tabela. */
  const f = q.sp.ativo ? q.sp.fachada : 0;
  const x = ROTULO_TORRE_X + ROTULO_FACHADA_X * f;
  const y = ROTULO_TORRE_Y + ROTULO_FACHADA_Y * f;
  el.hidden = false;
  el.style.opacity = aceso.toFixed(3);
  el.style.transform =
    "translate3d(" + x.toFixed(1) + "px, " + y.toFixed(1) + "px, 0)";
}

/* --------------------------------------------------------------------------
   ETAPA 4 — O ANEL DE ALVO E O PULSO, E A LUZ NO CHÃO

   O anel de alvo é o que o Maps põe no ponto que você escolheu: aqui ele marca
   a cidade que a câmera está afirmando, e passa de pino em pino junto com o
   foco. O pulso é o anel que nasce no ponto e se abre uma vez, em 600 ms, na
   chegada. Os dois eram traçados no canvas 2D; com os pinos posicionados pela
   cena, eles vieram junto — ficar para trás significaria o anel desenhado pela
   projeção antiga em volta de um pino posto pela nova.

   DOIS SPRITES, UM `drawcall`. Um anel não cabe no shader de disco do cometa
   (ele é oco), então este `Points` tem fragmento próprio: a distância ao centro
   do sprite contra um raio, com a espessura em px de TELA — um fio de 1,5 px é
   um fio de 1,5 px perto ou longe, que é a escala de fios da página inteira.

   POR QUE NÃO DOM: um anel em CSS cresce por `transform: scale`, e escalar um
   nó com borda engrossa a BORDA junto — um fio de 2 px vira 12 px no fim do
   pulso. Fazer a borda ficar fina pediria animar `width`/`height`, ou seja
   layout 60 vezes por segundo. No sprite a espessura é uma conta no fragmento,
   independente do raio.

   A LUZ NO CHÃO ("um disco emissivo discreto na superfície sob o pino que
   pousou") não precisou de objeto novo: ela é mais UM vértice do `Points` do
   cometa, que já tem o fragmento de disco macio e a mistura aditiva. Emissiva
   de verdade, portanto — soma luz ao que está atrás, como o rastro.
   -------------------------------------------------------------------------- */

/** O código de moeda da cidade que ganha o mergulho. Ver o HeroGlobe. */
const CIDADE_MERGULHO = "BRL";

/** O degrau mínimo que faz a cidade de São Paulo valer um render de React. */
const DEGRAU_SP = 1 / 64;
/**
 * O degrau da ESCALA, em nats: 1/16 de nat são 6,5% de zoom. Ver `cidadeSP`
 * para por que ele é separado e por que é em logaritmo.
 */
const DEGRAU_SP_LN = 1 / 16;
/**
 * O repouso: a cidade apagada, com a escala no fim da contemplação.
 *
 * `zoomLog` em `ZOOM_TORRE` e não em zero porque `Math.exp(0)` daria uma escala
 * de 1, e o padrão da prop `zoom` do `SaoPauloCena` é justamente `ZOOM_TORRE` —
 * os dois lados do fio dizem a mesma coisa quando não há mergulho. Não que
 * importe para o pixel: com `mapa = 0` o componente devolve `null`.
 */
const LN_TORRE_SP = Math.log(ZOOM_TORRE);
const ZERO_SP = {
  mapa: 0,
  predios: 0,
  logo: 0,
  detalhe: 0,
  fachada: 0,
  zoomLog: LN_TORRE_SP,
};

/** Espessura do fio dos dois anéis, em px de CSS. */
const ANEL_FIO = 1.4;
/**
 * O teto de `gl_PointSize` do driver, lido uma vez no `onCreated` do canvas.
 * Num objeto porque ele é descoberto DEPOIS de os uniformes serem criados — e
 * o `useFrame` o copia para o uniforme no primeiro quadro.
 */
const TETO_SPRITE = { valor: 64 };
/** Folga entre o raio do anel e a aresta do sprite, em px de CSS. */
const ANEL_FOLGA = 3;
/** Raio e alfa máximos do pulso. */
const PULSO_RAIO = 26;
const PULSO_ALFA = 0.5;

/**
 * A ONDA DA CHEGADA (pedido do dono, 17/10): um segundo anel, largo e muito
 * fraco, que se abre até o DOBRO do raio do pulso em 900 ms.
 *
 * É o terceiro vértice do mesmo Points dos anéis — zero draw call —, e o que
 * o separa dos outros dois é a LARGURA: aMarca.z multiplica o fio, e só ele
 * o usa. A leitura é a de um pouso: o pulso é o impacto, a onda é o que o
 * chão faz depois.
 *
 * 0,12 de alfa e 900 ms: mais forte que isso e ela compete com o pulso, que
 * é quem anuncia a chegada; mais rápida e ela vira um segundo pulso.
 */
const ONDA_MS = 900;
const ONDA_ALFA = 0.12;

const marcasVert = /* glsl */ `
  attribute vec3 aMarca;    /* raio em px de CSS, alfa, (reservado) */
  uniform float uDpr;
  uniform float uFio;
  uniform float uFolga;
  uniform float uTeto;      /* o maior gl_PointSize que esta GPU aceita */
  uniform float uVela;
  uniform float uGamaAlfa;
  varying float vAnel;
  varying float vMeia;
  varying float vAA;
  varying float vAlfa;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    float sprite = min((aMarca.x + uFolga) * 2.0 * uDpr, uTeto);
    gl_PointSize = sprite;
    /* O raio do anel em unidades do sprite. Se a GPU tiver cortado o tamanho
       (uTeto), isto passa de 0,5 e o anel cai FORA do sprite: ele some, em vez
       de aparecer no raio errado. Some é o defeito honesto. */
    vAnel = (aMarca.x * uDpr) / max(sprite, 1.0);
    /* aMarca.z multiplica a LARGURA do fio, e só a onda o usa (os outros
       dois vértices deixam o campo em zero, que é o buffer recém-nascido). */
    vMeia = (uFio * (1.0 + 2.5 * aMarca.z) * 0.5 * uDpr) / max(sprite, 1.0);
    vAA = 1.0 / max(sprite, 1.0);
    vAlfa = pow(aMarca.y * uVela, uGamaAlfa);
  }
`;

const marcasFrag = /* glsl */ `
  uniform vec3 uCor;
  varying float vAnel;
  varying float vMeia;
  varying float vAA;
  varying float vAlfa;
  void main() {
    float d = abs(length(gl_PointCoord - 0.5) - vAnel);
    float m = 1.0 - smoothstep(vMeia - vAA, vMeia + vAA, d);
    float a = vAlfa * m;
    if (a <= 0.003) discard;
    vec3 c = linearToOutputTexel(vec4(uCor, 1.0)).rgb;
    gl_FragColor = vec4(c, a);
  }
`;

/**
 * Os dois anéis do quadro: o alvo e o pulso, na cidade da vez.
 *
 * Posição: o vetor de base da capital, na SUPERFÍCIE (raio 1) — os anéis são
 * do chão, não do ar; quem voa é o cometa. Fora do pouso eles têm alfa zero e
 * o fragmento os descarta.
 */
function desenhaMarcas(q: Cena, no: Points, marcas: Float32Array) {
  const geo = no.geometry;
  const base = alvo(q.codigos[q.cidade] ?? "");
  const pos = geo.getAttribute("position") as BufferAttribute;
  for (let v = 0; v < 2; v += 1) {
    pos.array[v * 3] = base[0];
    pos.array[v * 3 + 1] = base[1];
    pos.array[v * 3 + 2] = base[2];
  }

  /* O ANEL DE ALVO: nasce com 4 px, CRESCE com a escala e assenta em 22 px de
     tela. É por ele que se LÊ a chegada, e ele acompanha o foco — passa de
     pino em pino num cruza-fade, sem corte. */
  const foco = q.focos[q.cidade] ?? 0;
  marcas[0] = 4 + (ZOOM_ANEL - 4) * q.revela;
  marcas[1] =
    0.3 * foco * Math.min(1, q.revela * 2.5) * (q.revela > 0.002 ? 1 : 0);

  /* O PULSO: uma volta por chegada, com saída rápida e chegada mansa — a mesma
     leitura do resto do palco. `mergulhou` é o que impede o pulso de disparar
     durante o mergulho de entrada: ali a câmera está descendo, não chegando. */
  const pulso =
    q.mergulhou && q.fase === "pouso" && q.msFase < PULSO_MS
      ? q.msFase / PULSO_MS
      : -1;
  if (pulso < 0) {
    marcas[3] = 4;
    marcas[4] = 0;
  } else {
    const e = 1 - (1 - pulso) * (1 - pulso) * (1 - pulso);
    marcas[3] = 4 + PULSO_RAIO * e;
    marcas[4] = PULSO_ALFA * (1 - pulso);
  }

  /* A ONDA. Só no desktop: o sprite dela chega a 118 px a dpr 1, e o teto de
     gl_PointSize de um Android antigo pode ser 64 — lá ela sairia cortada ou
     não sairia, e um anel que às vezes aparece é pior que nenhum. */
  const onda =
    !q.leve && q.mergulhou && q.fase === "pouso" && q.msFase < ONDA_MS
      ? q.msFase / ONDA_MS
      : -1;
  if (onda < 0) {
    marcas[6] = 4;
    marcas[7] = 0;
  } else {
    const e = 1 - (1 - onda) * (1 - onda);
    marcas[6] = 4 + PULSO_RAIO * 2 * e;
    /* O alfa cai ao QUADRADO: um anel que se abre com alfa linear parece
       engrossar no fim, porque a circunferência cresce junto e o olho soma a
       tinta. Ao quadrado ele some enquanto abre, que é o que uma onda faz. */
    marcas[7] = ONDA_ALFA * (1 - onda) * (1 - onda);
  }
  marcas[8] = 1;

  pos.needsUpdate = true;
  (geo.getAttribute("aMarca") as BufferAttribute).needsUpdate = true;
}

/**
 * O CANVAS do planeta 3D.
 *
 * Entra por `next/dynamic` com `ssr: false` (ver `HeroGlobe`), e só depois do
 * LCP. Nasce com `opacity: 0` em cima do canvas 2D, no MESMO enquadramento — e
 * é isso que torna o crossfade de 600 ms invisível: não há transição de câmera
 * nenhuma, os dois desenham o mesmo quadro, e no fim o 2D para de pintar o que
 * o 3D passou a desenhar.
 */
export default function HeroGlobe3D({ leve = false }: { leve?: boolean }) {
  const [vivo, setVivo] = useState(false);
  /** Os objetos que o bloom da etapa 5 ilumina (ver `HeroGlobePos`). */
  const [brilho, setBrilho] = useState<Object3D[]>([]);
  const [naCidade, setNaCidade] = useState(false);

  /* O 2D só larga a terra quando o 3D já está CHEIO. Durante os 600 ms os dois
     pintam — e podem, porque pintam a mesma geometria no mesmo pixel: o que se
     vê é um ponto ficando mais nítido, não dois planetas. */
  useEffect(() => {
    if (!vivo) return;
    const t = window.setTimeout(() => {
      cena().pronto = true;
    }, FADE_MS);
    return () => window.clearTimeout(t);
  }, [vivo]);

  return (
    <Canvas
      className={vivo ? "globe-tres globe-tres--vivo" : "globe-tres"}
      /* `position`, `inset` e `pointerEvents` TÊM de ser inline: o r3f escreve
         `position: relative` e `pointerEvents: auto` no estilo do seu próprio
         div, e estilo inline vence classe. Sem o `none` este canvas cobriria a
         seção inteira e roubaria o clique dos botões do hero. */
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      /* ORTOGRÁFICA, com frustum ±1 e `manual` ligado pelo próprio r3f (ele
         detecta `left`/`right` nas props e para de reescrever o frustum a cada
         resize). A câmera em +Z a 3 unidades olhando a origem: numa ortográfica
         a distância não muda tamanho nenhum, ela só tem de deixar a esfera
         inteira entre `near` e `far` (2,0 a 4,0 contra 0,1 e 10). */
      orthographic
      camera={{
        left: -1,
        right: 1,
        top: 1,
        bottom: -1,
        near: 0.1,
        far: 10,
        position: [0, 0, 3],
      }}
      /* `demand`, e NINGUÉM chama `invalidate()`: quem desenha é o laço do
         `HeroGlobe`, por `entrega()` (ver `cena.ts`), no mesmo quadro em que
         ele desenhou o 2D. Aba oculta e hero fora da tela param aquele laço, e
         aqui não resta um `requestAnimationFrame` agendado. */
      frameloop="demand"
      /* O teto de 1,5 é o mesmo do canvas 2D: é onde 5.458 pontos param de
         ficar mais nítidos e só ficam mais caros. */
      dpr={leve ? 1 : [1, 1.5]}
      /* `flat` = `NoToneMapping`. O padrão do r3f é ACES filmic, uma curva de
         cinema que lavaria o `#ff7700` da marca para um laranja pastel. A
         paleta desta página é escolhida em sRGB e tem de sair em sRGB. */
      flat
      gl={{
        /* MSAA DESLIGADO: desde a etapa 2 a única aresta da cena — a borda de
           cada ponto — é resolvida por um `smoothstep` no fragment, e as linhas
           da rede são `LineSegments2`, que já se suavizam sozinhas. O resolve
           de um framebuffer de ~1 M de amostras por quadro deixou de comprar
           alguma coisa. */
        antialias: false,
        /* Transparente: debaixo deste canvas estão o oceano, o halo, o fio de
           atmosfera e a marca d'água, todos CSS pintados pelo servidor. */
        alpha: true,
        powerPreference: "high-performance",
        preserveDrawingBuffer: false,
      }}
      onCreated={({ gl }) => {
        /* O TETO DO SPRITE desta GPU, perguntado ao driver uma vez.
           `ALIASED_POINT_SIZE_RANGE` devolve [mínimo, máximo] em px de
           DISPOSITIVO: o padrão WebGL só garante 1, e um `gl_PointSize` acima
           do teto é CORTADO sem aviso — o anel do pulso apareceria no raio
           errado em vez de crescer. Com o número na mão, o shader prefere
           sumir a mentir (ver `marcasVert`). */
        const faixa = gl.getContext().getParameter(
          WebGLRenderingContext.ALIASED_POINT_SIZE_RANGE,
        ) as Float32Array | null;
        if (faixa && faixa.length > 1) TETO_SPRITE.valor = faixa[1];
      }}
    >
      <Planeta
        aoDesenhar={() => setVivo(true)}
        aoBrilhar={setBrilho}
        aoCidade={setNaCidade}
        composto={!leve && brilho.length > 0}
        leve={leve}
      />
      {/* O compositor, DEPOIS do planeta: ele assume a renderização por um
          `useFrame` de prioridade alta, e esse `useFrame` tem de ser registrado
          depois dos que escrevem a câmera e a cidade. Sem seleção ainda (os
          primeiros quadros, antes de os nós existirem) ele não é montado: um
          bloom sobre nada é uma passada de tela por quadro para somar zero. */}
      {!leve && brilho.length > 0 ? (
        <HeroGlobePos
          selecao={brilho}
          /* A passada entra junto com o mapa e sai com ele: o mesmo degrau
             quantizado que a cidade usa, para a cadeia de efeitos ser
             recompilada DUAS vezes por mergulho e não a cada quadro. */
          cidade={naCidade}
        />
      ) : null}
    </Canvas>
  );
}

