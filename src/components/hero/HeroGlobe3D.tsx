"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { AdditiveBlending, type Group, type Mesh, type Object3D, type OrthographicCamera, Vector3 } from "three";
/* As linhas de espessura em PIXEL vêm dos exemplos do próprio three (as mesmas
   das placas de Prêmios): cada segmento é um quadrilátero em espaço de tela,
   com largura em px de CSS e borda suavizada no shader. É o que deixa o traço
   do planeta, da rede e da cidade na mesma escala de fios do resto da página,
   perto ou longe. */
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";

import {
  ARCO_PASSOS,
  CAMADA_BRILHO,
  cena,
  type Cena,
  CHEGOU_DENTRO,
  CHEGOU_FORA,
  PULSO_MS,
  VIGIA_DENTRO,
  VIGIA_FORA,
  ZOOM_ANEL,
} from "./cena";
import { alvo, EUROPEUS, naPerna, PLANETA_K, PLANETA_K_LEVE, rede, REDE_PASSOS, REDE_PERNAS } from "./globeMath";
import { linear } from "./cidadeTraco";
import { COR, costas, type Costas, grade, indicePais, TRACO } from "./tracos";
import SaoPauloTraco from "./SaoPauloTraco";
import { GUARDA, instalaGuarda } from "./guardaShader";

/* --------------------------------------------------------------------------
   O PÓS-PROCESSAMENTO, NUM CHUNK PRÓPRIO E SÓ NO DESKTOP: o brilho seletivo
   (sinais, anéis, núcleo dos arcos, torre e letreiro), o grão e o FXAA da
   cidade. O celular nunca baixa o chunk.
   -------------------------------------------------------------------------- */
const HeroGlobePos = dynamic(() => import("./HeroGlobePos"), {
  ssr: false,
  loading: () => null,
});

/* --------------------------------------------------------------------------
   O PLANETA EM 3D, EM TRAÇO DE LUZ (rodada L1)

   A cena 3D desenha o MESMO planeta do canvas 2D e da imagem estática
   (`tracos.ts`): costas em fio creme, a face de trás quase apagada, o
   graticulado, os sete países com a costa em âmbar (o da vez em laranja, com
   halo), o aro do limbo com um SINAL dando a volta. Nada de `Points`: tudo é
   `LineSegments2`. Por cima, a rede em arcos, o SINAL que corre no arco do voo
   e nas pernas, e os anéis do pouso em traço.

   QUEM MANDA É O LAÇO DO 2D. `frameloop` é `demand` e ninguém chama
   `invalidate()`: quem desenha é `entrega()` (em `cena.ts`), chamada pelo laço
   do `HeroGlobe` no MESMO `requestAnimationFrame` em que o 2D se desenhou. Um
   relógio, um estado — e pausa de graça (aba oculta, hero fora da tela).

   A GEOMETRIA É A DO 2D: um `Group` com `rotation = (pitch, yaw, 0)` e uma
   `OrthographicCamera` de frustum ±1 com `zoom = escala·K` põem cada ponto da
   superfície no mesmo pixel do canvas 2D — e os pinos DOM ficam colados.
   -------------------------------------------------------------------------- */

/** A esfera que esconde a face de trás (só profundidade, nenhuma cor). */
const RAIO_ESFERA = 0.9985;

/** A duração do crossfade, igual à do `.globe-tres` em `hero.css`. */
const FADE_MS = 600;

/** Os arcos da rede (os mesmos números das partículas). */
const REDE_FIO = 1.9;
const REDE_ALFA = 0.3;
const REDE_FRACA = 0.47;
const NUCLEO_FIO = 0.85;
const NUCLEO_ALFA = 0.26;
const FLASH_FIO = 2.2;
const FLASH_MS = 1000;

/** O sinal do voo: quanto da perna ele ocupa e em quantos pedaços. */
const SINAL_U = 0.16;
const SINAL_PASSOS = 12;
/** Sinais livres correndo nas pernas da rede (só desktop). */
const SINAIS_LIVRES = 2;
const SINAL_VEL = 0.42;

/** Os anéis do pouso: alvo, pulso e onda. */
const ANEL_SEG = 48;
const PULSO_RAIO = 26;
const PULSO_ALFA = 0.6;
const ONDA_MS = 900;
const ONDA_ALFA = 0.18;

/** O código de moeda da cidade que ganha o mergulho. */
const CIDADE_MERGULHO = "BRL";

/** Smoothstep entre dois limites — a mesma curva da casa. */
function suavinha(x: number, a: number, b: number) {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/* --------------------------------------------------------------- helpers */

function material(fio: number, o: { aditivo?: boolean; prof?: boolean; alfa?: number; cor?: boolean } = {}) {
  const m = new LineMaterial({
    linewidth: fio,
    vertexColors: o.cor ?? true,
    transparent: true,
    opacity: o.alfa ?? 1,
    depthWrite: false,
    depthTest: o.prof ?? true,
  });
  if (o.aditivo !== false) m.blending = AdditiveBlending;
  return m;
}

function fixa(pos: Float32Array, cor: Float32Array, m: LineMaterial) {
  const g = new LineSegmentsGeometry();
  g.setPositions(pos);
  g.setColors(cor);
  const l = new LineSegments2(g, m);
  l.frustumCulled = false;
  return l;
}

/** Uma linha que se reescreve por quadro: os arrays são os do buffer. */
function dinamica(nSeg: number, m: LineMaterial) {
  const pos = new Float32Array(nSeg * 6);
  const cor = new Float32Array(nSeg * 6);
  const l = fixa(pos, cor, m);
  const marca = () => {
    const g = l.geometry;
    (g.attributes.instanceStart as unknown as { data: { needsUpdate: boolean } }).data.needsUpdate = true;
    (g.attributes.instanceColorStart as unknown as { data: { needsUpdate: boolean } }).data.needsUpdate = true;
  };
  return { l, pos, cor, marca };
}

/** Segmentos [a,b] de polilinhas de `Costas`, filtrados e coloridos. */
function segmentos(d: Costas, quer: (i: number) => boolean, cor: (i: number) => readonly number[], raio = 1) {
  const p: number[] = [];
  const c: number[] = [];
  for (let j = 0; j + 1 < d.inicio.length; j += 1) {
    for (let i = d.inicio[j]; i < d.inicio[j + 1] - 1; i += 1) {
      if (!quer(i)) continue;
      const k = cor(i);
      p.push(d.v[i * 3] * raio, d.v[i * 3 + 1] * raio, d.v[i * 3 + 2] * raio);
      p.push(d.v[i * 3 + 3] * raio, d.v[i * 3 + 4] * raio, d.v[i * 3 + 5] * raio);
      c.push(k[0], k[1], k[2], k[0], k[1], k[2]);
    }
  }
  return { pos: new Float32Array(p.length ? p : [0, 0, 0, 0, 0, 0]), cor: new Float32Array(c.length ? c : [0, 0, 0, 0, 0, 0]) };
}

/** Pontos de uma polilinha de base `pts` (de `rede()`) em segmentos. */
function emSegmentos(pts: Float32Array, inicio: number, n: number) {
  const s = new Float32Array((n - 1) * 6);
  for (let i = 0; i < n - 1; i += 1) {
    const a = (inicio + i) * 3;
    s.set(pts.subarray(a, a + 6), i * 6);
  }
  return s;
}

/* ------------------------------------------------------------- o planeta */

function Planeta({
  aoDesenhar,
  aoBrilhar,
  aoCidade,
  leve,
}: {
  aoDesenhar: () => void;
  aoBrilhar: (objetos: Object3D[]) => void;
  aoCidade: (dentro: boolean) => void;
  leve: boolean;
}) {
  const grupo = useRef<Group>(null);
  const aroNo = useRef<Group>(null);
  const esferaNo = useRef<Mesh>(null);
  const avanca = useThree((estado) => estado.advance);
  const apareceu = useRef(false);
  const completaVista = useRef(false);
  const montouEm = useRef(0);

  /** TUDO O QUE A CENA TEM, montado UMA vez. */
  const cena3d = useMemo(() => {
    const cos = costas();
    const gr = grade();
    const creme = linear(COR.creme, TRACO.costaFrente.alfa);
    const gradeCor = linear(COR.creme, TRACO.grade.alfa);

    /* A face de trás: TODAS as costas, sem teste de profundidade, apagadas. */
    const t = segmentos(cos, () => true, () => linear(COR.creme, TRACO.costaTras.alfa));
    const tras = fixa(t.pos, t.cor, material(TRACO.costaTras.fio, { prof: false }));

    /* A frente: costas creme fora dos países atendidos + o graticulado. */
    const f1 = segmentos(cos, (i) => cos.pais[i] === 0, () => creme);
    const f2 = segmentos(gr, () => true, () => gradeCor);
    const fp = new Float32Array(f1.pos.length + f2.pos.length);
    fp.set(f1.pos);
    fp.set(f2.pos, f1.pos.length);
    const fc = new Float32Array(f1.cor.length + f2.cor.length);
    fc.set(f1.cor);
    fc.set(f2.cor, f1.cor.length);
    const frente = fixa(fp, fc, material(TRACO.costaFrente.fio));

    /* Os sete países: âmbar. O da vez é recolorido na troca (ver `pinta`). */
    const ip: number[] = [];
    for (let j = 0; j + 1 < cos.inicio.length; j += 1) {
      for (let i = cos.inicio[j]; i < cos.inicio[j + 1] - 1; i += 1) if (cos.pais[i] > 0) ip.push(i);
    }
    const p = segmentos(cos, (i) => cos.pais[i] > 0, () => linear(COR.ambar, TRACO.pais.alfa));
    /* Mistura NORMAL, não aditiva: nas juntas os segmentos se sobrepõem, e
       somando laranja com laranja (mais o halo e a face de trás) o verde
       satura e a costa do país da vez saía AMARELA no celular, que não tem
       o compositor (medido na captura L1 de 390). */
    const paises = fixa(p.pos, p.cor, material(TRACO.ativo.fio, { aditivo: false }));
    const halo = fixa(p.pos, new Float32Array(p.cor.length), material(TRACO.ativoHalo.fio));
    const ambar = linear(COR.ambar, TRACO.pais.alfa * 0.85);
    const laranja = linear(COR.laranja, TRACO.ativo.alfa);
    const laranjaHalo = linear(COR.laranja, TRACO.ativoHalo.alfa);
    const pinta = (code: string) => {
      const a = indicePais(code);
      const corP = (paises.geometry.attributes.instanceColorStart as unknown as { data: { array: Float32Array; needsUpdate: boolean } }).data;
      const corH = (halo.geometry.attributes.instanceColorStart as unknown as { data: { array: Float32Array; needsUpdate: boolean } }).data;
      ip.forEach((i, s) => {
        const eh = cos.pais[i] === a;
        const k = eh ? laranja : ambar;
        const h = eh ? laranjaHalo : [0, 0, 0];
        for (let v = 0; v < 2; v += 1) {
          corP.array.set(k, s * 6 + v * 3);
          corH.array.set(h, s * 6 + v * 3);
        }
      });
      corP.needsUpdate = true;
      corH.needsUpdate = true;
    };

    /* O ARO do limbo e o SINAL nele: fora do grupo que gira (a silhueta de
       uma esfera numa ortográfica é sempre o mesmo círculo). */
    const N = 128;
    const aroPos = new Float32Array(N * 6);
    for (let k = 0; k < N; k += 1) {
      const a0 = (k / N) * Math.PI * 2;
      const a1 = ((k + 1) / N) * Math.PI * 2;
      aroPos.set([Math.cos(a0), Math.sin(a0), 0, Math.cos(a1), Math.sin(a1), 0], k * 6);
    }
    const cheia = (hex: string, a: number) => {
      const c = linear(hex, a);
      const arr = new Float32Array(N * 6);
      for (let k = 0; k < N * 2; k += 1) arr.set(c, k * 3);
      return arr;
    };
    const aroHalo = fixa(aroPos, cheia(COR.laranja, TRACO.aroHalo.alfa), material(TRACO.aroHalo.fio, { prof: false }));
    const aro = fixa(aroPos, cheia(COR.creme, TRACO.aro.alfa), material(TRACO.aro.fio, { prof: false }));
    const sinalAro = dinamica(16, material(TRACO.sinal.fio, { prof: false }));

    /* A REDE: os sete arcos, corpo laranja e núcleo creme. */
    const pts = rede();
    const n = REDE_PASSOS + 1;
    const seg = (n - 1) * REDE_PERNAS.length;
    const posRede = new Float32Array(seg * 6);
    const corRede = new Float32Array(seg * 6);
    const corNucleo = new Float32Array(seg * 6);
    let k = 0;
    for (let pp = 0; pp < REDE_PERNAS.length; pp += 1) {
      const forca = REDE_PERNAS[pp].some((c) => EUROPEUS.has(c)) ? 1 : REDE_FRACA;
      posRede.set(emSegmentos(pts, pp * n, n), k * 6);
      const cl = linear(COR.laranja, forca);
      const cn = linear(COR.creme, forca);
      for (let s = 0; s < (n - 1) * 2; s += 1) {
        corRede.set(cl, (k * 2 + s) * 3);
        corNucleo.set(cn, (k * 2 + s) * 3);
      }
      k += n - 1;
    }
    const linhaRede = fixa(posRede, corRede, material(REDE_FIO, { aditivo: false, alfa: REDE_ALFA }));
    const linhaNucleo = fixa(posRede, corNucleo, material(NUCLEO_FIO, { aditivo: false, alfa: NUCLEO_ALFA }));
    linhaNucleo.visible = !leve;
    const gFlash = new LineSegmentsGeometry();
    gFlash.setPositions(new Float32Array((n - 1) * 2 * 6));
    const mFlash = new LineMaterial({
      color: 0xff7700,
      linewidth: FLASH_FIO,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const linhaFlash = new LineSegments2(gFlash, mFlash);
    linhaFlash.frustumCulled = false;
    linhaFlash.visible = false;

    /* OS SINAIS: o do voo e os livres, num objeto só. */
    const sinais = dinamica(SINAL_PASSOS * (1 + SINAIS_LIVRES), material(2.2));
    /* OS ANÉIS do pouso, em traço. */
    const aneis = dinamica(ANEL_SEG * 3, material(1.5, { aditivo: false }));

    return {
      tras,
      frente,
      paises,
      halo,
      pinta,
      aro,
      aroHalo,
      sinalAro,
      linhaRede,
      linhaNucleo,
      linhaFlash,
      gFlash,
      pts,
      n,
      sinais,
      aneis,
      todas: [tras, frente, paises, halo, aro, aroHalo, sinalAro.l, linhaRede, linhaNucleo, linhaFlash, sinais.l, aneis.l],
    };
  }, [leve]);

  /* A PONTE: o laço do 2D passa a ter como desenhar esta cena. */
  useEffect(() => {
    const atual = cena();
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
      for (const l of cena3d.todas) {
        l.geometry.dispose();
        l.material.dispose();
      }
    },
    [cena3d],
  );

  const escala = useRef(0);
  const vela = useRef(-1);
  const cidade = useRef(-1);
  const quadros = useRef(0);
  const tela = useRef(0);
  const ondaT0 = useRef(-99);
  const naCidade = useRef(false);
  /* O MODO CINEMA: o lado do canvas enquanto ele dura (0 = fora), o do disco no
     fundo do mergulho, o da caixa quando começou e o centro de destino. Medidos
     UMA vez, na entrada. */
  const cineM = useRef(0);
  const cineDisco = useRef(0);
  const cineBase = useRef(0);
  const cineAlvo = useRef<[number, number]>([0, 0]);
  const livres = useRef(LIVRES.map((l) => ({ ...l })));
  const relogioLivre = useRef(-1);

  useFrame((estado) => {
    const camera = estado.camera as OrthographicCamera;
    const q = cena();
    const g = grupo.current;
    const aroG = aroNo.current;
    if (!g || !aroG) return;
    const c3 = cena3d;

    /* ------------------------------------------- a câmera do quadro */
    const mergulho = q.sp.ativo;
    const zoom = mergulho ? q.sp.zoom : q.escala;
    if (mergulho) {
      g.rotation.set(q.sp.pitch, q.sp.yaw, 0);
      g.position.set(q.sp.x, q.sp.y, 0);
    } else {
      g.rotation.set(q.pitch, q.yaw, 0);
      g.position.set(0, 0, 0);
    }
    aroG.position.copy(g.position);

    /* ------------------------------------------------ O MODO CINEMA
       A caixa do 3D salta UMA vez para o tamanho final (uma `setSize` só) e o
       crescimento vira CÂMERA; a viagem até o meio da janela é `transform` na
       caixa do globo inteira (composição, CLS zero). Ver a história em
       `hero.css` (`.globe-tres`). */
    const divCine = estado.gl.domElement.closest(".globe-tres") as HTMLElement | null;
    if (divCine) {
      if (q.cine > 0 && cineM.current === 0) {
        const caixa = divCine.parentElement as HTMLElement | null;
        const base = caixa?.clientWidth ?? 0;
        if (caixa && base > 0) {
          /* O teto é a banda abaixo da barra (65 px), com 18 px de respiro. */
          const BARRA = 65;
          const RESPIRO = 18;
          const M = Math.round(Math.min(window.innerWidth * 0.82, window.innerHeight - BARRA - RESPIRO * 2));
          cineBase.current = base;
          cineM.current = Math.max(base, M);
          cineDisco.current = M;
          const rc = caixa.getBoundingClientRect();
          cineAlvo.current = [window.innerWidth / 2 - rc.left, BARRA + (window.innerHeight - BARRA) / 2 - rc.top];
          /* O canto de cima à esquerda não se mexe (CLS): a caixa cresce para a
             direita e para baixo, e todo o recentramento vive no transform. */
          divCine.style.inset = "auto";
          divCine.style.left = "0px";
          divCine.style.top = "0px";
          divCine.style.width = cineM.current + "px";
          divCine.style.height = cineM.current + "px";
        }
      } else if (q.cine === 0 && q.mergulho === 0 && cineM.current !== 0) {
        cineM.current = 0;
        /* A ordem importa: limpa tudo, e o atalho `inset` por último. */
        divCine.style.width = "";
        divCine.style.height = "";
        divCine.style.transform = "";
        divCine.style.inset = "0";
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
      const aparente = base + (cineDisco.current - base) * q.mergulho;
      const mv = q.cine;
      const cx = base / 2 + (cineAlvo.current[0] - base / 2) * mv;
      const cy = base / 2 + (cineAlvo.current[1] - base / 2) * mv;
      const caixaGlobo = divCine.parentElement as HTMLElement | null;
      if (caixaGlobo) {
        caixaGlobo.style.transform = "translate(" + (cx - base / 2).toFixed(1) + "px," + (cy - base / 2).toFixed(1) + "px)";
      }
      divCine.style.transform = "translate(" + ((base - M) / 2).toFixed(1) + "px," + ((base - M) / 2).toFixed(1) + "px)";
      kCine = aparente / M;
      q.cineLado = aparente;
      q.cineX = base / 2;
      q.cineY = base / 2;
    }

    /* O ZOOM: `escala·K` fora do mergulho (o planeta inteiro na caixa); na
       descida o K volta a 1 entre os zooms 1,4 e 6. */
    const kBase = leve ? PLANETA_K_LEVE : PLANETA_K;
    const kPlaneta = mergulho ? kBase + (1 - kBase) * suavinha(zoom, 1.4, 6) : kBase;
    const zoomCam = zoom * kCine * kPlaneta;
    if (divCine) {
      const vig = (50 + 22 * (1 - suavinha(zoomCam, 0.95, 1.5))) * kCine;
      const txt = vig.toFixed(1) + "%";
      if (divCine.style.getPropertyValue("--vigia") !== txt) divCine.style.setProperty("--vigia", txt);
    }
    if (zoomCam !== escala.current) {
      escala.current = zoomCam;
      camera.zoom = zoomCam;
      camera.updateProjectionMatrix();
    }

    /* A RESOLUÇÃO das linhas: só na mudança de tamanho. */
    if (estado.size.width !== tela.current) {
      tela.current = estado.size.width;
      resolucao(c3.todas, estado.size.width, estado.size.height);
    }

    /* ------------------------------------------- o planeta cede a vez
       Tudo do planeta apaga por `sp.pontos`, que sai da ESCALA: some na
       descida e volta na subida no mesmo zoom. */
    const velaGlobo = mergulho ? q.sp.pontos : 1;
    if (velaGlobo !== vela.current) {
      vela.current = velaGlobo;
      const vivo = velaGlobo > 0.004;
      acende([c3.tras, c3.frente, c3.paises, c3.halo, c3.aro, c3.aroHalo, c3.sinalAro.l, c3.sinais.l, c3.aneis.l], velaGlobo, vivo);
      acende([c3.linhaRede], REDE_ALFA * velaGlobo, vivo);
      acende([c3.linhaNucleo], NUCLEO_ALFA * velaGlobo, !leve && vivo);
    }

    /* O PAÍS DA VEZ: a costa dele em laranja, e a onda do pouso. */
    if (q.cidade !== cidade.current) {
      const primeira = cidade.current === -1;
      cidade.current = q.cidade;
      c3.pinta(q.codigos[q.cidade] ?? "");
      montaFlash(q, c3);
      if (!primeira) ondaT0.current = q.tempo;
    }

    /* O FLASH da chegada à Europa: 1 s de laranja nas duas pernas da cidade. */
    const ativo = q.codigos[q.cidade] ?? "";
    const aceso = EUROPEUS.has(ativo) && q.fase === "pouso" && q.msFase < FLASH_MS ? 1 - q.msFase / FLASH_MS : 0;
    acende([c3.linhaFlash], 0.7 * aceso * velaGlobo, aceso > 0.004 && velaGlobo > 0.004);

    /* O SINAL do aro (o mesmo ângulo do 2D: o canvas mede no sentido
       horário com y para baixo, daí o seno negativo). */
    if (velaGlobo > 0.004) {
      const s = c3.sinalAro;
      const a0 = -2.2 + q.tempo * TRACO.sinal.vel;
      const cor = linear(COR.creme, TRACO.sinal.alfa);
      for (let i = 0; i < 16; i += 1) {
        const t0 = a0 + (TRACO.sinal.arco * i) / 16;
        const t1 = a0 + (TRACO.sinal.arco * (i + 1)) / 16;
        s.pos.set([Math.cos(t0), -Math.sin(t0), 0, Math.cos(t1), -Math.sin(t1), 0], i * 6);
        s.cor.set(cor, i * 6);
        s.cor.set(cor, i * 6 + 3);
      }
      s.marca();
      desenhaSinais(q, c3.sinais, livres.current, relogioLivre, leve);
      const lado = estado.size.width;
      desenhaAneis(q, c3.aneis, lado > 0 ? lado / 2 / zoomCam : 1, q.tempo - ondaT0.current);
    }

    const dentro = mergulho && q.sp.mapa > 0.5;
    if (dentro !== naCidade.current) {
      naCidade.current = dentro;
      aoCidade(dentro);
    }

    /* AS MATRIZES, À MÃO — e só então os pinos (sem atraso de um quadro). */
    g.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    posicionaPinos(q, camera, g);

    q.chamadas = estado.gl.info.render.calls;
    q.pontos = estado.gl.info.render.points;
    q.geometrias = estado.gl.info.memory.geometries;
    q.texturas = estado.gl.info.memory.textures;
    if (!q.espia3d) q.espia3d = { camera, grupo: g };

    /* QUANDO ACENDER: a cena completa (o compositor assumiu, no desktop) e
       dois quadros inteiros pela guarda dos shaders; teto de 4 s. */
    quadros.current += 1;
    if (!apareceu.current) {
      const gd = GUARDA.atual;
      const completa = leve || estado.internal.priority > 0 || performance.now() - montouEm.current > 4000;
      if (completa !== completaVista.current) {
        completaVista.current = completa;
        gd?.zera();
      }
      if (completa && quadros.current >= 2 && (!gd || gd.limpos() >= 2)) {
        apareceu.current = true;
        aoDesenhar();
      }
    }
    if (quadros.current === 1 && !leve) {
      aoBrilhar([c3.sinais.l, c3.aneis.l, c3.sinalAro.l, c3.linhaNucleo]);
    }
  });

  return (
    <>
      <group ref={grupo}>
        {/* A ESFERA: só profundidade (nenhuma cor), para a frente esconder a
            face de trás das linhas que testam profundidade. */}
        <mesh ref={esferaNo} renderOrder={-1}>
          <sphereGeometry args={leve ? [RAIO_ESFERA, 32, 24] : [RAIO_ESFERA, 64, 48]} />
          <meshBasicMaterial colorWrite={false} />
        </mesh>
        <primitive object={cena3d.tras} renderOrder={0} />
        <primitive object={cena3d.frente} renderOrder={1} />
        <primitive object={cena3d.halo} renderOrder={1} />
        <primitive object={cena3d.paises} renderOrder={2} />
        <primitive object={cena3d.linhaRede} renderOrder={3} />
        <primitive object={cena3d.linhaNucleo} renderOrder={3} />
        <primitive object={cena3d.linhaFlash} renderOrder={3} />
        <primitive object={cena3d.aneis.l} renderOrder={4} />
        <primitive object={cena3d.sinais.l} renderOrder={5} />
        <SaoPauloTraco leve={leve} camadaBrilho={leve ? undefined : CAMADA_BRILHO} />
      </group>
      <group ref={aroNo}>
        <primitive object={cena3d.aroHalo} renderOrder={0} />
        <primitive object={cena3d.aro} renderOrder={1} />
        <primitive object={cena3d.sinalAro.l} renderOrder={2} />
      </group>
    </>
  );
}

/** Opacidade e visibilidade de um lote de linhas. Fora do componente: o
 *  compilador do React não deixa o laço mutar o valor de um `useMemo`, e os
 *  objetos do three são, por natureza, mutados por quadro. */
function acende(linhas: LineSegments2[], opacidade: number, visivel: boolean) {
  for (const l of linhas) {
    l.material.opacity = opacidade;
    l.visible = visivel;
  }
}

function resolucao(linhas: LineSegments2[], w: number, h: number) {
  for (const l of linhas) l.material.resolution.set(w, h);
}

/** As duas pernas da cidade da vez, para o flash da chegada à Europa. */
function montaFlash(q: Cena, c3: { gFlash: LineSegmentsGeometry; pts: Float32Array; n: number; linhaFlash: LineSegments2 }) {
  const code = q.codigos[q.cidade] ?? "";
  if (!EUROPEUS.has(code)) return;
  const n = c3.n;
  const saida = new Float32Array((n - 1) * 2 * 6);
  let k = 0;
  for (let p = 0; p < REDE_PERNAS.length && k < 2; p += 1) {
    if (!REDE_PERNAS[p].includes(code)) continue;
    saida.set(emSegmentos(c3.pts, p * n, n), k * (n - 1) * 6);
    k += 1;
  }
  c3.gFlash.setPositions(saida);
  c3.linhaFlash.geometry = c3.gFlash;
}

/* --------------------------------------------------------------------------
   OS SINAIS — a luz que corre pelo traço.

   O do VOO: o trecho final do arco publicado em `cena.arco` (23 pontos já
   erguidos pelo 2D), de `u − SINAL_U` até a cabeça, do laranja apagado ao
   creme. Os LIVRES: dois sinais que de tempos em tempos percorrem uma perna
   qualquer da rede (nunca a mesma duas vezes seguidas), dizendo que a rede
   inteira está viva. Tudo num `LineSegments2` aditivo — cor preta é nada.
   -------------------------------------------------------------------------- */

type Livre = { perna: number; ultima: number; t: number; espera: number };
const LIVRES: Livre[] = [
  { perna: -1, ultima: -1, t: 0, espera: 1.4 },
  { perna: -1, ultima: -1, t: 0, espera: 4.2 },
];

const PT_A: [number, number, number] = [0, 0, 0];
const PT_B: [number, number, number] = [0, 0, 0];
const CREME_L = linear(COR.creme, 1);
const LARANJA_L = linear(COR.laranja, 1);

function corDoSinal(k: number, vida: number, saida: Float32Array, off: number) {
  /* k: 0 na cauda, 1 na cabeça. Do laranja apagado ao creme cheio. */
  const a = k * k * vida;
  for (let i = 0; i < 3; i += 1) saida[off + i] = (LARANJA_L[i] + (CREME_L[i] - LARANJA_L[i]) * k) * a;
}

function desenhaSinais(
  q: Cena,
  s: { pos: Float32Array; cor: Float32Array; marca: () => void },
  livres: Livre[],
  relogio: { current: number },
  leve: boolean,
) {
  const emU = (u: number, out: [number, number, number]) => {
    const f = Math.max(0, Math.min(1, u)) * (ARCO_PASSOS - 1);
    const i0 = Math.min(ARCO_PASSOS - 1, f | 0);
    const i1 = Math.min(ARCO_PASSOS - 1, i0 + 1);
    const w = f - i0;
    for (let c = 0; c < 3; c += 1) out[c] = q.arco[i0 * 3 + c] + (q.arco[i1 * 3 + c] - q.arco[i0 * 3 + c]) * w;
  };
  const noVoo = q.fase === "voo" && q.temRastro;
  for (let i = 0; i < SINAL_PASSOS; i += 1) {
    const o = i * 6;
    if (!noVoo) {
      s.cor.fill(0, o, o + 6);
      continue;
    }
    const u0 = q.u - SINAL_U + (SINAL_U * i) / SINAL_PASSOS;
    const u1 = q.u - SINAL_U + (SINAL_U * (i + 1)) / SINAL_PASSOS;
    if (u1 <= 0) {
      s.cor.fill(0, o, o + 6);
      continue;
    }
    emU(u0, PT_A);
    emU(u1, PT_B);
    s.pos.set(PT_A, o);
    s.pos.set(PT_B, o + 3);
    corDoSinal(i / SINAL_PASSOS, 1, s.cor, o);
    corDoSinal((i + 1) / SINAL_PASSOS, 1, s.cor, o + 3);
  }

  const dt = relogio.current < 0 ? 0 : Math.max(0, Math.min(0.1, q.tempo - relogio.current));
  relogio.current = q.tempo;
  for (let j = 0; j < SINAIS_LIVRES; j += 1) {
    const f = livres[j];
    const base = (1 + j) * SINAL_PASSOS * 6;
    if (leve) {
      s.cor.fill(0, base, base + SINAL_PASSOS * 6);
      continue;
    }
    if (f.perna < 0) {
      f.espera -= dt;
      if (f.espera > 0) {
        s.cor.fill(0, base, base + SINAL_PASSOS * 6);
        continue;
      }
      let nova = Math.floor(Math.random() * REDE_PERNAS.length);
      if (nova === f.ultima) nova = (nova + 1) % REDE_PERNAS.length;
      f.perna = nova;
      f.ultima = nova;
      f.t = 0;
    }
    f.t += dt * SINAL_VEL;
    if (f.t >= 1 + SINAL_U) {
      f.perna = -1;
      f.espera = 2 + Math.random() * 4;
      s.cor.fill(0, base, base + SINAL_PASSOS * 6);
      continue;
    }
    const vida = 0.55 * Math.sin(Math.PI * Math.min(1, f.t / (1 + SINAL_U)));
    for (let i = 0; i < SINAL_PASSOS; i += 1) {
      const o = base + i * 6;
      const t0 = f.t - SINAL_U + (SINAL_U * i) / SINAL_PASSOS;
      const t1 = f.t - SINAL_U + (SINAL_U * (i + 1)) / SINAL_PASSOS;
      if (t1 <= 0 || t0 >= 1) {
        s.cor.fill(0, o, o + 6);
        continue;
      }
      naPerna(f.perna, Math.max(0, t0), PT_A);
      naPerna(f.perna, Math.min(1, t1), PT_B);
      s.pos.set(PT_A, o);
      s.pos.set(PT_B, o + 3);
      corDoSinal(i / SINAL_PASSOS, vida, s.cor, o);
      corDoSinal((i + 1) / SINAL_PASSOS, vida, s.cor, o + 3);
    }
  }
  s.marca();
}

/* --------------------------------------------------------------------------
   OS ANÉIS DO POUSO, EM TRAÇO: o alvo (assenta em 22 px), o pulso (abre uma
   vez em 600 ms) e a onda (larga e fraca, 900 ms). Desenhados no PLANO
   TANGENTE da cidade, um pouco acima do chão: perto do limbo eles deitam em
   elipse, como um anel pintado no chão. Raio em px de tela → mundo por
   `pxMundo` (meio lado do canvas sobre o zoom da câmera).
   -------------------------------------------------------------------------- */

const N_ = new Vector3();
const E_ = new Vector3();
const F_ = new Vector3();
const UP = new Vector3(0, 1, 0);

function desenhaAneis(
  q: Cena,
  s: { pos: Float32Array; cor: Float32Array; marca: () => void },
  pxMundo: number,
  dtOnda: number,
) {
  const b = alvo(q.codigos[q.cidade] ?? "");
  N_.set(b[0], b[1], b[2]).normalize();
  E_.crossVectors(UP, N_);
  if (E_.lengthSq() < 1e-6) E_.set(1, 0, 0);
  E_.normalize();
  F_.crossVectors(N_, E_).normalize();
  const foco = q.focos[q.cidade] ?? 0;
  const raios = [0, 0, 0];
  const alfas = [0, 0, 0];
  raios[0] = 4 + (ZOOM_ANEL - 4) * q.revela;
  alfas[0] = 0.45 * foco * Math.min(1, q.revela * 2.5) * (q.revela > 0.002 ? 1 : 0);
  const pulso = q.mergulhou && q.fase === "pouso" && q.msFase < PULSO_MS ? q.msFase / PULSO_MS : -1;
  if (pulso >= 0) {
    const e = 1 - (1 - pulso) ** 3;
    raios[1] = 4 + PULSO_RAIO * e;
    alfas[1] = PULSO_ALFA * (1 - pulso);
  }
  const onda = !q.leve && q.mergulhou && dtOnda >= 0 && dtOnda * 1000 < ONDA_MS ? (dtOnda * 1000) / ONDA_MS : -1;
  if (onda >= 0) {
    const e = 1 - (1 - onda) ** 2;
    raios[2] = 4 + PULSO_RAIO * 2 * e;
    alfas[2] = ONDA_ALFA * (1 - onda) ** 2;
  }
  const cor = linear(COR.laranja, 1);
  for (let r = 0; r < 3; r += 1) {
    const raio = raios[r] / pxMundo;
    for (let i = 0; i < ANEL_SEG; i += 1) {
      const o = (r * ANEL_SEG + i) * 6;
      if (alfas[r] <= 0.002) {
        s.cor.fill(0, o, o + 6);
        continue;
      }
      const a0 = (i / ANEL_SEG) * Math.PI * 2;
      const a1 = ((i + 1) / ANEL_SEG) * Math.PI * 2;
      for (let v = 0; v < 2; v += 1) {
        const a = v ? a1 : a0;
        const c = Math.cos(a) * raio;
        const sn = Math.sin(a) * raio;
        s.pos[o + v * 3] = N_.x * 1.002 + E_.x * c + F_.x * sn;
        s.pos[o + v * 3 + 1] = N_.y * 1.002 + E_.y * c + F_.y * sn;
        s.pos[o + v * 3 + 2] = N_.z * 1.002 + E_.z * c + F_.z * sn;
        for (let k = 0; k < 3; k += 1) s.cor[o + v * 3 + k] = cor[k] * alfas[r];
      }
    }
  }
  s.marca();
}

/* --------------------------------------------------------------------------
   OS PINOS E OS RÓTULOS, POSICIONADOS PELA CENA: o mesmo `matrixWorld` do grupo
   e a mesma `projectionMatrix` que acabaram de desenhar o planeta põem o
   alfinete DOM no lugar — uma conta, zero descolamento.
   -------------------------------------------------------------------------- */

const PROJ = new Vector3();

/** A queda de volume do alfinete perto do limbo (tamanho e opacidade). */
function volume(z2: number) {
  return 0.62 + 0.38 * z2;
}

/** O piso do alfinete quando a régua da coluna de texto manda o rótulo embora. */
const PISO_PONTO = 0.38;

/** O último pino sob o ponteiro (estado de desenho: só toca o `classList` na virada). */
const SOBRE = { indice: -1 };

function posicionaPinos(q: Cena, camera: OrthographicCamera, grupo: Group) {
  const pinos = q.pinos;
  /* Abaixo de 1024 os `CountryTag` estão num `hidden lg:block`. */
  if (q.leve || !pinos.length || !q.lado) return;
  const lado = q.lado;
  const R = lado / 2;
  const MG = grupo.matrixWorld;
  const atual = q.cidade;
  const noPouso = q.fase === "pouso";

  /* No mergulho os pinos somem com o planeta; São Paulo fica até o chão da
     cidade encher metade da opacidade (uma rampa em volta de mapa 0,5). */
  const mergulho = q.sp.ativo;
  const veuPinos = mergulho ? q.sp.pontos : 1;
  const veuSP = mergulho ? 1 - suavinha(q.sp.mapa, 0.42, 0.58) : 1;

  for (let j = 0; j < pinos.length; j += 1) {
    const el = pinos[j];
    if (!el) continue;
    const base = alvo(q.codigos[j] ?? "");
    PROJ.set(base[0], base[1], base[2]).applyMatrix4(MG);
    const z2 = PROJ.z;
    PROJ.project(camera);
    const px = ((PROJ.x + 1) / 2) * lado;
    const py = ((1 - PROJ.y) / 2) * lado;

    const borda = (z2 - 0.05) / 0.25;
    const visivel = z2 <= 0 ? 0 : borda >= 1 ? 1 : borda <= 0 ? 0 : borda;
    const rad = Math.hypot(px - R, py - R) / R;
    const naVigia = rad >= VIGIA_FORA ? 0 : rad <= VIGIA_DENTRO ? 1 : (VIGIA_FORA - rad) / (VIGIA_FORA - VIGIA_DENTRO);
    const chegou = rad <= CHEGOU_DENTRO ? 1 : rad >= CHEGOU_FORA ? 0 : (CHEGOU_FORA - rad) / (CHEGOU_FORA - CHEGOU_DENTRO);

    const foco = q.focos[j] ?? 0;
    const vol = volume(z2);
    const veu = q.codigos[j] === CIDADE_MERGULHO ? Math.max(veuPinos, veuSP) : veuPinos;
    const texto = chegou * foco;
    const efetiva = Math.min(visivel, naVigia) * Math.max(chegou, PISO_PONTO) * vol * veu;

    if (efetiva <= 0.004) {
      if (!el.hidden) el.hidden = true;
      continue;
    }
    el.hidden = false;
    const sobre = j === q.hover;
    const op = sobre ? 1 : efetiva;
    el.style.opacity = op >= 0.999 ? "" : op.toFixed(3);
    el.style.setProperty("--rotulo-op", sobre ? "1" : (efetiva > 0.001 ? Math.min(1, texto / efetiva) : 0).toFixed(3));
    el.style.transform = `translate3d(${(px - q.repousoX[j]).toFixed(1)}px, ${(py - q.repousoY[j]).toFixed(1)}px, 0)`;
    el.style.setProperty("--pino-vol", vol.toFixed(3));

    const destaque = noPouso && j === atual;
    if (q.destacado[j] !== (destaque ? 1 : 0)) {
      q.destacado[j] = destaque ? 1 : 0;
      el.classList.toggle("hero-pino--foco", destaque);
    }
    q.telaPinos[j * 3] = px;
    q.telaPinos[j * 3 + 1] = py;
    q.telaPinos[j * 3 + 2] = z2;
  }

  if (SOBRE.indice !== q.hover) {
    const antes = pinos[SOBRE.indice];
    if (antes) antes.classList.remove("hero-pino--sobre");
    const agora = pinos[q.hover];
    if (agora) agora.classList.add("hero-pino--sobre");
    SOBRE.indice = q.hover;
  }
}

/**
 * O CANVAS do planeta 3D. Entra por `next/dynamic` (ver `HeroGlobe`), só
 * depois do LCP, com opacidade 0 em cima do canvas 2D no MESMO enquadramento:
 * o crossfade de 600 ms é um traço sobre o mesmo traço.
 */
export default function HeroGlobe3D({ leve = false }: { leve?: boolean }) {
  const [vivo, setVivo] = useState(false);
  const [brilho, setBrilho] = useState<Object3D[]>([]);
  const [naCidade, setNaCidade] = useState(false);

  /* O 2D só larga o planeta quando o 3D já está CHEIO. */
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
      /* Inline: o r3f escreve `position: relative` e `pointerEvents: auto` no
         div dele, e sem o `none` este canvas roubaria o clique dos botões. */
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      orthographic
      camera={{ left: -1, right: 1, top: 1, bottom: -1, near: 0.1, far: 10, position: [0, 0, 3] }}
      frameloop="demand"
      /* O teto: 1,5 no desktop, 2 no celular (traço fino em dpr 1 num
         telefone sai borrado; o custo das linhas é por vértice). */
      dpr={leve ? [1, 2] : [1, 1.5]}
      /* `flat` = sem tone mapping: a paleta é escolhida em sRGB. */
      flat
      gl={{
        /* As linhas se suavizam no próprio shader; MSAA não compraria nada. */
        antialias: false,
        alpha: true,
        powerPreference: "high-performance",
        preserveDrawingBuffer: false,
      }}
      onCreated={({ gl, scene }) => {
        /* A guarda dos shaders (compilação em paralelo, ver `guardaShader.ts`);
           em produção, sem a conferência síncrona de erro de shader. */
        if (process.env.NODE_ENV === "production") gl.debug.checkShaderErrors = false;
        GUARDA.atual?.desliga();
        GUARDA.atual = instalaGuarda(gl, scene);
      }}
    >
      <Planeta aoDesenhar={() => setVivo(true)} aoBrilhar={setBrilho} aoCidade={setNaCidade} leve={leve} />
      {!leve && brilho.length > 0 ? <HeroGlobePos selecao={brilho} cidade={naCidade} /> : null}
    </Canvas>
  );
}
