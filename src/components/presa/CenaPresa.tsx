"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown } from "lucide-react";
import { useContent } from "@/i18n";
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
 * rolagem/redimensionamento (só enquanto `ligado`) e devolve:
 *  - `presa`: o quadro está preso agora (para o botão de pular);
 *  - `irPara(f)`: rola até a fração `f` do trilho;
 *  - `pular()`: rola até o fim da seção.
 */
export function useTrilhoPreso(
  trilho: RefObject<HTMLElement | null>,
  ligado: boolean,
  aoQuadro: (q: QuadroPresa) => void,
) {
  const [presa, setPresa] = useState(false);
  const cb = useRef(aoQuadro);
  useEffect(() => {
    cb.current = aoQuadro;
  });

  useEffect(() => {
    if (!ligado) return;
    let raf = 0;
    let presaAgora = false;
    const quadro = () => {
      raf = 0;
      const el = trilho.current;
      if (!el) return;
      const vh = window.innerHeight;
      const r = el.getBoundingClientRect();
      const total = Math.max(1, r.height - vh);
      const p = Math.max(0, Math.min(1, -r.top / total));
      const agora = r.top <= 1 && r.bottom >= vh - 1;
      if (agora !== presaAgora) {
        presaAgora = agora;
        setPresa(agora);
      }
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
      setPresa(false);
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

  const pular = useCallback(() => {
    const el = trilho.current;
    const secao = el?.closest("section");
    if (!secao) return;
    const r = secao.getBoundingClientRect();
    rolarPara(window.scrollY + r.bottom);
  }, [trilho]);

  return { presa: ligado && presa, irPara, pular };
}

/** Curva da casa (expo-out leve) para as entradas presas ao scroll. */
export function saida(x: number) {
  const t = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - t, 3);
}

/**
 * O BOTÃO "PULAR ESTA PARTE": flutuante, no canto de baixo, só enquanto a cena
 * está presa. Leva ao fim da seção. Fora da cena ele sai da árvore de foco
 * (`inert`) além de sumir.
 */
export function BotaoPular({ visivel, aoPular }: { visivel: boolean; aoPular: () => void }) {
  const { ui } = useContent();
  return (
    <button
      type="button"
      onClick={aoPular}
      inert={!visivel}
      aria-hidden={!visivel}
      className={`botao-pular fixed right-6 bottom-6 z-[60] inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-cream/15 bg-ink-850/80 px-5 text-[14px] font-medium text-cream shadow-[0_10px_30px_rgb(0_0_0/0.4)] backdrop-blur-md transition-[opacity,translate] duration-300 hover:border-brand/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
        visivel ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"
      }`}
    >
      {ui.skip}
      <ChevronDown aria-hidden className="h-4 w-4" />
    </button>
  );
}
