"use client";

import { useContent } from "@/i18n";
import { Section } from "@/components/Section";
import { SectionHead } from "@/components/SectionHead";
import { SecurityCarousel } from "@/components/SecurityCarousel";

/**
 * O fecho curto da página: fundo ink-800 (o bloco invertido, o contraste antes
 * da vitrine) e `--secao-y-curta` no lugar do ritmo normal.
 *
 * Sem lead, de propósito: o lugar dele é ocupado pelo card de detalhe do item
 * ativo, que mora dentro do `SecurityCarousel`. E sem CTA: o fecho da Wone é a
 * Lista de espera, não esta seção.
 */
export function SecuritySection() {
  const { security } = useContent();

  return (
    <Section
      anchor="seguranca"
      luz="esq"
      short
      /* ACABAMENTO S4: a marca de partículas — os dois anéis, que aqui leem
         como elos de um cadeado — mora na zona à direita do título, que nesta
         seção é vazia (o cabeçalho não tem lead). No celular, fraca, no alto. */
      stage={{ forma: "marca", ancora: ".seg-campo-zona", ajusta: true, escala: 0.8, opacidade: 0.75, mx: 0.12, my: 0.32, ms: 0.5, mo: 0.28 }}
    >
      <div className="relative">
        <SectionHead
          variant="A"
          id="seguranca"
          kicker={security.kicker}
          title={security.title}
        />
        <div aria-hidden className="seg-campo-zona absolute top-6 right-0 hidden h-48 w-[36%] lg:block" />
      </div>

      <div className="mt-10 lg:mt-14">
        <SecurityCarousel />
      </div>
    </Section>
  );
}
