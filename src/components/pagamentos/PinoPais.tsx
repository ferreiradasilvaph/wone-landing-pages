"use client";

import { FlagMark } from "@/components/FlagMark";
import { useContent } from "@/i18n";

/**
 * O CARTÃO DO PAÍS em foco, no canto do globo de Pagamentos.
 *
 * Como no hero: o planeta gira até pôr o país da vez DE FRENTE, e o cartão
 * fica parado no canto de baixo, à esquerda, sem cobrir o país. (Até 04/12 ele
 * subia de um pino sobre o país num globo parado — e cobria o meio do planeta.)
 * País, moeda e métodos: dados que já existem em `payments.table.countries`.
 */
export function PinoPais({ indice }: { indice: number }) {
  const { payments } = useContent();
  const pais = payments.table.countries[indice];
  if (!pais) return null;
  return (
    <div aria-hidden className="pino-pais pointer-events-none">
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
