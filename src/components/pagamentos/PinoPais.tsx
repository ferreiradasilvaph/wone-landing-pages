"use client";

import { FlagMark } from "@/components/FlagMark";
import { useContent } from "@/i18n";
import { pontoPais } from "@/components/fio/figuras";

/**
 * O CARTÃO DO PAÍS em foco, sobre o globo em linha de Pagamentos.
 *
 * Até a rodada L2 era um pino `fixed` na janela, reposicionado A CADA QUADRO
 * pela projeção que o campo de partículas publicava. O campo saiu; o globo
 * agora é um SVG parado (`FioGlobo`) e a posição do país é uma conta feita uma
 * vez (`pontoPais`), em % da caixa do globo — o cartão só muda quando o PAÍS
 * muda. Fio fino subindo do país e o cartão de vidro com país, moeda e
 * métodos — dados que já existem em `payments.table.countries`.
 */
export function PinoPais({ indice }: { indice: number }) {
  const { payments } = useContent();
  const pais = payments.table.countries[indice];
  if (!pais) return null;
  const p = pontoPais(pais.code);
  /* O cartão abre para o lado de dentro do globo: país na metade direita,
     cartão para a esquerda. */
  const lado = p.px > 58 ? "pino-pais-esq" : "";
  return (
    <div
      aria-hidden
      className={`pino-pais pointer-events-none ${lado}`}
      style={{ ["--px" as string]: `${p.px}%`, ["--py" as string]: `${p.py}%` }}
    >
      <span className="pino-pais-fio" />
      <div key={pais.code} className="pino-pais-cartao">
        <div className="flex items-center gap-2">
          <FlagMark code={pais.code} className="h-3.5 w-5 shrink-0 rounded-[2px]" />
          <span className="text-[14px] font-semibold text-cream">{pais.name}</span>
        </div>
        <p className="mt-1.5 text-[12px] text-muted">
          <span className="font-semibold text-cream/90">{pais.code}</span> · {pais.currency}
        </p>
        <p className="mt-1 max-w-[15rem] text-[12px] leading-snug text-cream/80">
          {pais.methods.slice(0, 3).join(" · ")}
          {pais.methods.length > 3 ? ` +${pais.methods.length - 3}` : ""}
        </p>
      </div>
    </div>
  );
}
