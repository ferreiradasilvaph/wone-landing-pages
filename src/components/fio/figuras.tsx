"use client";

import type { CSSProperties } from "react";
import { FioFigura, Sinal, Traco, useFio, useIdFio } from "./Fio";
import { CHEVRONS, MARCA, anel, arco, circulo, curva, graticula, linha, projeta, rota, type Projecao } from "./geometria";
import { CAPITAIS } from "@/components/hero/globeMath";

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

/** O globo em linha: centro no Atlântico, de onde se veem os sete países. */
export const PROJ_PAG: Projecao = { lon0: -40, lat0: 14 };
const GLOBO_R = 200;
const GRADE = graticula(PROJ_PAG, GLOBO_R, 20);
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
 * Pagamentos: um globo pequeno só em meridianos e paralelos, com as rotas de
 * São Paulo até cada país. A do país em foco acende em laranja e o sinal corre
 * por ela; o rodízio dos chips é quem manda.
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
      <g className="fio-grade">
        {GRADE.map((d, i) => (
          <Traco key={i} d={d} atraso={0.2 + (i % 9) * 0.08} dur={2.2} />
        ))}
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

const COFRE = (() => {
  const marcas: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    const a = (i / 60) * Math.PI * 2;
    const r0 = i % 5 === 0 ? 104 : 109;
    marcas.push(linha([
      [Math.cos(a) * r0, Math.sin(a) * r0],
      [Math.cos(a) * 115, Math.sin(a) * 115],
    ]));
  }
  return {
    marcas: marcas.join(""),
    aneis: [134, 92, 62, 34].map((r, i) => arco(0, 0, r, -Math.PI / 2 + i * 0.9, -Math.PI / 2 + i * 0.9 + Math.PI * 2 - 0.001)),
    fora: circulo(0, 0, 134),
  };
})();

/** Segurança: anéis concêntricos fechando como o disco de um cofre. */
export function FioCofre({ className = "" }: { className?: string }) {
  return (
    <FioFigura viewBox="-150 -150 300 300" className={`fio-cofre ${className}`}>
      <g className="fio-creme">
        {COFRE.aneis.map((d, i) => (
          <Traco key={d} d={d} atraso={i * 0.35} dur={2.4 - i * 0.3} className={i === 0 ? "" : "fio-fraco"} />
        ))}
      </g>
      <g className="fio-ambar">
        <Traco d={COFRE.marcas} atraso={0.8} dur={2.6} />
        {/* A lingueta: o traço que atravessa o disco e tranca. */}
        <Traco d="M0 -36V-90" atraso={1.9} dur={0.8} />
      </g>
      <Sinal d={COFRE.fora} volta={9} tam={0.04} />
    </FioFigura>
  );
}

/* ------------------------------------------------------- prêmios */

/** Prêmios: o anel (de ouro, com a pedra) e o pin, em traço. */
export function FioPremio({ className = "" }: { className?: string }) {
  const id = useIdFio();
  const anelFora = "M60 150a110 46 0 1 0 220 0a110 46 0 1 0 -220 0";
  const anelDentro = "M84 150a86 32 0 1 0 172 0a86 32 0 1 0 -172 0";
  const banda = "M60 150v18a110 46 0 0 0 220 0v-18";
  const pedra = "M146 104l24 -30l24 30l-24 18z M146 104h48 M158 89l12 15l12 -15";
  const pin = circulo(380, 96, 46);
  const pinDentro = circulo(380, 96, 30);
  return (
    <FioFigura viewBox="40 40 420 200" className={`fio-premio ${className}`}>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="60" y1="70" x2="300" y2="220">
          <stop offset="0" stopColor="#ffab4a" />
          <stop offset="1" stopColor="#f25200" />
        </linearGradient>
      </defs>
      <g className="fio-marca">
        <Traco d={anelFora} stroke={`url(#${id})`} dur={2.4} />
        <Traco d={banda} stroke={`url(#${id})`} atraso={0.4} dur={2} />
      </g>
      <g className="fio-creme">
        <Traco d={anelDentro} atraso={0.6} dur={2.2} className="fio-fraco" />
        <Traco d={pedra} atraso={1.2} dur={1.4} />
        <Traco d={pin} atraso={0.8} dur={2} />
        <Traco d={pinDentro} atraso={1.1} dur={1.8} className="fio-fraco" />
        {/* A agulha do pin. */}
        <Traco d="M380 142V206M372 198l8 8l8 -8" atraso={1.6} dur={1} />
      </g>
      <Sinal d={anelFora} volta={7} tam={0.05} />
      <Sinal d={pin} volta={5} fase={0.4} tam={0.06} />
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
