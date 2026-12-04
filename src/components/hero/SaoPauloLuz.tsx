"use client";

/**
 * SÃO PAULO EM LUZ — a MASSA da cidade nos dois últimos zooms (rodada L3).
 *
 * O globo é híbrido (partículas + traço) e o dono o considera perfeito; a
 * cidade, em arame puro, lia como "formas geométricas". Esta camada põe na
 * cidade a mesma matéria do planeta: pontos aditivos creme/âmbar/laranja com
 * o disco macio do campo (pow 1,6) — janelas, telhados, a luz que vaza dos
 * quarteirões e as correntes de faróis nas vias —, e o traço da
 * `SaoPauloTraco` passa a ser o acento por cima.
 *
 * Dois `Points` com o mesmo material: `massa` (creme/frio, fora do brilho) e
 * `energia` (âmbar/laranja, na camada do bloom no desktop).
 *
 * PROFUNDIDADE: o que está ATRÁS da torre (em relação à câmera) e longe do
 * eixo dela esfria e apaga — uma neblina de luz, que dá à cidade a distância
 * que o arame não tinha. No retrato da torre (`fachada`) os vizinhos cedem,
 * mais ainda os que ficam entre ela e a câmera.
 *
 * CUSTO: os pontos nascem num Web Worker (`cidadeLuz.worker.ts`) depois que a
 * cena 3D montou, o programa é compilado em paralelo (`precompila`) antes de
 * o nó existir, e fora do mergulho o grupo nem desenha. Nada de estado de
 * React por quadro: o zoom contínuo de `cena().sp` vai direto num uniforme.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  type Group,
  Points,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
} from "three";

import { cena, GAMA_SRGB } from "./cena";
import { BANDAS } from "./cidadeTraco";
import type { LoteLuz, LuzCidade } from "./cidadeLuz";
import { precompila } from "./guardaShader";

/** O teto do ponto, em px de CSS: o maior grão do planeta em repouso. */
const TETO_PX = 3.4;
/** Abaixo disto (px de CSS) o ponto não encolhe — o alfa é que cai. */
const PISO_PX = 1.5;
/** Abaixo desta escala a cidade em luz não existe (as vias de 4 km nascem em 500). */
const ZOOM_MIN = 400;
const LN_FACHADA_0 = Math.log(10000);
const LN_FACHADA_1 = Math.log(24000);

const vert = /* glsl */ `
  attribute vec3 aCor;
  attribute vec4 aInfo;   /* tamanho (m), alfa, fase, banda */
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

    /* A MONTAGEM, pela escala, cada ponto com o seu atraso (a fase). */
    float m = clamp((uLnZoom - b.x) / (b.y - b.x) * 1.4 - fase * 0.4, 0.0, 1.0);
    m = m * m * (3.0 - 2.0 * m);
    float a = aInfo.y * m;
    if (a <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vCor = vec4(0.0);
      return;
    }

    vec3 p = position;
    vec3 cor = aCor;
    if (cam == 1) {
      if (aExtra.w != 0.0) {
        /* AS CORRENTES: o ponto desliza pelo trecho da via e acende e apaga
           numa janela senoidal — fluxo, não tracejado. */
        float L = aExtra.z;
        float u = fract(uTempo * aExtra.w / L + fase * 7.0);
        p.xy += aExtra.xy * (u - 0.5) * L;
        a *= 0.25 + 0.75 * sin(3.14159 * u);
      } else {
        /* A luz difusa da rua respira devagar. */
        a *= 0.8 + 0.2 * sin(uTempo * 0.5 + fase * 40.0);
      }
    } else {
      /* As faces de costas ficam fracas. */
      vec3 nv = normalize(normalMatrix * aExtra.xyz);
      a *= mix(aExtra.w, 1.0, smoothstep(-0.25, 0.3, nv.z));
      /* O cintilar miúdo das janelas — a respiração do planeta, em alfa. */
      a *= 0.84 + 0.16 * sin(uTempo * (0.5 + fase * 1.6) + fase * 31.0);
      /* Os prédios sobem do chão enquanto montam. */
      p.z *= m;
    }

    vec4 vp = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * vp;

    float escalaM = length(modelViewMatrix[0].xyz);
    float dist = length(p.xy - uEixo);

    /* A NEBLINA DE LUZ: o que está atrás da torre e longe do eixo esfria e
       apaga. É o que dá profundidade à cidade. */
    vec4 eixoV = modelViewMatrix * vec4(uEixo, 60.0, 1.0);
    float atras = (eixoV.z - vp.z) / escalaM;
    float nevoa = smoothstep(120.0, 1300.0, atras) * 0.7 + smoothstep(700.0, 1900.0, dist) * 0.3;
    nevoa = clamp(nevoa, 0.0, 1.0);
    a *= 1.0 - 0.72 * nevoa;
    cor = mix(cor, cor * vec3(0.55, 0.6, 0.85), nevoa * 0.6);

    /* O RETRATO DA TORRE: os vizinhos cedem, mais os que estão entre a torre
       e a câmera. */
    if (cam != 3 && uFachada > 0.0) {
      float frente = smoothstep(0.0, 120.0, (vp.z - eixoV.z) / escalaM);
      float longe = 0.5 + 0.5 * (1.0 - smoothstep(60.0, 320.0, dist));
      a *= mix(1.0, 0.85 * longe * (1.0 - 0.6 * frente), uFachada);
    }

    /* METROS → PIXELS pela própria matriz, com teto; energia conservada abaixo
       do piso. */
    float pxm = escalaM * projectionMatrix[0][0] * uViewW * 0.5;
    float s = aInfo.x * pxm;
    float piso = uPiso * uDpr;
    if (s < piso) {
      float r = s / piso;
      a *= r;
      s = piso;
    }
    /* O teto: as manchas difusas (> 6 m) podem ser largas; as janelas da
       TORRE passam um pouco do grão do planeta, para as vizinhas se tocarem no
       retrato e a fachada ler como um corpo de luz, não como grade de pontos. */
    gl_PointSize = min(s, uTeto * uDpr * (aInfo.x > 6.0 ? 4.0 : cam == 3 ? 1.6 : 1.0));

    vec2 ndc = gl_Position.xy / gl_Position.w;
    if (length(ndc) > 1.02 * uDisco || a <= 0.002) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vCor = vec4(0.0);
      return;
    }

    vCor = vec4(cor, pow(clamp(a, 0.0, 1.0), 1.0 + (uGamaAlfa - 1.0) * 0.35));
  }
`;

/* O MESMO fragmento dos pontos de terra do planeta: o disco macio do campo e
   a mistura aditiva. */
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

function geometria(l: LoteLuz) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(l.pos, 3));
  g.setAttribute("aCor", new BufferAttribute(l.cor, 3));
  g.setAttribute("aInfo", new BufferAttribute(l.info, 4));
  g.setAttribute("aExtra", new BufferAttribute(l.extra, 4));
  g.boundingSphere = new Sphere(new Vector3(), 16000);
  return g;
}

/** A luz da cidade, uma vez por variante e por página. */
const CACHE = new Map<boolean, Promise<LuzCidade | null>>();

function luzDaCidade(leve: boolean) {
  let p = CACHE.get(leve);
  if (p) return p;
  p = new Promise<LuzCidade | null>((resolve) => {
    /* O plano B (worker não nasce ou falha): o amostrador aqui mesmo, no
       ócio — uma tarefa só, mas nunca dentro do mergulho. */
    const aqui = () => {
      const roda = () =>
        import("./cidadeLuz").then(({ geraLuzDaCidade }) => resolve(geraLuzDaCidade(leve)), () => resolve(null));
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(roda, { timeout: 4000 });
      else window.setTimeout(roda, 300);
    };
    try {
      const w = new Worker(new URL("./cidadeLuz.worker.ts", import.meta.url));
      w.onmessage = (e: MessageEvent<LuzCidade>) => {
        resolve(e.data);
        w.terminate();
      };
      w.onerror = () => {
        w.terminate();
        aqui();
      };
      w.postMessage({ leve });
    } catch {
      aqui();
    }
  });
  CACHE.set(leve, p);
  return p;
}

export default function SaoPauloLuz({
  leve,
  composto,
  camadaBrilho,
}: {
  leve: boolean;
  composto: boolean;
  camadaBrilho?: number;
}) {
  const [luz, setLuz] = useState<LuzCidade | null>(null);
  const grupo = useRef<Group>(null);
  const massaNo = useRef<Points>(null);
  const aquece = useRef(0);

  useEffect(() => {
    let vivo = true;
    luzDaCidade(leve).then((l) => {
      if (vivo) setLuz(l);
    });
    return () => {
      vivo = false;
    };
  }, [leve]);

  const pecas = useMemo(() => {
    if (!luz) return null;
    const uniforms = {
      uBanda: {
        value: BANDAS.map(
          (b) => new Vector4(Math.log(b[0]), Math.log(b[1]), b[2] > 0 ? Math.log(b[2]) : 0, b[3] > 0 ? Math.log(b[3]) : 0),
        ),
      },
      uEixo: { value: new Vector2(luz.eixo[0], luz.eixo[1]) },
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
      depthTest: false,
      blending: AdditiveBlending,
    });
    return { material, massa: geometria(luz.massa), energia: geometria(luz.energia) };
  }, [luz]);

  useEffect(
    () => () => {
      pecas?.material.dispose();
      pecas?.massa.dispose();
      pecas?.energia.dispose();
    },
    [pecas],
  );

  /* A CIDADE SÓ ENTRA NO GRAFO COM O SHADER PRONTO (compilado em paralelo
     pelo driver, nas duas variantes: direto na tela e dentro do compositor). */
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

  useFrame((estado) => {
    const g = grupo.current;
    const no = massaNo.current;
    if (!g || !no) return;
    const q = cena();
    const u = (no.material as ShaderMaterial).uniforms;
    /* O AQUECIMENTO: dois quadros com tudo fora (zoom 0) para os vértices
       subirem para a GPU agora, longe do mergulho. */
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
    const tf = Math.min(1, Math.max(0, (u.uLnZoom.value - LN_FACHADA_0) / (LN_FACHADA_1 - LN_FACHADA_0)));
    u.uFachada.value = tf * tf * (3 - 2 * tf);
    u.uTempo.value = q.tempo;
    u.uDpr.value = estado.viewport.dpr;
    u.uViewW.value = estado.size.width * estado.viewport.dpr;
    u.uDisco.value = q.cineLado > 0 ? Math.min(1, q.cineLado / Math.max(1, estado.size.width)) : 1;
    u.uGamaAlfa.value = composto ? GAMA_SRGB : 1;
  });

  if (!pecas || compiladas !== pecas) return null;

  return (
    <group ref={grupo} visible={false}>
      <points ref={massaNo} geometry={pecas.massa} material={pecas.material} frustumCulled={false} renderOrder={1} />
      <points
        ref={(no: Points | null) => {
          if (no && camadaBrilho !== undefined) no.layers.enable(camadaBrilho);
        }}
        geometry={pecas.energia}
        material={pecas.material}
        frustumCulled={false}
        renderOrder={1}
      />
    </group>
  );
}
