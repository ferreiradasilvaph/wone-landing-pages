"use client";

import { useEffect } from "react";
import { depoisDoLcp } from "@/lib/depoisDoLcp";

/**
 * ROLAGEM SUAVE (Lenis), só onde ela faz sentido: ponteiro fino (mouse,
 * trackpad) e SEM movimento reduzido. No toque a rolagem nativa já é a melhor
 * que existe, e mexer nela é o que dá a sensação de página "pesada".
 *
 * Convivência com o que já existe:
 *  - o porteiro do `<head>` (`layout.tsx`) segue mandando no topo e no
 *    `scrollRestoration`: o Lenis só nasce depois do `load` + LCP, quando o
 *    porteiro já terminou, e lê a posição real ao nascer;
 *  - o Lenis rola a JANELA de verdade (`window.scrollTo` por quadro), então
 *    tudo o que lê `scrollY` (header, hero, campo) continua certo;
 *  - `html { scroll-behavior: smooth }` brigaria com ele: `.lenis` desliga
 *    (ver `globals.css`);
 *  - cliques em `a[href^="#"]` passam por ele e param no `scroll-margin-top`
 *    do alvo (o `scroll-mt-24` do `SectionHead`), abaixo do header fixo;
 *  - o clique na logo (`wone:entrada`) é teletransporte, nunca rolagem: o
 *    Lenis pula junto, sem animação;
 *  - o menu móvel trava a rolagem (`wone:trava-rolagem`);
 *  - áreas com rolagem própria (carrosséis, tabelas) continuam com a delas
 *    (`allowNestedScroll`), e a rolagem horizontal nunca é capturada.
 */
export function RolagemSuave() {
  useEffect(() => {
    const fino = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!fino || reduzido) return;

    const ctrl = new AbortController();
    let desliga: (() => void) | null = null;

    depoisDoLcp({ sinal: ctrl.signal }).then(async () => {
      const { default: Lenis } = await import("lenis");
      if (ctrl.signal.aborted) return;
      const lenis = new Lenis({
        lerp: 0.1,
        smoothWheel: true,
        allowNestedScroll: true,
        autoRaf: true,
      });

      const noClique = (e: MouseEvent) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
        if (!a) return;
        const hash = a.getAttribute("href") ?? "";
        if (hash.length < 2) return;
        const alvo = document.getElementById(decodeURIComponent(hash.slice(1)));
        if (!alvo) return;
        e.preventDefault();
        lenis.scrollTo(alvo);
        /* O endereço ganha a âncora, como no clique nativo. */
        history.pushState(null, "", hash);
      };
      const naEntrada = () => lenis.scrollTo(0, { immediate: true, force: true });
      const trava = (e: Event) => ((e as CustomEvent<boolean>).detail ? lenis.stop() : lenis.start());
      /* As cenas presas ao scroll (reforma, etapa 2) pedem rolagem por aqui
         (`lib/rolar.ts`): com o Lenis vivo quem anima é ele — um
         `window.scrollTo` suave brigaria com o laço dele. */
      const rola = (e: Event) => {
        const top = (e as CustomEvent<{ top: number }>).detail?.top;
        if (typeof top !== "number") return;
        e.preventDefault();
        lenis.scrollTo(top);
      };

      document.addEventListener("click", noClique);
      document.addEventListener("wone:entrada", naEntrada);
      window.addEventListener("wone:trava-rolagem", trava);
      window.addEventListener("wone:rolar", rola);
      desliga = () => {
        window.removeEventListener("wone:rolar", rola);
        document.removeEventListener("click", noClique);
        document.removeEventListener("wone:entrada", naEntrada);
        window.removeEventListener("wone:trava-rolagem", trava);
        lenis.destroy();
      };
    });

    return () => {
      ctrl.abort();
      desliga?.();
    };
  }, []);

  return null;
}
