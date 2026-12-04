"use client";

import type { CSSProperties } from "react";
import { FioFigura, Sinal, Traco, useFio, useIdFio } from "./Fio";
import { CHEVRONS, MARCA, anel, circulo, curva, projeta, rota, type Projecao } from "./geometria";
import { CAPITAIS, LAT0, LON0 } from "@/components/hero/globeMath";

/*
 * AS FIGURAS DO FIO, uma por seção (rodada L2). Todas no mesmo vocabulário: o
 * traço fino creme ou âmbar, o contorno dos anéis da marca e o sinal claro.
 * Nenhum ponto solto, nenhuma partícula — onde há "nó", é um anel em traço.
 *
 * As strings de `d` são calculadas uma vez, na importação do módulo.
 */

/* ------------------------------------------------------- os anéis da marca */

const ANEIS = {
  aFora: anel("A", MARCA.r + MARCA.meia),
  aDentro: anel("A", MARCA.r - MARCA.meia),
  aMeio: anel("A"),
  bFora: anel("B", MARCA.r + MARCA.meia),
  bDentro: anel("B", MARCA.r - MARCA.meia),
  bMeio: anel("B"),
  /* A linha de construção: o círculo inteiro de cada anel, quase apagado. */
  aGuia: circulo(MARCA.cxA, MARCA.cy, MARCA.r),
  bGuia: circulo(MARCA.cxB, MARCA.cy, MARCA.r),
};

function GradienteMarca({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="40" y1="0" x2="800" y2="522">
        <stop offset="0" stopColor="#ffab4a" />
        <stop offset="0.45" stopColor="#ff7700" />
        <stop offset="1" stopColor="#f25200" />
      </linearGradient>
    </defs>
  );
}

/** Os anéis em contorno, com os chevrons e o sinal — o miolo de três figuras. */
function MiolosAneis({ id, atraso = 0, guias = true }: { id: string; atraso?: number; guias?: boolean }) {
  const g = `url(#${id})`;
  return (
    <>
      {guias && (
        <g className="fio-guia">
          <Traco d={ANEIS.aGuia} atraso={atraso} dur={3.2} />
          <Traco d={ANEIS.bGuia} atraso={atraso + 0.2} dur={3.2} />
        </g>
      )}
      <g className="fio-marca">
        <Traco d={ANEIS.aFora} stroke={g} atraso={atraso + 0.3} />
        <Traco d={ANEIS.aDentro} stroke={g} atraso={atraso + 0.45} />
        <Traco d={ANEIS.bFora} stroke={g} atraso={atraso + 0.6} />
        <Traco d={ANEIS.bDentro} stroke={g} atraso={atraso + 0.75} />
      </g>
      <g className="fio-creme">
        <Traco d={CHEVRONS[0]} atraso={atraso + 1.1} dur={1.6} />
        <Traco d={CHEVRONS[1]} atraso={atraso + 1.2} dur={1.6} />
      </g>
      <Sinal d={ANEIS.aMeio} volta={6.4} />
      <Sinal d={ANEIS.bMeio} volta={6.4} fase={0.5} />
    </>
  );
}

/** Destaques: os anéis da marca se desenhando atrás do painel. */
export function FioAneis({ className = "", style }: { className?: string; style?: CSSProperties }) {
  const id = useIdFio();
  return (
    <FioFigura viewBox="-30 -30 898 582" className={`fio-aneis ${className}`} style={style}>
      <GradienteMarca id={id} />
      <MiolosAneis id={id} />
    </FioFigura>
  );
}

/* ------------------------------------------------------- como funciona */

const CAMINHO_PTS = [
  [0, 168],
  [70, 150],
  [230, 78],
  [410, 128],
  [570, 52],
  [640, 34],
] as const;
const CAMINHO = curva(CAMINHO_PTS, 18);

/**
 * Como funciona: o fio vira o CAMINHO da operação, com um nó por passo; o
 * trecho laranja anda até o nó do passo ativo e o sinal corre por cima.
 */
export function FioCaminho({ passo, className = "" }: { passo: number; className?: string }) {
  /* Os nós são os pontos 1..4 da curva (o 0 e o 5 são entrada e saída). */
  const nos = CAMINHO_PTS.slice(1, 5);
  const p = CAMINHO.frac[Math.min(4, Math.max(1, passo + 1))];
  return (
    <FioFigura viewBox="-10 0 660 200" className={`fio-caminho ${className}`}>
      <g className="fio-creme">
        <Traco d={CAMINHO.d} dur={2.8} />
      </g>
      <path d={CAMINHO.d} pathLength={1} className="fio-p" style={{ ["--p" as string]: p }} />
      {nos.map(([x, y], i) => (
        <g key={x} className={`fio-no${i <= passo ? " fio-no-on" : ""}`}>
          <Traco d={circulo(x, y, 9)} atraso={0.5 + i * 0.35} dur={1.2} />
          <Traco d={circulo(x, y, 17)} atraso={0.7 + i * 0.35} dur={1.4} className="fio-no-halo" />
        </g>
      ))}
      <Sinal d={CAMINHO.d} volta={4.8} tam={0.06} />
    </FioFigura>
  );
}

/* ------------------------------------------------------- recursos */

const REGUA_W = 1200;
const REGUA_PASSO = REGUA_W / 10;
const REGUA = (() => {
  const menores: string[] = [];
  for (let x = 0; x <= REGUA_W; x += 12) if (x % REGUA_PASSO !== 60) menores.push(`M${x} 60V${x % 60 === 0 ? 52 : 56}`);
  const maiores = Array.from({ length: 10 }, (_, i) => `M${i * REGUA_PASSO + 60} 60V44`).join("");
  return { base: "M0 60H1200", menores: menores.join(""), maiores };
})();

/**
 * Recursos: linhas técnicas — a régua dos dez recursos, com a COTA do
 * selecionado (a linha de medida com os dois traços de esquadro) deslizando
 * até ele. Só `transform` na troca.
 */
export function FioRegua({ ativo, className = "" }: { ativo: number; className?: string }) {
  return (
    <FioFigura viewBox="-24 0 1248 90" className={`fio-regua ${className}`}>
      <g className="fio-creme">
        <Traco d={REGUA.base} dur={2.2} />
        <Traco d={REGUA.menores} atraso={0.4} dur={2.4} className="fio-fraco" />
        <Traco d={REGUA.maiores} atraso={0.6} dur={2.4} />
        {/* As marcas de corte nas duas pontas. */}
        <Traco d="M-18 30V80M-24 74H-4M1218 30V80M1224 74H1204" atraso={0.2} dur={1.4} className="fio-fraco" />
      </g>
      <g className="fio-cota" style={{ transform: `translateX(${ativo * REGUA_PASSO}px)` }}>
        <Traco d="M6 24H114M2 30L10 18M110 30L118 18M6 14V34M114 14V34" atraso={0.9} dur={1.2} className="fio-ambar" />
        <Traco d="M60 44V36" atraso={1.1} dur={0.8} className="fio-ambar" />
      </g>
      <Sinal d={REGUA.base} volta={7} tam={0.05} />
    </FioFigura>
  );
}

/* ------------------------------------------------------- pagamentos */

/**
 * A projeção do globo de Pagamentos: a BASE do globo do hero (`LON0`/`LAT0`,
 * de onde se veem os sete países). É a mesma câmera em que o
 * `GloboPagamentos` pinta o planeta de partículas por baixo deste SVG — as
 * rotas e os nós caem exatamente sobre os países.
 */
export const PROJ_PAG: Projecao = { lon0: LON0, lat0: LAT0 };
const GLOBO_R = 200;
const LIMBO = circulo(0, 0, GLOBO_R);

/** Ponto da capital no sistema do SVG (−250..250) e em % da caixa. */
export function pontoPais(code: string) {
  const c = CAPITAIS[code];
  const [x, y] = projeta(c.lat, c.lon, PROJ_PAG);
  return { x: x * GLOBO_R, y: y * GLOBO_R, px: ((x * GLOBO_R + 250) / 500) * 100, py: ((y * GLOBO_R + 250) / 500) * 100 };
}

const ROTAS = new Map(
  Object.keys(CAPITAIS)
    .filter((k) => k !== "BRL")
    .map((k) => [k, rota(CAPITAIS.BRL, CAPITAIS[k], PROJ_PAG, GLOBO_R)]),
);

/**
 * Pagamentos: o que é LINHA sobre o planeta de partículas (`GloboPagamentos`,
 * a mesma matéria do globo do hero): o limbo, as rotas de São Paulo até cada
 * país e os nós. A rota do país em foco acende em laranja e o sinal corre por
 * ela; o rodízio dos chips é quem manda. O graticulado saiu daqui — quem o
 * desenha agora é o traço do planeta, junto com as costas.
 */
export function FioGlobo({ codigos, ativo, className = "" }: { codigos: readonly string[]; ativo: number; className?: string }) {
  const foco = codigos[ativo];
  const sp = pontoPais("BRL");
  return (
    <FioFigura viewBox="-250 -250 500 500" className={`fio-globo ${className}`}>
      <g className="fio-creme">
        <Traco d={LIMBO} dur={2.4} />
        <Traco d={circulo(0, 0, GLOBO_R + 14)} atraso={0.3} dur={2.8} className="fio-fraco" />
      </g>
      <g className="fio-rotas">
        {codigos
          .filter((c) => c !== "BRL")
          .map((c, i) => {
            const r = ROTAS.get(c);
            if (!r) return null;
            return <Traco key={c} d={r.d} atraso={1 + i * 0.15} dur={1.8} className={c === foco ? "fio-rota-on" : ""} />;
          })}
      </g>
      {codigos.map((c, i) => {
        const p = pontoPais(c);
        return (
          <g key={c} className={`fio-no${c === foco ? " fio-no-on" : ""}`}>
            <Traco d={circulo(p.x, p.y, c === "BRL" ? 6 : 4.5)} atraso={1.2 + i * 0.1} dur={0.9} />
          </g>
        );
      })}
      <circle cx={sp.x} cy={sp.y} r={11} className="fio-pulso" />
      {foco && foco !== "BRL" && ROTAS.get(foco) ? (
        <Sinal key={foco} d={ROTAS.get(foco)!.d} volta={1.6} tam={0.12} />
      ) : null}
      {foco ? (
        <circle key={`p${foco}`} cx={pontoPais(foco).x} cy={pontoPais(foco).y} r={10} className="fio-pulso fio-pulso-chega" />
      ) : null}
    </FioFigura>
  );
}

/* ------------------------------------------------------- análises */

const GRAFICO = curva(
  [
    [0, 236],
    [140, 222],
    [290, 228],
    [430, 196],
    [560, 186],
    [700, 150],
    [840, 136],
    [990, 82],
    [1120, 54],
    [1200, 30],
  ],
  12,
);

/** Análises: o fio vira a linha de um gráfico subindo, sobre três réguas. */
export function FioGrafico({ className = "" }: { className?: string }) {
  return (
    <FioFigura viewBox="0 0 1200 260" preserve="none" className={`fio-grafico ${className}`}>
      <g className="fio-creme fio-fraco">
        <Traco d="M0 250H1200" dur={2} />
        <Traco d="M0 170H1200" atraso={0.15} dur={2} />
        <Traco d="M0 90H1200" atraso={0.3} dur={2} />
      </g>
      <g className="fio-ambar">
        <Traco d={GRAFICO.d} atraso={0.4} dur={3} />
      </g>
      <Sinal d={GRAFICO.d} volta={5.5} tam={0.05} />
    </FioFigura>
  );
}

/* ------------------------------------------------------- segurança */

/* O escudo (contorno de fora e o de dentro) e o cadeado no meio. */
const ESCUDO = "M0 -128L100 -92V-10C100 58 54 104 0 130C-54 104 -100 58 -100 -10V-92Z";
const ESCUDO_DENTRO = "M0 -106L80 -77V-10C80 46 43 84 0 106C-43 84 -80 46 -80 -10V-77Z";
const CADEADO = {
  corpo: "M-36 -8H36Q44 -8 44 0V48Q44 56 36 56H-36Q-44 56 -44 48V0Q-44 -8 -36 -8Z",
  arco: "M-24 -8V-30A24 24 0 0 1 24 -30V-8",
  fechadura: `${circulo(0, 18, 7)}M0 25V40`,
};

/**
 * Segurança: um ESCUDO com um CADEADO fechado dentro (pedido do dono, 04/12:
 * "não entendi a figura" — eram anéis de cofre, abstratos demais). O escudo em
 * creme, o cadeado em âmbar, e o sinal dá a volta no escudo.
 */
export function FioCofre({ className = "" }: { className?: string }) {
  return (
    <FioFigura viewBox="-150 -150 300 300" className={`fio-cofre ${className}`}>
      <g className="fio-creme">
        <Traco d={ESCUDO} dur={2.6} className="fio-forte" />
        <Traco d={ESCUDO_DENTRO} atraso={0.4} dur={2.4} className="fio-fraco" />
      </g>
      <g className="fio-ambar fio-cadeado">
        <Traco d={CADEADO.arco} atraso={1.1} dur={1.1} />
        <Traco d={CADEADO.corpo} atraso={1.5} dur={1.4} />
        <Traco d={CADEADO.fechadura} atraso={2.2} dur={0.9} />
      </g>
      <Sinal d={ESCUDO} volta={8} tam={0.05} />
    </FioFigura>
  );
}

/* ------------------------------------------------------- prêmios */

/* A medalha do primeiro marco (o pin), o anel do último e o fio que sobe de
   um ao outro, passando pelos dois marcos do meio. */
const PREMIO = (() => {
  const estrela: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 17 : 7.5;
    estrela.push(`${i ? "L" : "M"}${(74 + Math.cos(a) * r).toFixed(1)} ${(104 + Math.sin(a) * r).toFixed(1)}`);
  }
  return {
    pinFora: circulo(74, 104, 38),
    pinDentro: circulo(74, 104, 28),
    estrela: `${estrela.join("")}Z`,
    /* As duas pontas da fita, atrás da medalha. */
    fita: "M50 134L38 178L58 166L70 184L76 142M98 134L110 178L90 166L78 184",
    /* O caminho dos marcos: sai do pin e sobe até o anel. */
    caminho: "M114 110C170 128 196 60 246 76C270 84 282 104 296 110",
    marcos: [circulo(176, 96, 5), circulo(244, 75, 5)],
    aro: circulo(344, 124, 46),
    aroDentro: circulo(344, 124, 35),
    /* A pedra lapidada no alto do anel, com as facetas. */
    pedra: "M318 68L330 50H358L370 68L344 96ZM318 68H370M330 50L338 68L344 96M358 50L350 68L344 96",
    brilho: "M388 40V58M379 49H397M300 36V46M295 41H305",
  };
})();

/**
 * Prêmios: do PIN ao ANEL (pedido do dono, 04/12: "não entendo a figura acima
 * das placas"). À esquerda a medalha do primeiro marco, com a estrela e a
 * fita, e o rótulo 10K; à direita o anel com a pedra lapidada, e o rótulo 1M;
 * entre os dois, o fio que sobe passando pelos marcos do meio — é o que o
 * título da seção diz, desenhado. O sinal percorre o caminho e dá a volta no
 * anel.
 */
export function FioPremio({ className = "" }: { className?: string }) {
  const id = useIdFio();
  const ouro = `url(#${id})`;
  return (
    <FioFigura viewBox="20 20 400 190" className={`fio-premio ${className}`}>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="290" y1="40" x2="400" y2="180">
          <stop offset="0" stopColor="#ffd08a" />
          <stop offset="0.5" stopColor="#ffab4a" />
          <stop offset="1" stopColor="#f25200" />
        </linearGradient>
      </defs>
      <g className="fio-creme">
        <Traco d={PREMIO.fita} atraso={0.5} dur={1.6} className="fio-fraco" />
        <Traco d={PREMIO.pinFora} dur={1.8} className="fio-forte" />
        <Traco d={PREMIO.pinDentro} atraso={0.3} dur={1.6} className="fio-fraco" />
        <Traco d={PREMIO.caminho} atraso={1} dur={1.8} />
        {PREMIO.marcos.map((d, i) => (
          <Traco key={d} d={d} atraso={1.5 + i * 0.3} dur={0.7} />
        ))}
        <Traco d={PREMIO.brilho} atraso={2.8} dur={0.8} />
      </g>
      <g className="fio-ambar">
        <Traco d={PREMIO.estrela} atraso={0.8} dur={1.2} />
      </g>
      <g className="fio-marca fio-ouro">
        <Traco d={PREMIO.aro} stroke={ouro} atraso={1.8} dur={1.8} />
        <Traco d={PREMIO.aroDentro} stroke={ouro} atraso={2} dur={1.6} />
        <Traco d={PREMIO.pedra} stroke={ouro} atraso={2.4} dur={1.4} />
      </g>
      <text x="74" y="204" textAnchor="middle" className="fio-rotulo">10K</text>
      <text x="344" y="204" textAnchor="middle" className="fio-rotulo fio-rotulo-ouro">1M</text>
      <Sinal d={PREMIO.caminho} volta={4.2} tam={0.14} />
      <Sinal d={PREMIO.aro} volta={6} fase={0.4} tam={0.06} />
    </FioFigura>
  );
}

/* ------------------------------------------------------- faq */

const ONDA_A = curva([[0, 80], [150, 52], [300, 96], [450, 60], [600, 84]], 16).d;
const ONDA_B = curva([[0, 70], [150, 104], [300, 58], [450, 98], [600, 64]], 16).d;

/** FAQ: só o fio passando — dois fios que se trançam, sem figura. */
export function FioCalmo({ className = "" }: { className?: string }) {
  return (
    <FioFigura viewBox="0 30 600 100" preserve="none" className={`fio-calmo ${className}`}>
      <g className="fio-creme">
        <Traco d={ONDA_A} dur={3.6} />
      </g>
      <g className="fio-ambar fio-fraco">
        <Traco d={ONDA_B} atraso={0.4} dur={3.6} />
      </g>
      <Sinal d={ONDA_A} volta={11} tam={0.04} />
    </FioFigura>
  );
}

/* ------------------------------------------------------- lista de espera */

/* O fio chega pela esquerda e entra no anel A pela ponta de cima, como quem
   fecha o desenho da marca. */
const CHEGADA = `M-520 330C-300 330 -120 60 84.9 105.2`;

/** Lista de espera: o fio termina fechando os anéis da marca. */
export function FioFecho({ className = "" }: { className?: string }) {
  const id = useIdFio();
  return (
    <FioFigura viewBox="-540 -30 1408 582" className={`fio-fecho ${className}`}>
      <GradienteMarca id={id} />
      <g className="fio-creme">
        <Traco d={CHEGADA} dur={1.6} />
      </g>
      <MiolosAneis id={id} atraso={1.2} guias={false} />
      <Sinal d={`${CHEGADA}${ANEIS.aMeio.replace(/^M[^A]+/, "")}`} volta={7} tam={0.035} />
    </FioFigura>
  );
}

/**
 * A ASSINATURA DO RODAPÉ: o fio atravessa a largura do conteúdo e termina
 * fechando os anéis da marca, pequenos. O sinal da linha é um brilho que corre
 * por `transform` (compositor); o dos anéis, o mesmo `.fio-s` das figuras.
 */
export function AssinaturaRodape() {
  const ref = useFio<HTMLDivElement>();
  const id = useIdFio();
  return (
    <div ref={ref} aria-hidden className="rodape-fio">
      <span className="rodape-fio-linha" />
      {/* Pequena, a marca se escreve como o próprio logotipo: o anel é a
          linha do meio no traço cheio (o contorno duplo das figuras grandes
          viraria um borrão a 54 px). */}
      <svg viewBox="-30 -30 898 582" className="fio-assinatura" fill="none" focusable="false">
        <GradienteMarca id={id} />
        <Traco d={ANEIS.bMeio} stroke={`url(#${id})`} atraso={1.4} dur={1.4} />
        <Traco d={ANEIS.aMeio} stroke={`url(#${id})`} atraso={1.6} dur={1.4} />
        <g className="fio-chevron">
          <Traco d={CHEVRONS[0]} atraso={2.4} dur={0.8} />
          <Traco d={CHEVRONS[1]} atraso={2.5} dur={0.8} />
        </g>
        <Sinal d={ANEIS.aMeio} volta={5.2} />
        <Sinal d={ANEIS.bMeio} volta={5.2} fase={0.5} />
      </svg>
    </div>
  );
}
