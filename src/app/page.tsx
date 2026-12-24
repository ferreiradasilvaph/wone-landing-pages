import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { Hero } from "@/components/Hero";
import { PainelVivo } from "@/components/painel/PainelVivo";
import { Suporte } from "@/components/suporte/Suporte";
import { Highlights } from "@/components/Highlights";
import { AnalyticsSection } from "@/components/AnalyticsSection";
import { HowItWorksSection } from "@/components/sections/HowItWorksSection";
import { FeaturesSection } from "@/components/sections/FeaturesSection";
import { PaymentsSection } from "@/components/sections/PaymentsSection";
import { SecuritySection } from "@/components/sections/SecuritySection";
import { AwardsPrefaceSection } from "@/components/sections/AwardsPrefaceSection";
import { AwardsSection } from "@/components/sections/AwardsSection";
import { FaqSection } from "@/components/sections/FaqSection";
import { WaitlistSection } from "@/components/sections/WaitlistSection";
import { RolagemSuave } from "@/components/RolagemSuave";

/**
 * A página é só a ordem das seções.
 *
 * Cada uma leva o próprio cabeçalho, o próprio fundo e o próprio ritmo (pelo
 * `Section`), e por isso este arquivo não tem mais uma linha de layout: o
 * `SectionHeading` centralizado que se repetia onze vezes, os `Reveal` em volta
 * de cada bloco e os cards montados aqui dentro saíram todos.
 *
 * Também não é mais um componente de cliente: nada aqui lê estado ou
 * dicionário, então o arquivo não entra no JavaScript enviado ao navegador.
 *
 * O fundo é um só, o preto do `body`; cada seção acende só a sua luz (`.luz*`)
 * e leva o seu trecho do FIO DA WONE (rodada L2): a linha de luz que nasce dos
 * anéis da marca, desce pela margem e, em cada seção, desenha uma figura do
 * assunto dela (`components/fio/`). Até a L2 morava aqui um campo de
 * partículas WebGL de página inteira (céu de estrelas, a marca e um globo em
 * pontos) — saiu: fora do hero, nenhuma partícula.
 */
export default function Home() {
  return (
    <>
      <RolagemSuave />
      <SiteHeader />
      <main>
        <Hero />
        {/* O painel desmontado que se encaixa com a rolagem (24/12). */}
        <PainelVivo />
        {/* O prefácio da vitrine, pedido do dono em 15/10 para o espaço abaixo
            dos botões do hero: a promessa mais aspiracional da página (os
            troféus) dita em quatro marcos, já no chão quente da vitrine. Sem
            item no nav — prefácio não compete com o destino. */}
        <AwardsPrefaceSection />
        <Highlights />
        <HowItWorksSection />
        <FeaturesSection />
        <PaymentsSection />
        <AnalyticsSection />
        <SecuritySection />
        <AwardsSection />
        <FaqSection />
        <WaitlistSection />
      </main>
      <SiteFooter />
      {/* "Dúvidas? Fale conosco": o bot que nasce no hero e acompanha a página. */}
      <Suporte />
    </>
  );
}
