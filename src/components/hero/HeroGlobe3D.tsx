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
  Sphere,
  Vector2,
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
  NOME_NUVENS,
  cena,
  type Cena,
  CHEGOU_DENTRO,
  BORDA_DENTRO,
  BORDA_FORA,
  CHEGOU_FORA,
  COSTA,
  PAIS_BORDA,
  PAIS_NUCLEO,
  PULSO_MS,
  TERRA,
  VIGIA_DENTRO,
  VIGIA_FORA,
  ZOOM_ANEL,
} from "./cena";
import {
  alvo,
  baseVector,
  CAPITAIS,
  EUROPEUS,
  naPerna,
  PLANETA_K,
  PLANETA_K_LEVE,
  rede,
  REDE_PASSOS,
  REDE_PERNAS,
} from "./globeMath";
import { nuvemDoPlaneta } from "./planeta";
import { SP_MAPA } from "./spMapa";
import { PAISES_CAMPO } from "../field/formas";
import { FORMA_CURSOR_PADRAO, GLSL_GLOBO } from "../field/glslGlobo";
import SaoPauloPontos from "./SaoPauloPontos";
import { GUARDA, instalaGuarda } from "./guardaShader";
import { pixels } from "./cidadePontos";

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
   O PLANETA DE PARTÍCULAS (reforma, etapa 2)

   Pedido do dono: "o globo do hero deve ser igual ao globo na seção de
   pagamentos, a mesma lógica e permanecendo a ideia do globo do hero, com os
   zooms até a torre na cidade de SP".

   Os 5.458 pontos em grade da espiral de Fibonacci saíram. O planeta agora é a
   MESMA nuvem do globo do campo (`field/formas.ts`, `geraGlobo`: terra pela
   máscara, mar fraco, graticule, halo de pontos soltos, aglomerados e feixes
   nos sete países), com o MESMO sorteio e o MESMO shader de cor (os trechos de
   `field/glslGlobo.ts`). O que é do hero continua do hero: a câmera ortográfica
   (é ela que mantém pinos, rede, cometa e o mergulho colados), o voo, o país da
   vez, o mergulho em São Paulo.

   O que este vertex shader acrescenta ao do campo é só o que a câmera muda:
   - PROFUNDIDADE: no campo o lado de trás apaga pela distância da câmera em
     perspectiva; aqui, pelo z da normal em espaço de vista — o mesmo efeito,
     escrito para a ortográfica (as partículas NÃO são recortadas pela esfera:
     como no campo, o lado de trás aparece fraco através do planeta);
   - ENTRADA: na primeira montagem cada partícula chega de fora da caixa até o
     seu lugar, com atraso próprio (a fase do sorteio, como no campo);
   - CAOS: o redemoinho do campo, que aqui sobe no MERGULHO — o planeta se abre
     em espiral para a cidade aparecer, e se recompõe na subida;
   - CALOR do cursor no plano da tela.
   -------------------------------------------------------------------------- */

/** O SPRITE dos anéis e do cometa (ver `cometaVert`): 2,4·raio em px. */
const SPRITE = 2.65;

/* O PLANETA INTEIRO NA CAIXA. A câmera do voo é um enquadre de DETALHE (o zoom
   nunca desce de 1,1): ela mostrava a calota do meio, recortada pela vigia. O
   globo do campo é uma esfera inteira, com halo — então a câmera 3D multiplica
   o zoom do voo por `PLANETA_K` e a esfera cabe na caixa. No mergulho o fator
   volta a 1 antes de a cidade aparecer, e a descida até a torre é a de sempre.
   O número mora em `globeMath` desde 03/12: o canvas 2D, o HTML do servidor e
   os pinos desenham o planeta com ele, e o 3D tem de dar o mesmo raio. As
   contagens de partículas e a própria nuvem moram em `planeta.ts`. */

const planetaVert = /* glsl */ `
  attribute vec4 aRand;     /* tamanho, alfa, fase, brasa — o sorteio do campo */
  attribute float aGloboA;  /* alfa do ponto no globo (mar e grade apagados) */
  attribute float aPais;    /* k+1 aglomerado, -(k+1) feixe, 0 nenhum */
  attribute vec4 aCidade;   /* xyz = luz de SP a que o ponto converge; w = 0 (não vai) ou 1 + brilho */
  uniform float uCidade;    /* 0–1: o quanto os pontos de SP já convergiram (pela escala) */
  uniform float uCidadeA;   /* alfa dos pontos convergidos (eles cedem ao mapa depois) */
  uniform vec3 uSP;         /* a direção de São Paulo na esfera, unitária */
  uniform float uDpr;
  uniform float uGrao;
  uniform float uTempo;
  uniform float uFoco;      /* país da vez, na ordem de Pagamentos, +1 */
  uniform float uHover;     /* país sob o ponteiro, mesma ordem, +1 (ou -1) */
  uniform float uHoverK;
  uniform float uCaos;
  uniform float uEntrada;
  uniform vec2 uCursor;
  uniform float uCursorR;
  uniform float uCursorK;
  uniform float uForma;     /* 0 círculo, 1 losango (FORMA_CURSOR) */
  uniform vec2 uCursor2;    /* o cursor lento: o rastro */
  uniform float uOndaT;     /* s desde a troca do país */
  uniform vec3 uOndaO;      /* o país novo, unitário */
  uniform float uVela;
  uniform float uGamaAlfa;
  uniform vec3 uCreme;
  uniform vec3 uFrio;
  uniform vec3 uAmbar;
  uniform vec3 uLaranja;
  varying vec4 vCor;

  ${GLSL_GLOBO}

  void main() {
    float fase = aRand.z;

    /* A CIDADE NASCE DAS PARTÍCULAS (etapa 3, B1). Uma fração dos pontos —
       os mais perto de São Paulo — tem um alvo: uma luz do mapa noturno
       (avenida, janela). No mergulho eles giram em vórtice em volta do eixo
       de SP e convergem para ela, cada um com atraso próprio; na subida, o
       caminho inverso (o sinal é a ESCALA, não o tempo). */
    vec3 p0 = position;
    float kc = 0.0;
    if (aCidade.w > 0.5 && uCidade > 0.0) {
      kc = clamp((uCidade - fase * 0.4) / 0.6, 0.0, 1.0);
      kc = kc * kc * (3.0 - 2.0 * kc);
      vec3 d = position - aCidade.xyz;
      float th = kc * (3.2 + fase * 2.6);
      float cth = cos(th);
      float sth = sin(th);
      d = d * cth + cross(uSP, d) * sth + uSP * dot(uSP, d) * (1.0 - cth);
      /* Sai um pouco da superfície no meio do caminho: o vórtice tem altura. */
      p0 = aCidade.xyz + d * (1.0 - kc) + uSP * sin(kc * 3.14159) * 0.05 * (0.4 + fase);
    }

    vec3 n = (modelViewMatrix * vec4(normalize(p0), 0.0)).xyz;
    vec4 vp = modelViewMatrix * vec4(p0, 1.0);

    /* A ENTRADA, com o atraso da fase (a mesma regra do campo). */
    float e = clamp((uEntrada - fase * 0.6) / 0.4, 0.0, 1.0);
    e = e * e * (3.0 - 2.0 * e);
    /* O CAOS: o redemoinho do campo em volta do eixo da tela — sobe na
       entrada e no mergulho. Quem está convergindo para a cidade sai dele. */
    float caos = (uCaos + (1.0 - e) * 0.6) * (1.0 - kc);
    if (caos > 0.001) {
      float r = length(vp.xy);
      float ang = caos * (1.7 - min(r, 3.0) * 0.32) * (0.55 + fase);
      float ca = cos(ang);
      float sa = sin(ang);
      vp.xy = mat2(ca, sa, -sa, ca) * vp.xy;
      vp.xyz += onda(position * 0.8 + fase * 5.0, uTempo * 0.5 + fase * 4.0) * caos * 0.25;
      /* E abre: no mergulho o planeta se dispersa para fora. */
      vp.xy *= 1.0 + caos * (0.35 + fase * 0.6);
    }
    if (e < 1.0) {
      vec2 dir = vp.xy + vec2(fase - 0.5, fract(fase * 7.13) - 0.5) * 0.4;
      dir /= max(length(dir), 1e-3);
      vp.xy += dir * (1.0 - e) * (1.4 + fase * 1.4);
    }
    /* Respiração mínima, sempre — menos em quem virou luz da cidade: 0,004
       de raio terrestre são 25 km, mais que a cidade inteira (22 km). */
    vp.xyz += onda(position * 3.1, uTempo * 0.7) * 0.004 * (1.0 - kc);
    gl_Position = projectionMatrix * vp;

    /* CALOR do cursor, no plano da tela; só a face da frente. */
    vec2 dv = gl_Position.xy - uCursor;
    float dc = distCursor(dv, uForma);
    float frente = smoothstep(-0.1, 0.2, n.z);
    float calor = (1.0 - smoothstep(0.0, uCursorR, dc)) * uCursorK * frente;
    calor = clamp(calor + arestaCursor(dc, uCursorR) * uCursorK * frente * 0.5, 0.0, 1.0);
    float d2 = distCursor(gl_Position.xy - uCursor2, uForma);
    float rastro = (1.0 - smoothstep(0.0, uCursorR * 1.3, d2)) * uCursorK * frente;
    calor = max(calor, rastro * (1.0 - calor) * 0.38);
    float emp = calor * calor * (3.0 - 2.0 * calor);
    gl_Position.xy += (dv / max(dc, 1e-4)) * emp * 0.06;

    /* A COR É A DO CAMPO, linha por linha (glslGlobo). */
    float h = clamp(position.y * 0.465 + 0.5 + (fase - 0.5) * 0.4, 0.0, 1.0);
    vec3 cor = globoRepouso(h);
    float alfa = aRand.y * aGloboA;
    float tam = aRand.x;
    cor = mix(cor, uLaranja, aRand.w * 0.9);
    globoPais(aPais, uFoco, fase, uTempo, 1.0, cor, alfa, tam);
    if (uOndaT < 2.0) aplicaOnda(globoOnda(normalize(position), uOndaO, uOndaT), cor, alfa, tam);
    /* O país sob o ponteiro sobe um degrau, como antes. */
    float sob = (1.0 - step(0.5, abs(abs(aPais) - uHover))) * uHoverK;
    alfa *= 1.0 + 0.6 * sob;
    tam *= 1.0 + 0.3 * sob;
    cor = globoCalor(cor, calor);

    /* O PONTO QUE VIROU LUZ DA CIDADE toma a cor dela: do âmbar ao laranja
       nas vias, creme nas mais claras — e encolhe, que luz de rua é miúda. */
    if (kc > 0.0) {
      float lum = clamp(aCidade.w - 1.0, 0.0, 1.0);
      vec3 luz = mix(mix(uAmbar, uLaranja, fase), uCreme, smoothstep(0.55, 1.0, lum));
      cor = mix(cor, luz, kc);
      tam *= mix(1.0, 0.55 + lum * 0.25, kc);
      alfa = mix(alfa, 0.55 + lum * 0.45, kc);
    }

    /* PROFUNDIDADE: o lado de trás apaga (no campo, pela distância). */
    float prof = mix(0.28, 1.0, smoothstep(-0.6, 0.55, n.z));
    float a = alfa * prof * (0.75 + calor * 0.6) * mix(0.0, 1.0, e);
    /* A dispersão do mergulho também apaga — menos quem vai para a cidade. */
    a *= mix(1.0 - smoothstep(0.6, 1.6, uCaos), 1.0, kc);
    /* A BORDA DO CANVAS (etapa 3, defeito A2): o feixe do país e o halo que
       passavam da caixa eram cortados em linha reta pela borda dela. Agora
       todo ponto esmaece nos últimos 12% do quadro, antes de chegar lá. */
    /* RADIAL desde a rodada 3 (ver BORDA_DENTRO em cena.ts): a moldura
       quadrada de antes aparecia no cinema como uma linha reta no halo. */
    vec2 ndc = gl_Position.xy / gl_Position.w;
    a *= 1.0 - smoothstep(${BORDA_DENTRO.toFixed(3)}, ${BORDA_FORA.toFixed(3)}, length(ndc));
    /* O TETO DO SPRITE cai na dispersão do mergulho (etapa 3, A4): a 24 px o
       aglomerado do Brasil e o feixe dele viravam bolhas de bokeh na subida. */
    float teto = mix(24.0, 9.0, smoothstep(0.15, 1.0, uCaos));
    /* E CAI COM O ZOOM (rodada 3, item 7): na SUBIDA de São Paulo o caos já
       voltou a zero com a câmera ainda perto, e o grão (que cresce com a
       escala) levava os pontos do planeta de volta ao teto de 24 px — as
       bolhas desfocadas da despedida. O grão sobe de 1,1 a 1,6 entre as
       escalas ~1,6 e ~3,5; o teto desce junto até 8 px. Quem virou luz da
       cidade fica fora: é miúdo por conta própria e é o mapa do pouso. */
    teto = min(teto, mix(mix(24.0, 8.0, smoothstep(1.1, 1.6, uGrao)), 24.0, kc));
    gl_PointSize = min(3.0 * tam * uDpr * uGrao * (0.85 + 0.25 * n.z) * (1.0 + calor * 0.8), teto * uDpr);
    /* A vela do planeta (o mergulho o apaga) não vale para quem virou cidade:
       esses seguem uCidadeA, que os entrega ao mapa mais adiante. */
    float vela = mix(uVela, uCidadeA, kc);
    /* A GAMA DO ALFA só em parte (35%): o campo soma luz direto no canvas
       sRGB; aqui o compositor soma em linear e codifica depois, o que clareia.
       A gama inteira (2,4) apagava o planeta a um terço do brilho do campo;
       medido lado a lado, 35% da correção deixa os dois globos parecidos. */
    vCor = vec4(cor, pow(clamp(a, 0.0, 1.0) * vela, 1.0 + (uGamaAlfa - 1.0) * 0.35));
  }
`;

const planetaFrag = /* glsl */ `
  varying vec4 vCor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    if (r > 0.5) discard;
    /* O disco macio do campo (pow 1,6) e a mistura aditiva: luz somada. */
    float a = pow(clamp(1.0 - r * 2.0, 0.0, 1.0), 1.6);
    vec3 cor = linearToOutputTexel(vec4(vCor.rgb, 1.0)).rgb;
    gl_FragColor = vec4(cor, a * vCor.a);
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

/* A ENTRADA E O CALOR do planeta de partículas (reforma, etapa 2). */

/**
 * A ENTRADA, em segundos: as partículas chegam do espaço enquanto o planeta 2D
 * (o marcador de lugar) e as camadas de CSS se apagam por baixo.
 */
const ENTRADA_S = 1.6;
/**
 * A entrada é da PRIMEIRA montagem da página, não de cada remontagem.
 *
 * NASCE FEITA desde 03/12. Ela existia porque o 3D chegava sobre OUTRO planeta
 * (o disco do 2D) e as partículas "pousavam" nele; agora o 2D já desenha esta
 * mesma nuvem, no mesmo lugar, desde a hidratação — partículas chegando de
 * fora da caixa por cima de um planeta que já está ali seriam o salto que o
 * dono apontou ("começa com o molde antigo e só depois muda"). A onda de
 * entrada que sobra é a do 2D, de baixo para cima, no primeiro segundo.
 */
const ENTRADA = { feita: true, t0: 0 };

/** O raio do calor do cursor, em NDC do canvas (1 = metade da caixa). Era
 *  0,26 com o planeta a 0,63 da caixa; acompanha o K para cobrir o mesmo
 *  pedaço do PLANETA depois que a caixa cresceu em volta dele. */
const CURSOR_RAIO = (0.26 * PLANETA_K) / 0.63;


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
 * O PLANETA DE PARTÍCULAS virado em geometria: a nuvem do globo do campo
 * (`geraGlobo`), na base da projeção do hero — `baseVector`, a mesma de pinos,
 * rede e mergulho. Um `BufferGeometry`, um `drawcall`.
 */
function geometriaDoPlaneta(leve: boolean) {
  /* A MESMA nuvem que o canvas 2D já desenhou (ver `planeta.ts`): o 3D não
     gera outra, e é por isso que o crossfade não troca de planeta. */
  const nuvem = nuvemDoPlaneta(leve);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(nuvem.pos, 3));
  g.setAttribute("aRand", new BufferAttribute(nuvem.rand, 4));
  g.setAttribute("aGloboA", new BufferAttribute(nuvem.alfa, 1));
  g.setAttribute("aPais", new BufferAttribute(nuvem.pais, 1));
  /* O alvo na cidade (B1): zerado até o mapa noturno ser amostrado (ver
     `alvosDaCidade`); com w = 0 o ponto não vai a lugar nenhum. */
  g.setAttribute("aCidade", new BufferAttribute(new Float32Array(nuvem.n * 4), 4));
  /* Halo e feixes passam do raio 1: a esfera de contorno é a deles. */
  g.boundingSphere = new Sphere(new Vector3(), 1.5);
  return g;
}

/**
 * A CIDADE QUE NASCE DAS PARTÍCULAS (etapa 3, B1): quantos pontos do planeta
 * vão virar luz de São Paulo. Uns 8% — o bastante para o mapa parecer nascer
 * deles, pouco o bastante para o aglomerado não estourar em branco quando a
 * cidade ainda mede 30 px (a soma é aditiva).
 */
const CIDADE_N = 2400;
const CIDADE_N_LEVE = 900;
/** A escala em que a convergência começa e termina, e a faixa em que os
 *  pontos se apagam depois que o mapa assumiu (ver `LIMIAR` em mergulhoSP). */
const CIDADE_CONVERGE: [number, number] = [2, 34];
const CIDADE_CEDE: [number, number] = [90, 320];

/**
 * Os ALVOS DA CIDADE: amostra as luzes do mapa noturno (`sp-noite.webp`) e dá a
 * cada um dos `quantos` pontos mais perto de São Paulo uma luz para onde ir.
 *
 * Roda uma vez, depois que a cena montou (pós-LCP), num momento de ócio: a
 * imagem já é pedida pela `SaoPauloCena`, e o navegador a serve do cache. O
 * sorteio é ponderado pelo brilho do pixel, então as avenidas (laranja com
 * núcleo creme) recebem mais pontos que os bairros apagados.
 */
async function alvosDaCidade(geo: BufferGeometry, quantos: number) {
  /* h7-D: a leitura vai pelo `pixels` da cidade (redução e leitura em faixas,
     com a vez cedida entre elas), e cada laço grande abaixo ganha a sua
     tarefa. Tudo junto era UMA tarefa de 85 ms no perfil de produção (CPU 1×),
     no meio do giro do planeta. O resultado é o mesmo, ponto por ponto. */
  const cede = () => new Promise<void>((r) => window.setTimeout(r, 0));
  const L = 384;
  const px = await pixels(SP_MAPA.textura, L);
  if (!px) return false;
  await cede();

  /* Brilho por pixel e a soma acumulada, para o sorteio ponderado. Só a parte
     clara conta (o limiar tira o chão escuro e o rio). */
  const acum = new Float32Array(L * L);
  let soma = 0;
  for (let i = 0; i < L * L; i += 1) {
    const lum = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
    soma += lum > 0.16 ? Math.pow(lum, 1.6) : 0;
    acum[i] = soma;
  }
  if (soma <= 0) return false;
  await cede();

  /* Os pontos mais perto de São Paulo, por ângulo (produto escalar). */
  const pos = geo.getAttribute("position") as BufferAttribute;
  const sp = baseVector(SP_MAPA.torre.lat, SP_MAPA.torre.lon);
  const n = pos.count;
  const perto = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    perto[i] = (x * sp[0] + y * sp[1] + z * sp[2]) / (Math.hypot(x, y, z) || 1);
  }
  const ordem = Array.from({ length: n }, (_, i) => i).sort((a, b) => perto[b] - perto[a]);
  await cede();

  const alvo = geo.getAttribute("aCidade") as BufferAttribute;
  const arr = alvo.array as Float32Array;
  const { bbox } = SP_MAPA;
  /* Sorteio determinístico (mesma cidade a cada visita). */
  let s = 7331;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const k = Math.min(quantos, n);
  for (let q = 0; q < k; q += 1) {
    const r = rnd() * soma;
    /* Busca binária na soma acumulada. */
    let lo = 0;
    let hi = acum.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (acum[m] < r) lo = m + 1;
      else hi = m;
    }
    const x = (lo % L) + rnd();
    const y = Math.floor(lo / L) + rnd();
    const lon = bbox.oeste + (x / L) * (bbox.leste - bbox.oeste);
    const lat = bbox.norte - (y / L) * (bbox.norte - bbox.sul);
    const v = baseVector(lat, lon);
    const lum = (0.2126 * px[lo * 4] + 0.7152 * px[lo * 4 + 1] + 0.0722 * px[lo * 4 + 2]) / 255;
    const i = ordem[q];
    arr[i * 4] = v[0];
    arr[i * 4 + 1] = v[1];
    arr[i * 4 + 2] = v[2];
    arr[i * 4 + 3] = 1 + lum;
  }
  alvo.needsUpdate = true;
  return true;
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
   *
   * h7-A: ESTE ESTADO DEIXOU DE EXISTIR. A cidade virou partículas
   * (`SaoPauloPontos`), que leem o zoom contínuo de `cena().sp` no próprio
   * `useFrame` — nenhum render de React no mergulho inteiro.
   */
  const grupo = useRef<Group>(null);
  const terra = useRef<Points>(null);
  const cometaNo = useRef<Points>(null);
  const marcasNo = useRef<Points>(null);
  const esferaNo = useRef<Mesh>(null);
  const redeNo = useRef<LineSegments2>(null);
  const nucleoNo = useRef<LineSegments2>(null);
  const flashNo = useRef<LineSegments2>(null);
  const avanca = useThree((estado) => estado.advance);
  /** h7-D: o canvas já foi acendido (crossfade sobre o 2D)? */
  const apareceu = useRef(false);
  /** h7-D: a cena já está completa (compositor e nuvens montados)? */
  const completaVista = useRef(false);
  const montouEm = useRef(0);

  /**
   * TUDO O QUE A CENA TEM, montado UMA vez.
   *
   * Num só `useMemo` de propósito: geometrias, materiais e os objetos de
   * `uniforms` são o MESMO fato — "a cena existe" — e separá-los em cinco
   * memos daria cinco oportunidades de um deles se refazer sozinho e zerar os
   * uniformes que o `useFrame` escreve.
   */
  const cena3d = useMemo(() => {
    const cores = {
      braseiro: new Color(TERRA_PE),
      laranja: new Color(TERRA[TERRA.length - 1]),
      costa: new Color(COSTA),
      paisBorda: new Color(PAIS_BORDA),
      paisNucleo: new Color(PAIS_NUCLEO),
      atm: new Color(ATM_COR),
    };

    /* ------------------------------------------------------- a terra firme */
    const geoTerra = geometriaDoPlaneta(leve);
    const uTerra = {
      uDpr: { value: 1 },
      uGrao: { value: 1 },
      uTempo: { value: 0 },
      uFoco: { value: -1 },
      uHover: { value: -1 },
      uHoverK: { value: 0 },
      uCaos: { value: 0 },
      uEntrada: { value: ENTRADA.feita ? 1 : 0 },
      uCursor: { value: new Vector2(9, 9) },
      uCursorR: { value: CURSOR_RAIO },
      uCursorK: { value: 0 },
      uCursor2: { value: new Vector2(9, 9) },
      uForma: { value: FORMA_CURSOR_PADRAO },
      uOndaT: { value: 9 },
      uOndaO: { value: new Vector3(0, 0, 1) },
      uVela: { value: 1 },
      uGamaAlfa: { value: 1 },
      uCidade: { value: 0 },
      uCidadeA: { value: 1 },
      uSP: { value: new Vector3(...baseVector(SP_MAPA.torre.lat, SP_MAPA.torre.lon)) },
      /* A paleta do CAMPO, as mesmas quatro cores de `campo.ts`. */
      uCreme: { value: new Color("#ffffe3") },
      uFrio: { value: new Color("#a9b6d2") },
      uAmbar: { value: new Color("#ffbf73") },
      uLaranja: { value: new Color("#ff7700") },
    };

    /* ----------------------------------------------------------- a esfera */
    /* `defines` é um objeto memorizado como os uniformes: trocá-lo por um
       literal a cada render faria o three recompilar o shader por quadro. */
    const defines = leve ? { LEVE: "" } : {};
    const uAtm = {
      uCor: { value: cores.atm },
      /* Reforma, etapa 2: a atmosfera em ZERO. Ela era a borda acesa da vigia
         de um planeta recortado; com a esfera de partículas inteira na caixa
         ela virava um anel laranja grosso em volta dela — outro globo. A
         esfera continua, pela PROFUNDIDADE que ela escreve (arcos e cometa do
         lado de trás somem). */
      uForca: { value: 0 * ATM_FORCA },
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
    /* h7-D: cada quadro entre `inicio` e `fim` da guarda dos shaders — é
       assim que ela sabe se o quadro saiu inteiro (ver `guardaShader.ts`). */
    atual.avanca = (segundos) => {
      const g = GUARDA.atual;
      g?.inicio();
      avanca(segundos);
      g?.fim();
    };
    atual.marcos.montou = performance.now();
    montouEm.current = atual.marcos.montou;
    return () => {
      atual.avanca = null;
      atual.pronto = false;
      atual.nasceu = 0;
      atual.espia3d = null;
    };
  }, [avanca]);

  useEffect(
    () => () => {
      cena3d.geoTerra.dispose();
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

  /* OS ALVOS DA CIDADE (B1), num momento de ócio depois da montagem. Sem
     movimento reduzido nem há cena 3D (o portão do `HeroGlobe` não a monta). */
  useEffect(() => {
    let vivo = true;
    const roda = () => {
      if (!vivo) return;
      alvosDaCidade(cena3d.geoTerra, leve ? CIDADE_N_LEVE : CIDADE_N).catch(() => {
        /* Sem a imagem, o mergulho segue com o cruzamento de sempre. */
      });
    };
    const temOcio = typeof window.requestIdleCallback === "function";
    const id = temOcio ? window.requestIdleCallback(roda, { timeout: 4000 }) : window.setTimeout(roda, 1200);
    return () => {
      vivo = false;
      if (temOcio) window.cancelIdleCallback(id);
      else window.clearTimeout(id);
    };
  }, [cena3d, leve]);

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
  /** Quando a onda do país nasceu (em `q.tempo`). */
  const ondaT0 = useRef(-99);
  /** O sol, reusado: um `Vector3` novo por quadro é lixo por quadro. */

  /** O último aviso de cidade dado ao compositor, para não repetir. */
  const naCidade = useRef(false);

  const cineM = useRef(0);
  /** O lado do DISCO no fundo do mergulho (pode ser menor que `cineM`). */
  const cineDisco = useRef(0);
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
          /* O CANVAS mede o maior dos dois e o DISCO vai até `M`, e desde
             03/12 eles podem discordar: a caixa do globo cresceu em volta do
             planeta (folga para os feixes, ver `PLANETA_K`) e pode ser MAIOR
             que o disco da cidade. Então o canvas fica do tamanho da caixa e
             o disco encolhe até `M` pela câmera e pela vigia — o mergulho
             continua com o enquadre que o dono aprovou, em qualquer caixa. */
          cineM.current = Math.max(base, M);
          cineDisco.current = M;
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
      const aparente = base + (cineDisco.current - base) * q.mergulho;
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
    /* O PLANETA INTEIRO NA CAIXA (reforma, etapa 2; ver `PLANETA_K`): fora do
       mergulho o zoom do voo é multiplicado por K, e o planeta de partículas
       cabe na caixa com halo e tudo. Na descida para São Paulo o fator volta a
       1 entre os zooms 1,4 e 6 — bem antes de a cidade acender (o mapa só
       aparece perto de 14) —, e daí para baixo o mergulho é o de sempre. */
    const kBase = leve ? PLANETA_K_LEVE : PLANETA_K;
    const kPlaneta = mergulho ? kBase + (1 - kBase) * suavinha(zoom, 1.4, 6) : kBase;
    const zoomCam = zoom * kCine * kPlaneta;
    /* A VIGIA só fecha quando o planeta passa do tamanho da caixa: em repouso
       o recorte circular fica largo (o halo de partículas respira para fora do
       disco), e na descida ele volta ao círculo de sempre, que é a moldura da
       cidade. */
    if (divCine) {
      /* `kCine` entra aqui também: com a caixa maior que o disco da cidade
         (ver `cineDisco`), a vigia de 50% cortaria um círculo do tamanho da
         CAIXA; o disco tem o tamanho aparente, e o recorte vai junto. Fora
         do cinema `kCine` é 1 e nada muda. */
      const vig = (50 + 22 * (1 - suavinha(zoomCam, 0.95, 1.5))) * kCine;
      const txt = vig.toFixed(1) + "%";
      if (divCine.style.getPropertyValue("--vigia") !== txt) divCine.style.setProperty("--vigia", txt);
    }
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
      /* As partículas crescem devagar com o zoom, a partir do tamanho do
         campo no pouso. */
      if (mt) mt.uniforms.uGrao.value = Math.min(1.8, Math.max(0.8, Math.pow(zoomCam / (1.35 * kBase), 0.5)));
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
      /* A PRIMEIRA CIDADE NÃO É UMA TROCA: no quadro em que a cena monta, o
         país da vez já é o que o 2D estava pintando, e uma onda nascendo nele
         seria um clarão em pleno crossfade — o 3D "chegando" por cima de um
         planeta que já estava ali (rodada 3, item 1). */
      const primeira = cidade.current === -1;
      cidade.current = q.cidade;
      const mt = terra.current?.material as ShaderMaterial | undefined;
      /* Na ORDEM DE PAGAMENTOS (a do gerador), não na fila do voo. */
      if (mt) mt.uniforms.uFoco.value = PAISES_CAMPO.indexOf((q.codigos[q.cidade] ?? "") as (typeof PAISES_CAMPO)[number]) + 1;
      montaFlash(q, cena3d, flash3d);
      /* A ONDA nasce no país novo e corre pela superfície (ver `globoOnda`). */
      const cap = CAPITAIS[q.codigos[q.cidade] ?? ""];
      if (mt && cap && !primeira) {
        const v = baseVector(cap.lat, cap.lon);
        (mt.uniforms.uOndaO.value as Vector3).set(v[0], v[1], v[2]);
        ondaT0.current = q.tempo;
      }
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
      mTerra.uniforms.uTempo.value = q.tempo;
      mTerra.uniforms.uOndaT.value = q.tempo - ondaT0.current;

      /* O CAOS do campo, no hero: um sopro no voo e, no MERGULHO, o planeta
         se abrindo em redemoinho para a cidade aparecer — ele sobe conforme
         os pontos cedem a vez (`sp.pontos`) e desce igual na subida. */
      const caosVoo = q.fase === "voo" ? 0.07 * Math.sin(Math.PI * Math.max(0, Math.min(1, q.u))) : 0;
      mTerra.uniforms.uCaos.value = mergulho ? Math.max(caosVoo, (1 - q.sp.pontos) * 1.7) : caosVoo;

      /* A CIDADE NASCE DAS PARTÍCULAS (B1): pela ESCALA do mergulho, em log,
         como todas as visibilidades — a subida desfaz exatamente a descida. */
      if (mergulho) {
        const lz = Math.log(q.sp.zoom);
        const rampa = (a: number, b: number) => suavinha(lz, Math.log(a), Math.log(b));
        mTerra.uniforms.uCidade.value = rampa(CIDADE_CONVERGE[0], CIDADE_CONVERGE[1]);
        mTerra.uniforms.uCidadeA.value = 1 - rampa(CIDADE_CEDE[0], CIDADE_CEDE[1]);
      } else if (mTerra.uniforms.uCidade.value !== 0) {
        mTerra.uniforms.uCidade.value = 0;
        mTerra.uniforms.uCidadeA.value = 1;
      }

      /* O HOVER SOBE E DESCE EM ~200 ms. Perseguição exponencial, a mesma
         do cursor: o índice muda num quadro, o realce leva um quinto de
         segundo — e é essa diferença que faz o país parecer responder em
         vez de piscar. */
      const alvoHover = q.hover >= 0 ? 1 : 0;
      const kh = 1 - Math.exp(-Math.min(0.1, dtQuadro) / 0.2);
      hoverK.current += (alvoHover - hoverK.current) * kh;
      if (q.hover >= 0) {
        mTerra.uniforms.uHover.value =
          PAISES_CAMPO.indexOf((q.codigos[q.hover] ?? "") as (typeof PAISES_CAMPO)[number]) + 1;
      }
      mTerra.uniforms.uHoverK.value = hoverK.current;

      /* A ENTRADA (reforma, etapa 2): sobe de 0 a 1 em ENTRADA_S, uma vez por
         página. O passo tem teto — o primeiro quadro do r3f pode trazer um dt
         enorme, e a entrada não pode acontecer inteira nele. */
      const dtE = Math.min(0.05, Math.max(0, dtQuadro));
      /* h7-D: o relógio da entrada só parte quando o canvas ACENDE. Antes disso
         os quadros existem só para a guarda compilar os shaders, invisíveis. */
      if (!ENTRADA.feita && apareceu.current) {
        /* Pelo RELÓGIO DE PAREDE e não pelo dt do quadro: numa máquina que
           entrega 20 quadros por segundo a entrada tem de durar o mesmo 1,6 s,
           e não esticar junto com o teto do dt. */
        const agora = performance.now();
        if (ENTRADA.t0 === 0) ENTRADA.t0 = agora;
        const ue = mTerra.uniforms.uEntrada;
        ue.value = Math.min(1, (agora - ENTRADA.t0) / 1000 / ENTRADA_S);
        if (ue.value >= 1) ENTRADA.feita = true;
      }

      /* O CALOR DO CURSOR. A posição é perseguida rápido (~60 ms) e a força
         devagar (~250 ms): o calor acompanha a mão sem tremer, e quando ela
         sai os pontos voltam ao lugar e esfriam suavemente. No cinema e no
         mergulho não há calor — o disco já não é o da caixa. */
      const cur = q.cursor;
      const lado = q.lado || 1;
      const quer = cur[2] > 0 && !mergulho && q.cine === 0 && cineM.current === 0;
      const uc = mTerra.uniforms.uCursor.value as Vector2;
      const kp = 1 - Math.exp(-dtE / 0.06);
      const kf = 1 - Math.exp(-dtE / 0.25);
      if (quer) {
        const nx = (cur[0] / lado) * 2 - 1;
        const ny = 1 - (cur[1] / lado) * 2;
        if (mTerra.uniforms.uCursorK.value < 0.01) uc.set(nx, ny);
        else uc.set(uc.x + (nx - uc.x) * kp, uc.y + (ny - uc.y) * kp);
      }
      /* O RASTRO: um segundo cursor, lento (~350 ms), que só esquenta até o
         âmbar claro — o losango deixa atrás de si um rastro que esfria. */
      const uc2 = mTerra.uniforms.uCursor2.value as Vector2;
      const kr = 1 - Math.exp(-dtE / 0.35);
      if (mTerra.uniforms.uCursorK.value < 0.01) uc2.copy(uc);
      else uc2.set(uc2.x + (uc.x - uc2.x) * kr, uc2.y + (uc.y - uc2.y) * kr);
      const kAlvo = quer ? 1 : 0;
      mTerra.uniforms.uCursorK.value += (kAlvo - mTerra.uniforms.uCursorK.value) * kf;
    }

    desenhaCometa(q, cena3d, cometa3d);
    desenhaMarcas(q, marcas3d, cena3d.marcas);

    /* A cidade (h7-A) se monta sozinha, pelo zoom contínuo, dentro do
       `SaoPauloPontos`: aqui sobra só o aviso ao compositor. */

    /* O AVISO DO ANTISSERRILHAMENTO sobe junto, pelo mesmo degrau: o compositor
       recompilar a cadeia de efeitos quando a lista muda, e isso é caro o
       bastante para não poder depender de um número contínuo. Duas vezes por
       mergulho, na entrada e na saída do mapa. */
    const dentro = mergulho && q.sp.mapa > 0.5;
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
    /* h7-D: QUANDO ACENDER. Antes era no segundo quadro, e cada leva de
       programas novos (a cena, o compositor que chega depois, as nuvens)
       compilava em cima do canvas já aceso, travando a página. Agora o
       compositor é pedido no PRIMEIRO quadro e o canvas só acende quando a cena
       está completa (compositor assumiu a renderização — `priority > 0` — e as
       nuvens montaram) e dois quadros seguidos saíram inteiros pela guarda. O
       teto de 4 s é o seguro de um chunk que não chegue: aí acende com o que
       tiver, como antes. */
    if (!apareceu.current) {
      const g = GUARDA.atual;
      const completa =
        leve ||
        (estado.internal.priority > 0 && !!estado.scene.getObjectByName(NOME_NUVENS)) ||
        performance.now() - montouEm.current > 4000;
      if (completa !== completaVista.current) {
        completaVista.current = completa;
        g?.zera();
      }
      if (completa && quadros.current >= 2 && (!g || g.limpos() >= 2)) {
        apareceu.current = true;
        aoDesenhar();
      }
    }
    if (quadros.current === 1) {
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
          vertexShader={planetaVert}
          fragmentShader={planetaFrag}
          transparent
          depthWrite={false}
          /* Como no campo: aditivo e SEM teste de profundidade — o lado de
             trás aparece fraco através do planeta (quem o apaga é o shader). */
          depthTest={false}
          blending={AdditiveBlending}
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

      {/* SÃO PAULO EM PARTÍCULAS (h7-A, no lugar da cena sólida e dos postes).

          DENTRO do grupo que gira, como irmã dos pontos de terra: a cidade é um
          pedaço da superfície do planeta. É o MESMO material dele — pontos
          aditivos creme/âmbar/laranja, disco macio, esmaecimento radial —, e a
          montagem em redemoinho sai do zoom contínuo, lido lá dentro. Fora do
          mergulho o grupo fica invisível e não custa um `drawcall`. */}
      <SaoPauloPontos
        leve={leve}
        composto={composto}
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
    /* Só o rótulo do país da vez (rodada 3, item 4) — o mesmo número do 2D. */
    const texto = chegou * foco;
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
    /* Com a ENTRADA da reforma o 2D segura a terra até o último ponto 3D
       pousar: os pontos chegam SOBRE o planeta 2D, e ele só é largado quando
       os dois coincidem de novo — sem um quadro de buraco no meio. */
    const espera = ENTRADA.feita ? FADE_MS : Math.max(FADE_MS, ENTRADA_S * 1000 + 120);
    const t = window.setTimeout(() => {
      cena().pronto = true;
    }, espera);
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
      onCreated={({ gl, scene }) => {
        /* h7-D: a guarda dos shaders (ver `guardaShader.ts`). E, em produção,
           sem a conferência de erro de shader do three: ela faz três leituras
           síncronas ao driver (logs do programa e dos dois shaders) no primeiro
           uso de cada programa, e cada leitura espera a fila inteira da GPU —
           40 a 60 ms por programa no perfil. Os shaders desta cena não mudam
           em produção; no desenvolvimento a conferência continua ligada. */
        if (process.env.NODE_ENV === "production") gl.debug.checkShaderErrors = false;
        GUARDA.atual?.desliga();
        GUARDA.atual = instalaGuarda(gl, scene);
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

