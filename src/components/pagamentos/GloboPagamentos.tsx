"use client";

import { useEffect, useRef } from "react";
import { GAMA_SRGB } from "@/components/hero/cena";
import { PAISES_GLOBO } from "@/components/hero/globoNuvem";
import { dadosDoPlaneta, janelaDoPlaneta, rasterizaPlaneta } from "@/components/hero/planeta2d";
import { pintaPlaneta, TRACO_SOBRE } from "@/components/hero/tracos";

/**
 * O GLOBO DE PAGAMENTOS, NA MATÉRIA DO GLOBO DO HERO (pedido do dono, 04/12:
 * "o globo em pagamentos deve ser semelhante ao globo do hero").
 *
 * Era só linha (`FioGlobo`: meridianos, paralelos e rotas). Agora é o MESMO
 * planeta híbrido do hero, pintado pelos mesmos dois pintores: a nuvem de
 * partículas (`rasterizaPlaneta`, a mesma nuvem memorizada — no desktop o hero
 * já a gerou) e o traço de luz por cima (`pintaPlaneta`: costas, graticulado,
 * os sete países, o da vez em laranja, o aro e o sinal do aro). As rotas de
 * São Paulo, os nós e o cartão do país continuam no SVG do `FioGlobo`, que
 * usa a MESMA projeção (a base do hero, `LON0`/`LAT0`) e o mesmo raio (0,8 da
 * meia caixa) — por isso o planeta aqui não gira: câmera na base.
 *
 * CUSTO (o CTO: "só toma cuidado com a performance"): nada roda fora da tela
 * (IntersectionObserver); no desktop a pintura é a 10 quadros por segundo (o
 * que se move é só o pulso dos países e o sinal do aro, lentos; medido ~11 ms
 * por pintura, sem tarefa longa); no celular e com movimento reduzido pinta
 * uma vez por país. Sem WebGL, sem three.
 */

/** O raio do planeta em fração da meia caixa: o `GLOBO_R`/250 do `FioGlobo`. */
const RAIO = 0.8;
/** Intervalo entre pinturas, em ms. */
const PASSO_MS = 100;
/** A escala do grão: o pouso do hero (1,35 = grão 1). */
const ESCALA = 1.35;

export function GloboPagamentos({ codigo, className = "" }: { codigo: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ativo = useRef(codigo);
  const repinta = useRef<(() => void) | null>(null);

  useEffect(() => {
    ativo.current = codigo;
    repinta.current?.();
  }, [codigo]);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;

    const lg = window.matchMedia("(min-width: 1024px)");
    const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const acumula: { img: ImageData | null; soma: Float32Array } = { img: null, soma: new Float32Array(0) };
    let lado = 0;
    let dpr = 1;
    let aVista = false;
    let quadro = 0;
    let ultima = 0;
    const t0 = performance.now();

    const mede = () => {
      const novo = Math.round(cv.clientWidth);
      const d = Math.min(window.devicePixelRatio || 1, lg.matches ? 2 : 1.5);
      if (novo === lado && d === dpr) return;
      lado = novo;
      dpr = d;
      cv.width = Math.max(1, Math.round(lado * dpr));
      cv.height = cv.width;
    };

    const pinta = () => {
      if (lado < 8) return;
      const celular = !lg.matches;
      const R = lado / 2;
      const rp = R * RAIO;
      const tempo = parado() ? 0 : (performance.now() - t0) / 1000;
      const janela = janelaDoPlaneta(R, R, dpr, cv.width);
      if (!acumula.img || acumula.img.width !== janela.lado) {
        acumula.img = ctx.createImageData(janela.lado, janela.lado);
        acumula.soma = new Float32Array(janela.lado * janela.lado * 3);
      }
      const ganho = celular ? 0.85 : 1;
      rasterizaPlaneta(
        {
          planeta: dadosDoPlaneta(celular),
          cy: 1,
          sy: 0,
          cp: 1,
          sp: 0,
          R,
          rp,
          dpr,
          escala: ESCALA,
          tempo,
          foco1: PAISES_GLOBO.indexOf(ativo.current as (typeof PAISES_GLOBO)[number]) + 1,
          expoAlfa: celular ? 1 : 1 + (GAMA_SRGB - 1) * 0.35,
          somaLinear: !celular,
          ganho,
          front: 0,
          crista: 0,
        },
        janela,
        acumula.soma,
        acumula.img.data,
      );
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.putImageData(acumula.img, janela.x0, janela.x0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      pintaPlaneta(ctx, { cy: 1, sy: 0, cp: 1, sp: 0, R, rp, ativo: ativo.current, ganho, tempo, sobre: TRACO_SOBRE });
    };

    const laco = (agora: number) => {
      quadro = 0;
      if (!aVista || parado()) return;
      if (agora - ultima >= PASSO_MS) {
        ultima = agora;
        pinta();
      }
      quadro = requestAnimationFrame(laco);
    };

    /* PARADO: com movimento reduzido e no CELULAR (medido: ~7 ms por pintura
       num desktop, ou seja, dezenas de ms num telefone) o planeta é pintado
       uma vez por país; o movimento fica com o SVG (sinal na rota e pulsos),
       que é CSS. */
    const parado = () => reduzido || !lg.matches;

    const liga = () => {
      if (parado()) pinta();
      else if (!quadro && aVista && !document.hidden) quadro = requestAnimationFrame(laco);
    };

    repinta.current = () => {
      if (aVista && parado()) pinta();
    };

    const io = new IntersectionObserver(
      (entradas) => {
        aVista = entradas.some((e) => e.isIntersecting);
        if (aVista) {
          mede();
          liga();
        }
      },
      { rootMargin: "120px 0px" },
    );
    io.observe(cv);
    const ro = new ResizeObserver(() => {
      mede();
      if (aVista) pinta();
    });
    ro.observe(cv);
    const visivel = () => liga();
    document.addEventListener("visibilitychange", visivel);
    lg.addEventListener("change", mede);

    return () => {
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", visivel);
      lg.removeEventListener("change", mede);
      if (quadro) cancelAnimationFrame(quadro);
      repinta.current = null;
    };
  }, []);

  return <canvas ref={canvas} aria-hidden className={className} style={{ zIndex: -2 }} />;
}
