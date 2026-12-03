"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { rolarPara } from "@/lib/rolar";

/**
 * AS CENAS PRESAS AO SCROLL (reforma, etapa 2) — o que "Como funciona" e
 * "Recursos" têm em comum.
 *
 * O LAYOUT É CSS, NUNCA JS: a altura do trilho e o `position: sticky` moram em
 * media queries (`.hiw-*` e `.rec-*` em `globals.css`), com a MESMA consulta
 * que está aqui em `QUERY_PRESA`. O servidor e o primeiro render do cliente
 * pintam igual, e quem não casa a consulta (celular, janela baixa, movimento
 * reduzido) fica com o layout de sempre, sem prender. O JavaScript só LÊ a
 * rolagem e escreve `transform`/`filter` — zero layout por quadro.
 */
export const QUERY_PRESA = "(min-width: 1280px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)";

/** A consulta casa? Lida depois da montagem (o servidor não sabe). */
export function usePresaMedia(query: string = QUERY_PRESA) {
  const [casa, setCasa] = useState(false);
  useEffect(() => {
    const q = window.matchMedia(query);
    const sync = () => setCasa(q.matches);
    sync();
    q.addEventListener("change", sync);
    return () => q.removeEventListener("change", sync);
  }, [query]);
  return casa;
}

export type QuadroPresa = {
  /** 0 → 1 ao longo do trilho (0 = o quadro acabou de prender). */
  p: number;
  vw: number;
  vh: number;
};

/**
 * O laço de leitura de um trilho preso. Chama `aoQuadro` num rAF a cada
 * rolagem/redimensionamento (só enquanto `ligado`) e devolve `irPara(f)`, que
 * rola até a fração `f` do trilho.
 *
 * L2: o botão flutuante "pular esta parte" saiu (o conceito e o texto eram os
 * da referência); com ele saíram o estado `presa` e o `pular()`. A cena de
 * "Como funciona" encurtou, e Recursos deixou de ser cena presa.
 */
export function useTrilhoPreso(
  trilho: RefObject<HTMLElement | null>,
  ligado: boolean,
  aoQuadro: (q: QuadroPresa) => void,
) {
  const cb = useRef(aoQuadro);
  useEffect(() => {
    cb.current = aoQuadro;
  });

  useEffect(() => {
    if (!ligado) return;
    let raf = 0;
    const quadro = () => {
      raf = 0;
      const el = trilho.current;
      if (!el) return;
      const vh = window.innerHeight;
      const r = el.getBoundingClientRect();
      const total = Math.max(1, r.height - vh);
      const p = Math.max(0, Math.min(1, -r.top / total));
      cb.current({ p, vw: window.innerWidth, vh });
    };
    const pede = () => {
      if (!raf) raf = requestAnimationFrame(quadro);
    };
    quadro();
    window.addEventListener("scroll", pede, { passive: true });
    window.addEventListener("resize", pede, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", pede);
      window.removeEventListener("resize", pede);
    };
  }, [ligado, trilho]);

  const irPara = useCallback(
    (f: number) => {
      const el = trilho.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const total = Math.max(1, r.height - window.innerHeight);
      rolarPara(window.scrollY + r.top + total * Math.max(0, Math.min(1, f)));
    },
    [trilho],
  );

  return { irPara };
}

/** Curva da casa (expo-out leve) para as entradas presas ao scroll. */
export function saida(x: number) {
  const t = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - t, 3);
}
