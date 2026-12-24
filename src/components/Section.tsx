import type { ReactNode } from "react";
import { ANEIS_NASCENTE } from "./fio/nascente";

/* A LUZ AMBIENTE por seção (ACABAMENTO S4, 03/12).

   Até aqui cada seção pintava um TOM chapado (ink-950, ink-850, ink-800 e o
   marrom --floor), e a fronteira entre seções era a troca de tom — que, com o
   campo de partículas passando por trás, virou emenda horizontal dura (pedido
   do dono: "um fundo contínuo"). Agora o fundo é um só, o preto do `body`, e
   cada seção acende só luz: duas elipses de alfa baixíssimo que se apagam
   antes da borda (ver `.luz*` em `globals.css`). A alternância continua
   existindo, mas como LUGAR da luz (esquerda, direita, centro, quente), não
   como cor de retângulo. */
const LUZ = {
  esq: "luz luz-esq",
  dir: "luz luz-dir",
  centro: "luz luz-centro",
  quente: "luz luz-quente",
  nenhuma: "",
} as const;

export type SectionLuz = keyof typeof LUZ;

/**
 * A moldura de toda seção da página: fundo, ritmo vertical e container.
 *
 * Os três valem para a página inteira, e é por isso que moram numa peça só:
 *
 *  - o `padding-block` vem do token `--secao-y` (ou `--secao-y-curta` com
 *    `short`), então a respiração da página é uma linha de CSS, não trinta
 *    utilitários espalhados;
 *  - o container é sempre `max-w-7xl` com o mesmo gutter, então a borda
 *    esquerda do texto bate em todas as seções, de cima a baixo;
 *  - `data-section` é o que o header observa para marcar o item de navegação
 *    ativo. A âncora de rolagem NÃO fica aqui: ela é o bloco do título, posto
 *    pelo `SectionHead` com `scroll-mt-24`.
 *
 * `bleed` existe para a vitrine de Premiações, a única seção em que o conteúdo
 * precisa passar da largura do container (o rail de placas sangra até a borda
 * da tela): com ele o container não é aplicado e o filho decide a própria
 * largura.
 *
 * O FIO DA MARGEM (rodada L2): toda seção leva o seu trecho do fio da Wone —
 * uma linha de 1px na margem esquerda, com um nó na altura do kicker —, e os
 * trechos encostam um no outro, então a página lê como um fio só descendo de
 * figura em figura (ver `.fio-margem` em `fio.css`; só no desktop). A seção é
 * `isolate` para as figuras do fio (`z-index: -1`) pintarem atrás do conteúdo
 * e na frente da luz.
 */
export function Section({
  anchor,
  luz = "nenhuma",
  short,
  bleed,
  fio,
  tema,
  className = "",
  children,
}: {
  anchor: string;
  /** Onde a luz ambiente da seção mora (ver `LUZ`). */
  luz?: SectionLuz;
  short?: boolean;
  bleed?: boolean;
  /** `nasce`: o fio da margem começa aqui, nos anéis da marca. */
  fio?: "nasce";
  /** `dia`: seção no tema claro. `noite`: seção escura logo depois de uma
   *  clara. Os dois nascem com o horizonte curvo (ver `tema.css`). */
  tema?: "dia" | "noite";
  className?: string;
  children: ReactNode;
}) {
  const ritmo = short ? "[padding-block:var(--secao-y-curta)]" : "[padding-block:var(--secao-y)]";

  return (
    <section data-section={anchor} data-tema={tema} className={`${tema === "dia" ? "tema-claro " : ""}relative isolate overflow-x-clip ${LUZ[luz]} ${ritmo}${className ? ` ${className}` : ""}`}>
      {tema ? <span aria-hidden className={`horizonte horizonte--${tema}`} /> : null}
      <span aria-hidden className="fio-margem" data-fio-margem={fio}>
        <span className="fio-margem-linha" />
        <span className="fio-margem-pena" />
        {fio === "nasce" ? ANEIS_NASCENTE : <span className="fio-margem-no" />}
      </span>
      {bleed ? children : <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">{children}</div>}
    </section>
  );
}
