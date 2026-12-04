"use client";

import { useEffect, useRef } from "react";
import { GAMA_SRGB } from "@/components/hero/cena";
import { baseVector, CAPITAIS } from "@/components/hero/globeMath";
import { PAISES_GLOBO } from "@/components/hero/globoNuvem";
import { dadosDoPlaneta, janelaDoPlaneta, rasterizaPlaneta } from "@/components/hero/planeta2d";
import { pintaPlaneta, TRACO_SOBRE } from "@/components/hero/tracos";

/**
 * O GLOBO DE PAGAMENTOS É O GLOBO DO HERO (pedido do dono, 04/12, duas vezes:
 * "o globo em pagamentos deve ser semelhante ao globo do hero!!").
 *
 * A primeira resposta pintou a matéria do hero num planeta PARADO, com rotas
 * em SVG por cima — e ainda lia como outro globo. Agora ele é o mesmo objeto e
 * faz o mesmo gesto:
 *
 *  - a MESMA nuvem de partículas (`rasterizaPlaneta`, memorizada: no desktop o
 *    hero já a gerou) e o MESMO traço de luz por cima (`pintaPlaneta`: costas,
 *    graticulado, os sete países, o da vez em laranja, o aro e o sinal);
 *  - ele GIRA até pôr o país da vez de frente, como o voo do hero;
 *  - as rotas de São Paulo até cada país, os nós e o pulso são luz no próprio
 *    canvas (mistura aditiva), girando junto.
 *
 * CUSTO (o CTO: "só toma cuidado com a performance"): nada roda fora da tela
 * (IntersectionObserver). No desktop: quadro a quadro só durante o giro
 * (~1 s por país), e 10 quadros por segundo no repouso (~11 ms por pintura,
 * medido, sem tarefa longa). No celular: 20 quadros por segundo só durante o
 * giro, e parado no repouso. Com movimento reduzido, uma pintura por país,
 * sem giro animado. Sem WebGL, sem three.
 */

/** O raio do planeta em fração da meia caixa (o limbo do `FioGlobo`: 200/250). */
const RAIO = 0.8;
/** Intervalo entre pinturas no repouso (desktop) e no giro (celular), em ms. */
const PASSO_REPOUSO_MS = 100;
const PASSO_GIRO_CELULAR_MS = 50;
/** A escala do grão: o pouso do hero (1,35 = grão 1). */
const ESCALA = 1.35;
/** A rapidez do giro (1/s): ~1 s para assentar. */
const GIRO = 3.6;
/** Pontos por rota e a altura do arco no meio (fração do raio). */
const ROTA_N = 36;
const ROTA_ALTURA = 0.2;

const LARANJA = "#ff7700";
const AMBAR = "#ffab4a";
const CREME = "#fff4dc";

/** Guinada e inclinação que trazem a capital (na base do hero) para a frente. */
function alvoDe(code: string) {
  const c = CAPITAIS[code] ?? CAPITAIS.BRL;
  const [x, y, z] = baseVector(c.lat, c.lon);
  return { th: Math.atan2(-x, z), ph: Math.atan2(y, Math.hypot(x, z)) };
}

/** As rotas de São Paulo a cada capital: arcos de grande círculo, levantados
 *  no meio, na base do hero. Uma vez por página. */
let ROTAS: Map<string, Float32Array> | null = null;
function rotas() {
  if (ROTAS) return ROTAS;
  ROTAS = new Map();
  const a = baseVector(CAPITAIS.BRL.lat, CAPITAIS.BRL.lon);
  for (const code of Object.keys(CAPITAIS)) {
    if (code === "BRL") continue;
    const b = baseVector(CAPITAIS[code].lat, CAPITAIS[code].lon);
    const om = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
    const s = Math.sin(om) || 1;
    const pts = new Float32Array((ROTA_N + 1) * 3);
    for (let i = 0; i <= ROTA_N; i += 1) {
      const t = i / ROTA_N;
      const k0 = Math.sin((1 - t) * om) / s;
      const k1 = Math.sin(t * om) / s;
      const alt = 1 + ROTA_ALTURA * Math.sin(Math.PI * t) * Math.min(1, om / 0.9);
      pts[i * 3] = (a[0] * k0 + b[0] * k1) * alt;
      pts[i * 3 + 1] = (a[1] * k0 + b[1] * k1) * alt;
      pts[i * 3 + 2] = (a[2] * k0 + b[2] * k1) * alt;
    }
    ROTAS.set(code, pts);
  }
  return ROTAS;
}

export function GloboPagamentos({ codigo, className = "" }: { codigo: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ativo = useRef(codigo);
  const acorda = useRef<(() => void) | null>(null);

  useEffect(() => {
    ativo.current = codigo;
    acorda.current?.();
  }, [codigo]);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;

    const lg = window.matchMedia("(min-width: 1024px)");
    const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const acumula: { img: ImageData | null; soma: Float32Array } = { img: null, soma: new Float32Array(0) };
    const inicio = alvoDe(ativo.current);
    let th = inicio.th;
    let ph = inicio.ph;
    let lado = 0;
    let dpr = 1;
    let aVista = false;
    let quadro = 0;
    let ultima = 0;
    let anterior = 0;
    /** O instante (s) em que o país da vez mudou: o sinal parte de São Paulo. */
    let troca = 0;
    let codigoPintado = ativo.current;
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

    /** Quanto falta para o país da vez ficar de frente (rad). */
    const falta = () => {
      const a = alvoDe(ativo.current);
      let d = a.th - th;
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      return { dth: d, dph: a.ph - ph };
    };

    const pinta = (tempo: number) => {
      if (lado < 8) return;
      const celular = !lg.matches;
      const R = lado / 2;
      const rp = R * RAIO;
      const cy = Math.cos(th);
      const sy = Math.sin(th);
      const cp = Math.cos(ph);
      const sp = Math.sin(ph);
      const code = ativo.current;
      if (code !== codigoPintado) {
        codigoPintado = code;
        troca = tempo;
      }
      const janela = janelaDoPlaneta(R, R, dpr, cv.width);
      if (!acumula.img || acumula.img.width !== janela.lado) {
        acumula.img = ctx.createImageData(janela.lado, janela.lado);
        acumula.soma = new Float32Array(janela.lado * janela.lado * 3);
      }
      const ganho = celular ? 0.85 : 1;
      rasterizaPlaneta(
        {
          planeta: dadosDoPlaneta(celular),
          cy,
          sy,
          cp,
          sp,
          R,
          rp,
          dpr,
          escala: ESCALA,
          tempo,
          foco1: PAISES_GLOBO.indexOf(code as (typeof PAISES_GLOBO)[number]) + 1,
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
      ctx.globalCompositeOperation = "source-over";
      ctx.putImageData(acumula.img, janela.x0, janela.x0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      pintaPlaneta(ctx, { cy, sy, cp, sp, R, rp, ativo: code, ganho, tempo, sobre: TRACO_SOBRE });

      /* AS ROTAS, OS NÓS E O PULSO, em luz (mistura aditiva), girando junto. */
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      /* Projeta um ponto da base em (px, py); devolve se está à vista. */
      let px = 0;
      let py = 0;
      const proj = (x: number, y: number, z: number) => {
        const x1 = cy * x + sy * z;
        const z1 = -sy * x + cy * z;
        const y2 = cp * y - sp * z1;
        const z2 = sp * y + cp * z1;
        px = R + x1 * rp;
        py = R - y2 * rp;
        return z2 > 0 || x1 * x1 + y2 * y2 > 1.0004;
      };
      /* Traça o trecho [i0, i1] de uma rota (só o que está à vista). */
      const trecho = (pts: Float32Array, i0: number, i1: number) => {
        ctx.beginPath();
        let caneta = false;
        for (let i = i0; i <= i1; i += 1) {
          if (!proj(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2])) {
            caneta = false;
            continue;
          }
          if (caneta) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
          caneta = true;
        }
      };
      for (const [k, pts] of rotas()) {
        trecho(pts, 0, ROTA_N);
        if (k === code) {
          ctx.strokeStyle = LARANJA;
          ctx.globalAlpha = 0.22 * ganho;
          ctx.lineWidth = 5;
          ctx.stroke();
          ctx.globalAlpha = 0.95 * ganho;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        } else {
          ctx.strokeStyle = AMBAR;
          ctx.globalAlpha = 0.3 * ganho;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
      /* O SINAL: um traço claro que sai de São Paulo e chega ao país da vez,
         de novo a cada 1,7 s. */
      const rota = rotas().get(code);
      if (rota && !reduzido) {
        const u = (((tempo - troca) / 1.7) % 1) * 1.18;
        const i1 = Math.min(ROTA_N, Math.floor(u * ROTA_N));
        const i0 = Math.max(0, Math.floor((u - 0.18) * ROTA_N));
        if (i1 > i0) {
          trecho(rota, i0, i1);
          ctx.strokeStyle = CREME;
          ctx.globalAlpha = 0.9 * ganho;
          ctx.lineWidth = 2.6;
          ctx.stroke();
        }
      }
      /* Os nós das capitais, e o pulso em São Paulo e no país da vez. */
      for (const k of Object.keys(CAPITAIS)) {
        const c = CAPITAIS[k];
        const v = baseVector(c.lat, c.lon);
        if (!proj(v[0], v[1], v[2])) continue;
        const on = k === code;
        ctx.beginPath();
        ctx.arc(px, py, k === "BRL" ? 5.5 : 4.2, 0, Math.PI * 2);
        ctx.strokeStyle = on ? LARANJA : CREME;
        ctx.globalAlpha = (on ? 1 : 0.5) * ganho;
        ctx.lineWidth = on ? 1.6 : 1;
        ctx.stroke();
        if ((on || k === "BRL") && !reduzido) {
          const f = ((((tempo - troca) / 2.4 + (on ? 0.35 : 0)) % 1) + 1) % 1;
          ctx.beginPath();
          ctx.arc(px, py, 5 + f * 17, 0, Math.PI * 2);
          ctx.strokeStyle = LARANJA;
          ctx.globalAlpha = 0.75 * (1 - f) * ganho;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    };

    const laco = (agora: number) => {
      quadro = 0;
      if (!aVista || document.hidden) return;
      const celular = !lg.matches;
      const dt = Math.min(0.05, anterior ? (agora - anterior) / 1000 : 0.016);
      anterior = agora;
      const { dth, dph } = falta();
      const girando = Math.abs(dth) + Math.abs(dph) > 0.002;
      if (girando) {
        const k = 1 - Math.exp(-GIRO * dt);
        th += dth * k;
        ph += dph * k;
      }
      const passo = girando ? (celular ? PASSO_GIRO_CELULAR_MS : 0) : PASSO_REPOUSO_MS;
      if (agora - ultima >= passo) {
        ultima = agora;
        pinta((agora - t0) / 1000);
      }
      /* No celular o repouso é PARADO: o laço dorme até o próximo país. */
      if (girando || !celular) quadro = requestAnimationFrame(laco);
    };

    const liga = () => {
      if (!aVista || document.hidden) return;
      if (reduzido) {
        const a = alvoDe(ativo.current);
        th = a.th;
        ph = a.ph;
        pinta(0);
        return;
      }
      if (!quadro) {
        anterior = 0;
        ultima = 0;
        quadro = requestAnimationFrame(laco);
      }
    };

    acorda.current = liga;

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
      if (aVista) {
        if (reduzido || !lg.matches) pinta((performance.now() - t0) / 1000);
        liga();
      }
    });
    ro.observe(cv);
    document.addEventListener("visibilitychange", liga);
    lg.addEventListener("change", mede);

    return () => {
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", liga);
      lg.removeEventListener("change", mede);
      if (quadro) cancelAnimationFrame(quadro);
      acorda.current = null;
    };
  }, []);

  return <canvas ref={canvas} aria-hidden className={className} style={{ zIndex: -2 }} />;
}
