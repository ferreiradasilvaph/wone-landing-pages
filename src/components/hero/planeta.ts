/**
 * A NUVEM DO PLANETA DE PARTÍCULAS, uma vez por página.
 *
 * Pedido do dono, 03/12: "o globo começa com o molde antigo e só depois muda
 * para o novo que criamos, corrija isso". O molde antigo era o canvas 2D, que
 * desenhava a espiral de terra firme de `globeDots.ts` dentro de um disco
 * escuro de CSS, enquanto a cena 3D desenhava a nuvem do campo (`geraGlobo`).
 * Dois planetas, e a passagem de um para o outro era o defeito.
 *
 * Agora os dois pintores leem ESTA nuvem: mesmo gerador, mesma semente, mesmo
 * número de pontos, na base da projeção do hero (`baseVector`). O 3D a sobe
 * para a GPU inteira; o 2D desenha um subconjunto dela (ver `HeroGlobe`). Como
 * os pontos são os MESMOS, o crossfade entre os dois é um ponto ficando mais
 * nítido, não um planeta trocando de forma.
 *
 * Memorizada por variante (celular/desktop): o 2D a monta na hidratação e o 3D,
 * que chega depois por `next/dynamic`, recebe a mesma — sem gerar duas vezes.
 */

import { geraGlobo } from "../field/formas";
import { baseVector } from "./globeMath";

/** Partículas do planeta: desktop / celular. Ver `HeroGlobe3D`. */
export const PLANETA_N = 30000;
export const PLANETA_N_LEVE = 9000;

export type NuvemPlaneta = ReturnType<typeof geraGlobo>;

const memo: { cheio: NuvemPlaneta | null; leve: NuvemPlaneta | null } = {
  cheio: null,
  leve: null,
};

export function nuvemDoPlaneta(leve: boolean): NuvemPlaneta {
  const chave = leve ? "leve" : "cheio";
  const pronta = memo[chave];
  if (pronta) return pronta;
  const nova = geraGlobo(leve ? PLANETA_N_LEVE : PLANETA_N, (lat, lon, r) => {
    const v = baseVector(lat, lon);
    return [v[0] * r, v[1] * r, v[2] * r];
  });
  memo[chave] = nova;
  return nova;
}
