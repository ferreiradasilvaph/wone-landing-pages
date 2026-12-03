"use client";

import { useEffect, useRef, useState } from "react";
import { FlagMark } from "@/components/FlagMark";
import { useContent } from "@/i18n";
import { assinarPino } from "@/components/field/ponte";

/**
 * O PINO DOM sobre o país em foco no globo de partículas (reforma, etapa 2).
 *
 * Fixo na janela, posicionado A CADA QUADRO pela projeção que o campo publica
 * (`assinarPino`, em `field/ponte.ts`): ponto, anel, um fio fino subindo e o
 * cartão de vidro com o país, a moeda e os métodos — tudo dado que já existe
 * em `payments.table.countries`. Some quando a capital está atrás do globo ou
 * quando o globo pesa pouco no palco (a tabela por cima dele). Abaixo de 900px
 * não existe: o globo fica atrás do texto e o cartão cobriria a leitura.
 *
 * O `transform` e a opacidade são escritos direto no nó — nenhum render de
 * React por quadro. O conteúdo do cartão só troca quando o PAÍS troca.
 */
export function PinoPais({ ligado }: { ligado: boolean }) {
  const { payments } = useContent();
  const raiz = useRef<HTMLDivElement>(null);
  const [indice, setIndice] = useState(-1);

  useEffect(() => {
    if (!ligado) return;
    const no = raiz.current;
    let ultimo = -1;
    const solta = assinarPino((p) => {
      const el = raiz.current;
      if (!el) return;
      if (!p) {
        el.style.opacity = "0";
        return;
      }
      if (p.indice !== ultimo) {
        ultimo = p.indice;
        setIndice(p.indice);
      }
      /* Alfa: só de frente, e só com o globo dominando o palco. */
      const a = p.frente ? Math.max(0, Math.min(1, (p.peso - 0.45) / 0.3)) : 0;
      el.style.opacity = a.toFixed(3);
      el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    });
    return () => {
      solta();
      if (no) no.style.opacity = "0";
    };
  }, [ligado]);

  const pais = indice >= 0 ? payments.table.countries[indice] : null;

  return (
    <div
      ref={raiz}
      aria-hidden
      className="pino-pais pointer-events-none fixed top-0 left-0 z-30 hidden min-[900px]:block"
      style={{ opacity: 0 }}
    >
      <span className="pino-pais-anel" />
      <span className="pino-pais-ponto" />
      <span className="pino-pais-fio" />
      {pais ? (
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
      ) : null}
    </div>
  );
}
