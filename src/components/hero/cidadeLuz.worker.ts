/**
 * O worker da cidade em luz (L3): tira do fio principal o amostrador de
 * `cidadeLuz.ts` (~110 mil pontos no desktop, dezenas de ms num celular) e
 * devolve os buffers TRANSFERIDOS, sem cópia.
 *
 * Criado como worker CLÁSSICO (`new Worker(new URL(...))` sem
 * `{ type: "module" }`): é a forma que o Turbopack deste Next empacota (ver a
 * nota da h7-E sobre o worker do antigo campo).
 */
import { geraLuzDaCidade, transferiveisLuz } from "./cidadeLuz";

self.onmessage = (evento: MessageEvent<{ leve: boolean }>) => {
  const luz = geraLuzDaCidade(evento.data.leve);
  (self as unknown as Worker).postMessage(luz, transferiveisLuz(luz));
};
