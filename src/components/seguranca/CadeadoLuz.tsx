"use client";

import { useEffect, useRef } from "react";

/**
 * O CADEADO DE LUZ de "Segurança e acesso" (pedido do dono, 04/12: "quero algo
 * melhor no lugar da figura que você criou" — era um escudo com cadeado só em
 * linha).
 *
 * A mesma receita híbrida do globo que ele aprova: a MASSA é de partículas
 * aditivas (creme no alto, âmbar embaixo, laranja na fechadura) e o TRAÇO vai
 * por cima, no SVG do `FioCofre` (contorno do cadeado e as duas órbitas com o
 * sinal). O corpo cintila, uma faixa de luz VARRE o cadeado de cima a baixo
 * (a leitura de uma verificação) e uma poeira de pontos gira em volta.
 *
 * CUSTO: ~2.300 `drawImage` de três sprites minúsculos, a 12 quadros por
 * segundo, só com a figura na tela e a aba na frente; com movimento reduzido
 * pinta uma vez. A zona da figura só existe no desktop (`.seg-fio-zona`), e um
 * canvas em `display: none` nunca intersecta: no celular o laço nem liga.
 */

const PASSO_MS = 83;
/** O sistema de coordenadas: o mesmo `viewBox` do `FioCofre` (−150 a 150). */
const MEIO = 150;

type Ponto = { x: number; y: number; r: number; a: number; fase: number; cor: 0 | 1 | 2; orbita: number };

function prng(semente: number) {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Dentro do buraco da fechadura (o círculo e a fenda)? */
function naFechadura(x: number, y: number, folga = 0) {
  return Math.hypot(x, y - 28) < 11 + folga || (Math.abs(x) < 4.5 + folga && y > 28 && y < 56 + folga);
}

let PONTOS: Ponto[] | null = null;
function pontos() {
  if (PONTOS) return PONTOS;
  const rnd = prng(20261204);
  const lista: Ponto[] = [];
  const cor = (y: number): 0 | 1 | 2 => (rnd() < 0.5 + y / 220 ? 1 : 0);

  /* O CORPO: retângulo de −58..58 × −6..78; metade no miolo, metade na borda. */
  for (let i = 0; i < 1500; i += 1) {
    let x = (rnd() - 0.5) * 116;
    let y = -6 + rnd() * 84;
    const borda = rnd() < 0.42;
    if (borda) {
      const lado = Math.floor(rnd() * 4);
      const d = rnd() * rnd() * 7;
      if (lado === 0) y = -6 + d;
      else if (lado === 1) y = 78 - d;
      else if (lado === 2) x = -58 + d;
      else x = 58 - d;
    }
    if (naFechadura(x, y, 2)) continue;
    lista.push({ x, y, r: borda ? 2.1 : 1.5 + rnd() * 1.2, a: borda ? 0.85 : 0.34 + rnd() * 0.36, fase: rnd(), cor: cor(y), orbita: 0 });
  }
  /* O ARCO: meia-lua de raio 34 (espessura 12) e as duas pernas. */
  for (let i = 0; i < 620; i += 1) {
    const esp = 28 + rnd() * 12;
    let x: number;
    let y: number;
    if (rnd() < 0.68) {
      const ang = Math.PI + rnd() * Math.PI;
      x = Math.cos(ang) * esp;
      y = -34 + Math.sin(ang) * esp;
    } else {
      x = (rnd() < 0.5 ? -1 : 1) * esp;
      y = -34 + rnd() * 28;
    }
    const naBorda = esp < 29.5 || esp > 38.5;
    lista.push({ x, y, r: naBorda ? 2 : 1.6, a: naBorda ? 0.8 : 0.4 + rnd() * 0.3, fase: rnd(), cor: 0, orbita: 0 });
  }
  /* A FECHADURA: a borda do buraco, em laranja — o coração aceso. */
  for (let i = 0; i < 150; i += 1) {
    const ang = rnd() * Math.PI * 2;
    const rr = 11 + rnd() * 3.5;
    let x = Math.cos(ang) * rr;
    let y = 28 + Math.sin(ang) * rr;
    if (rnd() < 0.4) {
      x = (rnd() < 0.5 ? -1 : 1) * (4.5 + rnd() * 2.5);
      y = 36 + rnd() * 22;
    }
    lista.push({ x, y, r: 2.4, a: 0.9, fase: rnd(), cor: 2, orbita: 0 });
  }
  /* A POEIRA em volta: gira devagar (o raio e o ângulo moram em x e y). */
  for (let i = 0; i < 230; i += 1) {
    const raio = 104 + rnd() * 40;
    lista.push({ x: raio, y: rnd() * Math.PI * 2, r: 1.2 + rnd() * 1.3, a: 0.16 + rnd() * 0.34, fase: rnd(), cor: rnd() < 0.3 ? 2 : rnd() < 0.5 ? 1 : 0, orbita: 0.05 + rnd() * 0.09 });
  }
  PONTOS = lista;
  return lista;
}

/** O disco macio do planeta (`(1 − 2r)^1,6`), uma vez por cor. */
function sprite(rgb: string) {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const g = c.getContext("2d");
  if (!g) return c;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  for (let i = 0; i <= 8; i += 1) {
    const t = i / 8;
    grad.addColorStop(t, `rgb(${rgb} / ${Math.pow(1 - t, 1.6).toFixed(3)})`);
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return c;
}

export function CadeadoLuz({ className = "" }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sprites = [sprite("255 255 227"), sprite("255 191 115"), sprite("255 119 0")];
    let lado = 0;
    let dpr = 1;
    let aVista = false;
    let quadro = 0;
    let ultima = 0;
    const t0 = performance.now();

    const mede = () => {
      const novo = Math.round(cv.clientWidth);
      const d = Math.min(window.devicePixelRatio || 1, 2);
      if (novo === lado && d === dpr) return;
      lado = novo;
      dpr = d;
      cv.width = Math.max(1, Math.round(lado * dpr));
      cv.height = cv.width;
    };

    const pinta = (tempo: number) => {
      if (lado < 8) return;
      const k = (lado / (2 * MEIO)) * dpr;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.globalCompositeOperation = "lighter";
      /* A varredura: desce de −90 a 100 em 3,6 s, com uma pausa no fim. */
      const ciclo = (tempo / 4.6) % 1;
      const varre = reduzido ? 999 : -90 + Math.min(1, ciclo / 0.78) * 190;
      for (const p of pontos()) {
        let x = p.x;
        let y = p.y;
        if (p.orbita) {
          const ang = p.y + tempo * p.orbita;
          x = Math.cos(ang) * p.x;
          y = Math.sin(ang) * p.x * 0.92;
        }
        let a = p.a * (reduzido ? 1 : 0.72 + 0.28 * Math.sin(tempo * (0.9 + p.fase * 1.8) + p.fase * 40));
        let r = p.r;
        if (!p.orbita) {
          const d = Math.abs(y - varre);
          if (d < 16) {
            const f = 1 - d / 16;
            a = Math.min(1, a * (1 + 1.9 * f) + 0.12 * f);
            r *= 1 + 0.35 * f;
          }
        }
        const s = r * 2.6 * k;
        ctx.globalAlpha = Math.min(1, a);
        ctx.drawImage(sprites[p.cor], (x + MEIO) * k - s / 2, (y + MEIO) * k - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    };

    const laco = (agora: number) => {
      quadro = 0;
      if (!aVista || document.hidden) return;
      if (agora - ultima >= PASSO_MS) {
        ultima = agora;
        pinta((agora - t0) / 1000);
      }
      quadro = requestAnimationFrame(laco);
    };
    const liga = () => {
      if (!aVista || document.hidden) return;
      if (reduzido) pinta(0);
      else if (!quadro) quadro = requestAnimationFrame(laco);
    };

    const io = new IntersectionObserver(
      (entradas) => {
        aVista = entradas.some((e) => e.isIntersecting);
        if (aVista) {
          mede();
          liga();
        }
      },
      { rootMargin: "80px 0px" },
    );
    io.observe(cv);
    const ro = new ResizeObserver(() => {
      mede();
      if (aVista && reduzido) pinta(0);
    });
    ro.observe(cv);
    document.addEventListener("visibilitychange", liga);
    return () => {
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", liga);
      if (quadro) cancelAnimationFrame(quadro);
    };
  }, []);

  return <canvas ref={canvas} aria-hidden className={className} style={{ zIndex: -1 }} />;
}
