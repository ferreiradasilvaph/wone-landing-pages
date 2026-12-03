"use client";

/**
 * SÃO PAULO EM PARTÍCULAS (rodada h7-A) — no lugar da cena sólida.
 *
 * O mergulho inteiro, da órbita à fachada da torre e de volta, no MESMO
 * material do planeta: pontos aditivos creme/âmbar/laranja com o disco macio
 * do campo (pow 1,6), a mesma gama de alfa e o mesmo esmaecimento radial. Os
 * pontos vêm de `cidadePontos` (vias, prédios, torre e letreiro, em metros) e
 * são DOIS `Points`:
 *
 *   massa    corpo dos prédios e da torre, telhados — creme, fora do bloom;
 *   energia  vias, janelas, arestas, letreiro — âmbar/laranja, na camada do
 *            brilho (o `SelectiveBloom` do `HeroGlobePos` os encontra pela
 *            camada, como encontrava as placas da cena sólida).
 *
 * NADA AQUI É ESTADO DE REACT POR QUADRO. O zoom contínuo do mergulho é lido
 * de `cena().sp` num `useFrame` próprio e escrito num uniforme; é ele que
 * monta e desmonta a cidade em redemoinho em volta do eixo da torre, camada
 * por camada (ver `BANDAS`). A subida desfaz a descida sozinha, porque o sinal
 * é a escala e não o relógio.
 *
 * O TAMANHO DE CADA PONTO É EM METROS, convertido para pixels pela própria
 * matriz (escala do grupo × zoom da câmera × meia largura do canvas), com
 * teto. Abaixo de 1,6 px o ponto não encolhe mais: o alfa é que cai pelo
 * quadrado da razão — a energia luminosa é conservada, e por isso a cidade
 * vista de longe é um brilho difuso (como o aglomerado do planeta) e de perto
 * é pontilhado nítido, sem degrau entre os dois.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  type Group,
  Matrix4,
  Points,
  Quaternion,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
} from "three";

import { cena, GAMA_SRGB } from "./cena";
import { ALTURA_CHAO, BANDAS, nuvemDaCidade, RAIO_TERRA, type Lote, type NuvemCidade } from "./cidadePontos";
import { baseVector } from "./globeMath";
import { SP_MAPA } from "./spMapa";
import { precompila } from "./guardaShader";

/** O teto do ponto, em px de CSS: o maior grão do planeta em repouso. */
const TETO_PX = 3.6;
/** Abaixo disto (px de CSS) o ponto não encolhe — o alfa é que cai. */
const PISO_PX = 1.6;
/** Abaixo desta escala a cidade não existe (as vias só começam em 14). */
const ZOOM_MIN = 10;
const LN_FACHADA_0 = Math.log(10000);
const LN_FACHADA_1 = Math.log(24000);

const vert = /* glsl */ `
  attribute vec3 aCor;
  attribute vec4 aInfo;   /* tamanho (m), alfa, fase, camada */
  attribute vec4 aExtra;  /* vias: dir.xy, trecho, velocidade | resto: normal, alfa de costas */
  uniform vec4 uBanda[5];
  uniform vec2 uEixo;
  uniform float uLnZoom;
  uniform float uTempo;
  uniform float uDpr;
  uniform float uViewW;
  uniform float uTeto;
  uniform float uPiso;
  uniform float uDisco;
  uniform float uGamaAlfa;
  uniform float uFachada;
  varying vec4 vCor;

  void main() {
    float fase = aInfo.z;
    int cam = int(aInfo.w + 0.5);
    vec4 b = uBanda[cam];

    /* A MONTAGEM, pela escala: cada ponto com o seu atraso (a fase), como a
       entrada do planeta. */
    float m = clamp((uLnZoom - b.x) / (b.y - b.x) * 1.4 - fase * 0.4, 0.0, 1.0);
    m = m * m * (3.0 - 2.0 * m);
    float sai = b.w > 0.0 ? 1.0 - smoothstep(b.z, b.w, uLnZoom) : 1.0;
    float a = aInfo.y * sai * m;
    if (a <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vCor = vec4(0.0);
      return;
    }

    vec3 p = position;
    if (cam < 2) {
      /* AS VIAS CORREM: o ponto desliza pelo trecho da via e acende e apaga
         numa janela senoidal — fluxo, não tracejado. */
      float L = aExtra.z;
      float u = fract(uTempo * aExtra.w / L + fase * 7.0);
      p.xy += aExtra.xy * (u - 0.5) * L;
      a *= 0.3 + 0.7 * sin(3.14159 * u);
    } else {
      /* As faces de costas ficam fracas (o pontilhado é transparente, e uma
         fachada de trás inteira acesa embaralharia a da frente). */
      vec3 nv = normalize(normalMatrix * aExtra.xyz);
      a *= mix(aExtra.w, 1.0, smoothstep(-0.25, 0.3, nv.z));
      /* O cintilar miúdo das luzes — a respiração do planeta, em alfa. */
      a *= 0.86 + 0.14 * sin(uTempo * (0.6 + fase * 1.8) + fase * 31.0);
    }

    /* O REDEMOINHO: enquanto a camada se monta, os pontos giram em volta do
       eixo da torre e chegam de fora para dentro, no mesmo sentido em que o
       planeta se abriu (anti-horário na tela). Os prédios sobem do chão. */
    float k = 1.0 - m;
    if (k > 0.0) {
      vec2 d = p.xy - uEixo;
      float ang = -k * (1.6 + fase * 2.6);
      float ca = cos(ang);
      float sa = sin(ang);
      d = mat2(ca, sa, -sa, ca) * d * (1.0 + k * (0.45 + fase * 1.2));
      p.xy = uEixo + d;
      p.z *= m;
    }

    vec4 vp = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * vp;

    /* METROS → PIXELS pela própria matriz, com teto; energia conservada abaixo
       do piso. */
    float escalaM = length(modelViewMatrix[0].xyz);
    float pxm = escalaM * projectionMatrix[0][0] * uViewW * 0.5;
    float s = aInfo.x * pxm;
    float piso = uPiso * uDpr;
    if (s < piso) {
      float r = s / piso;
      /* h7-C: as vias de 4 km perdem o alfa pela RAZÃO, e não pelo quadrado
         — elas chegam na troca dos mapas (500–2.000), quando ainda medem
         1 px, e pelo quadrado chegavam apagadas (a rede rareava). */
      a *= cam == 1 ? r : r * r;
      s = piso;
    }
    gl_PointSize = min(s, uTeto * uDpr);

    /* h7-C, O RETRATO DA TORRE: na fase \`fachada\` os vizinhos se apagam com a
       distância ao eixo da torre e mais ainda quando estão ENTRE ela e a
       câmera — a torre domina o quadro, e a cidade vira o entorno. */
    if (cam == 2 && uFachada > 0.0) {
      float dist = length(p.xy - uEixo);
      vec4 eixoV = modelViewMatrix * vec4(uEixo, 120.0, 1.0);
      float frente = smoothstep(0.0, 120.0, (vp.z - eixoV.z) / escalaM);
      float longe = 0.25 + 0.75 * (1.0 - smoothstep(60.0, 300.0, dist));
      a *= mix(1.0, 0.62 * longe * (1.0 - 0.6 * frente), uFachada);
    }

    /* O DISCO (h7-C): o esmaecimento radial que morava aqui somava com a
       máscara de \`.globe-tres\` — dois esmaecimentos, e a cidade ocupava um
       disco bem menor que o do planeta. Quem apaga a borda agora é SÓ a
       máscara de CSS; aqui fica apenas o corte do que está fora do disco
       (não rasterizar o que a máscara apagaria). */
    vec2 ndc = gl_Position.xy / gl_Position.w;
    if (length(ndc) > 1.02 * uDisco || a <= 0.002) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vCor = vec4(0.0);
      return;
    }

    vCor = vec4(aCor, pow(clamp(a, 0.0, 1.0), 1.0 + (uGamaAlfa - 1.0) * 0.35));
  }
`;

/* O MESMO fragmento dos pontos de terra (`planetaFrag` no `HeroGlobe3D`): o
   disco macio do campo e a mistura aditiva. */
const frag = /* glsl */ `
  varying vec4 vCor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    if (r > 0.5) discard;
    float a = pow(clamp(1.0 - r * 2.0, 0.0, 1.0), 1.6);
    vec3 cor = linearToOutputTexel(vec4(vCor.rgb, 1.0)).rgb;
    gl_FragColor = vec4(cor, a * vCor.a);
  }
`;

function geometria(l: Lote) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(l.pos, 3));
  g.setAttribute("aCor", new BufferAttribute(l.cor, 3));
  g.setAttribute("aInfo", new BufferAttribute(l.info, 4));
  g.setAttribute("aExtra", new BufferAttribute(l.extra, 4));
  /* A esfera de contorno é a da cidade inteira; o redemoinho a excede, e por
     isso o `frustumCulled` fica desligado no nó. */
  g.boundingSphere = new Sphere(new Vector3(), 16000);
  return g;
}

/** O referencial tangente do mapa (x leste, y norte, z para fora), o mesmo da
 *  cena sólida: `leste = norte × normal`, senão a cidade sai espelhada. */
function referencial() {
  const normal = new Vector3(...baseVector(SP_MAPA.centro.lat, SP_MAPA.centro.lon));
  const polo = new Vector3(...baseVector(90, 0));
  const norte = polo.clone().addScaledVector(normal, -polo.dot(normal)).normalize();
  const leste = norte.clone().cross(normal).normalize();
  const quaternion = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(leste, norte, normal));
  const posicao = normal.clone().multiplyScalar(1 + ALTURA_CHAO / RAIO_TERRA);
  return { posicao, quaternion };
}

export default function SaoPauloPontos({
  leve,
  composto,
  camadaBrilho,
}: {
  leve: boolean;
  /** O compositor da etapa 5 está de pé? Decide a gama do alfa (`GAMA_SRGB`). */
  composto: boolean;
  /** A camada do bloom, ou `undefined` (celular: sem compositor). */
  camadaBrilho?: number;
}) {
  const [nuvem, setNuvem] = useState<NuvemCidade | null>(null);
  const grupo = useRef<Group>(null);
  const massaNo = useRef<Points>(null);
  const aquece = useRef(0);

  useEffect(() => {
    let vivo = true;
    nuvemDaCidade(leve).then((n) => {
      if (vivo) setNuvem(n);
    });
    return () => {
      vivo = false;
    };
  }, [leve]);

  const base = useMemo(() => referencial(), []);

  const pecas = useMemo(() => {
    if (!nuvem) return null;
    const uniforms = {
      uBanda: {
        value: BANDAS.map(
          (b) => new Vector4(Math.log(b[0]), Math.log(b[1]), b[2] > 0 ? Math.log(b[2]) : 0, b[3] > 0 ? Math.log(b[3]) : 0),
        ),
      },
      uEixo: { value: new Vector2(nuvem.eixo[0], nuvem.eixo[1]) },
      uLnZoom: { value: 0 },
      uTempo: { value: 0 },
      uDpr: { value: 1 },
      uViewW: { value: 600 },
      uTeto: { value: TETO_PX },
      uPiso: { value: PISO_PX },
      uDisco: { value: 1 },
      uGamaAlfa: { value: 1 },
      uFachada: { value: 0 },
    };
    const material = new ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms,
      transparent: true,
      depthWrite: false,
      /* Como os pontos de terra: aditivo e sem teste de profundidade. */
      depthTest: false,
      blending: AdditiveBlending,
    });
    return {
      material,
      massa: geometria(nuvem.massa),
      energia: geometria(nuvem.energia),
    };
  }, [nuvem]);

  useEffect(
    () => () => {
      pecas?.material.dispose();
      pecas?.massa.dispose();
      pecas?.energia.dispose();
    },
    [pecas],
  );

  /* h7-D: A CIDADE SÓ ENTRA NO GRAFO COM O SHADER PRONTO. O programa dela é
     compilado em paralelo pelo driver (ver `guardaShader.ts`), nas duas
     variantes — direto na tela e dentro do compositor —, antes de o grupo
     existir. Antes, o aquecimento abaixo pagava essa compilação na thread
     principal, numa hora qualquer do giro do planeta. */
  const gl = useThree((estado) => estado.gl);
  const camera = useThree((estado) => estado.camera);
  const cenaR3f = useThree((estado) => estado.scene);
  const [compiladas, setCompiladas] = useState<typeof pecas>(null);
  useEffect(() => {
    if (!pecas) return;
    let vivo = true;
    const prova = new Points(pecas.massa, pecas.material);
    precompila(gl, prova, camera, cenaR3f, { tela: true, textura: !leve }).then(() => {
      if (vivo) setCompiladas(pecas);
    });
    return () => {
      vivo = false;
    };
  }, [pecas, gl, camera, cenaR3f, leve]);

  /* Pela REF do nó, e não pelo retorno do `useMemo`: mutar o retorno de um
     hook é o que o compilador do React proíbe (o mesmo motivo do laço do
     `HeroGlobe3D`). */
  useFrame((estado) => {
    const g = grupo.current;
    const no = massaNo.current;
    if (!g || !no) return;
    const q = cena();
    const u = (no.material as ShaderMaterial).uniforms;
    /* O AQUECIMENTO: nos dois primeiros quadros depois de a nuvem nascer o
       grupo desenha com a escala em zero — todo ponto sai pelo atalho do
       shader —, só para o programa compilar e os ~150 mil vértices subirem
       para a GPU AGORA, longe do mergulho. Sem isto o primeiro quadro da
       descida pagava a subida inteira (medido: 230 ms). */
    if (aquece.current < 2) {
      aquece.current += 1;
      g.visible = true;
      u.uLnZoom.value = 0;
      return;
    }
    const ativo = q.sp.ativo && q.sp.zoom > ZOOM_MIN;
    g.visible = ativo;
    if (!ativo) return;
    u.uLnZoom.value = Math.log(q.sp.zoom);
    /* O retrato da torre (fase `fachada`, 9.200 → 34.000): os vizinhos cedem
       entre 10.000 e 24.000 de escala — zero em toda a contemplação. */
    const tf = Math.min(1, Math.max(0, (u.uLnZoom.value - LN_FACHADA_0) / (LN_FACHADA_1 - LN_FACHADA_0)));
    u.uFachada.value = tf * tf * (3 - 2 * tf);
    u.uTempo.value = q.tempo;
    u.uDpr.value = estado.viewport.dpr;
    u.uViewW.value = estado.size.width * estado.viewport.dpr;
    /* O disco no cinema pode ser menor que o canvas (ver `cineDisco` no
       `HeroGlobe3D`): o raio dele em NDC é o lado aparente sobre o canvas. */
    u.uDisco.value = q.cineLado > 0 ? Math.min(1, q.cineLado / Math.max(1, estado.size.width)) : 1;
    u.uGamaAlfa.value = composto ? GAMA_SRGB : 1;
  });

  if (!pecas || compiladas !== pecas) return null;

  return (
    <group
      ref={grupo}
      visible={false}
      position={base.posicao}
      quaternion={base.quaternion}
      scale={1 / RAIO_TERRA}
    >
      <points
        ref={massaNo}
        geometry={pecas.massa}
        material={pecas.material}
        frustumCulled={false}
        renderOrder={2}
      />
      <points
        ref={(no: Points | null) => {
          /* `enable` e não `set`: a camada 0 continua ligada. */
          if (no && camadaBrilho !== undefined) no.layers.enable(camadaBrilho);
        }}
        geometry={pecas.energia}
        material={pecas.material}
        frustumCulled={false}
        renderOrder={3}
      />
    </group>
  );
}
