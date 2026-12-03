"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * O PAINEL QUE SE DESDOBRA COM A ROLAGEM (reforma, etapa 2, item 5).
 *
 * Enquanto o bloco sobe pela janela, ele sai deitado e vai ficando de pé:
 * rotateX 32° → 0, escala 0,84 → 1 e uma subida de ~120 px, com um brilho
 * laranja atrás e as bordas esmaecidas. Tudo em `transform` escrito direto no
 * nó dentro de um rAF — zero layout por quadro e CLS zero (a caixa ocupa o
 * mesmo lugar do começo ao fim; só a pintura mexe). Com movimento reduzido o
 * painel fica parado na posição final, e o laço nem liga.
 */
export function Desdobra({ children }: { children: ReactNode }) {
  const raiz = useRef<HTMLDivElement>(null);
  const placa = useRef<HTMLDivElement>(null);
  const brilho = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = raiz.current;
    const p = placa.current;
    const b = brilho.current;
    if (!el || !p || !b) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let raf = 0;
    const quadro = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      /* 0 quando o topo do bloco encosta no pé da janela; 1 quando ele chega a
         ~10% do alto. Curva em S: o painel fica deitado o bastante para se ver
         o giro, e assenta devagar. */
      const t = Math.max(0, Math.min(1, (vh - r.top) / (vh * 0.9)));
      const e = t * t * (3 - 2 * t);
      const rot = 32 * (1 - e);
      const esc = 0.84 + 0.16 * e;
      const y = 120 * (1 - e);
      p.style.transform = `perspective(1400px) translate3d(0, ${y.toFixed(1)}px, 0) rotateX(${rot.toFixed(2)}deg) scale(${esc.toFixed(4)})`;
      b.style.opacity = (0.35 + 0.65 * e).toFixed(3);
    };
    const pede = () => {
      if (!raf) raf = requestAnimationFrame(quadro);
    };
    /* Só rola o laço com o bloco perto da tela. */
    const io = new IntersectionObserver(
      ([en]) => {
        if (en.isIntersecting) {
          window.addEventListener("scroll", pede, { passive: true });
          window.addEventListener("resize", pede, { passive: true });
          pede();
        } else {
          window.removeEventListener("scroll", pede);
          window.removeEventListener("resize", pede);
        }
      },
      { rootMargin: "20% 0px" },
    );
    io.observe(el);
    /* h7-D: sem o `quadro()` imediato na montagem. Ele lia o retângulo do
       painel no meio da hidratação, e o painel mora numa seção fora do layout
       (`content-visibility`): a leitura obrigava estilo e layout síncronos da
       seção inteira — 111 ms com CPU 4× no perfil. A página sempre abre no topo
       (o porteiro do layout garante), longe daqui; o observador acima avisa com
       20% de tela de antecedência, e o primeiro quadro sai antes de o painel
       aparecer. */
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", pede);
      window.removeEventListener("resize", pede);
    };
  }, []);

  return (
    <div ref={raiz} className="desdobra relative">
      <div ref={brilho} aria-hidden className="desdobra-brilho" />
      <div ref={placa} className="desdobra-placa relative">
        {children}
      </div>
    </div>
  );
}
