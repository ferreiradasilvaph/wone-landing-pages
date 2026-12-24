"use client";

import { useEffect, useRef } from "react";
import { FlagMark } from "@/components/FlagMark";
import { useContent } from "@/i18n";
import { eMoeda, simbolo } from "@/lib/money";
import { useOnScreen } from "@/lib/useOnScreen";
import { PaisesChips, usePaisEmFoco } from "./PaisesFoco";

/**
 * O MURAL DOS PAÍSES (24/12): bandeiras, moedas e meios de pagamento contando
 * a mesma coisa ao mesmo tempo. Na referência são quatro quadros soltos, cada
 * um com a sua animação; aqui um país manda nos três — a bandeira acende na
 * colmeia, a roda traz a moeda dele para o topo e os meios dele se iluminam.
 *
 * Só os sete países que a Wone atende, lidos da tabela de Pagamentos: a
 * colmeia repete as sete bandeiras, não inventa outras. As três figuras são
 * `aria-hidden`; quem controla (e quem o leitor de tela lê) são os chips.
 */
const FILEIRAS = [0, 3, 5, 1];

export function MuralPaises() {
  const { mural, payments } = useContent();
  const paises = payments.table.countries;
  const n = paises.length;
  const raiz = useRef<HTMLDivElement>(null);
  const roda = useRef<HTMLDivElement>(null);
  const giro = useRef({ de: 0, passo: 0 });
  const foco = usePaisEmFoco(raiz, n);
  const naTela = useOnScreen(raiz);
  const meios = [...new Set(paises.flatMap((p) => p.methods))];
  const doPais = new Set(paises[foco.ativo]?.methods);

  /* A roda anda pelo caminho mais curto (do último país para o primeiro é um
     passo, não uma volta inteira ao contrário), por isso o ângulo acumula. */
  useEffect(() => {
    const g = giro.current;
    const meia = Math.floor(n / 2);
    g.passo -= ((foco.ativo - g.de + n + meia) % n) - meia;
    g.de = foco.ativo;
    roda.current?.querySelectorAll<HTMLElement>(".mural-moeda").forEach((el, i) => {
      const a = (((i + g.passo) * 360) / n).toFixed(2);
      el.style.transform = `rotate(${a}deg) translateY(calc(var(--r) * -1)) rotate(${-Number(a)}deg)`;
    });
  }, [foco.ativo, n]);

  return (
    <div ref={raiz}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <h3 className="t-h3 text-cream">{mural.titulo}</h3>
        <PaisesChips ativo={foco.ativo} fixo={foco.fixo} aoEscolher={foco.setAtivo} aoFixar={foco.setFixo} />
      </div>
      <div aria-hidden className="mural" data-parado={naTela ? undefined : ""}>
        <div className="mural-celula">
          <p className="text-[17px] font-semibold text-cream">{mural.bandeiras}</p>
          <div className="mural-colmeia">
            {FILEIRAS.map((desvio) => (
              <div key={desvio} className="mural-fileira" style={{ marginLeft: `${desvio * -1.35}rem` }}>
                {Array.from({ length: n * 4 }, (_, i) => {
                  const k = (i + desvio) % n;
                  return (
                    <span key={i} className="mural-bandeira" data-on={k === foco.ativo ? "" : undefined}>
                      <FlagMark code={paises[k].code} className="" />
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="mural-celula">
          <p className="text-[17px] font-semibold text-cream">{mural.moedas}</p>
          <p className="mt-1 text-[15px] text-muted">{paises[foco.ativo]?.currency}</p>
          <div ref={roda} className="mural-roda">
            {paises.map((p, i) => (
              <span key={p.code} className="mural-moeda" data-on={i === foco.ativo ? "" : undefined}>
                <span className="text-xl leading-none font-semibold">{eMoeda(p.code) ? simbolo(p.code) : p.symbol}</span>
                <span className="mt-1 text-[11px] leading-none font-medium">{p.code}</span>
              </span>
            ))}
          </div>
        </div>
        <div className="mural-celula">
          <p className="text-[17px] font-semibold text-cream">{mural.meios}</p>
          <p className="mt-1 text-[15px] text-muted">{paises[foco.ativo]?.name}</p>
          <ul className="mt-5 flex flex-wrap gap-1.5">
            {meios.map((m) => (
              <li key={m} className="mural-meio" data-on={doPais.has(m) ? "" : undefined}>
                {m}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
