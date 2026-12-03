import localFont from "next/font/local";

/**
 * GEIST PIXEL (Vercel, licença SIL OFL 1.1 — pacote `geist`), em quatro cortes:
 * Square é a base; Circle, Grid e Line são os anéis do pincel do cursor
 * (`PixelText`).
 *
 * Por que `localFont` aqui e não os exports prontos de `geist/font/pixel`: eles
 * nascem com `preload: true`, e quatro woff2 de ~28 kB pré-carregados no
 * `<head>` disputariam banda com o `<h1>` e a fonte do corpo — o mesmo motivo
 * que já tirou a Outfit e a Geist Mono do site (ver `globals.css`). Com
 * `preload: false` o navegador só baixa o arquivo quando um texto pixel é
 * desenhado, e todo texto pixel da página nasce DEPOIS da entrada ou perto do
 * fim da página.
 *
 * O caminho é relativo a este arquivo (exigência do `next/font/local`) e aponta
 * para o próprio pacote instalado: os arquivos não são copiados para o repo.
 */
/* As opções precisam ser LITERAIS em cada chamada (exigência do compilador de
   fontes do Next): a lista de reserva se repete de propósito. */

export const pixelSquare = localFont({
  src: "../../node_modules/geist/dist/fonts/geist-pixel/GeistPixel-Square.woff2",
  variable: "--font-px-square",
  weight: "500",
  display: "swap",
  preload: false,
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
  adjustFontFallback: false,
});

export const pixelCircle = localFont({
  src: "../../node_modules/geist/dist/fonts/geist-pixel/GeistPixel-Circle.woff2",
  variable: "--font-px-circle",
  weight: "500",
  display: "swap",
  preload: false,
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
  adjustFontFallback: false,
});

export const pixelGrid = localFont({
  src: "../../node_modules/geist/dist/fonts/geist-pixel/GeistPixel-Grid.woff2",
  variable: "--font-px-grid",
  weight: "500",
  display: "swap",
  preload: false,
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
  adjustFontFallback: false,
});

export const pixelLine = localFont({
  src: "../../node_modules/geist/dist/fonts/geist-pixel/GeistPixel-Line.woff2",
  variable: "--font-px-line",
  weight: "500",
  display: "swap",
  preload: false,
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
  adjustFontFallback: false,
});

/** As quatro variáveis, para o `<html>`. Declarar não baixa nada. */
export const PIXEL_VARIAVEIS = [pixelSquare, pixelCircle, pixelGrid, pixelLine].map((f) => f.variable).join(" ");
