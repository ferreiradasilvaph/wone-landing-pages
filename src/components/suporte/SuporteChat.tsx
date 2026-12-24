"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, MessageCircle, SendHorizontal, X } from "lucide-react";
import { WoneIcon } from "@/components/WoneMark";
import { useContent } from "@/i18n";
import { rolarPara } from "@/lib/rolar";
import { acharResposta } from "@/lib/suporte";
import { useOnScreen } from "@/lib/useOnScreen";

/**
 * "DÚVIDAS? FALE CONOSCO" (24/12, pedido do dono) — o suporte é um BOT DA WONE.
 *
 * A referência usa um widget de atendimento de terceiros. A Wone vende bot de
 * Telegram, então o suporte da landing é o próprio produto em miniatura: bolha,
 * "digitando", botões sob a mensagem. No hero ele é um cartão que digita
 * sozinho as dúvidas reais do FAQ (clicar já abre com a resposta); passado o
 * hero, recolhe no rosto do bot, na margem, para não cobrir o conteúdo.
 *
 * HONESTIDADE: ele se apresenta como resposta automática, sem foto de equipe
 * nem "estamos online". O botão "Falar com uma pessoa" só existe quando há
 * para onde mandar (`NEXT_PUBLIC_SUPORTE_URL`, ou o Telegram da lista).
 * O que se digita é comparado aqui no navegador e não vai a lugar nenhum.
 */
const HUMANO = process.env.NEXT_PUBLIC_SUPORTE_URL?.trim() || process.env.NEXT_PUBLIC_TELEGRAM_URL?.trim() || null;

type Fala = { id: number; de: "bot" | "eu"; texto: string; fim?: boolean };

const semMovimento = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function SuporteChat() {
  const { suporte, faq } = useContent();
  const [aberto, setAberto] = useState(false);
  const [falas, setFalas] = useState<Fala[]>([]);
  const [digitando, setDigitando] = useState(false);
  const [texto, setTexto] = useState("");
  const [noHero, setNoHero] = useState(true);
  const [naFila, setNaFila] = useState(false);
  const timer = useRef(0);
  const serie = useRef(0);
  const conversa = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const abridor = useRef<HTMLButtonElement>(null);

  /* No topo é cartão; ao rolar, recolhe para a margem. Na lista de espera ele sai do
     caminho no celular, onde cobriria o botão do formulário. */
  useEffect(() => {
    const fila = document.querySelector('[data-section="fila-de-espera"]');
    if (!fila) return;
    const obs = new IntersectionObserver(([e]) => setNaFila(e.isIntersecting), { rootMargin: "-45% 0px -45% 0px" });
    obs.observe(fila);
    /* Os mesmos 24px em que o header fica sólido. Valor igual não renderiza. */
    const rola = () => setNoHero(window.scrollY <= 24);
    rola();
    window.addEventListener("scroll", rola, { passive: true });
    return () => {
      obs.disconnect();
      window.removeEventListener("scroll", rola);
    };
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const pergunta = useCallback(
    (dita: string, indice: number) => {
      window.clearTimeout(timer.current);
      const eu: Fala = { id: ++serie.current, de: "eu", texto: dita };
      setFalas((f) => [...f, eu]);
      setDigitando(true);
      timer.current = window.setTimeout(
        () => {
          const resposta = faq.items[indice]?.answer ?? suporte.semResposta;
          const bot: Fala = { id: ++serie.current, de: "bot", texto: resposta, fim: true };
          setFalas((f) => [...f, bot]);
          setDigitando(false);
        },
        semMovimento() ? 0 : 900,
      );
    },
    [faq.items, suporte.semResposta],
  );

  const abre = (indice?: number) => {
    setAberto(true);
    if (indice !== undefined) pergunta(faq.items[indice].question, indice);
  };
  const fecha = useCallback(() => {
    setAberto(false);
    requestAnimationFrame(() => abridor.current?.focus());
  }, []);

  useEffect(() => {
    if (!aberto) return;
    /* No toque, focar o campo abriria o teclado por cima da conversa. */
    if (window.matchMedia("(pointer: fine)").matches) campo.current?.focus({ preventScroll: true });
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") fecha();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [aberto, fecha]);

  /* A conversa acompanha a última fala. */
  useEffect(() => {
    const c = conversa.current;
    if (c) c.scrollTo({ top: c.scrollHeight, behavior: semMovimento() ? "auto" : "smooth" });
  }, [falas, digitando, aberto]);

  const envia = (e: FormEvent) => {
    e.preventDefault();
    const dita = texto.trim();
    if (!dita) return;
    setTexto("");
    pergunta(dita, acharResposta(dita, faq.items.map((i) => i.question), suporte.chaves));
  };

  const vaiParaLista = () => {
    setAberto(false);
    const alvo = document.getElementById("fila-de-espera");
    if (alvo) rolarPara(window.scrollY + alvo.getBoundingClientRect().top - 96);
  };

  /* As dúvidas ainda não feitas viram os botões sob a conversa. */
  const feitas = new Set(falas.filter((f) => f.de === "eu").map((f) => f.texto));
  const restam = faq.items.map((item, i) => ({ texto: item.question, i })).filter((q) => !feitas.has(q.texto));

  return (
    <aside className="sup" data-aberto={aberto ? "" : undefined} data-hero={noHero ? "" : undefined} data-fila={naFila ? "" : undefined} aria-label={suporte.chamada}>
      {aberto ? (
        <div role="dialog" aria-label={suporte.titulo} className="sup-janela">
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            <span className="sup-rosto">
              <WoneIcon className="h-3.5 w-auto" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-cream">{suporte.titulo}</span>
              <span className="block text-[13px] text-muted">{digitando ? suporte.digitando : suporte.sub}</span>
            </span>
            <button type="button" onClick={fecha} aria-label={suporte.fechar} className="sup-icone">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div ref={conversa} data-lenis-prevent className="sup-conversa" role="log" aria-live="polite" tabIndex={0}>
            <p className="sup-fala">{suporte.ola}</p>
            {falas.map((f) => (
              <p key={f.id} className={`sup-fala ${f.de === "eu" ? "sup-fala--eu" : ""}`}>
                {f.texto}
              </p>
            ))}
            {digitando ? (
              <p className="sup-fala sup-pontos">
                <span className="sr-only">{suporte.digitando}</span>
                <i aria-hidden />
                <i aria-hidden />
                <i aria-hidden />
              </p>
            ) : (
              <div className="sup-teclado">
                {restam.slice(0, falas.length ? 3 : 4).map((q) => (
                  <button key={q.i} type="button" onClick={() => pergunta(q.texto, q.i)}>
                    {q.texto}
                  </button>
                ))}
                <button type="button" onClick={vaiParaLista} className="sup-destaque">
                  {suporte.lista}
                  <ArrowRight aria-hidden className="h-4 w-4" />
                </button>
                {HUMANO ? (
                  <a href={HUMANO} target="_blank" rel="noopener noreferrer">
                    {suporte.pessoa}
                  </a>
                ) : null}
              </div>
            )}
          </div>

          <form onSubmit={envia} className="flex items-center gap-2 border-t border-line p-2.5">
            <input
              ref={campo}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              maxLength={200}
              placeholder={suporte.campo}
              aria-label={suporte.campo}
              className="campo-vidro h-11 min-w-0 flex-1 rounded-full px-4 text-base text-cream placeholder:text-faint sm:text-[15px]"
            />
            <button type="submit" aria-label={suporte.enviar} className="btn-solid flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full">
              <SendHorizontal className="h-4.5 w-4.5" />
            </button>
          </form>
        </div>
      ) : (
        <div className="sup-cartao">
          <button ref={abridor} type="button" onClick={() => abre()} className="sup-chamada" aria-expanded={false}>
            <span className="sup-rosto">
              <WoneIcon className="h-4 w-auto" />
            </span>
            <span className="sup-texto text-left">
              <span className="block text-[15px] leading-5 font-semibold whitespace-nowrap text-cream">{suporte.chamada}</span>
              <span className="flex items-center gap-1.5 text-[13px] leading-5 whitespace-nowrap text-muted">
                <span aria-hidden className="sup-vivo" />
                {suporte.estado}
              </span>
            </span>
          </button>
          {noHero ? <Digita perguntas={faq.items.map((i) => i.question)} aoEscolher={abre} /> : null}
        </div>
      )}
    </aside>
  );
}

/** A linha que digita sozinha uma dúvida real por vez; clicar pergunta aquela. */
function Digita({ perguntas, aoEscolher }: { perguntas: string[]; aoEscolher: (i: number) => void }) {
  const raiz = useRef<HTMLButtonElement>(null);
  const letras = useRef<HTMLSpanElement>(null);
  const [i, setI] = useState(0);
  const visivel = useOnScreen(raiz);
  const frase = perguntas[i % perguntas.length];

  /* As letras vão direto no nó: uma por tique, sem renderizar o chat. */
  useEffect(() => {
    const el = letras.current;
    if (!el || !visivel) return;
    if (semMovimento()) {
      el.textContent = frase;
      return;
    }
    let n = 0;
    let id = 0;
    const anda = () => {
      n += 1;
      el.textContent = frase.slice(0, n);
      id = window.setTimeout(n < frase.length ? anda : () => setI((v) => (v + 1) % perguntas.length), n < frase.length ? 42 : 2600);
    };
    el.textContent = "";
    id = window.setTimeout(anda, 350);
    return () => window.clearTimeout(id);
  }, [frase, perguntas.length, visivel]);

  return (
    <button ref={raiz} type="button" onClick={() => aoEscolher(i % perguntas.length)} aria-label={frase} className="sup-digita">
      <MessageCircle aria-hidden className="h-4 w-4 shrink-0 text-brand" />
      <span aria-hidden className="min-w-0 flex-1 truncate text-left">
        <span ref={letras} />
        <span className="sup-cursor" />
      </span>
      <ArrowRight aria-hidden className="h-4 w-4 shrink-0" />
    </button>
  );
}
