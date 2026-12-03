/**
 * O PORTÃO dos enfeites que não podem tocar no caminho crítico (campo de
 * partículas, rolagem suave, texto pixel do hero).
 *
 * É a mesma sequência que o `HeroGlobe` já mede e defende (ver lá `LCP_CALMA`
 * e `GESTOS`), num lugar só para quem chegou depois:
 *   1. o `load` da janela;
 *   2. um instante de ócio (`requestIdleCallback`, teto de 1,5 s);
 *   3. o LCP assentado: 1 s sem candidato novo, com teto de 5 s;
 *   4. opcional, só no celular: um GESTO (rolagem, toque, tecla). Lá avaliar o
 *      three custa centenas de ms de TBT, e quem não rola não está vendo.
 *
 * Resolve uma vez; com o `AbortSignal` abortado, nunca resolve.
 */

const GESTOS = ["scroll", "pointerdown", "touchstart", "keydown"] as const;
const LCP_CALMA = 1000;
const LCP_TETO = 5000;

export function depoisDoLcp({ gesto = false, sinal }: { gesto?: boolean; sinal?: AbortSignal } = {}) {
  return new Promise<void>((resolve) => {
    const limpa: (() => void)[] = [];
    sinal?.addEventListener("abort", () => limpa.forEach((f) => f()), { once: true });
    const vivo = () => !sinal?.aborted;

    const esperaGesto = () => {
      if (!gesto) return resolve();
      const vai = () => {
        solta();
        if (vivo()) resolve();
      };
      const solta = () => GESTOS.forEach((g) => window.removeEventListener(g, vai));
      GESTOS.forEach((g) => window.addEventListener(g, vai, { passive: true, once: true }));
      limpa.push(solta);
    };

    const esperaLcp = () => {
      if (typeof PerformanceObserver === "undefined") return esperaGesto();
      const inicio = performance.now();
      let ultimo = 0;
      let obs: PerformanceObserver | null = null;
      try {
        obs = new PerformanceObserver(() => {
          ultimo = performance.now();
        });
        obs.observe({ type: "largest-contentful-paint", buffered: true });
      } catch {
        return esperaGesto();
      }
      let timer = 0;
      const olha = () => {
        if (!vivo()) return obs?.disconnect();
        const agora = performance.now();
        if ((ultimo > 0 && agora - ultimo > LCP_CALMA) || agora - inicio > LCP_TETO) {
          obs?.disconnect();
          return esperaGesto();
        }
        timer = window.setTimeout(olha, 100);
      };
      limpa.push(() => {
        window.clearTimeout(timer);
        obs?.disconnect();
      });
      olha();
    };

    const noLoad = () => {
      if (!vivo()) return;
      if (typeof window.requestIdleCallback === "function") {
        const id = window.requestIdleCallback(esperaLcp, { timeout: 1500 });
        limpa.push(() => window.cancelIdleCallback(id));
      } else {
        const id = window.setTimeout(esperaLcp, 1500);
        limpa.push(() => window.clearTimeout(id));
      }
    };

    if (document.readyState === "complete") noLoad();
    else {
      window.addEventListener("load", noLoad, { once: true });
      limpa.push(() => window.removeEventListener("load", noLoad));
    }
  });
}

/** WebGL disponível? Um contexto de prova, uma vez, liberado em seguida. */
let webgl: boolean | null = null;
export function temWebGL() {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") ?? c.getContext("webgl");
    webgl = !!gl;
    (gl as WebGLRenderingContext | null)?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webgl = false;
  }
  return webgl;
}

/** Celular, para o portão: tela estreita OU ponteiro grosso. */
export function ehCelular() {
  return window.innerWidth < 1024 || window.matchMedia("(pointer: coarse)").matches;
}
