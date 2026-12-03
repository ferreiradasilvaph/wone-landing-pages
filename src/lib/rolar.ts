/**
 * ROLAR ATÉ um ponto da página, pelo caminho que estiver de pé.
 *
 * Com a rolagem suave (`RolagemSuave`, Lenis) viva, o pedido vai por evento e
 * ela anima — ela cancela o evento. Sem ela (toque, movimento reduzido, antes
 * do portão), `window.scrollTo` nativo: suave, ou seco com movimento reduzido.
 */
export function rolarPara(top: number) {
  if (typeof window === "undefined") return;
  const ev = new CustomEvent("wone:rolar", { detail: { top }, cancelable: true });
  if (!window.dispatchEvent(ev)) return;
  const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: reduzido ? "auto" : "smooth" });
}
