import type { ReactNode } from "react";
import { Fade, TitleReveal } from "./revelar/Revelar";

/* A grade é a mesma nas quatro variantes: 12 colunas a partir de `lg`, uma
   coluna só abaixo disso. O que muda é onde cada peça cai. */
const GRADE = "grid lg:grid-cols-12 gap-x-8 gap-y-6";
/* A demo ao lado começa na coluna 6 (Highlights, FAQ) ou na 7 (Lista de espera,
   e a tese, que precisa de uma coluna a mais para as três linhas caberem).
   Abaixo de `lg` as duas são a mesma coisa: uma coluna. */
const LATERAL = "lg:col-start-6 lg:col-span-7";
const LATERAL_7 = "lg:col-start-7 lg:col-span-6";
/* Empilhada no celular, a demo precisa dos 40px de "cabeçalho → demo" da régua.
   Os 24px vêm do `gap-y-6` da grade; estes 16 completam a conta. */
const ASIDE_CELULAR = "mt-4 lg:mt-0";

type SectionHeadProps = {
  /** Vai no bloco do título: é a âncora de navegação da seção. Opcional
   *  quando quem usa põe a âncora num título próprio (o fechamento pixel). */
  id?: string;
  /** Opcional pelo mesmo motivo: o fechamento leva o kicker acima do título pixel. */
  kicker?: string;
  title?: string;
  /**
   * O título quebrado em três linhas CRAVADAS, em vez de deixar a quebra cair
   * onde a largura mandar.
   *
   * Serve a qualquer variante desde 16/10. Antes era só da D, e com isso a
   * Plataforma — cujo título também são três frases — quebrava pelo acaso da
   * medida: "O cliente paga. A / Wone confere. O / convite chega.", com o
   * artigo de uma frase pendurado no fim da linha da anterior. Três frases
   * pedem três linhas, cada uma começando no artigo dela.
   *
   * O LARANJA da terceira linha continua exclusivo da variante D: ele é a tese
   * da página (Como funciona), e é a única cor em título fora do h1.
   */
  titleLines?: readonly [string, string, string];
  lead?: string;
  variant: "A" | "B" | "C" | "D";
  /** Acompanha um título com palavra em caixa alta ("INTERNACIONAL"). */
  caps?: boolean;
  /** Coluna de texto mais estreita (4 em vez de 5), nas variantes B e D. */
  narrow?: boolean;
  /**
   * Em que coluna a demo ao lado começa. 6 é o padrão (Highlights, FAQ); a
   * Lista de espera pede 7 — a espec dá o formulário às colunas 7–12, e com 6
   * ele encostava na lista "termo — complemento" ao lado (30px de vão medidos).
   */
  asideStart?: 6 | 7;
  children?: ReactNode;
  aside?: ReactNode;
  /** Índice numerado da variante C (o `hidden lg:block` é de quem passa). */
  index?: ReactNode;
};

/**
 * O cabeçalho de toda seção, nas quatro variantes do sistema. Substituiu o
 * `SectionHeading` da page.tsx e os cabeçalhos ad hoc de cada seção, que eram
 * a origem do "tique de template": a mesma pilha centralizada repetida onze
 * vezes.
 *
 * Anatomia comum: kicker (traço laranja + caixa alta) → H2 → lead. O `<h2>` é
 * o ÚNICO heading do bloco — o kicker é um `<p>`, não um h3 —, nada é
 * centralizado e nenhum H2 leva palavra colorida (a
 * única exceção da página é a terceira linha da tese, variante D). Desde a
 * etapa 1 da reforma o título entra palavra por palavra e o lead aparece ao
 * rolar (`TitleReveal` e `Fade`, só CSS — ver `revelar/Revelar.tsx`).
 *
 *  A — título à esquerda (cols 1–7) e lead ao lado, com barra laranja, nas
 *      cols 9–12 centrado ao título; a demo vem larga embaixo.
 *      Usada por Pagamentos, Análises e Premiações.
 *  B — coluna de texto estreita (1–5, ou 1–4 com `narrow`) e demo alta ao lado
 *      (`aside`, cols 6–12, ou 7–12 com `asideStart`) alinhada ao topo da
 *      grade, na linha do kicker. Usada por Highlights, FAQ e Lista de espera.
 *  C — invertida: kicker e índice numerado nas cols 1–4, título e lead nas
 *      6–12 com o topo na mesma linha do kicker; a demo vem embaixo.
 *      Usada por Recursos.
 *  D — a tese: três linhas em `t-h2-tese`, a última em laranja, nas cols 1–6,
 *      com o palco nas 7–12. Uma vez na página — Como funciona.
 *
 * Abaixo de `lg` tudo vira uma coluna na ordem kicker → título → lead →
 * children → aside, que é a ordem em que a página é lida no celular.
 */
export function SectionHead({
  id,
  kicker,
  title,
  titleLines,
  lead,
  variant,
  caps,
  narrow,
  asideStart,
  children,
  aside,
  index,
}: SectionHeadProps) {
  const h2Caps = caps ? " t-h2-caps" : "";

  /* A tese mora em SEIS colunas, não em cinco. Medido a 1024 (o pior caso, onde
     a coluna é mais estreita e a fonte ainda é grande): a linha mais longa pede
     435px em português e 429 em inglês, e cinco colunas dão 381 — a terceira
     linha, a laranja, partia ao meio e a tese saía em quatro linhas. Seis dão
     464, com folga nos dois idiomas, e o palco ao lado começa na coluna 7. */
  const colunaTexto =
    variant === "D" ? "lg:col-span-6" : narrow ? "lg:col-span-4" : "lg:col-span-5";
  const lateral = (asideStart ?? (variant === "D" ? 7 : 6)) === 7 ? LATERAL_7 : LATERAL;

  /* A tese (variante D) tem tipo próprio e a terceira linha laranja; as outras
     variantes usam o mesmo `t-h2` de sempre e as três linhas saem todas em
     creme. O que `titleLines` dá em comum às duas é só a QUEBRA cravada. */
  const ehTese = variant === "D";
  /* O título entra palavra por palavra ao aparecer (`TitleReveal`): o texto
     real fica em `sr-only` e as palavras animadas são decorativas. A quebra
     cravada de `titleLines` continua sendo um bloco por linha. */
  const titulo = titleLines ? (
    <TitleReveal
      className={`${ehTese ? "t-h2-tese" : "t-h2"} text-cream${h2Caps}`}
      linhas={[
        { texto: titleLines[0], bloco: true },
        { texto: titleLines[1], bloco: true },
        /* Na tese, a terceira linha é a única cor em título fora do h1. */
        { texto: titleLines[2], bloco: true, className: ehTese ? "text-brand" : undefined },
      ]}
    />
  ) : title ? (
    <TitleReveal className={`t-h2 text-cream${h2Caps}`} linhas={[{ texto: title }]} />
  ) : null;

  const marca = kicker ? <p className="t-kicker mb-6">{kicker}</p> : null;

  if (variant === "A") {
    return (
      <div className={GRADE}>
        <div id={id} className="scroll-mt-24 lg:col-span-7">
          {marca}
          {titulo}
        </div>
        {lead ? <Fade as="p" className="t-lead-side self-center lg:col-start-9 lg:col-span-4">{lead}</Fade> : null}
        {children ? <div className="lg:col-span-7">{children}</div> : null}
      </div>
    );
  }

  if (variant === "C") {
    return (
      <div className={GRADE}>
        {/* O id fica no bloco do kicker: nesta variante ele e o título começam
            na mesma linha, e é o kicker que marca o alto do cabeçalho. */}
        <div id={id} className="scroll-mt-24 lg:col-span-4">
          {marca}
          {index}
        </div>
        <div className={lateral}>
          {titulo}
          {lead ? <Fade as="p" atraso={120} className="t-lead mt-6 max-w-[29rem]">{lead}</Fade> : null}
          {children ? <div className="mt-8">{children}</div> : null}
        </div>
        {aside ? <div className={`${ASIDE_CELULAR} ${lateral}`}>{aside}</div> : null}
      </div>
    );
  }

  return (
    <div className={GRADE}>
      <div id={id} className={`scroll-mt-24 ${colunaTexto}`}>
        {marca}
        {titulo}
        {lead ? <Fade as="p" atraso={120} className="t-lead mt-6 max-w-[29rem]">{lead}</Fade> : null}
        {children ? <div className="mt-8">{children}</div> : null}
      </div>
      {aside ? <div className={`${ASIDE_CELULAR} ${lateral}`}>{aside}</div> : null}
    </div>
  );
}
