"use client";

import { useEffect, useRef, type Ref } from "react";
import { useContent } from "@/i18n";
import { Section } from "@/components/Section";
import { SectionHead } from "@/components/SectionHead";
import { TextLink } from "@/components/TextLink";
import { OperationStage } from "@/components/howitworks/OperationStage";
import { StepFacts } from "@/components/howitworks/StepFacts";
import { StepRail } from "@/components/howitworks/StepRail";
import { STEP_COUNT, useStepShow } from "@/components/howitworks/useStepShow";
import { BotaoPular, saida, usePresaMedia, useTrilhoPreso } from "@/components/presa/CenaPresa";
import { atributosPalco } from "@/components/field/palco";

/** Fração do trilho gasta na ENTRADA (o quadro encolhendo até virar cartão). */
const INTRO = 0.2;
/** Altura e largura do palco medido em `xl` (ver `OperationStage`). */
const PALCO_W = 1216;
const PALCO_H = 560;

/**
 * "Como funciona" — a SALA DE OPERAÇÃO, refeita em 15/10 depois do veredito do
 * dono: "preciso que melhore pra ontem a seção como funciona. visualmente está
 * ruim. preciso de algo visualmente espetacular para quem está acessando a
 * página. seja mais criativo nessa sessão", e "adicione mais informações nas
 * sessões com poucas informações".
 *
 * A LÓGICA FICA — é a que ele aprovou em 14/10: três coisas que você faz uma vez
 * (bot, funil, gateway) e uma que acontece sempre (a venda), com um relógio só e
 * os quatro passos clicáveis. O que mudou são a encenação e a quantidade de
 * informação, em quatro peças:
 *
 *  1. `StepRail` — os quatro passos EM LINHA, com o numeral de 2,5rem fazendo o
 *     trabalho gráfico, as duas réguas da dobra 3+1, a barra do relógio e o
 *     "pausar". Era uma lista vertical de quatro linhas iguais.
 *  2. `OperationStage` — o palco: horizonte laranja, chão, a tela grande do
 *     painel inclinada em perspectiva de CSS e o aparelho do cliente em pé, com
 *     o fio laranja e a faísca entre eles. Zero WebGL, zero `motion/react`.
 *  3. `WonePanel` / `CustomerDevice` — quatro telas de verdade e quatro estados
 *     de chat, com os VALORES vindo de outras seções do dicionário (o funil de
 *     Plataforma, os países de Pagamentos, o extrato e a série por hora de
 *     Análises). Eram dois retângulos com três linhas de texto.
 *  4. `StepFacts` — três fatos por passo em texto de verdade, abaixo do palco:
 *     o mockup mostra, e estas nove linhas AFIRMAM.
 *
 * O bloco inteiro é o dono das pausas (ponteiro e foco), porque o relógio é da
 * seção — um só, com "pausar" visível, e nada aqui acoplado à rolagem.
 */
export function HowItWorksSection() {
  const { howItWorks } = useContent();
  const tese = howItWorks.thesis;
  /* O nó que recebe ponteiro e foco, e cuja visibilidade liga e desliga o
     relógio. Ele nasce aqui, e não dentro do hook, para o objeto devolvido por
     `useStepShow` não carregar um ref (ver o comentário lá). */
  const blockRef = useRef<HTMLDivElement>(null);

  /* A CENA PRESA AO SCROLL (reforma, etapa 2). Só em desktop largo e alto, com
     movimento permitido (`QUERY_PRESA`); fora dela, a seção de sempre, com o
     relógio de tempo. Dentro dela quem anda é a rolagem: o palco começa
     ocupando a tela e encolhe até o cartão, o aparelho e o fio chegam de fora
     grandes e desfocados, e os quatro passos avançam com o trilho. */
  const presa = usePresaMedia();
  const show = useStepShow(blockRef, { guiado: presa });
  const trilho = useRef<HTMLDivElement>(null);
  const palco = useRef<HTMLDivElement>(null);
  const passos = useRef<HTMLDivElement>(null);
  const ultimo = useRef(-1);
  const { select } = show;
  const cena = useTrilhoPreso(trilho, presa, ({ p, vw, vh }) => {
    const el = palco.current;
    if (!el) return;
    const sat = el.querySelector<HTMLElement>(".hiw-satelite");
    const altPassos = passos.current?.offsetHeight ?? 0;
    /* O cartão final cabe na janela: o que sobra abaixo do cabeçalho fixo
       (64), dos passos e de dois respiros. */
    const k = Math.min(1, (vh - 64 - altPassos - 40) / PALCO_H);
    const s0 = Math.max(vw / PALCO_W, vh / PALCO_H) * 1.04;
    const e = saida(p / INTRO);
    el.style.transform = `scale(${(s0 + (k - s0) * e).toFixed(4)})`;
    el.style.setProperty("--hiw-raio", `${(24 * e).toFixed(1)}px`);
    const f = 1 - e;
    if (sat) {
      sat.style.transform = f > 0.001 ? `translate3d(${(f * 520).toFixed(1)}px, ${(-f * 60).toFixed(1)}px, 0) scale(${(1 + f * 0.7).toFixed(3)})` : "";
      sat.style.filter = f > 0.001 ? `blur(${(f * 18).toFixed(1)}px)` : "";
      sat.style.opacity = Math.min(1, e * 1.4).toFixed(3);
    }
    const ps = passos.current;
    if (ps) {
      ps.style.transform = f > 0.001 ? `translate3d(0, ${(f * 140).toFixed(1)}px, 0) scale(${(1 + f * 0.25).toFixed(3)})` : "";
      ps.style.filter = f > 0.001 ? `blur(${(f * 12).toFixed(1)}px)` : "";
      ps.style.opacity = e.toFixed(3);
      const q = Math.max(0, (p - INTRO) / (1 - INTRO)) * STEP_COUNT;
      ps.style.setProperty("--hiw-prog", Math.min(1, q - Math.min(STEP_COUNT - 1, Math.floor(q))).toFixed(3));
    }
    const passo = p <= INTRO ? 0 : Math.min(STEP_COUNT - 1, Math.floor(((p - INTRO) / (1 - INTRO)) * STEP_COUNT));
    if (passo !== ultimo.current) {
      ultimo.current = passo;
      select(passo);
    }
  });
  /* A CENA SOLTA LIMPA O QUE ESCREVEU (acabamento P6, item K). O laço acima
     escreve `transform`/`filter`/`opacity` em linha no palco, no aparelho e
     nos passos; quando a consulta deixa de casar com a página aberta (janela
     estreitada de 1440 para 1024, por exemplo) o laço para, mas os estilos
     ficavam — medido a 1024×768: o palco seguia em `scale(1.67)`, cobrindo
     a seção inteira. Ao sair da cena presa, tudo volta ao CSS. */
  useEffect(() => {
    if (presa) return;
    const el = palco.current;
    if (el) {
      el.style.removeProperty("transform");
      el.style.removeProperty("--hiw-raio");
      const sat = el.querySelector<HTMLElement>(".hiw-satelite");
      if (sat) for (const p of ["transform", "filter", "opacity"]) sat.style.removeProperty(p);
    }
    const ps = passos.current;
    if (ps) for (const p of ["transform", "filter", "opacity", "--hiw-prog"]) ps.style.removeProperty(p);
  }, [presa]);
  /* Clicar num passo, na cena presa, ROLA até o trecho dele. */
  const irAoPasso = (i: number) => cena.irPara(INTRO + ((i + 0.5) / STEP_COUNT) * (1 - INTRO));
  const showRail = presa ? { ...show, select: irAoPasso } : show;

  return (
    <Section
      anchor="como-funciona"
      luz="esq"
      className="overflow-x-clip"
      /* O funil é a figura de "como funciona". Desde o acabamento S4 ele não
         mora mais na seção inteira: tem zona própria ao lado da tese (ver o
         `div` com `atributosPalco` abaixo) e, no palco, vira poeira. */
    >
      <div ref={blockRef} {...show.pauseHandlers}>
        <div
          {...atributosPalco({
            forma: "funil",
            ancora: ".hiw-campo-zona",
            ajusta: true,
            /* 0,62 → 0,46 (acabamento P6): a zona tem 160 px de altura em
               qualquer largura e a escala segue a LARGURA dela (459 a 1024,
               592 a 1440). Com 0,62 o funil media ~310 px de altura e
               transbordava a zona para cima (sobre os passos) e para baixo
               (sobre o palco) — medido a 1024×768 e 1440×900. Em 0,46 ele
               ainda media ~250 px a 1440 e cruzava a barra de progresso do
               trilho; 0,36 dá ~195 px a 1440 e ~150 a 1024, os dois abaixo
               da barra (medido em captura, p6-k-*). */
            escala: 0.36,
            opacidade: 0.6,
            /* Celular: a zona some; o funil fica no alto, atrás do kicker,
               fraco. */
            mx: 0.18,
            my: 0.2,
            ms: 0.6,
            mo: 0.14,
          })}
        >
        <SectionHead
          variant="D"
          id="como-funciona"
          kicker={howItWorks.kicker}
          /* As três linhas vêm literais porque o dicionário não leva `as const`
             (é `en.ts` que precisa satisfazer o mesmo tipo), e a tese é uma
             tupla de três: a terceira é a que sai em laranja. */
          titleLines={[tese[0], tese[1], tese[2]]}
          lead={howItWorks.lead}
          /* O trilho nas colunas 7-12, na linha do kicker: é o controle do
             palco, e fica à vista junto da tese. O palco não cabe aqui — a tela
             grande sozinha pede 640px, e o fio precisa dos 1216 do container. */
          aside={
            /* ACABAMENTO S4: abaixo do trilho de passos sobra a coluna inteira
               até o pé da tese — é ali, numa ZONA reservada e vazia de texto,
               que o funil de partículas gira. Antes ele ficava em x fixo à
               esquerda e passava por cima do lead e dos fatos do palco. */
            <div className="flex h-full flex-col">
              <StepRail show={showRail} />
              <div aria-hidden className="hiw-campo-zona mt-6 hidden min-h-[10rem] flex-1 lg:block" />
            </div>
          }
        >
          {/* `min-h-11` vai no próprio `<a>`: o link de texto mede a altura da
              linha (23px medidos a 1440 e a 412), abaixo dos 44px de alvo de
              toque. A altura tem de entrar no elemento que recebe o toque, não
              num `<span>` em volta. É remendo local: a altura certa é em
              `TEXT_LINK` (`src/components/cta.ts`), que valeria também para o
              hero e o rodapé — mas o kit está fechado nesta rodada. */}
          <TextLink href="#fila-de-espera" className="min-h-11">
            {howItWorks.listLink}
          </TextLink>
        </SectionHead>
        </div>

        {/* O palco NÃO tem forma no campo: ele ocupa a largura inteira, e uma
            segunda forma visível junto com o funil misturaria as duas (cada
            ponto fica a meio caminho entre os dois lugares — vira névoa). Com
            o cabeçalho saindo de vista, o campo apaga sozinho. */}
        <div ref={trilho} className="hiw-trilho">
          <div className="hiw-quadro">
            <PassosPresos ref={passos} ativo={show.active} aoEscolher={irAoPasso} />
            <div ref={palco} className="hiw-palco">
              <OperationStage show={show} />
            </div>
          </div>
        </div>
        <StepFacts show={show} />
        <BotaoPular visivel={cena.presa} aoPular={cena.pular} />
      </div>
    </Section>
  );
}

/**
 * Os quatro passos na cena presa: compactos, acima do palco, cada um um botão
 * que rola até o trecho dele. Só existem na consulta da cena presa (CSS); fora
 * dela quem escolhe o passo é o `StepRail` do cabeçalho.
 */
function PassosPresos({
  ref,
  ativo,
  aoEscolher,
}: {
  ref: Ref<HTMLDivElement>;
  ativo: number;
  aoEscolher: (i: number) => void;
}) {
  const { howItWorks } = useContent();
  return (
    <div ref={ref} className="hiw-passos">
      {howItWorks.steps.map((step, i) => (
        <button
          key={step.step}
          type="button"
          aria-current={i === ativo ? "step" : undefined}
          onClick={() => aoEscolher(i)}
          className={`hiw-passo group relative cursor-pointer pt-3 pb-1 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand ${
            i === ativo ? "text-cream" : i < ativo ? "text-muted" : "text-faint hover:text-muted"
          }`}
        >
          <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-line" />
          <span
            aria-hidden
            className="absolute top-0 left-0 h-px origin-left bg-brand"
            style={{
              width: "100%",
              transform: i < ativo ? "none" : i === ativo ? "scaleX(var(--hiw-prog, 0))" : "scaleX(0)",
            }}
          />
          <span className="tnum mr-2 font-mono text-[12px]">{step.step}</span>
          <span className="text-[14px] font-semibold">{step.title}</span>
        </button>
      ))}
    </div>
  );
}
