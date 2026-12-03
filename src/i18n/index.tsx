"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { pt, type Content } from "./pt";

export type Locale = "pt" | "en";

const STORAGE_KEY = "wone:locale";

/* --------------------------------------------------------------------------
   Só o português viaja no caminho crítico.

   `en.ts` era importado estaticamente aqui, e com isso os DOIS dicionários
   viajavam no mesmo pacote da página: o chunk `0_jl7c56e2nfr.js`, 18,1 kB
   transferidos / 54,7 kB crus, continha "Venda pelo Telegram" E "Sell on
   Telegram" — medido em 14/10, no trace do Lighthouse. Quem lê em português
   (a origem do tráfego) baixava a tradução inteira antes da primeira pintura,
   e é pintura que o Lighthouse cobra no FCP e no LCP do h1.

   Agora o inglês entra por `import("./en")`, sob demanda. O caminho precisa
   ser literal — nem variável, nem template —, ou o bundler não liga o chunk à
   chamada.

   O preço, honestamente: quem já escolheu inglês antes vê o português por uma
   ida à rede, porque a escolha guardada só pode ser lida depois da montagem e
   agora o dicionário dela também precisa chegar. O ganho é que todo mundo
   pinta a primeira tela mais cedo.

   `Partial` e não `Record`: o inglês pode não estar em memória. O tipo
   `Content` continua saindo de `pt.ts` (regra 5), e atribuir aqui o que o
   `import()` devolve é o que mantém a verificação — um campo novo em `pt.ts`
   sem tradução continua quebrando o build.
   -------------------------------------------------------------------------- */
const DICIONARIOS: Partial<Record<Locale, Content>> = { pt };

/* --------------------------------------------------------------------------
   Store do idioma fora do React.

   `useSyncExternalStore` é o caminho certo aqui: `getServerSnapshot` devolve
   "pt" para servidor e primeira renderização do cliente (então o HTML bate e a
   hidratação não quebra), e logo depois o React troca para o valor salvo. Ler o
   `localStorage` direto no corpo do componente, ou aplicá-lo com `setState`
   dentro de um efeito, causaria divergência de HTML ou renderização em cascata.
   -------------------------------------------------------------------------- */

const listeners = new Set<() => void>();

/**
 * O idioma que está NA TELA.
 *
 * Nunca um idioma cujo dicionário ainda não chegou: `aplicar` só o troca
 * depois de o `import()` resolver, e é a mesma troca que avisa os ouvintes.
 * Assim um render nunca encontra um `locale` sem texto correspondente.
 */
let aplicado: Locale = "pt";

function readStored(): Locale {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "pt" || saved === "en") return saved;
  } catch {
    // localStorage bloqueado (janela anônima, cookies desligados).
  }
  return detectIdiomaDoNavegador();
}

/**
 * O IDIOMA DO NAVEGADOR, não o do IP (pedido do dono, 09/11: "use a
 * linguagem do navegador... em qualquer lugar do mundo"). Funciona para
 * qualquer visitante, de qualquer país, sem geolocalização nem serviço
 * externo — só o que o próprio navegador já anuncia.
 *
 * O site tem dois dicionários, pt.ts e en.ts, e a régua é a mesma régua
 * simples dos dois: `pt*` (pt, pt-BR, pt-PT) abre em português; qualquer
 * outro idioma do navegador — inglês, japonês, espanhol, o que for — abre
 * em inglês, que é o idioma internacional do site.
 */
function detectIdiomaDoNavegador(): Locale {
  const idiomas = window.navigator.languages?.length
    ? window.navigator.languages
    : [window.navigator.language];
  const primeiro = (idiomas[0] ?? "").toLowerCase();
  return primeiro.startsWith("pt") ? "pt" : "en";
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

function getSnapshot(): Locale {
  return aplicado;
}

function getServerSnapshot(): Locale {
  return "pt";
}

/* --------------------------------------------------------------------------
   A TROCA AUTOMÁTICA NÃO PODE EMPURRAR A PÁGINA (acabamento P6, CLS).

   Quem já guardou inglês (ou tem navegador em outro idioma) vê o português
   por uma ida à rede, e então o texto troca sozinho — sem clique, então o
   Chrome conta como deslocamento de layout. Medido a 390×844: o lead do hero
   em inglês tem uma linha a menos, o palco do planeta subia 26 px e a troca
   custava 0,015 de CLS (o lead virava o LCP).

   Escrever o idioma antes da pintura não cabe: o HTML do servidor é o
   português, e um `<html>` com outro texto quebraria a hidratação. A saída é
   reservar: os nós marcados com `data-reserva-idioma` têm a altura MEDIDA
   antes da troca (o DOM ainda está no idioma velho) e, no `useLayoutEffect`
   do provedor — depois do commit, antes da pintura —, quem encolheu ganha
   `min-height` com a altura antiga. Nada abaixo dele se move. A reserva vale
   só para a troca automática: na troca por clique o Chrome já desconta o
   deslocamento (é resposta a um gesto) e o texto deve ocupar o que precisa.
   -------------------------------------------------------------------------- */
const RESERVA = "[data-reserva-idioma]";
let alturasAntes: Map<HTMLElement, number> | null = null;

function medirReservas() {
  const mapa = new Map<HTMLElement, number>();
  document.querySelectorAll<HTMLElement>(RESERVA).forEach((no) => {
    no.style.minHeight = "";
    mapa.set(no, no.getBoundingClientRect().height);
  });
  return mapa;
}

function reservar() {
  if (!alturasAntes) return;
  alturasAntes.forEach((antes, no) => {
    if (no.isConnected && no.getBoundingClientRect().height < antes - 0.5) {
      no.style.minHeight = `${antes}px`;
    }
  });
  alturasAntes = null;
}

async function aplicar(next: Locale, automatica = false) {
  if (next === aplicado) return;

  if (!DICIONARIOS[next]) {
    const { en } = await import("./en");
    DICIONARIOS.en = en;
  }

  /* Na troca por clique as reservas antigas saem (o texto volta a ocupar só o
     que precisa); na automática elas são medidas agora, com o idioma velho. */
  if (automatica) alturasAntes = medirReservas();
  else document.querySelectorAll<HTMLElement>(RESERVA).forEach((no) => (no.style.minHeight = ""));

  aplicado = next;
  listeners.forEach((listener) => listener());
}

/* O `catch` não é decoração: `aplicar` agora espera a REDE. Se o chunk do
   inglês não chegar (deploy trocado no meio da visita, conexão caindo), sem
   isto a promessa rejeitada vira um erro não tratado no console. Com ele, a
   página simplesmente continua no idioma em que estava — que é o pior caso
   honesto de uma tradução que não baixou. */
function pedir(next: Locale, automatica = false) {
  aplicar(next, automatica).catch(() => {});
}

function writeLocale(next: Locale) {
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Sem persistência, a escolha vale só para esta visita.
  }
  pedir(next);
}

type LanguageValue = {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: Content;
};

const LanguageContext = createContext<LanguageValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  /* A escolha guardada entra depois da montagem, e só então o dicionário dela é
     pedido. O `getSnapshot` não pode fazer isso: ele é síncrono e teria de
     devolver um idioma sem texto. */
  useEffect(() => {
    pedir(readStored(), true);
  }, []);

  /* Depois do commit e antes da pintura: quem encolheu na troca automática
     fica com a altura antiga (ver `reservar`). */
  useLayoutEffect(() => {
    reservar();
  }, [locale]);

  // Mantém o atributo lang do documento alinhado ao idioma escolhido.
  /* h7-D: só escreve quando MUDA. O `<html>` já nasce `pt-BR` do servidor, e
     escrever o mesmo valor não é de graça: o Chrome invalida `:lang()` na
     árvore inteira a cada escrita do atributo, e medido no perfil isso era um
     recálculo de estilo de 264–336 ms (CPU 4×) logo depois da hidratação. */
  useEffect(() => {
    const lang = locale === "pt" ? "pt-BR" : "en";
    if (document.documentElement.lang !== lang) document.documentElement.lang = lang;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => writeLocale(next), []);

  const value = useMemo<LanguageValue>(
    /* O `?? pt` nunca acontece — `aplicado` só vira "en" com o dicionário em
       memória —, mas é ele que prova ao tipo que `t` existe sempre. */
    () => ({ locale, setLocale, t: DICIONARIOS[locale] ?? pt }),
    [locale, setLocale],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageValue {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage precisa estar dentro de <LanguageProvider>.");
  }
  return context;
}

/** Atalho para quem só precisa dos textos. */
export function useContent(): Content {
  return useLanguage().t;
}
