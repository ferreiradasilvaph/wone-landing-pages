"use client";

import { useEffect, useRef, useState } from "react";
import { depoisDoLcp, ehCelular, temWebGL } from "@/lib/depoisDoLcp";

/**
 * O campo de partículas da home: UM `<canvas>` fixo em tela cheia, entre o
 * fundo do `body` e o conteúdo (`z-index: -1`, ver `.campo-canvas` em
 * `globals.css`), montado uma vez pela `page.tsx`.
 *
 * NADA DISTO ESTÁ NO CAMINHO CRÍTICO. O servidor não pinta nem o canvas: ele só
 * nasce depois do portão (`depoisDoLcp` — load, ócio, LCP assentado e, no
 * celular, um gesto), e só então o three é baixado por `import()`. Sem WebGL,
 * nada monta. Fixo e fora do fluxo: CLS zero por construção.
 *
 * As formas saem de um Web Worker (`formas.worker.ts`); se o worker não nascer
 * ou falhar, a geração roda aqui mesmo, de uma vez (o fallback síncrono).
 */
export function CampoHome() {
  const [liberado, setLiberado] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    depoisDoLcp({ gesto: ehCelular(), sinal: ctrl.signal }).then(() => {
      if (!ctrl.signal.aborted && temWebGL()) setLiberado(true);
    });
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    if (!liberado) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let vivo = true;
    let destroi: (() => void) | null = null;
    const ref = { worker: null as Worker | null };

    (async () => {
      const { contaPontos, geraFormas } = await import("./formas");
      const n = contaPontos(window.innerWidth, navigator.hardwareConcurrency);
      const logo = "/images/logo-icon.png";

      const formas = await new Promise<import("./formas").Formas>((resolve) => {
        const sincrono = async () => resolve(geraFormas(n, await mascaraNoFio(logo)));
        try {
          /* h7-E: SEM `{ type: "module" }`. Com ele, o Turbopack deste Next
             (16.3.7) não reconhecia a expressão como worker e emitia o `.ts`
             CRU como arquivo de mídia (`/_next/static/media/formas.worker.*.ts`,
             servido como `video/mp2t`): o worker falhava sempre e a geração
             caía no fio principal. Como worker clássico ele vira um pacote
             próprio, com os módulos importados por `importScripts`. */
          const worker = new Worker(new URL("./formas.worker.ts", import.meta.url));
          ref.worker = worker;
          worker.onmessage = (e) => resolve(e.data);
          worker.onerror = () => void sincrono();
          worker.postMessage({ n, logo });
        } catch {
          void sincrono();
        }
      });
      ref.worker?.terminate();
      ref.worker = null;
      if (!vivo) return;

      const { Campo } = await import("./campo");
      if (!vivo) return;
      const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      try {
        const campo = new Campo({
          canvas,
          formas,
          reduzido,
          aoPrimeiroQuadro: () => canvas.setAttribute("data-on", ""),
        });
        campo.comeca();
        destroi = () => campo.destroi();
        /* Espião de verificação (contagem de pontos); não é API. */
        (window as unknown as { __campo?: { pontos: number } }).__campo = { pontos: formas.n };
      } catch {
        /* Contexto WebGL recusado no último instante: a página segue sem campo. */
      }
    })();

    return () => {
      vivo = false;
      ref.worker?.terminate();
      destroi?.();
    };
  }, [liberado]);

  if (!liberado) return null;
  return <canvas ref={canvasRef} aria-hidden className="campo-canvas" />;
}

/** O fallback da máscara no fio principal: `Image` + canvas 2D. */
async function mascaraNoFio(url: string) {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = 320;
    const h = Math.round((img.naturalHeight / img.naturalWidth) * w);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const alfa = new Uint8Array(w * h);
    for (let i = 0; i < alfa.length; i += 1) alfa[i] = rgba[i * 4 + 3];
    return { w, h, alfa };
  } catch {
    return null;
  }
}
