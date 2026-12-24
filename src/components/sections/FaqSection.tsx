"use client";

import { useContent } from "@/i18n";
import { FaqAccordion } from "@/components/FaqAccordion";
import { Section } from "@/components/Section";
import { SectionHead } from "@/components/SectionHead";
import { FioCalmo } from "@/components/fio/figuras";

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
    <Section anchor="faq" tema="dia" luz="dir">
      {/* Reforma, etapa 2: o título em cima e as perguntas em duas colunas
          embaixo, na largura inteira da seção. */}
      <div className="relative">
        <SectionHead variant="A" id="faq" kicker={faq.kicker} title={faq.title} />
        {/* O FIO (L2), calmo: só o fio passando — dois fios que se trançam
            na zona vazia à direita do título, sem figura forte. */}
        <div aria-hidden className="faq-fio-zona absolute hidden lg:block">
          <FioCalmo className="inset-0 h-full w-full" />
        </div>
      </div>
      <div className="mt-10 lg:mt-14">
        <FaqAccordion />
      </div>
    </Section>
  );
}
