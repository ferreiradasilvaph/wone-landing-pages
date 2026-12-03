"use client";

import { useMemo, useState } from "react";
import { useContent, useLanguage } from "@/i18n";
import { CtaButton } from "@/components/CtaButton";
import { Section } from "@/components/Section";
import { SectionHead } from "@/components/SectionHead";
import { PixelText } from "@/components/pixel/PixelText";
import { TEXT_LINK } from "@/components/cta";
import { TELEGRAM_URL, WaitlistForm } from "@/components/WaitlistForm";

/**
 * O fecho: o que acontece depois do cadastro, em três linhas "termo —
 * complemento", e o formulário ao lado.
 *
 * O formulário fica DIRETO no fundo da seção. O card dentro de card que havia
 * aqui (`.surface` com sombra, fundo próprio, fio laranja no topo, malha e blur
 * de 130px) empilhava quatro superfícies para mostrar cinco campos.
 *
 * O SUCESSO ocupa a coluna da esquerda, no lugar do cabeçalho: "Você está na
 * fila." passa a ser o H2 da seção, e não um parágrafo dentro da caixa do
 * formulário. Era o pior lugar possível para a confirmação — o aviso de que
 * deu certo aparecia exatamente onde o formulário sumia, na metade direita, e
 * o título da seção continuava convidando a entrar na lista.
 *
 * O formulário continua montado ao lado, vazio: a seção não muda de altura
 * quando a confirmação chega, e quem quiser cadastrar outra pessoa já tem os
 * campos à mão. "Cadastrar outro contato" é o atalho — dispensa a confirmação
 * e devolve o cursor ao primeiro campo.
 *
 * Os blocos de prova só existem com dados: enquanto `proof` estiver vazio no
 * dicionário, nada renderiza. Número e nome inventados são o que a regra 4
 * proíbe, e um esqueleto "em breve" seria a mesma mentira em outra forma.
 */
export function WaitlistSection() {
  const { cta, form, proof } = useContent();
  const { locale } = useLanguage();
  /* As três linhas do título em caixa alta, para o fechamento pixel. Memo: o
     `PixelText` remede a fonte quando a lista muda. */
  const frasesPixel = useMemo(
    () => cta.titleLines.map((linha) => linha.toLocaleUpperCase(locale === "en" ? "en" : "pt-BR")),
    [cta.titleLines, locale],
  );

  /* Cópia local do endereço do Telegram porque o TypeScript não mantém o
     estreitamento de um símbolo IMPORTADO dentro de uma função: o `telegram &&`
     da linha de cima não chega ao `onClick` do botão, e lá o tipo voltava a ser
     `string | null`. */
  const telegram = TELEGRAM_URL;

  /* `null` = ainda não cadastrou. `telegramOpened` é o que o formulário viu
     acontecer com o `window.open`, e é o que escolhe a frase. */
  const [sucesso, setSucesso] = useState<{ telegramOpened: boolean } | null>(null);
  /* Só depois de "Cadastrar outro contato" o cursor volta ao primeiro campo:
     na primeira montagem isso roubaria a rolagem da página. */
  const [voltouAoFormulario, setVoltouAoFormulario] = useState(false);

  /* ACABAMENTO S4: o formulário mora num painel de vidro, o mesmo padrão dos
     painéis de demonstração da página. */
  const formulario = (
    <div className="vidro p-5 sm:p-8">
      <WaitlistForm autoFocus={voltouAoFormulario} onSuccess={setSucesso} />
    </div>
  );

  if (sucesso) {
    return (
      <Section anchor="fila-de-espera" luz="centro">
        {/* A mesma grade do `SectionHead` variante B com `asideStart={7}`: a
            coluna do texto nas 1–5 e o formulário nas 7–12, para a confirmação
            nascer exatamente onde o cabeçalho estava. */}
        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-12">
          <div id="fila-de-espera" className="scroll-mt-24 lg:col-span-5" role="status">
            <p className="t-kicker mb-6">{cta.kicker}</p>
            <h2 className="t-h2 text-cream">{cta.success.title}</h2>

            {/* Sem `NEXT_PUBLIC_TELEGRAM_URL` no build não existe para onde
                mandar ninguém: nem botão, nem frase prometendo uma aba — só a
                confirmação e a nota. Era aqui que o fallback `https://t.me/`
                entregava a home do Telegram como se fosse o canal. A variável
                precisa estar definida na hora do `next build` (não basta no
                container); o README explica por quê e como. */}
            {telegram && (
              <p className="t-lead mt-6">
                {sucesso.telegramOpened ? form.successBody : form.successBodyManual}
              </p>
            )}

            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              {form.successNote}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-6">
              {/* Destino de fora, e por isso em outra aba: o `CtaButton` com
                  `href` sai um `<a>` sem `target`, e o visitante que acabou de
                  se cadastrar perdia a landing para o Telegram — logo depois de
                  o formulário já ter tentado abrir a aba sozinho. O kit não tem
                  `external` no botão (só o `TextLink` tem) e esta rodada não
                  mexe no kit; com `onClick` ele sai `<button>` e a aba abre no
                  clique, que é quando o navegador ainda concede a abertura.
                  No dia em que o `CtaButton` ganhar `external`, isto volta a
                  ser `href={TELEGRAM_URL} external` numa linha. */}
              {telegram && (
                <CtaButton
                  onClick={() => window.open(telegram, "_blank", "noopener,noreferrer")}
                >
                  {form.openTelegram}
                </CtaButton>
              )}

              {/* "Cadastrar outro contato" é ação, não destino: dispensa a
                  confirmação e põe o cursor no campo de nome, sem navegar para
                  lugar nenhum. Daí ser um `<button>` vestido com a classe do
                  link de texto, e não um `<a href="#">` — o leitor de tela
                  anunciaria um link que não leva a nada. */}
              <button
                type="button"
                onClick={() => {
                  setSucesso(null);
                  setVoltouAoFormulario(true);
                }}
                className={TEXT_LINK}
              >
                {form.again}
              </button>
            </div>
          </div>

          <div className="mt-4 lg:col-span-6 lg:col-start-7 lg:mt-0">{formulario}</div>
        </div>
      </Section>
    );
  }

  return (
    <Section
      anchor="fila-de-espera"
      luz="centro"
      /* A marca da Wone em partículas, ATRÁS DO TÍTULO PIXEL (etapa 3, A5):
         ela segue o centro dele na tela (`ancora`) e mede 0,54 — a ~0,9 de
         antes ela descia até os campos Nome e E-mail do formulário. A 0,54
         ela mede ~190 px de altura a 1528×732, contra 109 do título. No
         celular (`ms`) 0,48: a 0,6 ela cobria a lista "Cadastro/Levas". */
      /* ACABAMENTO S4: a marca SAIU de trás do título pixel. Lá ela embolava
         com as letras (o `difference` invertia a letra onde a partícula
         clareava, e "A LEVA É POR ORDEM." ficava ilegível e marrom). Agora ela
         tem zona própria, na coluna da esquerda, abaixo da lista — o espaço
         que o formulário, mais alto, deixava vazio. No celular a zona some e a
         marca fica fraca atrás do painel do formulário. */
      stage={{
        forma: "marca",
        ancora: ".fila-campo-zona",
        ajusta: true,
        escala: 0.8,
        opacidade: 0.85,
        mx: 0,
        /* No celular a marca desce para trás do painel do formulário: a −0,12
           ela caía em cima de "chega por e-mail", na lista. */
        my: -0.34,
        ms: 0.55,
        mo: 0.22,
      }}
    >
      {/* O FECHAMENTO PIXEL (etapa 1 da reforma): o título da seção, o MESMO
          texto de sempre (`cta.titleLines`), vira uma faixa gigante em Geist
          Pixel, em caixa alta, uma frase de cada vez. O `<h2>` continua sendo o
          título da seção para quem lê com leitor de tela (`sr-only`); a faixa é
          decorativa. `mix-blend-mode: difference` sobre a marca de partículas
          e um brilho laranja discreto por trás (ver `.fechamento-*`). A âncora
          da fila de espera sobe para cá: é o alto do bloco. */}
      <div id="fila-de-espera" className="fechamento-titulo relative mb-10 scroll-mt-24 lg:mb-14">
        <p className="t-kicker relative mb-6">{cta.kicker}</p>
        <h2>
          <span className="sr-only">{cta.titleLines.join(" ")}</span>
          <PixelText
            frases={frasesPixel}
            className="fechamento-pixel text-cream"
            intervalo={3600}
          />
        </h2>
      </div>
      <SectionHead
        variant="B"
        /* O formulário nas colunas 7–12: com 6 ele encostava na lista
           "termo — complemento" ao lado (30px de vão medidos). */
        asideStart={7}
        lead={cta.lead}
        aside={formulario}
      >
        {proof.numbers.length > 0 && (
          <div className="mb-8 grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3">
            {proof.numbers.map((item) => (
              <div key={item.label}>
                <p className="tnum text-[2rem] leading-none font-semibold text-cream">
                  {item.value}
                </p>
                <p className="mt-2 text-[13px] text-muted">{item.label}</p>
              </div>
            ))}
          </div>
        )}

        {proof.names.length > 0 && (
          <ul className="mb-8 flex flex-col gap-2">
            {proof.names.map((item) => (
              <li key={item.handle} className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[15px] font-semibold text-cream">{item.name}</span>
                <code>{item.handle}</code>
              </li>
            ))}
          </ul>
        )}

        {/* Fecha em baixo (`border-b`), e não só em cima. Com régua acima da
            primeira linha, réguas entre as três e nenhuma embaixo, a lista lia
            como um quadro a que faltou a última linha — e é a mesma convenção
            que a grade de números da Plataforma já segue, que fecha o pé. */}
        <dl className="divide-y divide-line border-y border-line">
          {cta.bullets.map((bullet) => (
            <div key={bullet.term} className="grid grid-cols-[7rem_1fr] py-3">
              <dt className="text-[15px] font-semibold text-cream">{bullet.term}</dt>
              <dd className="text-[15px] text-muted">{bullet.detail}</dd>
            </div>
          ))}
        </dl>
        {/* A zona da marca de partículas (ver o `stage` da seção). Vazia de
            texto por definição; só existe a partir de `lg`. */}
        <div aria-hidden className="fila-campo-zona mt-10 hidden h-56 lg:block" />
      </SectionHead>
    </Section>
  );
}
