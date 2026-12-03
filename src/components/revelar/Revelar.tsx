"use client";

import { useEffect, useRef, type ReactNode } from "react";

type Tag = "div" | "p" | "span" | "h2" | "h3";

/**
 * AS DUAS REVELAÇÕES AO ROLAR — `Fade` e `TitleReveal`.
 *
 * Só CSS + `IntersectionObserver`, sem `motion`: elas entram no `SectionHead`,
 * que é usado também perto do hero, e o pacote do motion já foi medido
 * custando 12 pontos de Lighthouse no caminho crítico.
 *
 * O ESTADO ESCONDIDO É ARMADO PELO `<head>`: as regras de `globals.css` só casam
 * com `html.wone-rv`, classe que o porteiro de `layout.tsx` põe SEM movimento
 * reduzido. Sem ela (sem JS, script quebrado, movimento reduzido) tudo nasce
 * visível. O observador só escreve `data-visto` — uma vez — e o CSS faz o
 * resto. Só `opacity`, `transform` e `filter`: zero layout, zero CLS.
 */

function useVisto<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      el.dataset.visto = "";
      return;
    }
    const io = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) {
          el.dataset.visto = "";
          io.disconnect();
        }
      },
      /* Dispara um pouco antes do pé da janela: a entrada termina à vista. */
      { rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}

/** Entra ao aparecer: opacidade, subida e desfoque, uma vez. */
export function Fade({
  as = "div",
  className = "",
  atraso = 0,
  children,
}: {
  as?: Tag;
  className?: string;
  /** ms de atraso da transição. */
  atraso?: number;
  children: ReactNode;
}) {
  const ref = useVisto<HTMLDivElement>();
  /* Um tipo de elemento só para o TS: o `ref` serve a qualquer um deles. */
  const El = as as "div";
  return (
    <El ref={ref} className={`rv-fade ${className}`} style={atraso ? { transitionDelay: `${atraso}ms` } : undefined}>
      {children}
    </El>
  );
}

/**
 * Título palavra por palavra, cada uma subindo de uma máscara com desfoque.
 *
 * O texto real vai em `sr-only`; as palavras animadas são `aria-hidden`. Cada
 * `linha` é um bloco próprio (o `titleLines` do `SectionHead`), com a classe
 * dela (a laranja da tese). As palavras são `inline-block` com a máscara no
 * próprio bloco — a quebra de linha natural continua acontecendo entre elas.
 */
export function TitleReveal({
  as = "h2",
  className = "",
  linhas,
}: {
  as?: Tag;
  className?: string;
  linhas: readonly { texto: string; className?: string; bloco?: boolean }[];
}) {
  const ref = useVisto<HTMLHeadingElement>();
  const El = as as "h2";
  let n = 0;
  return (
    <El ref={ref} className={`tr ${className}`}>
      <span className="sr-only">{linhas.map((l) => l.texto).join(" ")}</span>
      {linhas.map((l, i) => (
        <span key={i} aria-hidden className={`${l.bloco ? "block " : ""}${l.className ?? ""}`}>
          {l.texto.split(/\s+/).filter(Boolean).map((palavra, j, todas) => {
            const k = n++;
            return (
              <span key={j}>
                <span className="tr-m">
                  <span className="tr-p" style={{ ["--i" as string]: k }}>
                    {palavra}
                  </span>
                </span>
                {j < todas.length - 1 ? " " : null}
              </span>
            );
          })}
        </span>
      ))}
    </El>
  );
}
