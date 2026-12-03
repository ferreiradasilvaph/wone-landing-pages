"use client";

import { useContent } from "@/i18n";
import { Section } from "@/components/Section";
import { SectionHead } from "@/components/SectionHead";
import { SecurityCarousel } from "@/components/SecurityCarousel";
import { FioCofre } from "@/components/fio/figuras";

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
    >
      <div className="relative">
        <SectionHead
          variant="A"
          id="seguranca"
          kicker={security.kicker}
          title={security.title}
        />
        {/* O FIO (L2): anéis concêntricos fechando como o disco de um cofre,
            na zona à direita do título (o cabeçalho desta seção não tem lead).
            No celular, pequeno e fraco, no canto do kicker. */}
        <div aria-hidden className="seg-fio-zona absolute">
          <FioCofre className="inset-0 h-full w-full" />
        </div>
      </div>

      <div className="mt-10 lg:mt-14">
        <SecurityCarousel />
      </div>
    </Section>
  );
}
