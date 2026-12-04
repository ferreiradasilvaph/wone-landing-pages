"use client";

import type { CSSProperties } from "react";
import { FioFigura, Sinal, Traco, useFio, useIdFio } from "./Fio";
import { CHEVRONS, MARCA, anel, circulo, curva } from "./geometria";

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

const GLOBO_R = 200;
const LIMBO = circulo(0, 0, GLOBO_R);

/**
 * Pagamentos: só o LIMBO, em linha — o lugar do planeta já no HTML do
 * servidor (CLS zero, e a figura existe antes do JavaScript). O planeta em si
 * é o do hero, pintado no canvas do `GloboPagamentos`, por baixo: partículas,
 * traço, rotas e nós giram lá.
 */
export function FioGlobo({ className = "" }: { className?: string }) {
  return (
    <FioFigura viewBox="-250 -250 500 500" className={`fio-globo ${className}`}>
      <g className="fio-creme">
        <Traco d={LIMBO} dur={2.4} className="fio-fraco" />
        <Traco d={circulo(0, 0, GLOBO_R + 14)} atraso={0.3} dur={2.8} className="fio-fraco" />
      </g>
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

/** Uma órbita: elipse de raios `rx`/`ry` girada de `graus`, como `d`. */
function orbita(rx: number, ry: number, graus: number) {
  const a = (graus * Math.PI) / 180;
  const x = Math.round(rx * Math.cos(a) * 10) / 10;
  const y = Math.round(rx * Math.sin(a) * 10) / 10;
  return `M${-x} ${-y}A${rx} ${ry} ${graus} 1 1 ${x} ${y}A${rx} ${ry} ${graus} 1 1 ${-x} ${-y}`;
}

/* O contorno do cadeado, nas MESMAS medidas das partículas do `CadeadoLuz`. */
const CADEADO = {
  corpo: "M-46 -6H46Q58 -6 58 6V66Q58 78 46 78H-46Q-58 78 -58 66V6Q-58 -6 -46 -6Z",
  arcoFora: "M-40 -6V-34A40 40 0 0 1 40 -34V-6",
  arcoDentro: "M-28 -6V-34A28 28 0 0 1 28 -34V-6",
  fechadura: `${circulo(0, 28, 11)}M-4.5 38V56H4.5V38`,
  orbitas: [orbita(140, 50, -24), orbita(140, 50, 24)],
};

/**
 * Segurança: o TRAÇO do cadeado de luz (pedido do dono, 04/12: "quero algo
 * melhor no lugar da figura que você criou"). A massa de partículas é do
 * `CadeadoLuz` (canvas, por baixo); aqui ficam o contorno do cadeado, a
 * fechadura e as duas órbitas, com o sinal correndo nelas — a mesma receita
 * híbrida do globo: partículas + traço.
 */
export function FioCofre({ className = "" }: { className?: string }) {
  return (
    <FioFigura viewBox="-150 -150 300 300" className={`fio-cofre ${className}`}>
      <g className="fio-creme">
        {CADEADO.orbitas.map((d, i) => (
          <Traco key={d} d={d} atraso={i * 0.3} dur={2.6} className="fio-fraco" />
        ))}
        <Traco d={CADEADO.arcoFora} atraso={0.6} dur={1.4} className="fio-forte" />
        <Traco d={CADEADO.arcoDentro} atraso={0.8} dur={1.2} />
        <Traco d={CADEADO.corpo} atraso={1.1} dur={1.6} className="fio-forte" />
      </g>
      <g className="fio-ambar fio-cadeado">
        <Traco d={CADEADO.fechadura} atraso={1.9} dur={1} />
      </g>
      <Sinal d={CADEADO.orbitas[0]} volta={7} tam={0.05} />
      <Sinal d={CADEADO.orbitas[1]} volta={9} fase={0.5} tam={0.05} />
    </FioFigura>
  );
}

/* ------------------------------------------------------- prêmios */

/* Os QUATRO itens dos marcos, cada um desenhado em volta de (0, 0) e levado ao
   seu lugar por `translate`: o pin, a pulseira, o colar e o anel de ouro. */
const ITENS = (() => {
  const estrela: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 9.5 : 4.2;
    estrela.push(`${i ? "L" : "M"}${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`);
  }
  /* Os elos da pulseira e do colar: tracinhos ao longo da curva. */
  const elos = (pts: [number, number][]) => pts.map(([x, y]) => `M${x - 2.6} ${y}h5.2`).join("");
  return {
    pin: [circulo(0, 0, 20), circulo(0, 0, 14.5), `${estrela.join("")}Z`, "M-7 19L-11 33L0 27L11 33L7 19"],
    pulseira: [
      "M-24 -2A24 13 0 1 0 24 -2A24 13 0 1 0 -24 -2",
      "M-17 -3A17 8 0 1 0 17 -3A17 8 0 1 0 -17 -3",
      "M-10 7H10Q13 7 13 10V15Q13 18 10 18H-10Q-13 18 -13 15V10Q-13 7 -10 7Z",
      elos([[-21, -8], [21, -8], [-20, 4], [20, 4]]),
    ],
    colar: [
      "M-20 -24C-22 4 -8 16 0 16C8 16 22 4 20 -24",
      "M-14 -24C-15 0 -6 9 0 9C6 9 15 0 14 -24",
      "M0 16L7 25L0 36L-7 25Z",
      "M-7 25H7",
    ],
    anel: [
      circulo(0, 10, 21),
      circulo(0, 10, 15),
      "M-14 -17L-8 -27H8L14 -17L0 -3Z",
      "M-14 -17H14M-8 -27L-4 -17L0 -3M8 -27L4 -17L0 -3",
    ],
  };
})();

/* Os quatro marcos no fio que sobe: x e y de cada nó, e o rótulo. */
const MARCOS = [
  { x: 62, y: 200, rotulo: "10K", item: ITENS.pin, escala: 1.45 },
  { x: 182, y: 190, rotulo: "100K", item: ITENS.pulseira, escala: 1.45 },
  { x: 302, y: 176, rotulo: "500K", item: ITENS.colar, escala: 1.45 },
  { x: 424, y: 160, rotulo: "1M", item: ITENS.anel, escala: 1.75 },
] as const;
const SUBIDA = "M10 206C40 204 46 200 62 200C110 200 134 190 182 190C230 190 254 176 302 176C350 176 376 160 424 160C444 160 454 154 470 148";

/**
 * Prêmios: os QUATRO ITENS DOS MARCOS subindo pelo fio (pedido do dono, 04/12:
 * "melhore as figuras que você criou"). Eram só o pin e o anel; agora é a
 * escada inteira que a seção conta — pin aos 10K, pulseira aos 100K, colar aos
 * 500K e o anel de ouro no 1M, maior e em ouro, com o brilho. Cada item fica
 * sobre o seu nó, com o rótulo do marco embaixo, e o sinal sobe pelo fio.
 */
export function FioPremio({ className = "" }: { className?: string }) {
  const id = useIdFio();
  const ouro = `url(#${id})`;
  return (
    <FioFigura viewBox="0 0 480 240" className={`fio-premio ${className}`}>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="-24" y1="-30" x2="24" y2="34">
          <stop offset="0" stopColor="#ffe2ae" />
          <stop offset="0.5" stopColor="#ffab4a" />
          <stop offset="1" stopColor="#f25200" />
        </linearGradient>
        <radialGradient id={`${id}b`}>
          <stop offset="0" stopColor="#ff7700" stopOpacity="0.3" />
          <stop offset="1" stopColor="#ff7700" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="fio-creme">
        <Traco d={SUBIDA} dur={2.6} />
      </g>
      {MARCOS.map((m, i) => {
        const ultimo = i === MARCOS.length - 1;
        const cy = m.y - 44 * m.escala - 6;
        return (
          <g key={m.rotulo}>
            <circle cx={m.x} cy={cy} r={ultimo ? 84 : 54} fill={`url(#${id}b)`} className={`fio-brilho${ultimo ? " fio-brilho-ouro" : ""}`} />
            <g className="fio-no fio-no-on">
              <Traco d={circulo(m.x, m.y, 4.5)} atraso={0.5 + i * 0.45} dur={0.7} />
            </g>
            <g transform={`translate(${m.x} ${cy}) scale(${m.escala})`} className={ultimo ? "fio-marca fio-ouro" : "fio-item"}>
              {m.item.map((d, k) => (
                <Traco
                  key={k}
                  d={d}
                  stroke={ultimo ? ouro : undefined}
                  atraso={0.7 + i * 0.45 + k * 0.15}
                  dur={1.2}
                  className={!ultimo && k === 1 ? "fio-fraco" : ""}
                />
              ))}
            </g>
            <text x={m.x} y={m.y + 24} textAnchor="middle" className={`fio-rotulo${ultimo ? " fio-rotulo-ouro" : ""}`}>
              {m.rotulo}
            </text>
          </g>
        );
      })}
      <g className="fio-creme fio-cintila">
        <Traco d="M478 22V40M469 31H487" atraso={2.8} dur={0.6} />
        <Traco d="M366 26V36M361 31H371" atraso={3} dur={0.6} />
        <Traco d="M484 112V120M480 116H488" atraso={3.2} dur={0.6} />
      </g>
      <Sinal d={SUBIDA} volta={5.2} tam={0.09} />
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
