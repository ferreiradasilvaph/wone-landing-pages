/**
 * A PONTE entre o campo de partículas e o resto da página.
 *
 * Arquivo leve de propósito: não importa three nem o campo. Quem quer falar
 * com o campo (a Etapa 2: as bandeiras de Pagamentos, um pino DOM sobre o
 * país) importa daqui, e o pacote pesado continua fora do caminho crítico.
 *
 * Contrato público:
 *  - `focarPais(i)` / evento `window` "wone:foco" (detail = índice em
 *    `payments.table.countries`, ou −1 para soltar): gira o globo até o país e
 *    o destaca;
 *  - `assinarPino(cb)`: chamado A CADA QUADRO em que o globo tem peso, com a
 *    projeção da capital focada em px de janela (ou `null` sem foco, sem
 *    globo, ou com o campo desligado). Devolve a função de cancelar.
 */

export const EVENTO_FOCO = "wone:foco";

/** A projeção do país focado, em px de CSS relativos à janela. */
export type PinoProjetado = {
  /** Índice do país em `payments.table.countries`. */
  indice: number;
  x: number;
  y: number;
  /** A capital está na face voltada para a câmera. */
  frente: boolean;
  /** Peso do globo no palco (0–1) vezes a opacidade do campo: use como alfa do pino. */
  peso: number;
};

type Ouvinte = (pino: PinoProjetado | null) => void;

const ouvintes = new Set<Ouvinte>();

/** Pede ao campo que gire o globo até o país `indice` (−1 solta o foco). */
export function focarPais(indice: number) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<number>(EVENTO_FOCO, { detail: indice }));
}

/** Recebe a projeção do país focado a cada quadro. */
export function assinarPino(cb: Ouvinte) {
  ouvintes.add(cb);
  return () => {
    ouvintes.delete(cb);
  };
}

/** Uso interno do campo. */
export function emitirPino(pino: PinoProjetado | null) {
  ouvintes.forEach((cb) => cb(pino));
}

export function temOuvintesDePino() {
  return ouvintes.size > 0;
}
