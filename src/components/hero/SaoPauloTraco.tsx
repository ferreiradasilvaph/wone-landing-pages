"use client";

/**
 * SÃO PAULO EM TRAÇO DE LUZ (rodada L1, no lugar de `SaoPauloPontos`).
 *
 * O mergulho inteiro, da órbita à fachada da torre e de volta, no MESMO traço
 * do planeta: linhas de espessura em pixel (`LineSegments2`), mistura aditiva,
 * a paleta creme/âmbar/laranja da marca. Os dados vêm de `cidadeTraco`:
 *
 *   vias      avenidas e ruas (22 km e 4 km), que se DESENHAM do começo para
 *             o fim enquanto a câmera desce, e SINAIS claros correndo pelas
 *             avenidas — o mesmo gesto do sinal no anel do logo;
 *   prédios   arame (telhado e quinas), que sobe do chão;
 *   torre     arestas laranja, pavimentos de quatro em quatro, um anel de luz
 *             no pé com um sinal dando a volta;
 *   letreiro  a marca em vetor nas fachadas, desenhada em traço.
 *
 * NADA AQUI É ESTADO DE REACT POR QUADRO. O zoom contínuo do mergulho é lido
 * de `cena().sp` num `useFrame` próprio, e cada camada se monta pela ESCALA
 * (ver `BANDAS`) — a subida desfaz a descida sozinha.
 *
 * CUSTO: os dados são montados uma vez, no ócio depois de a cena 3D montar,
 * em três fatias; fora do mergulho o grupo fica invisível (zero `drawcall`).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  type Group,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix4,
  Quaternion,
  Vector3,
} from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";

import { cena } from "./cena";
import SaoPauloLuz from "./SaoPauloLuz";
import {
  ALTURA_CHAO,
  BANDAS,
  letreiro,
  type Lote,
  predios,
  RAIO_TERRA,
  torre,
  vias22,
  vias4,
} from "./cidadeTraco";
import { baseVector } from "./globeMath";
import { SP_MAPA } from "./spMapa";

/** Abaixo desta escala a cidade não existe (as vias começam em 7 desde a L2). */
const ZOOM_MIN = 6.5;
const LN_FACHADA_0 = Math.log(10000);
const LN_FACHADA_1 = Math.log(24000);
/** L3: onde o traço passa a acento (a luz assume o corpo da cidade). */
const LN_ACENTO_0 = Math.log(1800);
const LN_ACENTO_1 = Math.log(6000);

/** Um lote vira um `LineSegments2` tracejado (o tracejado é a revelação). */
function linha(l: Lote, fio: number) {
  const g = new LineSegmentsGeometry();
  g.setPositions(l.pos);
  g.setColors(l.cor);
  const buf = new InstancedInterleavedBuffer(l.dist, 2, 1);
  g.setAttribute("instanceDistanceStart", new InterleavedBufferAttribute(buf, 1, 0));
  g.setAttribute("instanceDistanceEnd", new InterleavedBufferAttribute(buf, 1, 1));
  const m = new LineMaterial({
    linewidth: fio,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
    dashed: true,
    dashSize: 1000,
    gapSize: 1e6,
    opacity: 0,
  });
  const s = new LineSegments2(g, m);
  s.frustumCulled = false;
  return s;
}

/** O referencial tangente do mapa (x leste, y norte, z para fora). */
function referencial() {
  const normal = new Vector3(...baseVector(SP_MAPA.centro.lat, SP_MAPA.centro.lon));
  const polo = new Vector3(...baseVector(90, 0));
  const norte = polo.clone().addScaledVector(normal, -polo.dot(normal)).normalize();
  const leste = norte.clone().cross(normal).normalize();
  const quaternion = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(leste, norte, normal));
  const posicao = normal.clone().multiplyScalar(1 + ALTURA_CHAO / RAIO_TERRA);
  return { posicao, quaternion };
}

type Pecas = {
  v22: LineSegments2[];
  v4: LineSegments2[];
  predios: LineSegments2 | null;
  torre: LineSegments2[];
  anel: LineSegments2;
  letreiro: LineSegments2[];
  todas: LineSegments2[];
};

/** Rampa de montagem/saída de uma banda, em log da escala. */
function banda(lz: number, i: number) {
  const b = BANDAS[i];
  const a = Math.log(b[0]);
  const z = Math.log(b[1]);
  let m = Math.min(1, Math.max(0, (lz - a) / (z - a)));
  m = m * m * (3 - 2 * m);
  if (b[3] > 0) {
    const s0 = Math.log(b[2]);
    const s1 = Math.log(b[3]);
    let s = Math.min(1, Math.max(0, (lz - s0) / (s1 - s0)));
    s = s * s * (3 - 2 * s);
    m *= 1 - s;
  }
  return m;
}

export default function SaoPauloTraco({
  leve,
  composto = false,
  camadaBrilho,
}: {
  leve: boolean;
  /** O compositor está de pé? (a gama do alfa da luz, ver `GAMA_SRGB`) */
  composto?: boolean;
  camadaBrilho?: number;
}) {
  const [pecas, setPecas] = useState<Pecas | null>(null);
  const grupo = useRef<Group>(null);
  const sobe = useRef<Group>(null);
  const sobeTorre = useRef<Group>(null);
  const aquece = useRef(0);
  const largura = useRef(0);
  /** As mesmas peças, por REF: o laço muta os materiais, e mutar o valor de
   *  um `useState` é o que o compilador do React proíbe. */
  const vivas = useRef<Pecas | null>(null);

  /* Os dados, no ócio e em fatias (vias, prédios, torre e letreiro): nenhuma
     tarefa longa no meio do giro do planeta. */
  useEffect(() => {
    let vivo = true;
    const ocio = (f: () => void) =>
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(f, { timeout: 3000 })
        : window.setTimeout(f, 300);
    const parcial: Partial<Pecas> = {};
    ocio(() => {
      if (!vivo) return;
      const a = vias22();
      const b = vias4();
      const grossa = leve ? 1.25 : 1;
      parcial.v22 = [linha(a.ruas, 0.8), linha(a.avenidas, 1.3 * grossa), linha(a.sinais, 2.2)];
      parcial.v4 = [linha(b.ruas, 0.9), linha(b.avenidas, 1.5 * grossa), linha(b.sinais, 2.4)];
      ocio(() => {
        if (!vivo) return;
        parcial.predios = linha(predios(), 0.9);
        ocio(() => {
          if (!vivo) return;
          const t = torre();
          const l = letreiro();
          parcial.torre = [linha(t.pavimentos, 1), linha(t.arestas, 1.7)];
          parcial.anel = linha(t.anel, 1.6);
          parcial.letreiro = [linha(l.aneis, 2.4), linha(l.chevrons, 2.2)];
          const p = parcial as Pecas;
          p.todas = [...p.v22, ...p.v4, ...(p.predios ? [p.predios] : []), ...p.torre, p.anel, ...p.letreiro];
          if (camadaBrilho !== undefined) {
            for (const s of [p.v22[2], p.v4[2], p.torre[1], p.anel, ...p.letreiro]) s.layers.enable(camadaBrilho);
          }
          vivas.current = p;
          setPecas(p);
        });
      });
    });
    return () => {
      vivo = false;
    };
  }, [leve, camadaBrilho]);

  useEffect(
    () => () => {
      vivas.current?.todas.forEach((s) => {
        s.geometry.dispose();
        s.material.dispose();
      });
      vivas.current = null;
    },
    [],
  );

  const base = useMemo(() => referencial(), []);

  useFrame((estado) => {
    const g = grupo.current;
    const pecas = vivas.current;
    if (!g || !pecas) return;
    const q = cena();

    if (estado.size.width !== largura.current) {
      largura.current = estado.size.width;
      resolucao(pecas, estado.size.width, estado.size.height);
    }

    /* O AQUECIMENTO: dois quadros visíveis com tudo em alfa zero, para os
       programas compilarem (em paralelo, ver `guardaShader`) longe do mergulho. */
    if (aquece.current < 2) {
      aquece.current += 1;
      g.visible = true;
      return;
    }
    const ativo = q.sp.ativo && q.sp.zoom > ZOOM_MIN;
    g.visible = ativo;
    if (!ativo) return;

    const lz = Math.log(q.sp.zoom);
    const { mp, mt } = pintaCidade(pecas, lz, q.tempo);
    if (sobe.current) sobe.current.scale.z = Math.max(0.001, mp);
    if (sobeTorre.current) sobeTorre.current.scale.z = Math.max(0.001, mt);
  });

  if (!pecas) return null;

  return (
    <group ref={grupo} visible={false} position={base.posicao} quaternion={base.quaternion} scale={1 / RAIO_TERRA}>
      {pecas.v22.map((s, i) => (
        <primitive key={`v22-${i}`} object={s} renderOrder={2} />
      ))}
      {pecas.v4.map((s, i) => (
        <primitive key={`v4-${i}`} object={s} renderOrder={2} />
      ))}
      {/* L3: a MASSA de luz (janelas, telhados, correntes, a neblina) por
          baixo do traço — a mesma receita híbrida do planeta. */}
      <SaoPauloLuz leve={leve} composto={composto} camadaBrilho={camadaBrilho} />
      <group ref={sobe}>{pecas.predios ? <primitive object={pecas.predios} renderOrder={3} /> : null}</group>
      <primitive object={pecas.anel} renderOrder={3} />
      <group ref={sobeTorre}>
        {pecas.torre.map((s, i) => (
          <primitive key={`t-${i}`} object={s} renderOrder={4} />
        ))}
        {/* O letreiro sobe junto com a torre (é da fachada dela). */}
        {pecas.letreiro.map((s, i) => (
          <primitive key={`l-${i}`} object={s} renderOrder={5} />
        ))}
      </group>
    </group>
  );
}

/* --------------------------------------------------------------------------
   O QUADRO DA CIDADE, fora do componente: os objetos do three são mutados por
   quadro, e o compilador do React não deixa o laço mutar estado do React.
   -------------------------------------------------------------------------- */

function resolucao(pecas: Pecas, w: number, h: number) {
  for (const s of pecas.todas) s.material.resolution.set(w, h);
}

/** As vias se DESENHAM: o tracejado de 1000·m sobre a distância normalizada
 *  de cada via. Os sinais correm por `dashOffset`. */
function vias(lista: LineSegments2[], m: number, t: number) {
  const [ruas, avenidas, sinais] = lista;
  ruas.material.opacity = m;
  ruas.material.dashSize = 1000 * m;
  avenidas.material.opacity = m;
  avenidas.material.dashSize = 1000 * m;
  sinais.material.opacity = m * m;
  sinais.material.dashSize = 45;
  sinais.material.gapSize = 955;
  sinais.material.dashOffset = -t * 115;
  for (const s of lista) s.visible = m > 0.003;
}

function pintaCidade(pecas: Pecas, lz: number, t: number) {
  const tf = Math.min(1, Math.max(0, (lz - LN_FACHADA_0) / (LN_FACHADA_1 - LN_FACHADA_0)));
  const fachada = tf * tf * (3 - 2 * tf);
  /* L3, O TRAÇO VIRA ACENTO: da metade do mergulho até a contemplação a massa
     de luz (`SaoPauloLuz`) assume o corpo da cidade, e o arame dos prédios,
     os pavimentos da torre e as ruas cedem. As avenidas (o contorno), as
     arestas da torre e o letreiro ficam inteiros. */
  const ta = Math.min(1, Math.max(0, (lz - LN_ACENTO_0) / (LN_ACENTO_1 - LN_ACENTO_0)));
  const acento = ta * ta * (3 - 2 * ta);
  vias(pecas.v22, banda(lz, 0), t);
  const m4 = banda(lz, 1) * (1 - 0.35 * fachada);
  vias(pecas.v4, m4, t);
  pecas.v4[0].material.opacity = m4 * (1 - 0.5 * acento);

  /* Os prédios SOBEM do chão (escala em z do grupo) e cedem no retrato. */
  const mp = banda(lz, 2);
  if (pecas.predios) {
    pecas.predios.material.opacity = mp * (1 - 0.8 * fachada) * (1 - 0.85 * acento);
    pecas.predios.visible = mp > 0.003;
  }

  const mt = banda(lz, 3);
  for (const s of pecas.torre) {
    s.material.opacity = mt;
    s.visible = mt > 0.003;
  }
  /* Os pavimentos de quatro em quatro: as janelas de luz já dizem os andares. */
  pecas.torre[0].material.opacity = mt * (1 - 0.85 * acento);
  /* As arestas ficam (desenham a torre), um degrau abaixo da luz de dentro. */
  pecas.torre[1].material.opacity = mt * (1 - 0.4 * acento) * (1 - 0.3 * fachada);
  /* O anel do pé: aparece com a torre, e o sinal dá a volta nele. */
  const an = pecas.anel.material;
  an.opacity = mt;
  an.dashSize = 1000 * mt;
  pecas.anel.visible = mt > 0.003;

  /* O letreiro é DESENHADO em traço, como se a caneta passasse. */
  const ml = banda(lz, 4);
  for (const s of pecas.letreiro) {
    s.material.opacity = Math.min(1, ml * 1.6);
    s.material.dashSize = 1000 * ml;
    s.visible = ml > 0.003;
  }
  return { mp, mt };
}
