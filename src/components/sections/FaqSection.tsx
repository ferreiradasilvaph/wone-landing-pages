"use client";

import { useContent } from "@/i18n";
import { FaqAccordion } from "@/components/FaqAccordion";
import { Section } from "@/components/Section";
import { SectionHead } from "@/components/SectionHead";

/**
 * As sete perguntas, em variante B: título em cinco colunas e o acordeão nas
 * colunas 6–12, começando na mesma linha do kicker.
 *
 * Em quatro colunas (`narrow`) o H2 saía em CINCO linhas, duas delas com uma
 * palavra só: "O que todo" já ocupa 269 dos 384px da coluna, e "O que todo
 * mundo" pede 430. Com cinco colunas (488px) ele cai nas 3–4 linhas que a régua
 * de copy dá a um título de coluna estreita, e o acordeão não se mexe — o
 * `aside` começa na coluna 6 de qualquer jeito.
 */
export function FaqSection() {
  const { faq } = useContent();

  return (
    <Section anchor="faq" luz="dir"
      /* ACABAMENTO S4: o globo volta, pequeno, na zona vazia à direita do
         título (o cabeçalho do FAQ não tem lead) — a pergunta que mais se faz
         é se dá para vender fora do Brasil. */
      stage={{ forma: "globo", ancora: ".faq-campo-zona", ajusta: true, escala: 0.56, opacidade: 0.8, mx: 0.22, my: 0.3, ms: 0.45, mo: 0.12 }}
    >
      {/* Reforma, etapa 2: o título em cima e as perguntas em duas colunas
          embaixo, na largura inteira da seção. */}
      <div className="relative">
        <SectionHead variant="A" id="faq" kicker={faq.kicker} title={faq.title} />
        <div aria-hidden className="faq-campo-zona absolute top-0 right-0 hidden h-44 w-[30%] lg:block" />
      </div>
      <div className="mt-10 lg:mt-14">
        <FaqAccordion />
      </div>
    </Section>
  );
}
