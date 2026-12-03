"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useContent } from "@/i18n";

/**
 * Acordeão de perguntas, na forma de linha de tabela: régua entre as linhas e
 * nada em volta (a borda externa saiu — o bloco já é delimitado pela própria
 * coluna). Abre uma por vez e anima a altura, para a lista não "saltar" quando
 * o visitante troca de pergunta; a primeira nasce aberta.
 *
 * A pergunta aberta engrossa de 500 para 600 e fica creme: o laranja que ela
 * ganhava disputava com os links de ação da página, e cor em título é privilégio
 * do h1 e da tese. O "+" gira 45° e é o único sinal de estado.
 *
 * A ALTURA ANIMA EM CSS, não no motion. "De 0 a `auto`" não é uma transição que
 * o CSS saiba fazer com `height` — mas sabe fazer com `grid-template-rows`
 * entre `0fr` e `1fr`, que é a mesma coisa dita em grade: a trilha ocupa a
 * altura natural do conteúdo ou nenhuma, e o `overflow-hidden` do filho corta o
 * que sobra no caminho. Mesma duração (0,35 s), mesma curva, mesmo desenho.
 *
 * O motivo é de carregamento: o `import` de `motion/react` aqui era um dos
 * treze em componentes renderizados no servidor, e juntos punham o pacote dele
 * (42,2 kB transferidos / 126,6 kB crus) entre os 8 scripts que o navegador
 * baixa ANTES da primeira pintura — o Lighthouse, que simula 4G, cobra esse
 * download no FCP e no LCP do h1. Medido em 14/10: FCP −0,42 s, LCP −0,21 s,
 * +3 pontos (E-f1).
 *
 * A troca melhorou a acessibilidade de lambuja: o painel deixou de ser montado
 * e desmontado, então `aria-controls` aponta para um id que existe nas sete
 * perguntas, e não só na aberta. As respostas fechadas ficam `aria-hidden` —
 * altura zero esconde do olho, não do leitor de tela.
 */
/* REFORMA, ETAPA 2 — o FAQ em DUAS COLUNAS a partir de `lg` (as perguntas
   divididas ao meio, a primeira metade à esquerda), com um botão REDONDO de
   "+" que gira 45° e fica laranja quando a pergunta abre, e a resposta que
   abre com altura, opacidade e desfoque. Continua uma aberta por vez — também
   entre as colunas: o estado é um só. */
export function FaqAccordion() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const { faq } = useContent();
  const metade = Math.ceil(faq.items.length / 2);
  const colunas = [faq.items.slice(0, metade), faq.items.slice(metade)];

  return (
    <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
      {colunas.map((coluna, c) => (
        /* ACABAMENTO S4: cada coluna é um painel de vidro, e a pergunta aberta
           acende como item ativo (véu + traço laranja), no mesmo padrão das
           listas de Recursos e Segurança. */
        <div key={c} className="vidro flex flex-col gap-1 p-2 sm:p-3 lg:self-start">
          {coluna.map((item, j) => {
            const index = c * metade + j;
            const isOpen = openIndex === index;
            const panelId = `faq-panel-${index}`;
            const buttonId = `faq-botao-${index}`;

            return (
              <div key={item.question} className="group item item-traco px-3 sm:px-4" data-on={isOpen ? "" : undefined}>
                <h3>
                  {/* py-5 com a linha de 17px passa dos 44px de alvo de toque. */}
                  <button
                    id={buttonId}
                    type="button"
                    onClick={() => setOpenIndex(isOpen ? null : index)}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    className="flex w-full cursor-pointer items-center justify-between gap-5 py-5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    <span
                      className={`text-[17px] leading-snug text-cream ${
                        isOpen ? "font-semibold" : "font-medium"
                      }`}
                    >
                      {item.question}
                    </span>
                    {/* O "+" redondo: gira 45° (vira "×") e acende em laranja. */}
                    <span
                      aria-hidden
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-[transform,color,background-color,border-color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                        isOpen
                          ? "rotate-45 border-brand bg-brand text-ink-950"
                          : "border-line-strong text-faint group-hover:border-cream/40 group-hover:text-cream"
                      }`}
                    >
                      <Plus className="h-4 w-4" />
                    </span>
                  </button>
                </h3>

                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  aria-hidden={!isOpen}
                  className="faq-resposta grid transition-[grid-template-rows,opacity,filter] duration-[420ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
                  style={{
                    gridTemplateRows: isOpen ? "1fr" : "0fr",
                    opacity: isOpen ? 1 : 0,
                    filter: isOpen ? "blur(0px)" : "blur(6px)",
                  }}
                >
                  <div className="overflow-hidden">
                    <p className="pr-14 pb-6 text-[15px] leading-relaxed text-muted">{item.answer}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
