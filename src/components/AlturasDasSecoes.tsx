"use client";

import { useEffect } from "react";
import { depoisDoLcp } from "@/lib/depoisDoLcp";

/**
 * h7-D — A ALTURA REAL DE CADA SEÇÃO QUE NASCE FORA DO LAYOUT.
 *
 * As seções longe da tela usam `content-visibility: auto` (ver o fim do
 * `globals.css`): até serem desenhadas pela primeira vez elas ocupam uma altura
 * PROVISÓRIA. Isso não aparece para quem rola — o navegador as desenha com meia
 * tela de antecedência —, mas apareceria num salto pelo menu (a âncora seria
 * calculada sobre alturas provisórias e o pouso erraria) e na barra de rolagem.
 *
 * Então, depois do LCP e num momento de ócio, cada uma é desenhada UMA vez, por
 * dois quadros, com `content-visibility: visible`; o `contain-intrinsic-size:
 * auto` guarda a altura medida, e a seção volta ao `auto`. Uma seção por vez,
 * com ócio entre elas: são tarefas pequenas (o layout de UMA seção), e não o
 * layout da página inteira que a regra existe para evitar.
 */
const SELETOR = [
  '[data-section="premios-previa"]',
  '[data-section="destaques"]',
  '[data-section="analises"]',
  '[data-section="seguranca"]',
  '[data-section="premios"]',
  '[data-section="faq"]',
  '[data-section="fila-de-espera"]',
  "body > footer",
  "main + footer",
  '[data-section="pagamentos"] > div > div:not(.pino-pais)',
  ".rec-pilha",
  ".hiw-trilho",
].join(",");

const quadro = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const ocio = () =>
  new Promise<void>((r) => {
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(() => r(), { timeout: 1000 });
    else window.setTimeout(r, 50);
  });

export function AlturasDasSecoes() {
  useEffect(() => {
    if (!("contentVisibility" in document.documentElement.style)) return;
    const ctrl = new AbortController();
    depoisDoLcp({ sinal: ctrl.signal }).then(async () => {
      const secoes = Array.from(new Set(document.querySelectorAll<HTMLElement>(SELETOR)));
      for (const el of secoes) {
        if (ctrl.signal.aborted) return;
        await ocio();
        if (ctrl.signal.aborted) return;
        /* Só quem está de fato sob a regra nesta largura (o trilho de "Como
           funciona", por exemplo, não está no desktop largo). */
        if (getComputedStyle(el).contentVisibility !== "auto") continue;
        el.style.contentVisibility = "visible";
        await quadro();
        await quadro();
        el.style.contentVisibility = "";
      }
    });
    return () => ctrl.abort();
  }, []);

  return null;
}
