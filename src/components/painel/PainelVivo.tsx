"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BarChart3, Bot, CreditCard, GitBranch, LayoutDashboard, Link2, MapPinned, MessageSquare, PanelsTopLeft, Send, Users } from "lucide-react";
import { FlagMark } from "@/components/FlagMark";
import { WoneIcon } from "@/components/WoneMark";
import { metodoDe, precoDe } from "@/components/hero/paises";
import { saida, usePresaMedia, useTrilhoPreso } from "@/components/presa/CenaPresa";
import { HOURLY_REVENUE } from "@/data/content";
import { useContent } from "@/i18n";
import { dinheiroTotal } from "@/lib/money";

/**
 * O PAINEL QUE SE MONTA COM A ROLAGEM (24/12, pedido do dono: o dashboard
 * "surgindo na tela", construído de um jeito diferente do da referência).
 *
 * Lá o painel é plano e o miolo escorrega para o lado. Aqui ele chega
 * DESMONTADO, como vista explodida: a placa inclinada com as vagas
 * tracejadas, cada peça flutuando na sua altura. A rolagem encaixa uma por
 * uma; montado, três vendas caem no extrato e cada uma move o total e a curva.
 *
 * O painel é HTML, não foto: nítido em qualquer tela, nos dois idiomas, e sem
 * dado de conta nenhuma. O menu é o do produto (`howItWorks`), a curva e o
 * total final são os MESMOS de Análises, e países, meios e preços saem da
 * tabela de Pagamentos.
 *
 * CUSTO: `transform` em oito nós por quadro rolado; React só renderiza quando
 * uma venda entra. Sem a cena presa (celular, janela baixa, movimento
 * reduzido) o painel já nasce montado, com as três vendas.
 */

/** Onde cada peça flutua (px) e quando começa a descer (fração do trilho). */
const PECAS = {
  lado: { x: -90, y: 20, z: 90, em: 0.04 },
  topo: { x: 40, y: -20, z: 130, em: 0.1 },
  k1: { x: -30, y: 10, z: 170, em: 0.16 },
  k2: { x: 0, y: 0, z: 230, em: 0.21 },
  k3: { x: 30, y: 10, z: 170, em: 0.26 },
  graf: { x: -20, y: 60, z: 110, em: 0.31 },
  feed: { x: 80, y: 30, z: 150, em: 0.36 },
} as const;
type Nome = keyof typeof PECAS;

/** Quanto dura a descida de uma peça, em fração do trilho. */
const DESCIDA = 0.2;
/** Em que ponto do trilho cada venda entra. */
const VENDAS_EM = [0.64, 0.74, 0.84];
const VENDAS = ["BRL", "MXN", "EUR"];
/** O plano anual em dólar: o degrau do total a cada venda. */
const DEGRAU = 197;
const TOTAL = HOURLY_REVENUE.reduce((s, v) => s + v, 0);
const VENDAS_DIA = 21;

const ICONES = [
  [LayoutDashboard, Users, CreditCard, BarChart3, MapPinned],
  [Bot, GitBranch, MessageSquare, Send, Link2, PanelsTopLeft],
];

const W = 600;
const H = 150;
const PONTOS = HOURLY_REVENUE.map(
  (v, i) => `${((i / (HOURLY_REVENUE.length - 1)) * W).toFixed(1)} ${(H - (v / 480) * H).toFixed(1)}`,
);
const LINHA = `M${PONTOS.join("L")}`;

export function PainelVivo() {
  const { painel, howItWorks, hero, payments, highlights, analytics } = useContent();
  const trilho = useRef<HTMLDivElement>(null);
  const placa = useRef<HTMLDivElement>(null);
  const vagas = useRef<Partial<Record<Nome, HTMLDivElement | null>>>({});
  const presa = usePresaMedia();
  const [vendas, setVendas] = useState(VENDAS.length);

  useTrilhoPreso(trilho, presa, ({ p }) => {
    const chao = placa.current;
    if (!chao) return;
    /* A placa: deitada e girada no começo, de frente quando tudo encaixou. */
    const k = 1 - saida(p / 0.58);
    chao.style.transform = `translate3d(0, ${(k * 70).toFixed(1)}px, 0) rotateX(${(k * 50).toFixed(2)}deg) rotateZ(${(k * -26).toFixed(2)}deg) scale(${(1 - k * 0.34).toFixed(4)})`;
    chao.toggleAttribute("data-solta", k > 0.0005);
    for (const nome of Object.keys(PECAS) as Nome[]) {
      const vaga = vagas.current[nome];
      const peca = vaga?.firstElementChild as HTMLElement | null | undefined;
      if (!vaga || !peca) continue;
      const { x, y, z, em } = PECAS[nome];
      const s = 1 - saida((p - em) / DESCIDA);
      peca.style.transform = `translate3d(${(x * s).toFixed(1)}px, ${(y * s).toFixed(1)}px, ${(z * s).toFixed(1)}px)`;
      vaga.toggleAttribute("data-encaixou", s < 0.004);
    }
    setVendas(VENDAS_EM.filter((em) => p >= em).length);
  });

  /* Saiu da cena presa (janela estreitou): o painel volta montado. */
  useEffect(() => {
    if (presa) return;
    placa.current?.style.removeProperty("transform");
    placa.current?.removeAttribute("data-solta");
    for (const vaga of Object.values(vagas.current)) {
      (vaga?.firstElementChild as HTMLElement | null)?.style.removeProperty("transform");
    }
  }, [presa]);
  const entraram = presa ? vendas : VENDAS.length;

  const peca = (nome: Nome, classe: string, filhos: ReactNode, pulsa?: boolean) => (
    <div
      ref={(el) => {
        vagas.current[nome] = el;
      }}
      className={`pv-vaga ${classe}`}
      style={nome[0] === "k" ? { gridArea: nome } : undefined}
    >
      <div className="pv-peca" data-pulsa={pulsa ? "" : undefined}>
        {filhos}
      </div>
    </div>
  );

  const falta = VENDAS.length - entraram;
  const kpis = [
    { rotulo: painel.kpis[0], valor: dinheiroTotal(TOTAL - falta * DEGRAU, "USD"), cor: "text-[#ff9d45]" },
    { rotulo: painel.kpis[1], valor: String(VENDAS_DIA - falta), cor: "text-cream" },
    { rotulo: painel.kpis[2], valor: String(VENDAS_DIA - falta), cor: "text-cream" },
  ];
  const grupos = howItWorks.demo.panel.nav;

  return (
    <section data-section="painel" className="relative isolate overflow-x-clip">
      <div ref={trilho} className="pv-trilho">
        <div className="pv-quadro">
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
              <div>
                <p className="t-kicker">{painel.kicker}</p>
                <h2 className="t-h2 mt-4 max-w-[17em] text-balance text-cream">{painel.title}</h2>
              </div>
              <p className="t-lead max-w-sm text-pretty lg:pb-1">{painel.lead}</p>
            </div>

            <div className="pv-cena">
              <p className="sr-only">{painel.resumo}</p>
              <div ref={placa} aria-hidden className="pv-placa">
                {peca(
                  "lado",
                  "pv-lateral",
                  <div className="flex h-full flex-col p-3">
                    <WoneIcon className="mx-2 mt-1 mb-4 h-5 w-auto shrink-0 self-start" />
                    {grupos.map((itens, g) => (
                      <ul key={g} className="mb-3 space-y-0.5">
                        {itens.map((item, i) => {
                          const Icone = ICONES[g]?.[i] ?? LayoutDashboard;
                          const on = g === 0 && i === 0;
                          return (
                            <li
                              key={item}
                              className={`flex items-center gap-2.5 pv-item rounded-lg px-2 text-[13px] whitespace-nowrap ${on ? "bg-brand/12 font-medium text-[#ff9d45]" : "text-muted"}`}
                            >
                              <Icone className="h-3.5 w-3.5 shrink-0" />
                              {item}
                            </li>
                          );
                        })}
                      </ul>
                    ))}
                  </div>,
                )}
                {peca(
                  "topo",
                  "pv-topo",
                  <div className="flex h-full items-center justify-between px-4">
                    <span className="text-[15px] font-semibold text-cream">{painel.saudacao}</span>
                    <span className="t-label">{analytics.simulationLabel}</span>
                  </div>,
                )}
                {kpis.map((kpi, i) => (
                  <Kpi key={i} render={(pulsa) => peca(`k${i + 1}` as Nome, "", (
                    <div className="flex h-full flex-col justify-center gap-1.5 px-3 py-3 sm:px-4">
                      <span className="text-[13px] leading-tight text-muted">{kpi.rotulo}</span>
                      <span className={`pv-num tnum ${kpi.cor}`}>{kpi.valor}</span>
                    </div>
                  ), pulsa)} valor={kpi.valor} />
                ))}
                {peca(
                  "graf",
                  "pv-graf",
                  <div className="flex h-full flex-col p-4">
                    <span className="text-[13px] text-muted">{painel.grafico}</span>
                    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-3 min-h-0 w-full flex-1">
                      {[0.25, 0.5, 0.75, 1].map((f) => (
                        <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="var(--cream)" strokeOpacity="0.08" vectorEffect="non-scaling-stroke" />
                      ))}
                      <g className="pv-curva" style={{ clipPath: `inset(-10px ${falta * 11}% 0 0)` }}>
                        <path d={`${LINHA}L${W} ${H}L0 ${H}Z`} fill="#ff7700" fillOpacity="0.14" />
                        <path d={LINHA} fill="none" stroke="#ff7700" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                      </g>
                    </svg>
                  </div>,
                )}
                {peca(
                  "feed",
                  "pv-feed",
                  <div className="flex h-full flex-col p-4">
                    <span className="text-[13px] text-muted">{painel.extrato}</span>
                    <ul className="mt-3 space-y-2">
                      {VENDAS.map((code, i) => {
                        const pais = payments.table.countries.find((c) => c.code === code);
                        const cidade = hero.stage.cities.find((c) => c.code === code)?.city;
                        if (!pais) return null;
                        return (
                          <li key={code} data-espera={i < entraram ? undefined : ""} className="pv-venda flex items-center gap-3 rounded-xl border border-line bg-cream/4 px-3 py-2.5">
                            <FlagMark code={code} className="h-4 w-6" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium text-cream">{cidade}</span>
                              <span className="block truncate text-[13px] text-muted">{metodoDe(pais)}</span>
                            </span>
                            <span className="tnum text-[13px] font-semibold text-emerald-400">
                              +{precoDe(highlights.demos.checkout.prices, code)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    <span className="mt-auto pt-3 text-[13px] leading-snug text-muted">{painel.entrega}</span>
                  </div>,
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Diz à peça quando o valor dela acabou de mudar, para acender o clarão. */
function Kpi({ valor, render }: { valor: string; render: (pulsa: boolean) => ReactNode }) {
  const [visto, setVisto] = useState(valor);
  useEffect(() => {
    if (visto === valor) return;
    const id = window.setTimeout(() => setVisto(valor), 900);
    return () => window.clearTimeout(id);
  }, [valor, visto]);
  return <>{render(visto !== valor)}</>;
}
