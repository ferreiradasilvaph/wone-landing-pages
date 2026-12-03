/**
 * O worker das formas: tira do fio principal a peneira de terra do globo e a
 * leitura da marca (dezenas de milhares de pontos, ~40–90 ms num celular).
 *
 * Recebe `{ n, logo }` (logo = URL do PNG da marca) e devolve o `Formas` com os
 * buffers TRANSFERIDOS, sem cópia. Se não houver `OffscreenCanvas` aqui, a
 * máscara vai `null` e a marca sai no desenho de reserva — a geração nunca
 * falha por causa da imagem.
 */
import { geraFormas, transferiveis, type MascaraMarca } from "./formas";

/** Largura da máscara: 1 pixel da máscara ≈ 0,011 de mundo, bem abaixo do ponto. */
const MASCARA_W = 320;

async function leMascara(url: string): Promise<MascaraMarca | null> {
  try {
    if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") return null;
    const resposta = await fetch(url);
    if (!resposta.ok) return null;
    const bitmap = await createImageBitmap(await resposta.blob());
    const w = MASCARA_W;
    const h = Math.round((bitmap.height / bitmap.width) * w);
    const tela = new OffscreenCanvas(w, h);
    const ctx = tela.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const alfa = new Uint8Array(w * h);
    for (let i = 0; i < alfa.length; i += 1) alfa[i] = rgba[i * 4 + 3];
    return { w, h, alfa };
  } catch {
    return null;
  }
}

self.onmessage = async (evento: MessageEvent<{ n: number; logo: string }>) => {
  const { n, logo } = evento.data;
  const mascara = await leMascara(logo);
  const formas = geraFormas(n, mascara);
  (self as unknown as Worker).postMessage(formas, transferiveis(formas));
};
