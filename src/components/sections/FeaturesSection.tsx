"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useContent } from "@/i18n";
import { FeatureMockup } from "@/components/FeatureCarousel";
import { Section } from "@/components/Section";
import { SectionHead } from "@/components/SectionHead";
import { Fade } from "@/components/revelar/Revelar";
import { useOnScreen } from "@/lib/useOnScreen";

/** Quanto cada recurso fica no palco quando ninguém está mexendo. */
const RODIZIO_MS = 6500;
/** Arrasto mínimo, em px, para o palco passar de recurso no toque. */
const ARRASTO_PX = 40;

/**
 * RECURSOS — L3: AS ESTAÇÕES DO FIO E O PALCO.
 *
 * O dono gostou da essência da composição de antes da L2 (escolher um recurso
 * e ver a simulação GRANDE dele, um por vez, com título e descrição), mas ela
 * era a composição da página de referência (lista numerada presa à esquerda +
 * prévia à direita). Pedido: "faça igual, mas diferente. seja criativo".
 *
 * A composição própria: os dez recursos viram ESTAÇÕES numa linha — o fio da
 * Wone atravessando a seção na horizontal —, e o SINAL do fio (o traço claro
 * do logo) viaja de estação em estação até a ativa. Da estação ativa desce um
 * fio até o PALCO, um painel de vidro largo embaixo, que acende a borda de cima
 * no ponto em que o fio chega. No palco, a placa de simulação do recurso em
 * tamanho de palco (inclinada, sobre um pedestal de luz) e, ao lado, o número,
 * o título e a descrição.
 *
 * NADA SE MEDE. As estações são dez colunas iguais, então o centro da estação
 * `i` é `(i + 0,5) / n` da largura do trilho: o fio aceso, o sinal e a luz do
 * palco andam por `transform` com essa conta em CSS (`--rec-i`, `--rec-n`).
 * No celular o trilho rola de lado (cada estação com largura fixa) e as mesmas
 * porcentagens continuam valendo, porque são da largura do próprio trilho.
 *
 * CLS ZERO: as dez cenas do palco estão TODAS no HTML do servidor, empilhadas
 * na mesma célula de grade (a altura é a da maior); a troca é só opacidade,
 * desfoque e `transform`.
 *
 * O RODÍZIO anda sozinho a cada 6,5 s só com o palco à vista, aba na frente,
 * sem ponteiro em cima, sem foco dentro e sem movimento reduzido. O trecho de
 * fio entre a estação ativa e a próxima se ENCHE nesse tempo — é o relógio
 * visível. Teclado: setas, Home e End no trilho (padrão de abas, com foco
 * itinerante); setas também no palco. Toque: arrastar o palco passa de recurso.
 */
export function FeaturesSection() {
  const { features, ui } = useContent();
  const itens = features.items;
  const n = itens.length;
  const [ativo, setAtivo] = useState(0);

  const [sobre, setSobre] = useState(false);
  const [focado, setFocado] = useState(false);
  const [abaOculta, setAbaOculta] = useState(false);
  const [reduzido, setReduzido] = useState(false);

  const palcoRef = useRef<HTMLDivElement>(null);
  const trilhoRef = useRef<HTMLDivElement>(null);
  const abasRef = useRef<(HTMLButtonElement | null)[]>([]);
  const aVista = useOnScreen(palcoRef, { amount: 0.35 });

  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduzido(q.matches);
    sync();
    q.addEventListener("change", sync);
    const vis = () => setAbaOculta(document.visibilityState === "hidden");
    vis();
    document.addEventListener("visibilitychange", vis);
    return () => {
      q.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  const pausado = sobre || focado || abaOculta || !aVista || reduzido;
  /* A demonstração da placa (`data-feat`, ver `leva2.css`) roda com o palco à
     vista; parar o rodízio (ponteiro, foco) é justamente o convite a olhá-la. */
  const demo = aVista && !abaOculta && !reduzido;

  const vai = useCallback((i: number) => setAtivo(((i % n) + n) % n), [n]);

  useEffect(() => {
    if (pausado) return;
    const id = window.setTimeout(() => vai(ativo + 1), RODIZIO_MS);
    return () => window.clearTimeout(id);
  }, [pausado, ativo, vai]);

  /* No celular o trilho rola de lado: a estação ativa vem para o meio. Só
     quando há o que rolar (uma leitura de layout por troca, nunca por quadro)
     e só com o palco à vista — rolar o trilho não mexe na página. */
  useEffect(() => {
    const t = trilhoRef.current;
    if (!t || !aVista) return;
    const sobra = t.scrollWidth - t.clientWidth;
    if (sobra <= 1) return;
    const alvo = ((ativo + 0.5) / n) * t.scrollWidth - t.clientWidth / 2;
    t.scrollTo({ left: Math.max(0, Math.min(sobra, alvo)), behavior: reduzido ? "auto" : "smooth" });
  }, [ativo, n, aVista, reduzido]);

  const teclaTrilho = (e: KeyboardEvent<HTMLDivElement>) => {
    let i = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") i = (ativo + 1) % n;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") i = (ativo - 1 + n) % n;
    else if (e.key === "Home") i = 0;
    else if (e.key === "End") i = n - 1;
    if (i < 0) return;
    e.preventDefault();
    vai(i);
    abasRef.current[i]?.focus();
  };

  /* O ARRASTO do palco (toque e caneta): só o eixo horizontal; a página
     continua rolando na vertical (`touch-pan-y`). */
  const arrasto = useRef<{ x: number; y: number } | null>(null);
  const toca = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") return;
    arrasto.current = { x: e.clientX, y: e.clientY };
  };
  const solta = (e: PointerEvent<HTMLDivElement>) => {
    const a = arrasto.current;
    arrasto.current = null;
    if (!a) return;
    const dx = e.clientX - a.x;
    if (Math.abs(dx) < ARRASTO_PX || Math.abs(dx) < Math.abs(e.clientY - a.y)) return;
    vai(ativo + (dx < 0 ? 1 : -1));
  };

  const num = (i: number) => String(i + 1).padStart(2, "0");
  const estilo = { "--rec-i": ativo, "--rec-n": n } as CSSProperties;

  return (
    <Section anchor="recursos" luz="dir" className="overflow-x-clip">
      <SectionHead variant="C" id="recursos" kicker={features.kicker} title={features.title} lead={features.lead} />

      <Fade className="mt-12 lg:mt-16">
      <div
        className="rec-vitrine"
        style={estilo}
        data-pausa={pausado ? "" : undefined}
        onMouseEnter={() => setSobre(true)}
        onMouseLeave={() => setSobre(false)}
        onFocus={() => setFocado(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocado(false);
        }}
      >
        {/* O TRILHO: o fio, o trecho aceso até a estação ativa, o relógio do
            rodízio (o trecho até a próxima se enchendo) e o sinal. */}
        <div ref={trilhoRef} className="rec-estacoes">
          <div role="tablist" aria-label={features.title} className="rec-linha" onKeyDown={teclaTrilho}>
            <span aria-hidden className="rec-fio" />
            <span aria-hidden className="rec-fio-aceso" />
            <span aria-hidden key={`r${ativo}`} className="rec-fio-relogio" style={{ animationDuration: `${RODIZIO_MS}ms` }} />
            <span aria-hidden className="rec-fio-sinal" />
            {itens.map((item, i) => {
              const on = i === ativo;
              return (
                <button
                  key={item.id}
                  ref={(no) => {
                    abasRef.current[i] = no;
                  }}
                  type="button"
                  role="tab"
                  id={`rec-aba-${item.id}`}
                  aria-selected={on}
                  aria-controls="rec-palco"
                  tabIndex={on ? 0 : -1}
                  onClick={() => vai(i)}
                  className="rec-estacao"
                  data-on={on ? "" : undefined}
                  data-antes={i < ativo ? "" : undefined}
                >
                  <span className="rec-est-num tnum">{num(i)}</span>
                  <span className="rec-est-nome">{item.title}</span>
                  <span aria-hidden className="rec-no" />
                </button>
              );
            })}
          </div>
        </div>

        {/* O PALCO. */}
        <div
          ref={palcoRef}
          id="rec-palco"
          role="tabpanel"
          aria-labelledby={`rec-aba-${itens[ativo].id}`}
          className="rec-palco vidro"
          onPointerDown={toca}
          onPointerUp={solta}
          onPointerCancel={() => {
            arrasto.current = null;
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === "ArrowRight") vai(ativo + 1);
            else if (e.key === "ArrowLeft") vai(ativo - 1);
            else return;
            e.preventDefault();
          }}
          tabIndex={-1}
        >
          <span aria-hidden className="rec-palco-luz" />
          <div className="rec-cenas">
            {itens.map((item, i) => {
              const on = i === ativo;
              return (
                <div
                  key={item.id}
                  className="rec-cena"
                  data-on={on ? "" : undefined}
                  data-ida={i < ativo ? "" : undefined}
                  aria-hidden={on ? undefined : true}
                  data-feat={on && demo ? "1" : "0"}
                >
                  <div className="rec-cena-palco" aria-hidden>
                    <div className="rec-cena-mock">
                      <FeatureMockup id={item.id} index={i} isCenter />
                    </div>
                  </div>
                  <div className="rec-cena-texto">
                    <p className="rec-cena-num tnum">
                      {num(i)}
                      <span className="text-faint"> / {String(n).padStart(2, "0")}</span>
                    </p>
                    <h3 className="rec-cena-titulo">{item.title}</h3>
                    <p className="rec-cena-desc">{item.description}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rec-palco-pe">
            <p className="sr-only" aria-live={pausado ? "polite" : "off"}>
              {ativo + 1} {ui.of} {n} — {itens[ativo].title}
            </p>
            <span aria-hidden className="rec-pe-legenda tnum">
              {ativo + 1} {ui.of} {n}
            </span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => vai(ativo - 1)} aria-label={features.prev} className="rec-seta seta-prev">
                <ArrowLeft className="seta-interna h-4 w-4" />
              </button>
              <button type="button" onClick={() => vai(ativo + 1)} aria-label={features.next} className="rec-seta seta-next">
                <ArrowRight className="seta-interna h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
      </Fade>
    </Section>
  );
}
