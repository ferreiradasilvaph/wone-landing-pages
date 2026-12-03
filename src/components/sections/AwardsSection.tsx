"use client";

import { useContent } from "@/i18n";
import { AwardsShowcase } from "@/components/AwardsShowcase";
import { Section } from "@/components/Section";
import { SectionHead } from "@/components/SectionHead";

/**
 * A vitrine dos quatro marcos, no chão quente (`--floor`): é o único fundo da
 * página fora da escala ink, e ocupa o degrau que a alternância daria ao
 * ink-850 — mesma luminância, tom de vitrine.
 */
export function AwardsSection() {
  const { awards } = useContent();

  return (
    <Section anchor="premios" luz="quente"
      /* ACABAMENTO S4: o funil gira em volta do troféu — o redemoinho que
         sobe do pódio. O canvas da placa é opaco no miolo e apagado nas bordas
         (`.premio-palco`), então as partículas aparecem em volta dele e nunca
         sobre a ficha de texto, que mora nas colunas da esquerda. */
      stage={{ forma: "funil", ancora: "#premios-palco", ajusta: true, escala: 1.05, opacidade: 0.5, y: -0.02, ms: 0.9, mo: 0.3 }}
    >
      <SectionHead
        variant="A"
        id="premios"
        kicker={awards.kicker}
        title={awards.title}
        lead={awards.lead}
      />

      {/* 40px e não os 56 de antes: o palco passou de 480 para 600px em 15/10
          ("capriche na disposição dessa sessão") e a seção inteira cresceu com
          ele. O vão entre o cabeçalho e a vitrine é o único lugar de onde dá
          para tirar altura sem encolher o objeto — o ritmo vertical da página
          vem de `--secao-y` e não se mexe por uma seção. */}
      <div className="mt-10 lg:mt-10">
        <AwardsShowcase />
      </div>
    </Section>
  );
}
