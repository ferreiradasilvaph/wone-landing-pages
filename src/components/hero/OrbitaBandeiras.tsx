"use client";

import { useEffect, useRef } from "react";
import { Chip } from "../Chip";
import { FlagMark } from "../FlagMark";
import { cena } from "./cena";
import { PLANETA_K, PLANETA_K_LEVE } from "./globeMath";

/**
 * AS BANDEIRAS EM ÓRBITA (rodada h7-B, pedido do dono: "seja criativo em uma
 * nova disposição das bandeirinhas dos países, crie algo fantástico").
 *
 * Os sete países giram num ANEL ELÍPTICO INCLINADO em volta do planeta, como
 * luas de vidro: os de trás menores, mais apagados e ESCONDIDOS pelo disco
 * quando passam atrás dele; os da frente por cima do planeta. O país da vez
 * vem para a FRENTE do anel, cresce, abre o cartão (bandeira, cidade e o chip
 * de método · valor que antes morava no rótulo do pino) e fica ligado por um
 * FIO DE LUZ ao ponto dele no globo.
 *
 * SINCRONIA: o anel não tem relógio próprio. Ele lê o voo publicado em
 * `cena()` — durante a perna (`fase === "voo"`) o anel gira junto com a
 * bolinha, de `de` para `para`, e no pouso o país novo chega à frente no
 * mesmo instante em que o ponto acende. Sem o laço do globo (movimento
 * reduzido, antes da hidratação do voo) quem manda é `activeIndex`.
 *
 * GEOMETRIA: o anel é medido em cada redimensionamento, contra a CAIXA DO
 * GLOBO, a coluna de texto e a janela: o semieixo maior nasce 24% fora do
 * planeta no pouso, e a INCLINAÇÃO cresce até o anel caber entre a borda da
 * janela e o texto. Numa janela larga ele é quase deitado (~18°); onde o
 * planeta já enche a coluna (1024, 1440×900) ele fica diagonal. No celular o
 * anel abraça o limbo, com pílulas menores e sem cartão (lá quem nomeia o país
 * é a `StageStatus`).
 *
 * CUSTO: só `transform` e `opacity` nos sete nós, e um canvas para a órbita
 * em traço (com o sinal correndo) e o fio. O `z-index` de cada chip (atrás ou na frente do
 * planeta) só é escrito na virada. Pausado fora da tela, com a aba oculta e
 * com movimento reduzido (aí um quadro só, parado).
 *
 * MODO CINEMA: tudo apaga por `1 − cine` e some no mergulho; volta depois.
 */

type Pin = { code: string; city: string; chip: string; frase?: string };

const TAU = Math.PI * 2;
/** Onde o país da vez para: na frente do anel, puxado para a esquerda. */
const FRENTE = (110 * Math.PI) / 180;
/** Achatamento do anel (semieixo menor / maior). */
const ACHATA = 0.3;
/** Quanto o anel sai do planeta no pouso. */
const FOLGA = 1.24;
/** Tempo de resposta do giro, em s. */
const RESPOSTA = 0.42;

type Anel = {
  /** Centro do planeta e raio dele no pouso, em px da caixa. */
  cx: number;
  cy: number;
  rp: number;
  a: number;
  b: number;
  cos: number;
  sin: number;
  celular: boolean;
  /** Borda esquerda da caixa e do texto, em px da janela. */
  esquerda: number;
  textoX: number;
  dpr: number;
  lado: number;
};

const suave = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function OrbitaBandeiras({ pins, activeIndex }: { pins: readonly Pin[]; activeIndex: number }) {
  const raiz = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLCanvasElement>(null);
  const chips = useRef<(HTMLSpanElement | null)[]>([]);
  const ativoRef = useRef(activeIndex);
  /** Pede um quadro avulso (movimento reduzido: o anel só se mexe na troca). */
  const umQuadro = useRef<(() => void) | null>(null);

  useEffect(() => {
    ativoRef.current = activeIndex;
    umQuadro.current?.();
  }, [activeIndex]);

  /** h7-C: o texto dos cartões mudou (idioma): o lado e o empurrão são
   *  medidos de novo na próxima virada (ver `escolheLado`). */
  const remede = useRef(0);
  useEffect(() => {
    remede.current += 1;
    umQuadro.current?.();
  }, [pins]);

  useEffect(() => {
    const el = raiz.current;
    const cv = tela.current;
    const caixa = el?.parentElement;
    if (!el || !cv || !caixa) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const n = pins.length;
    const passo = TAU / n;
    const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let anel: Anel | null = null;
    let raf = 0;
    let visivel = true;
    let fase = FRENTE - ativoRef.current * passo;
    let ultimo = -1;
    let surgiu = 0;
    let emVoo = false;
    const zAtual = new Int8Array(n).fill(-1);

    const mede = () => {
      const b = caixa.getBoundingClientRect();
      if (b.width < 10) return null;
      const celular = !window.matchMedia("(min-width: 1024px)").matches;
      const R = b.width / 2;
      const rp = (celular ? PLANETA_K_LEVE : PLANETA_K) * 1.35 * R;
      const pilula = celular ? 18 : 24;
      /* h7-C: no celular a ponta do anel ficava a 4 px da janela (a pílula de
         34 px rente à borda, a 390); agora a pílula fica a ≥ 14 px dela. */
      let a = celular ? Math.min(R - pilula - 14, rp * 1.04) : rp * FOLGA;
      let theta = (celular ? 12 : 16) * (Math.PI / 180);
      if (!celular) {
        /* O espaço: da borda da janela ao texto, na horizontal; da barra ao
           pé da janela, na vertical. */
        const cxv = b.left + R;
        const cyv = b.top + R;
        const texto = document.querySelector(".hero-texto")?.getBoundingClientRect();
        const direita = (texto ? texto.left - 20 : window.innerWidth - 12) - cxv;
        const esquerda = cxv - 10;
        const H = Math.min(direita, esquerda) - pilula;
        const V = Math.min(cyv - 65 - 8, window.innerHeight - cyv - 8) - pilula;
        const ex = (t: number, aa: number) => aa * Math.sqrt(Math.cos(t) ** 2 + ACHATA * ACHATA * Math.sin(t) ** 2);
        const ey = (t: number, aa: number) => aa * Math.sqrt(Math.sin(t) ** 2 + ACHATA * ACHATA * Math.cos(t) ** 2);
        let achou = false;
        for (let g = 16; g <= 66; g += 2) {
          const t = (g * Math.PI) / 180;
          if (ex(t, a) <= H && ey(t, a) <= V) {
            theta = t;
            achou = true;
            break;
          }
        }
        if (!achou) {
          theta = (66 * Math.PI) / 180;
          a *= Math.max(0.5, Math.min(H / ex(theta, a), V / ey(theta, a)));
        }
      }
      const texto = document.querySelector(".hero-texto")?.getBoundingClientRect();
      return {
        esquerda: b.left,
        textoX: celular || !texto ? window.innerWidth : texto.left,
        cx: R,
        cy: R,
        rp,
        a,
        b: a * ACHATA,
        cos: Math.cos(theta),
        sin: Math.sin(theta),
        celular,
        dpr: Math.min(1.5, window.devicePixelRatio || 1),
        lado: b.width,
      } satisfies Anel;
    };

    const prepara = () => {
      anel = mede();
      if (!anel) return;
      cv.width = Math.round(anel.lado * anel.dpr);
      cv.height = Math.round(anel.lado * anel.dpr);
      el.classList.toggle("orbita--celular", anel.celular);
      ladoDe = -1;
    };

    /* PARA QUE LADO O CARTÃO ABRE: para FORA do planeta (esquerda) se couber
       na janela, senão para dentro. Medido na troca de país, com a largura de
       verdade do cartão (ele existe sempre, em opacidade 0: ler `offsetWidth`
       não força layout novo), contra o lugar da FRENTE do anel. */
    let ladoDe = -1;
    let ladoVersao = -1;
    const escolheLado = (ativo: number, an: Anel) => {
      if (ladoDe === ativo && ladoVersao === remede.current) return;
      ladoDe = ativo;
      ladoVersao = remede.current;
      const no = chips.current[ativo];
      const cartao = no?.querySelector<HTMLElement>(".orbita-cartao");
      if (!no || !cartao) return;
      /* h7-C: a conta agora leva a ESCALA do chip na frente do anel (o
         cartão é filho do chip, e o chip da vez cresce ~11%): sem ela o
         cartão da Argentina ("Transferência CVU / CBU · $38.000") parava a
         5 px da janela a 1528. E a margem mínima é de 24 px dos dois lados.
         Se nenhum lado couber inteiro, ele abre para fora e é EMPURRADO para
         dentro o que faltar (`--cartao-dx`, em px do cartão). */
      /* 24 px prometidos + 6 de folga: o anel ainda está assentando (a mola
         de `RESPOSTA`) quando o cartão abre, e o chip chega uns px depois. */
      const MARGEM = 30;
      const w = cartao.offsetWidth;
      const s = 0.86 + 0.26 * ((Math.sin(FRENTE) + 1) / 2);
      const x = an.esquerda + ponto(FRENTE, an).x;
      const esqL = x - (w - 18) * s;
      const dirR = x + (w - 18) * s;
      const limiteDir = an.textoX - MARGEM;
      const cabeEsq = esqL >= MARGEM;
      const cabeDir = dirR <= limiteDir;
      /* Para FORA do planeta sempre que o empurrão couber em ~45% do cartão:
         aberto para dentro ele caía em cima do ponto do país (medido: México
         em inglês a 1440 e a 1024). */
      const esq = cabeEsq || !cabeDir || MARGEM - esqL < 0.45 * w * s;
      let dx = 0;
      if (esq && !cabeEsq) dx = (MARGEM - esqL) / s;
      if (!esq && !cabeDir) dx = (limiteDir - dirR) / s;
      /* Atributo, e não classe: o React reescreve o `className` do chip na
         troca de país, e levaria uma classe escrita aqui junto. */
      no.dataset.lado = esq ? "esq" : "dir";
      no.style.setProperty("--cartao-dx", `${dx.toFixed(1)}px`);
    };

    /** Posição de um ângulo do anel, em px da caixa, e a profundidade (−1 atrás, 1 frente). */
    const ponto = (phi: number, an: Anel) => {
      const x = an.a * Math.cos(phi);
      const y = an.b * Math.sin(phi);
      return {
        x: an.cx + x * an.cos - y * an.sin,
        y: an.cy + x * an.sin + y * an.cos,
        d: Math.sin(phi),
      };
    };

    const quadro = (t: number) => {
      raf = 0;
      if (!anel) return;
      const dt = ultimo < 0 ? 0 : Math.min(0.05, (t - ultimo) / 1000);
      ultimo = t;
      const q = cena();

      /* O ÍNDICE CONTÍNUO do país da vez: no voo, a fração da perna. */
      let idx = ativoRef.current;
      let fio = 1;
      if (q.lado > 0 && !reduzido) {
        idx = q.cidade;
        if (q.fase === "voo" && q.temRastro) {
          const salto = (((q.para - q.de) % n) + n) % n;
          const u = Math.min(1, Math.max(0, q.u));
          const e = u * u * (3 - 2 * u);
          idx = q.de + salto * e;
          fio = 1 - suave(u, 0, 0.25);
        }
      }
      /* NO VOO O CARTÃO FECHA: o anel gira só com as pílulas, e o país novo
         abre o dele no pouso. Escrito só na virada. */
      const voando = fio < 1 || (q.fase === "voo" && q.temRastro && !reduzido);
      if (voando !== emVoo) {
        emVoo = voando;
        el.classList.toggle("orbita--voo", voando);
      }
      let alvo = FRENTE - idx * passo;
      /* Desenrola: o alvo mais perto da fase atual. */
      alvo += Math.round((fase - alvo) / TAU) * TAU;
      fase =
        reduzido || (dt === 0 && surgiu === 0)
          ? alvo
          : fase + (alvo - fase) * (1 - Math.exp(-dt / RESPOSTA));

      /* Entrada: o anel acende em 700 ms na primeira vez. */
      surgiu = reduzido ? 1 : Math.min(1, surgiu + dt / 0.7);
      const cine = Math.max(q.cine, q.mergulho, q.sp.ativo ? suave(q.sp.zoom, 1.4, 3) : 0);
      const geral = surgiu * (1 - cine);
      el.style.visibility = geral < 0.01 ? "hidden" : "";

      const an = anel;
      const ativo = Math.round(((ativoRef.current % n) + n) % n);
      if (!an.celular) escolheLado(ativo, an);
      const d = an.dpr;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.clearRect(0, 0, an.lado, an.lado);

      if (geral >= 0.01) {
        /* A ÓRBITA (L1): uma elipse em TRAÇO contínuo, mais acesa na frente e
           escondida pelo disco atrás dele — em seis faixas de alfa, um
           `stroke` por faixa. E um SINAL claro correndo nela, o gesto do logo. */
        const N = an.celular ? 96 : 160;
        const FAIXAS = 6;
        ctx.lineWidth = 1;
        ctx.lineCap = "round";
        ctx.strokeStyle = "#ffffe3";
        for (let f = 0; f < FAIXAS; f += 1) {
          ctx.beginPath();
          let caneta = false;
          for (let k = 0; k <= N; k += 1) {
            const p = ponto((k / N) * TAU, an);
            let a = 0.1 + 0.3 * (p.d + 1) * 0.5;
            if (p.d < 0) a *= suave(Math.hypot(p.x - an.cx, p.y - an.cy), an.rp * 0.92, an.rp * 1.06);
            const nessa = Math.min(FAIXAS - 1, Math.floor((a / 0.4) * FAIXAS)) === f && a >= 0.01;
            if (!nessa) {
              caneta = false;
              continue;
            }
            if (caneta) ctx.lineTo(p.x, p.y);
            else {
              /* Começa no vértice anterior, para as faixas não deixarem fresta. */
              const ant = ponto(((k - 1) / N) * TAU, an);
              ctx.moveTo(ant.x, ant.y);
              ctx.lineTo(p.x, p.y);
            }
            caneta = true;
          }
          ctx.globalAlpha = ((f + 0.5) / FAIXAS) * 0.4 * geral;
          ctx.stroke();
        }
        if (!reduzido) {
          const s0 = (t / 1000) * 0.55;
          const PASSOS = 10;
          for (let k = 0; k < PASSOS; k += 1) {
            const a = ponto(s0 + (k / PASSOS) * 0.5, an);
            const b = ponto(s0 + ((k + 1) / PASSOS) * 0.5, an);
            let v = ((k + 1) / PASSOS) ** 2;
            if (b.d < 0) v *= suave(Math.hypot(b.x - an.cx, b.y - an.cy), an.rp * 0.92, an.rp * 1.06);
            if (v < 0.01) continue;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.globalAlpha = 0.85 * v * geral;
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
          ctx.lineWidth = 1;
        }

        /* O FIO DE LUZ do país da vez até o ponto dele no globo. */
        const tp = q.telaPinos;
        if (!an.celular && tp.length >= (ativo + 1) * 3) {
          const z2 = tp[ativo * 3 + 2];
          const px = tp[ativo * 3];
          const py = tp[ativo * 3 + 1];
          const p = ponto(fase + ativo * passo, an);
          const forca = fio * suave(z2, 0.05, 0.3) * geral;
          if (forca > 0.01) {
            const g = ctx.createLinearGradient(px, py, p.x, p.y);
            g.addColorStop(0, "rgba(255,119,0,1)");
            g.addColorStop(1, "rgba(255,255,227,0.7)");
            ctx.strokeStyle = g;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(p.x, p.y);
            /* Duas passadas: um halo largo e fraco e o fio de 1,25 px. */
            ctx.globalAlpha = forca * 0.18;
            ctx.lineWidth = 4;
            ctx.stroke();
            ctx.globalAlpha = forca;
            ctx.lineWidth = 1.25;
            ctx.stroke();
            /* O SINAL que corre do planeta ao chip: um trecho claro do fio. */
            const s = ((t / 1400) % 1 + 1) % 1;
            const s1 = Math.min(1, s + 0.14);
            ctx.globalAlpha = forca * Math.sin(s * Math.PI);
            ctx.strokeStyle = "#ffffe3";
            ctx.lineWidth = 1.8;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(px + (p.x - px) * s, py + (p.y - py) * s);
            ctx.lineTo(px + (p.x - px) * s1, py + (p.y - py) * s1);
            ctx.stroke();
            /* E no pé do fio, um anel em traço (não um ponto). */
            ctx.globalAlpha = forca;
            ctx.strokeStyle = "#ff7700";
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.arc(px, py, 3.4, 0, TAU);
            ctx.stroke();
          }
        }
        ctx.globalAlpha = 1;
      }

      /* Os chips. */
      for (let j = 0; j < n; j += 1) {
        const no = chips.current[j];
        if (!no) continue;
        const p = ponto(fase + j * passo, an);
        const prof = (p.d + 1) / 2;
        const foco = j === ativo ? 1 : 0;
        const s = (an.celular ? 0.7 : 0.74) + 0.26 * prof + foco * 0.12;
        let a = 0.42 + 0.58 * prof;
        if (p.d < 0) a *= suave(Math.hypot(p.x - an.cx, p.y - an.cy), an.rp * 0.9, an.rp * 1.12);
        a *= geral;
        const z = p.d < 0 ? 0 : 1;
        if (zAtual[j] !== z) {
          zAtual[j] = z;
          no.style.zIndex = z ? "3" : "0";
        }
        /* Sempre escrito: o CSS faz o chip nascer em 0 até o laço assumir. */
        no.style.opacity = a >= 0.999 ? "1" : a.toFixed(3);
        no.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) scale(${s.toFixed(3)})`;
      }

      if (!reduzido && visivel && !document.hidden) raf = requestAnimationFrame(quadro);
    };

    const liga = () => {
      if (!raf && anel) raf = requestAnimationFrame(quadro);
    };

    prepara();
    liga();
    umQuadro.current = reduzido ? () => quadro(performance.now()) : null;

    const ro = new ResizeObserver(() => {
      prepara();
      ultimo = -1;
      if (reduzido) quadro(performance.now());
      else liga();
    });
    ro.observe(caixa);

    const io = new IntersectionObserver((e) => {
      visivel = e.some((x) => x.isIntersecting);
      if (visivel) {
        ultimo = -1;
        liga();
      }
    });
    io.observe(caixa);

    const aba = () => {
      if (!document.hidden) {
        ultimo = -1;
        liga();
      }
    };
    document.addEventListener("visibilitychange", aba);

    return () => {
      umQuadro.current = null;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", aba);
    };
  }, [pins.length]);

  return (
    <div ref={raiz} aria-hidden className="orbita">
      <canvas ref={tela} className="orbita-tela" />
      {pins.map((pin, j) => (
        <span
          key={pin.code}
          ref={(no) => {
            chips.current[j] = no;
          }}
          className={`orbita-chip${j === activeIndex ? " orbita-chip--ativo" : ""}`}
        >
          <span className="orbita-pilula vidro-raso">
            <FlagMark code={pin.code} className="h-[15px] w-[22px]" />
          </span>
          <span className="orbita-cartao vidro-raso">
            {/* L1: a frase do país (antes o enxame gigante sobre o planeta)
                mora aqui, discreta, na fonte de exibição. */}
            {pin.frase ? <span className="orbita-frase">{pin.frase}</span> : null}
            <span className="flex items-center gap-1.5">
              <FlagMark code={pin.code} className="h-3 w-[18px]" />
              <span className="text-[13px] leading-4 font-medium text-cream">{pin.city}</span>
            </span>
            <Chip tone="neutral">{pin.chip}</Chip>
          </span>
        </span>
      ))}
    </div>
  );
}
