"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { depoisDoLcp } from "@/lib/depoisDoLcp";

/**
 * A FRASE DO PAÍS, ESCRITA PELO ENXAME (rodada h7-B, pedido do dono: "não use
 * a mesma fonte onde aparecem 'Venda no Brasil', 'Vende en Argentina'. A ideia
 * é boa, mas faça algo mais fora da curva e com outra fonte").
 *
 * Era a faixa pixel (`PixelText`, Geist Pixel), em rodízio próprio e sem saber
 * qual país o globo mostrava. Agora a frase é a do PAÍS EM QUE O GLOBO POUSOU
 * (`codigo`, o mesmo `ativo` do `Hero`), e quem a escreve é o MESMO material do
 * planeta: pontos aditivos creme e laranja que SOBEM DA SUPERFÍCIE do planeta,
 * logo abaixo de cada letra, e se juntam formando o texto na fonte de exibição
 * do hero (Unbounded). Na troca de país a frase velha se desfaz em poeira e
 * os pontos voltam a cair no planeta, enquanto a nova sobe.
 *
 * COMO: o texto é rasterizado num canvas fora da tela com a Unbounded (depois
 * de `document.fonts.load`), a imagem é amostrada numa grade de passo fixo, e
 * cada pixel aceso vira uma partícula com um destino (a letra) e uma casa (um
 * ponto do limbo de cima do planeta). O desenho é um canvas 2D próprio, com
 * DPR limitado a 1,5.
 *
 * CUSTO: o laço só existe DURANTE as transições (~1,4 s por troca). Com a
 * frase formada o canvas fica parado — zero quadros. Fora da tela ou com a aba
 * oculta a transição é pulada: o canvas recebe o quadro final de uma vez.
 *
 * LCP: o canvas não é candidato, e ele só nasce depois do LCP assentado
 * (`depoisDoLcp`), como a faixa de antes.
 *
 * ONDE: a faixa entre a barra e o topo do planeta no pouso, com a largura da
 * área do planeta (`.frase-enxame`, em `hero.css`). Só a partir de `lg`; some
 * no cinema de São Paulo.
 *
 * ACESSÍVEL: o texto real vai num `sr-only` educado (`aria-live="polite"`).
 * MOVIMENTO REDUZIDO: a frase parada, em texto de verdade na mesma fonte, sem
 * enxame.
 */

export type FrasePais = { code: string; texto: string };

const QUERY_REDUZIDO = "(prefers-reduced-motion: reduce)";
function assinaReduzido(cb: () => void) {
  const q = window.matchMedia(QUERY_REDUZIDO);
  q.addEventListener("change", cb);
  return () => q.removeEventListener("change", cb);
}
const leReduzido = () => window.matchMedia(QUERY_REDUZIDO).matches;
const reduzidoNoServidor = () => false;

/** Peso da Unbounded no enxame: hastes cheias dão pontos de sobra por letra. */
const PESO = 600;
/** Entreletra, em em: um pouco aberto, para o pontilhado não fundir letras. */
const TRACK = 0.05;
/** Duração da subida e da queda de cada ponto, em ms (mais o atraso). */
const SOBE_MS = 1000;
const CAI_MS = 760;
/** A nova frase começa a subir este tanto depois de a velha começar a cair. */
const ATRASO_NOVA = 260;
/** Escada da esquerda para a direita, em ms, ao longo da largura da frase. */
const VARREDURA = 420;

const CREME = "#ffffe3";
const LARANJA = "#ff7700";

/** Um conjunto de partículas: uma frase, subindo ou caindo. */
type Enxame = {
  n: number;
  tx: Float32Array;
  ty: Float32Array;
  hx: Float32Array;
  hy: Float32Array;
  cx: Float32Array;
  cy: Float32Array;
  atraso: Float32Array;
  dur: Float32Array;
  cor: Uint8Array;
  /** "sobe" (formando), "fica" (formada), "cai" (desfazendo). */
  modo: "sobe" | "fica" | "cai";
  t0: number;
  /** A caixa da frase formada (x0, y0, x1, y1), em px do canvas: o véu. */
  caixa: [number, number, number, number];
};

type Geo = { w: number; h: number; dpr: number; rp: number; fs: number; passo: number; familia: string };

function aleatorio(semente: number) {
  let s = semente >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

/** Rasteriza a frase e devolve as partículas, já com destino e casa. */
function montaEnxame(texto: string, g: Geo, semente: number): Enxame {
  const alt = Math.ceil(g.fs * 1.6);
  const off = document.createElement("canvas");
  off.width = Math.ceil(g.w);
  off.height = alt;
  const c = off.getContext("2d", { willReadFrequently: true })!;
  c.font = `${PESO} ${g.fs}px ${g.familia}`;
  (c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${(g.fs * TRACK).toFixed(2)}px`;
  c.textBaseline = "alphabetic";
  c.textAlign = "left";
  const largura = c.measureText(texto).width;
  const m = c.measureText(texto);
  const topo = m.actualBoundingBoxAscent;
  const base = (alt + topo) / 2;
  const x0 = (g.w - largura) / 2;
  c.fillStyle = "#fff";
  c.fillText(texto, x0, base);
  /* Onde começa a ÚLTIMA palavra: ela sai em laranja, como "automático" no
     título — o nome do país é o destaque da frase. */
  const corte = texto.lastIndexOf(" ");
  const xLaranja = corte > 0 ? x0 + c.measureText(texto.slice(0, corte + 1)).width : x0;

  const dados = c.getImageData(0, 0, off.width, off.height).data;
  /* A linha de texto, no canvas visível: centrada na faixa acima do planeta
     (a 54% dela, um pouco mais perto do planeta que da barra). */
  /* h7-C: no MEIO da faixa (era 54%, mais perto do planeta — com 47 px de
     faixa isso a colava no limbo). O corpo já deixa ~25% da faixa livre em
     cima e embaixo (ver `medeGeo`). */
  const faixa = Math.max(g.fs, g.h - g.rp);
  /* As maiúsculas ficam centradas em `alt / 2` no canvas de fora (a linha de
     base é `(alt + topo) / 2`), então centrar a linha é isto. */
  const dy = faixa * 0.5 - alt / 2;

  const rnd = aleatorio(semente);
  const tx: number[] = [];
  const ty: number[] = [];
  const cor: number[] = [];
  const p = g.passo;
  let linha = 0;
  for (let y = p / 2; y < alt; y += p * 0.866, linha += 1) {
    const desloca = linha % 2 ? p / 2 : 0;
    for (let x = p / 2 + desloca; x < off.width; x += p) {
      const i = (Math.floor(y) * off.width + Math.floor(x)) * 4 + 3;
      if (dados[i] > 110) {
        tx.push(x + (rnd() - 0.5) * p * 0.3);
        ty.push(y + dy + (rnd() - 0.5) * p * 0.3);
        cor.push(x >= xLaranja ? 1 : 0);
      }
    }
  }

  const n = tx.length;
  const e: Enxame = {
    n,
    tx: Float32Array.from(tx),
    ty: Float32Array.from(ty),
    hx: new Float32Array(n),
    hy: new Float32Array(n),
    cx: new Float32Array(n),
    cy: new Float32Array(n),
    atraso: new Float32Array(n),
    dur: new Float32Array(n),
    cor: Uint8Array.from(cor),
    modo: "sobe",
    t0: 0,
    caixa: [x0, dy + base - topo, x0 + largura, dy + base],
  };
  const meio = g.w / 2;
  for (let k = 0; k < n; k += 1) {
    /* A CASA: um ponto do planeta logo abaixo da letra — na superfície de
       cima, entre 70% e 100% da altura da calota naquela coluna. O enxame
       sobe do planeta e volta para ele. */
    const dx = Math.max(-0.94 * g.rp, Math.min(0.94 * g.rp, (e.tx[k] - meio) * 0.85 + (rnd() - 0.5) * 60));
    const calota = Math.sqrt(Math.max(0, g.rp * g.rp - dx * dx));
    e.hx[k] = meio + dx;
    e.hy[k] = g.h - calota * (0.7 + 0.3 * rnd());
    /* O controle da curva: meio caminho, com um desvio lateral — é o que faz
       o trajeto ler como enxame e não como elevador. */
    e.cx[k] = (e.hx[k] + e.tx[k]) / 2 + (rnd() - 0.5) * 90;
    e.cy[k] = (e.hy[k] + e.ty[k]) / 2 + (rnd() - 0.5) * 40;
    e.atraso[k] = ((e.tx[k] - x0) / Math.max(1, largura)) * VARREDURA + rnd() * 240;
    e.dur[k] = 0.75 + 0.5 * rnd();
  }
  return e;
}

/** Um ponto macio, pré-desenhado por cor (drawImage é o caminho barato). */
function sprite(cor: string, raio: number, dpr: number) {
  const lado = Math.ceil(raio * 2 * dpr) + 2;
  const s = document.createElement("canvas");
  s.width = lado;
  s.height = lado;
  const c = s.getContext("2d")!;
  const g = c.createRadialGradient(lado / 2, lado / 2, 0, lado / 2, lado / 2, lado / 2);
  g.addColorStop(0, cor);
  g.addColorStop(0.45, cor);
  g.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, lado, lado);
  return s;
}

const sai = (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);
const entra = (t: number) => t * t * t;

export function FraseEnxame({ frases, codigo }: { frases: readonly FrasePais[]; codigo: string }) {
  const frase = frases.find((f) => f.code === codigo)?.texto ?? frases[0]?.texto ?? "";
  const caixa = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLCanvasElement>(null);
  const reduzido = useSyncExternalStore(assinaReduzido, leReduzido, reduzidoNoServidor);
  const [liberado, setLiberado] = useState(false);
  /** O motor publica aqui a função que recebe a frase nova. */
  const pede = useRef<((texto: string) => void) | null>(null);
  const atual = useRef(frase);

  /* Nasce depois do LCP, como a faixa de antes. */
  useEffect(() => {
    const ctrl = new AbortController();
    depoisDoLcp({ sinal: ctrl.signal }).then(() => setLiberado(true));
    return () => ctrl.abort();
  }, []);

  /* A rolagem esmaece e sobe a frase (escrito no nó, sem estado de React). */
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    let frame = 0;
    const escreve = () => {
      frame = 0;
      const p = Math.min(1, Math.max(0, window.scrollY / (window.innerHeight * 0.55)));
      el.style.opacity = p > 0.001 ? String(1 - p) : "";
      el.style.transform = p > 0.001 ? `translateY(${(-p * 40).toFixed(1)}px)` : "";
    };
    const pedeQuadro = () => {
      if (!frame) frame = requestAnimationFrame(escreve);
    };
    /* h7-D: no próximo quadro, não na montagem — ler `scrollY` no meio da
       hidratação forçava um recálculo de estilo síncrono (108 ms com CPU 4×). */
    pedeQuadro();
    window.addEventListener("scroll", pedeQuadro, { passive: true });
    return () => {
      window.removeEventListener("scroll", pedeQuadro);
      cancelAnimationFrame(frame);
    };
  }, []);

  /* O MOTOR do enxame. */
  useEffect(() => {
    if (!liberado || reduzido) return;
    const el = caixa.current;
    const cv = tela.current;
    if (!el || !cv) return;
    /* Abaixo de `lg` a caixa é `display: none` e `medeGeo` devolve nada: o
       observador de tamanho monta o enxame se a janela crescer. */
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    let vivo = true;
    let raf = 0;
    let visivel = true;
    let geo: Geo | null = null;
    let sprites: HTMLCanvasElement[] = [];
    let enxames: Enxame[] = [];
    let semente = 7;
    let raio = 1;

    const familia = getComputedStyle(document.documentElement).getPropertyValue("--font-unbounded").trim() || "sans-serif";

    const medeGeo = (): Geo | null => {
      const r = el.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return null;
      const globo = el.parentElement?.querySelector<HTMLElement>(".hero-globo");
      const lado = globo?.getBoundingClientRect().width ?? r.width;
      /* O raio do planeta no POUSO: 0,64 da caixa do globo (ver `hero.css`). */
      const rp = lado * 0.32;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      /* O corpo: a frase mais longa ocupa 94% da largura, e as maiúsculas
         nunca passam de 78% da faixa acima do planeta. */
      const sonda = document.createElement("canvas").getContext("2d")!;
      sonda.font = `${PESO} 100px ${familia}`;
      (sonda as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${100 * TRACK}px`;
      let maior = 1;
      for (const f of frases) maior = Math.max(maior, sonda.measureText(f.texto).width / 100);
      const faixa = r.height - rp;
      /* h7-C: as maiúsculas (0,74 em) ocupam no máximo 42% da faixa (eram
         78%): ~29% de ar até a barra e até o limbo do planeta. E 92% da
         largura, não 94%. */
      const fs = Math.max(20, Math.min((r.width * 0.92) / maior, (faixa * 0.42) / 0.74));
      const passo = Math.max(1.7, fs * 0.05);
      return { w: r.width, h: r.height, dpr, rp, fs, passo, familia };
    };

    const prepara = () => {
      geo = medeGeo();
      if (!geo) return false;
      cv.width = Math.round(geo.w * geo.dpr);
      cv.height = Math.round(geo.h * geo.dpr);
      raio = geo.passo * 0.62;
      sprites = [sprite(CREME, raio, geo.dpr), sprite(LARANJA, raio, geo.dpr)];
      return true;
    };

    const desenha = (agora: number) => {
      if (!geo) return false;
      const d = geo.dpr;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      /* `source-over` dentro do canvas, e NÃO `lighter`: medido, dois pontos
         laranja somados viravam amarelo (o G de #ff7700 dobra). A soma de luz
         com o planeta é o `screen` do CSS, entre camadas. */
      ctx.globalCompositeOperation = "source-over";
      const lado = raio * 2 * d + 2;
      let anda = false;

      /* h7-C, O VÉU: os feixes dos sete países saem até 1,42 raio e
         atravessavam as letras (a 1528×732, medidos). Atrás da frase vai uma
         elipse de sombra, macia, que acompanha a frase formada (acende com a
         subida e apaga com a queda). É o que separa as letras do fundo sem
         caixa nem contorno. Por isso o canvas deixou de somar com `screen`
         (sombra em `screen` não escurece nada). */
      let veu = 0;
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (const e of enxames) {
        const T = agora - e.t0;
        const k = e.modo === "fica" ? 1 : e.modo === "sobe" ? Math.min(1, Math.max(0, T / (SOBE_MS + VARREDURA))) : 1 - Math.min(1, Math.max(0, T / CAI_MS));
        if (k <= 0) continue;
        veu = Math.max(veu, k);
        x0 = Math.min(x0, e.caixa[0]);
        y0 = Math.min(y0, e.caixa[1]);
        x1 = Math.max(x1, e.caixa[2]);
        y1 = Math.max(y1, e.caixa[3]);
      }
      if (veu > 0.01) {
        const cx = ((x0 + x1) / 2) * d;
        const cy = ((y0 + y1) / 2) * d;
        const rx = ((x1 - x0) / 2 + (y1 - y0) * 0.9) * d;
        const ry = (y1 - y0) * 1.15 * d;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(rx / ry, 1);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, ry);
        g.addColorStop(0, "rgba(10,9,8,0.72)");
        g.addColorStop(0.6, "rgba(10,9,8,0.5)");
        g.addColorStop(1, "rgba(10,9,8,0)");
        ctx.globalAlpha = veu;
        ctx.fillStyle = g;
        ctx.fillRect(-ry, -ry, ry * 2, ry * 2);
        ctx.restore();
        ctx.globalAlpha = 1;
      }
      for (const e of enxames) {
        const T = agora - e.t0;
        for (let k = 0; k < e.n; k += 1) {
          let x: number;
          let y: number;
          let a: number;
          if (e.modo === "fica") {
            x = e.tx[k];
            y = e.ty[k];
            a = 1;
          } else {
            const dur = (e.modo === "sobe" ? SOBE_MS : CAI_MS) * e.dur[k];
            const t = Math.min(1, Math.max(0, (T - e.atraso[k]) / dur));
            if (t < 1) anda = true;
            if (e.modo === "sobe") {
              const q = sai(t);
              const u = 1 - q;
              x = u * u * e.hx[k] + 2 * u * q * e.cx[k] + q * q * e.tx[k];
              y = u * u * e.hy[k] + 2 * u * q * e.cy[k] + q * q * e.ty[k];
              a = Math.min(1, t * 3.2);
            } else {
              const q = entra(t);
              const u = 1 - q;
              /* Na queda o controle é o MESMO da subida, mas a poeira primeiro
                 se solta para cima um pouco (os 14 px), depois cai. */
              x = u * u * e.tx[k] + 2 * u * q * e.cx[k] + q * q * e.hx[k];
              y = u * u * (e.ty[k] - 14 * Math.sin(t * Math.PI)) + 2 * u * q * e.cy[k] + q * q * e.hy[k];
              a = (1 - t) * (1 - t);
            }
          }
          if (a <= 0.01) continue;
          ctx.globalAlpha = a;
          ctx.drawImage(sprites[e.cor[k]], x * d - lado / 2, y * d - lado / 2, lado, lado);
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      return anda;
    };

    const quadro = (agora: number) => {
      raf = 0;
      if (!vivo) return;
      /* Fora da tela ou aba oculta: pula para o fim. */
      if (!visivel || document.hidden) {
        finaliza();
        return;
      }
      const anda = desenha(agora);
      if (anda) {
        raf = requestAnimationFrame(quadro);
      } else {
        finaliza();
      }
    };

    const finaliza = () => {
      enxames = enxames.filter((e) => e.modo !== "cai");
      for (const e of enxames) e.modo = "fica";
      desenha(performance.now());
    };

    const anima = () => {
      if (!raf) raf = requestAnimationFrame(quadro);
    };

    const novaFrase = (texto: string, imediato = false) => {
      if (!geo) return;
      const agora = performance.now();
      for (const e of enxames) {
        if (e.modo === "cai") continue;
        e.modo = "cai";
        e.t0 = agora;
      }
      semente += 1;
      const nova = montaEnxame(texto, geo, semente * 7919);
      nova.t0 = agora + (enxames.length ? ATRASO_NOVA : 0);
      if (imediato) nova.modo = "fica";
      /* As que já caíram de todo saem da lista no fim da transição. */
      enxames = [...enxames.filter((e) => e.modo === "cai"), nova];
      if (imediato) desenha(agora);
      else anima();
    };

    const comeca = () => {
      if (!prepara()) return;
      novaFrase(atual.current);
    };

    pede.current = (texto) => {
      atual.current = texto;
      if (geo) novaFrase(texto);
    };

    const carregada = document.fonts ? document.fonts.load(`${PESO} 100px ${familia}`) : Promise.resolve();
    carregada.catch(() => undefined).then(() => {
      if (vivo) comeca();
    });

    /* Mudou o tamanho: refaz a geometria e redesenha a frase formada. A
       primeira chamada do observador (ao observar) não muda nada e sai pela
       comparação de largura e altura. */
    let fonteOk = false;
    carregada.catch(() => undefined).then(() => {
      fonteOk = true;
    });
    const ro = new ResizeObserver(() => {
      if (!fonteOk) return;
      const r = el.getBoundingClientRect();
      if (geo && Math.abs(r.width - geo.w) < 0.5 && Math.abs(r.height - geo.h) < 0.5) return;
      const tinha = !!geo;
      if (!prepara()) return;
      enxames = [];
      novaFrase(atual.current, tinha);
    });
    ro.observe(el);

    const io = new IntersectionObserver((e) => {
      visivel = e.some((x) => x.isIntersecting);
    });
    io.observe(el);

    return () => {
      vivo = false;
      pede.current = null;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
    // As frases só mudam com o idioma; a troca de país chega por `pede`.
  }, [liberado, reduzido, frases]);

  /* A troca de país. */
  useEffect(() => {
    if (atual.current === frase) return;
    atual.current = frase;
    pede.current?.(frase);
  }, [frase]);

  const corte = frase.lastIndexOf(" ");
  return (
    <>
      <p className="sr-only" aria-live="polite">
        {frase}
      </p>
      <div ref={caixa} aria-hidden className="frase-enxame pointer-events-none absolute hidden lg:block">
        {reduzido ? (
          <p className="frase-parada">
            {corte > 0 ? frase.slice(0, corte + 1) : ""}
            <span className="text-brand">{corte > 0 ? frase.slice(corte + 1) : frase}</span>
          </p>
        ) : (
          <canvas ref={tela} className="absolute inset-0 h-full w-full" />
        )}
      </div>
    </>
  );
}
