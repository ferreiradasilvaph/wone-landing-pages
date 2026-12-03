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
    /** As que ainda não foram desenhadas nenhuma vez (altura provisória). */
    const pendentes = new Set(document.querySelectorAll<HTMLElement>(SELETOR));
    let forcando = false;

    /* O CLIQUE NUMA ÂNCORA ANTES DE TERMINAR. O "Entrar na lista" do hero é o
       primeiro gesto mais comum, e o salto até a fila atravessa a página toda:
       com alturas provisórias pelo caminho ele pousaria errado (as seções vão
       ganhando a altura real durante a rolagem, e o alvo foge). Então, no clique
       — na fase de captura, antes do Lenis e da navegação nativa —, o que falta
       é desenhado de uma vez (um layout inteiro, o preço antigo, uma vez só) e
       o salto calcula sobre alturas reais. Depois de a rolagem andar, tudo volta
       ao `auto`, já com a altura guardada. */
    const noClique = (e: MouseEvent) => {
      if (forcando || pendentes.size === 0) return;
      const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
      if (!a || (a.getAttribute("href") ?? "").length < 2) return;
      forcando = true;
      const lista = Array.from(pendentes);
      pendentes.clear();
      for (const el of lista) el.style.contentVisibility = "visible";
      window.setTimeout(() => {
        for (const el of lista) el.style.contentVisibility = "";
        forcando = false;
      }, 2500);
    };
    document.addEventListener("click", noClique, { capture: true });

    /* SEM portão de gesto, também no celular — testado e desfeito: com as
       seções nunca desenhadas, qualquer leitura da árvore inteira (leitor de
       tela, extensão, o próprio coletor do Lighthouse) pagava o layout de
       tudo numa tarefa só, 0,5–2 s com CPU 4×. Aos pedaços, no ócio, sai
       mais barato. */
    depoisDoLcp({ sinal: ctrl.signal }).then(async () => {
      for (const el of Array.from(pendentes)) {
        if (ctrl.signal.aborted) return;
        await ocio();
        if (ctrl.signal.aborted || !pendentes.has(el)) continue;
        pendentes.delete(el);
        /* Só quem está de fato sob a regra nesta largura (o trilho de "Como
           funciona", por exemplo, não está no desktop largo). */
        if (getComputedStyle(el).contentVisibility !== "auto") continue;
        el.style.contentVisibility = "visible";
        await quadro();
        await quadro();
        el.style.contentVisibility = "";
      }
    });
    return () => {
      ctrl.abort();
      document.removeEventListener("click", noClique, { capture: true });
    };
  }, []);

  return null;
}
