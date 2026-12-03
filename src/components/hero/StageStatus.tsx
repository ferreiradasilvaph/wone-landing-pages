import { Chip } from "../Chip";
import { FlagMark } from "../FlagMark";

/**
 * Quem nomeia o país da vez, ao lado do planeta (em toda largura desde 03/12).
 *
 * A 1024 e a 412 os rótulos dos pings somem: lá o aparelho ocupa quase todo o
 * palco (e no celular o mapa fica ATRÁS dele, esmaecido), e quatro caixas de
 * texto sobre o mapa cruzariam a moldura. Desde 14/10 isso vale até 1419: com o
 * telefone mais alto o mapa ficou maior, e abaixo de 1420 não cabem os 354px
 * que separam o ponto do México do de São Paulo entre a moldura e a borda da
 * janela (veja `CountryTag`). Esta linha entra no lugar — bandeira, país e o
 * mesmo chip de método · valor local —, ao lado do "pausar", e troca com o
 * relógio do telefone.
 *
 * 44px de altura CRAVADOS, porque o texto troca a cada 5 s: medida reservada é
 * o que mantém o CLS em zero (a linha de "Brasil" e a de "Colômbia" não têm a
 * mesma largura nem o mesmo número de dígitos).
 *
 * `aria-hidden`: ela duplica, em forma visual, o resumo que o palco já entrega
 * em `sr-only`. Uma região viva aqui trocaria de texto a cada 5 s e
 * interromperia a leitura do `<h1>` para sempre.
 */
export function StageStatus({
  code,
  name,
  chip,
  frase,
}: {
  code: string;
  name: string;
  chip: string;
  /** L2: a frase do país (a do cartão da órbita), no celular — lá a órbita
   *  e o cartão não existem, e esta linha vira o cartão compacto. */
  frase?: string;
}) {
  const linha = (
    /* A partir de `lg`, DUAS LINHAS (rodada 3, item 5): bandeira e país em
       cima, o chip embaixo, numa grade de 52px cravados — a linha mora no pé
       da janela, ao lado do planeta, e estreita ela sai de cima dele. */
    <div
      aria-hidden
      className="flex h-11 min-w-0 flex-1 items-center gap-2 lg:grid lg:h-[3.25rem] lg:grid-cols-[auto_1fr] lg:content-center lg:gap-x-2 lg:gap-y-1"
    >
      <FlagMark code={code} className="h-4 w-6" />
      {/* Largura CRAVADA, e não `auto`: os quatro nomes não têm o mesmo
          comprimento (Brasil, Argentina, México, Colômbia), e com a caixa
          ajustada ao texto o chip ao lado escorregava na horizontal a cada
          troca — deslocamento de layout, que esta seção não pode ter. 68px
          cabem o mais longo dos dois idiomas ("Argentina", 63px em 13px/Geist)
          e deixam o chip da Argentina (o mais largo, 164) caber inteiro nos
          370px úteis de uma tela de 412; `truncate` é a rede de segurança caso
          a fonte caia para uma substituta mais larga. */}
      <span className="w-[68px] shrink-0 truncate text-[13px] font-medium text-cream">{name}</span>
      <Chip tone="neutral" className="min-w-0 truncate lg:col-span-2 lg:justify-self-start">
        {chip}
      </Chip>
    </div>
  );
  if (!frase) return linha;
  /* O CARTÃO COMPACTO do celular (L2): a frase do país em cima, na fonte de
     exibição do cartão da órbita, e a linha de sempre embaixo. Altura
     cravada (20 + 44 px): o texto troca a cada pouso, a caixa não. */
  return (
    <div aria-hidden className="flex min-w-0 flex-1 flex-col">
      <span key={code} className="orbita-frase status-frase h-5 self-start truncate">
        {frase}
      </span>
      {linha}
    </div>
  );
}
