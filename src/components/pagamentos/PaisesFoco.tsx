"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { FlagMark } from "@/components/FlagMark";
import { useContent } from "@/i18n";
import { focarPais } from "@/components/field/ponte";

/** O rodízio dos países em foco, em ms. */
export const RODIZIO_MS = 2600;

/**
 * O CONTADOR ÚNICO dos países em foco de Pagamentos (reforma, etapa 2).
 *
 * Um número só manda em três coisas: o chip aceso, o país que o globo de
 * partículas gira até a frente (`focarPais`) e a linha destacada da tabela. O
 * rodízio anda sozinho a cada 2,6 s enquanto a primeira dobra da seção está
 * ≥ 35% à vista; passar o mouse, focar ou clicar num chip FIXA o país, e sair
 * do grupo devolve o rodízio. Com movimento reduzido o rodízio não anda (o
 * foco só muda pela mão de quem lê).
 *
 * Quando a seção sai da tela, o foco é solto (−1): o globo do campo volta a
 * girar livre nas outras seções.
 */
export function usePaisEmFoco(alvo: RefObject<HTMLElement | null>, total: number) {
  const [ativo, setAtivo] = useState(0);
  const [fixo, setFixo] = useState(false);
  const [visivel, setVisivel] = useState(false);
  const [perto, setPerto] = useState(false);
  const [reduzido, setReduzido] = useState(false);

  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduzido(q.matches);
    sync();
    q.addEventListener("change", sync);
    return () => q.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const el = alvo.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([e]) => {
        setPerto(e.isIntersecting);
        setVisivel(e.intersectionRatio >= 0.35);
      },
      { threshold: [0, 0.35] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [alvo]);

  /* O rodízio: um intervalo só, e só enquanto pode andar. */
  useEffect(() => {
    if (!visivel || fixo || reduzido) return;
    const id = window.setInterval(() => setAtivo((a) => (a + 1) % total), RODIZIO_MS);
    return () => window.clearInterval(id);
  }, [visivel, fixo, reduzido, total]);

  /* O globo acompanha o contador enquanto a seção está por perto. */
  useEffect(() => {
    focarPais(perto ? ativo : -1);
  }, [perto, ativo]);
  useEffect(() => () => focarPais(-1), []);

  return { ativo, setAtivo, fixo, setFixo };
}

/**
 * Os sete chips de país: bandeira + código da moeda. São BOTÕES de verdade
 * (teclado, `aria-pressed`), e o nome do país vai no rótulo acessível — o
 * código sozinho não diz "Equador" a quem não vê a bandeira.
 */
export function PaisesChips({
  ativo,
  fixo,
  aoEscolher,
  aoFixar,
}: {
  ativo: number;
  fixo: boolean;
  aoEscolher: (i: number) => void;
  aoFixar: (fixo: boolean) => void;
}) {
  const { payments } = useContent();
  const grupo = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={grupo}
      role="group"
      aria-label={payments.table.headers.country}
      data-fixo={fixo ? "" : undefined}
      className="chips-paises flex flex-wrap gap-2"
      onPointerLeave={() => aoFixar(false)}
      onBlur={(e) => {
        /* Só solta quando o foco sai do GRUPO, não ao passar de um chip a outro. */
        if (!grupo.current?.contains(e.relatedTarget as Node | null)) aoFixar(false);
      }}
    >
      {payments.table.countries.map((c, i) => {
        const on = i === ativo;
        const fixa = () => {
          aoEscolher(i);
          aoFixar(true);
        };
        return (
          <button
            key={c.code}
            type="button"
            aria-pressed={on}
            aria-label={`${c.name} · ${c.code}`}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") fixa();
            }}
            onFocus={fixa}
            onClick={fixa}
            className={`chip-pais relative inline-flex overflow-hidden h-11 cursor-pointer items-center gap-2 rounded-full border px-3 text-[13px] font-medium tracking-wide transition-[background-color,border-color,color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
              on
                ? "border-brand/70 bg-brand/12 text-cream"
                : "border-line-strong bg-ink-900/60 text-muted hover:border-cream/30 hover:text-cream"
            }`}
          >
            <FlagMark code={c.code} className="h-3.5 w-5 shrink-0 rounded-[2px]" />
            <span className="font-mono">{c.code}</span>
            {/* A barra de progresso do rodízio, só no chip aceso. */}
            {on ? <span aria-hidden className="chip-pais-barra" /> : null}
          </button>
        );
      })}
    </div>
  );
}
