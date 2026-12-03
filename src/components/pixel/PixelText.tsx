"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { depoisDoLcp } from "@/lib/depoisDoLcp";

/**
 * TEXTO PIXEL (Geist Pixel) do tamanho do contêiner.
 *
 * - AJUSTE À LARGURA: mede a maior frase a 100px e escala para ocupar a largura
 *   da caixa. A caixa reserva a altura ANTES de o texto existir, por
 *   `aspect-ratio` calculado no servidor com o avanço médio da fonte
 *   (`AVANCO`) — o texto entra depois, já medido, dentro de um espaço que já
 *   estava lá. CLS zero.
 * - ENTRADA letra a letra: opacidade, subida e desfoque, 20 ms de escada.
 * - RODÍZIO: com mais de uma frase, a atual sai desfocando e a próxima entra.
 * - PINCEL: com ponteiro fino, as letras perto do cursor trocam de corte em
 *   anéis — Circle, Grid, Line — e voltam ao Square quando ele se afasta.
 * - Movimento reduzido: a primeira frase, parada, sem pincel.
 *
 * É SEMPRE decorativo (`aria-hidden`): quem usa põe o texto real ao lado,
 * em `sr-only` ou no próprio título.
 *
 * As letras são `inline-block`, cada uma um bloco próprio, e isso tem uma
 * segunda razão além do `transform`: o LCP do Chrome agrega texto por bloco,
 * então uma faixa gigante feita de letras soltas não vira o candidato a LCP da
 * página quando aparece depois da entrada.
 */

/**
 * Avanço MÉDIO da Geist Pixel, em em. Ela é proporcional (medido no Chrome a
 * 100px: W = 91, I = 23, espaço = 38; "VENDE EN ARGENTINA." = 1.064 → 0,56 por
 * letra), então este número só serve para RESERVAR a altura da caixa antes da
 * fonte chegar. O tamanho final é sempre o medido, e as letras só aparecem
 * depois da medida (`medido`): não há troca de tamanho na tela.
 */
export const AVANCO = 0.56;
/** Entrelinha do texto pixel. */
const ENTRELINHA = 1;

type Quando = "ja" | "perto" | "depois";

/* `prefers-reduced-motion` como store externo: `false` no servidor e na
   hidratação, o valor real logo depois — sem `setState` dentro de efeito. */
const QUERY_REDUZIDO = "(prefers-reduced-motion: reduce)";
function assinaReduzido(cb: () => void) {
  const q = window.matchMedia(QUERY_REDUZIDO);
  q.addEventListener("change", cb);
  return () => q.removeEventListener("change", cb);
}
const leReduzido = () => window.matchMedia(QUERY_REDUZIDO).matches;
const reduzidoNoServidor = () => false;

export function PixelText({
  frases,
  className = "",
  intervalo = 3400,
  entrada = true,
  pincel = true,
  quando = "perto",
  style,
}: {
  frases: readonly string[];
  className?: string;
  /** ms entre trocas de frase (só com mais de uma). */
  intervalo?: number;
  /** Entrada letra a letra. */
  entrada?: boolean;
  /** Troca de corte perto do cursor. */
  pincel?: boolean;
  /** Quando o texto nasce: já, perto da tela (600px), ou depois do LCP assentado. */
  quando?: Quando;
  style?: CSSProperties;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const linha = useRef<HTMLDivElement>(null);
  const [montado, setMontado] = useState(quando === "ja");
  const [medido, setMedido] = useState(false);
  const [indice, setIndice] = useState(0);
  const [saindo, setSaindo] = useState(false);
  const reduzido = useSyncExternalStore(assinaReduzido, leReduzido, reduzidoNoServidor);

  const maior = frases.reduce((m, f) => Math.max(m, f.length), 1);

  /* Quando nascer. */
  useEffect(() => {
    if (montado) return;
    const el = caixa.current;
    if (!el) return;
    if (quando === "depois") {
      const ctrl = new AbortController();
      depoisDoLcp({ sinal: ctrl.signal }).then(() => setMontado(true));
      return () => ctrl.abort();
    }
    if (typeof IntersectionObserver === "undefined") {
      queueMicrotask(() => setMontado(true));
      return;
    }
    const io = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) {
          io.disconnect();
          setMontado(true);
        }
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [montado, quando]);

  /* O AJUSTE: espera a fonte, mede a maior frase a 100px, escala. */
  useLayoutEffect(() => {
    if (!montado) return;
    const el = caixa.current;
    if (!el) return;
    let vivo = true;
    let larguraA100 = 0;

    const aplica = () => {
      if (!larguraA100) return;
      const w = el.clientWidth;
      if (w > 0) el.style.setProperty("--px-fs", `${((100 * w) / larguraA100).toFixed(2)}px`);
    };

    const mede = () => {
      const sonda = document.createElement("span");
      sonda.className = "px-sonda";
      el.appendChild(sonda);
      larguraA100 = 0;
      for (const f of frases) {
        sonda.textContent = f;
        larguraA100 = Math.max(larguraA100, sonda.getBoundingClientRect().width);
      }
      sonda.remove();
      aplica();
      setMedido(true);
    };

    const familia = getComputedStyle(el).getPropertyValue("--font-px-square").trim();
    const pronta = familia && document.fonts ? document.fonts.load(`500 100px ${familia}`) : Promise.resolve();
    pronta.catch(() => undefined).then(() => {
      if (vivo) mede();
    });

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(aplica) : null;
    ro?.observe(el);
    return () => {
      vivo = false;
      ro?.disconnect();
    };
  }, [montado, frases]);

  /* O RODÍZIO. */
  useEffect(() => {
    if (!montado || reduzido || frases.length < 2) return;
    let t2 = 0;
    const t1 = window.setInterval(() => {
      setSaindo(true);
      t2 = window.setTimeout(() => {
        setIndice((i) => (i + 1) % frases.length);
        setSaindo(false);
      }, 480);
    }, intervalo);
    return () => {
      window.clearInterval(t1);
      window.clearTimeout(t2);
    };
  }, [montado, reduzido, frases.length, intervalo]);

  /* O PINCEL: um ouvinte de `pointermove` na janela (a faixa pode estar atrás
     do conteúdo, com `pointer-events: none`), ativo só com a caixa à vista. */
  useEffect(() => {
    if (!montado || !pincel || reduzido) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const el = caixa.current;
    if (!el) return;

    /* Os outros três cortes baixam agora, em ócio: sem isso o primeiro toque do
       pincel mostraria a fonte de reserva por um instante. */
    const css = getComputedStyle(el);
    for (const v of ["--font-px-circle", "--font-px-grid", "--font-px-line"]) {
      const fam = css.getPropertyValue(v).trim();
      if (fam) document.fonts?.load(`500 100px ${fam}`).catch(() => undefined);
    }

    let visivel = false;
    const io = new IntersectionObserver((e) => {
      visivel = e.some((x) => x.isIntersecting);
    });
    io.observe(el);

    let frame = 0;
    let px = 0;
    let py = 0;
    const pinta = () => {
      frame = 0;
      const letras = linha.current?.querySelectorAll<HTMLElement>(".px-l");
      if (!letras || letras.length === 0) return;
      const fs = parseFloat(getComputedStyle(el).getPropertyValue("--px-fs")) || 100;
      const r1 = fs * 0.55;
      const r2 = fs * 1.05;
      const r3 = fs * 1.65;
      letras.forEach((l) => {
        const r = l.getBoundingClientRect();
        const d = Math.hypot(r.left + r.width / 2 - px, r.top + r.height / 2 - py);
        const v = d < r1 ? "c" : d < r2 ? "g" : d < r3 ? "l" : "";
        if ((l.dataset.v ?? "") !== v) {
          if (v) l.dataset.v = v;
          else delete l.dataset.v;
        }
      });
    };
    const move = (e: PointerEvent) => {
      if (!visivel) return;
      px = e.clientX;
      py = e.clientY;
      if (!frame) frame = requestAnimationFrame(pinta);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      io.disconnect();
      window.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
    };
  }, [montado, pincel, reduzido]);

  const frase = frases[reduzido ? 0 : indice] ?? "";
  const anima = entrada && !reduzido;

  return (
    <div
      ref={caixa}
      aria-hidden
      className={`px-caixa ${className}`}
      style={{ aspectRatio: `${(maior * AVANCO) / ENTRELINHA}`, ["--px-n" as string]: maior, ...style }}
    >
      {montado && medido && (
        <div
          ref={linha}
          key={frase}
          className={`px-linha${anima ? " px-anima" : ""}${saindo ? " px-sai" : ""}`}
        >
          {Array.from(frase).map((c, i) => (
            <span key={i} className="px-l" style={{ ["--i" as string]: i }}>
              {c === " " ? " " : c}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
