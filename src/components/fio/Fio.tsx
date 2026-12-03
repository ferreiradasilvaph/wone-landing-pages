"use client";

import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * O FIO DA WONE (rodada L2) — a linha de luz que nasce do traço do logotipo e
 * desenha, em cada seção, uma figura ligada ao assunto, com o SINAL (o traço
 * claro do `WoneMark`) correndo por ela. Substitui o campo de partículas de
 * página inteira (WebGL, ~42 mil pontos, um worker): fora do hero, nenhum
 * ponto.
 *
 * O CUSTO É O DE UM SVG PARADO. Cada figura é um `<svg>` pintado no HTML do
 * servidor (o espaço já está reservado: CLS zero) e só muda por CSS:
 *
 *  - o TRAÇO (`.fio-t`) é um `stroke-dashoffset` de 1 → 0 (`pathLength="1"`),
 *    numa transição que dispara UMA vez, quando a figura entra na tela
 *    (`data-fio-on`, posto por um IntersectionObserver só para a página toda);
 *  - o SINAL (`.fio-s`) é uma animação CSS que só roda enquanto a figura está
 *    à vista (`data-fio-vivo`); fora dela fica pausada. Aba oculta não pinta.
 *
 * Nada aqui lê layout por quadro, e não há laço de JavaScript nenhum. Com
 * movimento reduzido a figura já nasce desenhada e o sinal não aparece.
 */

let observador: IntersectionObserver | null = null;

function observa() {
  if (observador) return observador;
  observador = new IntersectionObserver(
    (entradas) => {
      for (const e of entradas) {
        const el = e.target;
        if (e.isIntersecting) {
          el.setAttribute("data-fio-vivo", "");
          if (e.intersectionRatio >= 0.2 || e.intersectionRect.height >= 140) el.setAttribute("data-fio-on", "");
        } else {
          el.removeAttribute("data-fio-vivo");
        }
      }
    },
    { threshold: [0, 0.2, 0.5], rootMargin: "0px 0px -6% 0px" },
  );
  return observador;
}

/** Liga um nó qualquer ao observador do fio (o rodapé usa num `<div>`). */
export function useFio<T extends Element>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.setAttribute("data-fio-on", "");
      return;
    }
    const o = observa();
    o.observe(el);
    return () => o.unobserve(el);
  }, []);
  return ref;
}

/** Um id de gradiente por figura (a mesma figura pode aparecer duas vezes). */
export function useIdFio() {
  return `fio${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
}

export function FioFigura({
  viewBox,
  className = "",
  style,
  preserve = "xMidYMid meet",
  children,
}: {
  viewBox: string;
  className?: string;
  style?: CSSProperties;
  preserve?: string;
  children: ReactNode;
}) {
  const ref = useFio<SVGSVGElement>();
  return (
    <svg
      ref={ref}
      aria-hidden
      focusable="false"
      viewBox={viewBox}
      preserveAspectRatio={preserve}
      className={`fio ${className}`}
      style={style}
      fill="none"
    >
      {children}
    </svg>
  );
}

type Var = CSSProperties & Record<`--${string}`, string | number>;

/** O TRAÇO: desenha-se uma vez, na entrada (`d` = atraso, em s). */
export function Traco({ d, atraso = 0, className = "", stroke, dur }: { d: string; atraso?: number; className?: string; stroke?: string; dur?: number }) {
  const s: Var = { "--d": `${atraso}s` };
  if (dur) s["--fio-dur"] = `${dur}s`;
  /* No `style`, e não como atributo: a regra `.fio-t` do CSS venceria o
     atributo de apresentação, e o gradiente da marca nunca apareceria. */
  if (stroke) s.stroke = stroke;
  return <path d={d} pathLength={1} className={`fio-t ${className}`} style={s} />;
}

/** O SINAL: um traço claro curto correndo pelo caminho (`volta` em s). */
export function Sinal({ d, volta = 6, fase = 0, tam, className = "" }: { d: string; volta?: number; fase?: number; tam?: number; className?: string }) {
  const s: Var = { "--sv": `${volta}s`, "--sd": `${-fase * volta}s` };
  if (tam) s["--sl"] = tam;
  return <path d={d} pathLength={1} className={`fio-s ${className}`} style={s} />;
}
