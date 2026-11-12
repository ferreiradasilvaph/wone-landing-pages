"use client";

import { useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { useContent } from "@/i18n";
import {
  EMAIL_PATTERN,
  waitlistMessage,
  type WaitlistFieldErrors,
} from "@/lib/waitlist-errors";
import { urlDoWaitlist } from "@/lib/waitlist-url";
import { CtaButton } from "./CtaButton";
import { TextLink } from "./TextLink";

type Status = "idle" | "loading" | "error";

/**
 * Destino para onde o visitante é levado depois de entrar na lista.
 *
 * Vem do ambiente para que o canal ou bot possa mudar sem tocar no código.
 * `NEXT_PUBLIC_*` é substituída no build, então precisa estar definida na hora
 * de compilar — não basta existir no servidor em tempo de execução. É por isso
 * que aqui ela pode ser nula: no build que está no ar hoje ela não existe (a
 * medição está no README), e antes esse caso caía em `https://t.me/`, a home do
 * Telegram. O botão funcionava, a frase dizia que a aba tinha aberto, e o
 * visitante terminava o funil numa tela genérica sem nada denunciar o problema.
 * Sem a variável, a tela de sucesso agora não promete Telegram nenhum.
 *
 * Exportada porque o sucesso mora na seção, na coluna da esquerda: é lá que
 * ficam a frase sobre a aba e o botão, e os dois dependem desta variável.
 */
export const TELEGRAM_URL = process.env.NEXT_PUBLIC_TELEGRAM_URL?.trim() || null;

/**
 * Campo de formulário é o caso em que a borda fica: ela é o que diz onde se
 * pode escrever. Fica fraca (`--line-strong`, 10% de creme) e laranja no foco.
 *
 * O fundo saiu: o formulário está direto sobre o fundo da seção, sem card por
 * baixo, então um campo mais escuro que o fundo desenhava uma caixa dentro de
 * nada. Sem fundo, o que delimita é a borda.
 *
 * O `outline-none` aqui não cega quem navega por teclado: o `:focus-visible`
 * global do `globals.css` continua desenhando o anel da marca. O que saiu foi o
 * `focus:ring-2` — era um segundo contorno em cima do primeiro.
 */
const FIELD_BASE =
  "w-full rounded-field border bg-transparent px-4 py-3 text-[15px] text-cream placeholder:text-faint outline-none transition-colors focus:border-brand";

const LABEL = "text-[13px] font-medium text-muted";

/**
 * O formulário da lista de espera. Só os campos: a confirmação é da seção, que
 * troca a coluna do título por ela quando `onSuccess` chega — o fecho da página
 * passa a dizer "Você está na fila." no corpo de um H2, e não num parágrafo ao
 * lado do próprio formulário que acabou de sumir.
 *
 * `telegramOpened` é o que a seção precisa saber para escolher entre "abrimos o
 * Telegram em outra aba" e "abra pelo botão": quem viu o `window.open` ser
 * barrado é este componente.
 */
export function WaitlistForm({
  onSuccess,
  autoFocus,
}: {
  onSuccess: (info: { telegramOpened: boolean }) => void;
  /** Vindo de "Cadastrar outro contato": o cursor volta ao primeiro campo. */
  autoFocus?: boolean;
}) {
  const { form, cta } = useContent();
  const [status, setStatus] = useState<Status>("idle");

  /* O estado guarda o CÓDIGO do erro, não a frase.

     A frase é escolhida no render, pelo dicionário do idioma de agora. Guardar
     a frase deixava a mensagem presa no idioma em que o erro aconteceu: quem
     errasse o e-mail em português e trocasse para inglês continuava lendo
     português embaixo de um formulário inteiro em inglês. O código, sendo
     protocolo, não envelhece com a troca. */
  const [errorCode, setErrorCode] = useState<unknown>(null);
  const [fieldCodes, setFieldCodes] = useState<Record<string, unknown>>({});

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    const data = new FormData(element);

    /* `FormData.get` devolve `string | File | null`; estes campos são texto. O
       `trim` e o `toLowerCase` são os mesmos que a rota aplica, para o que foi
       validado aqui ser exatamente o que ela recebe. */
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "").trim().toLowerCase();

    /* Validação do cliente ANTES do fetch, com os códigos do contrato.
       O `noValidate` do formulário continua lá porque as bolhas nativas do
       navegador não traduzem — vêm no idioma do navegador, não no do site —,
       mas, sem nada no lugar delas, um envio com os dois campos vazios saía do
       navegador, atravessava a rede e voltava 400 para dizer o que já se sabia
       aqui. Agora não sai requisição nenhuma. As regras são as da rota (nome
       com 2 caracteres, `EMAIL_PATTERN` importado), e ela as repete do outro
       lado: isto poupa a ida à rede, não substitui a validação do servidor. */
    const invalid: WaitlistFieldErrors = {};
    if (name.length < 2) {
      invalid.name = "name_missing";
    }
    if (!EMAIL_PATTERN.test(email)) {
      invalid.email = "email_invalid";
    }

    if (invalid.name || invalid.email) {
      setFieldCodes(invalid);
      setErrorCode("invalid_fields");
      setStatus("error");

      /* Foco no primeiro campo reprovado: sem ele, quem navega por teclado ou
         leitor de tela fica onde estava (o botão), e a mensagem que apareceu
         dois campos acima não é anunciada por ninguém. O `namedItem` evita dois
         refs só para isto — os campos são não controlados, o formulário já é a
         fonte dos valores. */
      const first = element.elements.namedItem(invalid.name ? "name" : "email");
      if (first instanceof HTMLElement) {
        first.focus();
      }
      return;
    }

    setStatus("loading");
    setErrorCode(null);
    setFieldCodes({});

    try {
      /* O destino depende de onde a página está servida — veja `lib/waitlist-url.ts`. */
      const response = await fetch(urlDoWaitlist(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          nationality: data.get("nationality"),
          telegram: data.get("telegram"),
          phone: data.get("phone"),
          /* O campo armadilha vai junto, vazio, sempre: é o preenchimento dele
             que denuncia o robô, e para a rota poder julgar ele precisa chegar.
             Gente nunca o preenche porque gente nunca o vê. */
          website: data.get("website"),
        }),
      });

      /* Tudo `unknown`: é JSON de rede. `waitlistMessage` é que decide o que
         fazer com um valor que não seja um código conhecido. */
      const body = (await response.json().catch(() => ({}))) as {
        ok?: unknown;
        code?: unknown;
        fields?: Record<string, unknown>;
      };

      /* `response.ok` sozinho não basta: na raiz do wone.bot, se a URL da API não tiver sido gravada,
         o POST cai no index.html do painel — 200 com HTML — e o visitante leria "você está na fila"
         sem nada ter sido gravado. Sucesso é SÓ o `{ ok: true }` que a rota devolve; qualquer outra
         coisa é erro (sem código conhecido, a frase genérica). */
      if (!response.ok || body.ok !== true) {
        setFieldCodes(body.fields ?? {});
        setErrorCode(body.code ?? "unknown");
        setStatus("error");
        return;
      }

      element.reset();
      setStatus("idle");

      if (!TELEGRAM_URL) {
        onSuccess({ telegramOpened: false });
      } else {
        /* Leva para o Telegram sem tirar a landing da frente, e guarda o
           retorno: `null` é o bloqueador de pop-up tendo barrado a aba. A
           chamada vem depois de um `await`, então já perdeu a "ativação pelo
           usuário" que os navegadores exigem e alguns bloqueadores barram — é
           este `null` que a seção recebe para trocar a frase do sucesso, e o
           botão fica lá dos dois jeitos, que é a rede de segurança.

           Sem `noopener,noreferrer` de propósito: pela especificação,
           `window.open` com `noopener` SEMPRE devolve `null`, então com eles no
           lugar era impossível distinguir aba aberta de aba barrada e o
           "abrimos o Telegram em outra aba" era um palpite. O `opener` é
           cortado na mão logo depois, como se fazia antes de a opção existir,
           para a página aberta não ganhar um ponteiro para esta. */
        const opened = window.open(TELEGRAM_URL, "_blank");
        if (opened) {
          opened.opener = null;
        }
        onSuccess({ telegramOpened: opened !== null });
      }
    } catch {
      /* O `fetch` nem chegou a ter resposta: não há código do servidor para
         traduzir, e este é o único que o cliente cunha por conta própria. */
      setErrorCode("network");
      setStatus("error");
    }
  };

  const isLoading = status === "loading";

  /* Código → frase, aqui no render: `form.errors` é o dicionário do idioma
     atual, então trocar de idioma reescreve o que já está na tela. */
  const nameError = fieldCodes.name
    ? waitlistMessage(form.errors, fieldCodes.name)
    : null;
  const emailError = fieldCodes.email
    ? waitlistMessage(form.errors, fieldCodes.email)
    : null;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 text-left">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="waitlist-name" className={LABEL}>
          {form.name}
        </label>
        {/* `aria-required` ao lado do `required` (aqui e no e-mail): com o
            `noValidate` o navegador não age sobre o `required`, e a
            obrigatoriedade não está escrita no rótulo — o atributo ARIA é o que
            resta anunciando-a a quem usa leitor de tela. */}
        <input
          id="waitlist-name"
          name="name"
          type="text"
          autoComplete="name"
          /* Só quando o visitante pediu outro cadastro: na primeira montagem
             isto roubaria a rolagem da página para o meio do formulário. */
          autoFocus={autoFocus}
          required
          aria-required
          maxLength={120}
          disabled={isLoading}
          aria-invalid={Boolean(nameError)}
          aria-describedby={nameError ? "waitlist-name-error" : undefined}
          placeholder={form.namePlaceholder}
          className={`${FIELD_BASE} ${
            nameError ? "border-red-500/70" : "border-line-strong"
          }`}
        />
        {nameError && (
          <p id="waitlist-name-error" className="text-[13px] text-red-400">
            {nameError}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="waitlist-email" className={LABEL}>
          {form.email}
        </label>
        <input
          id="waitlist-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          aria-required
          maxLength={120}
          disabled={isLoading}
          aria-invalid={Boolean(emailError)}
          aria-describedby={emailError ? "waitlist-email-error" : undefined}
          placeholder={form.emailPlaceholder}
          className={`${FIELD_BASE} ${
            emailError ? "border-red-500/70" : "border-line-strong"
          }`}
        />
        {emailError && (
          <p id="waitlist-email-error" className="text-[13px] text-red-400">
            {emailError}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="waitlist-nationality" className={LABEL}>
          {form.nationality}
        </label>
        {/* As opções vêm do dicionário porque os rótulos são traduzidos; os
            códigos que a rota aceita são os de `NATIONALITIES`
            (`src/lib/waitlist.ts`), e `form.countries` tem de bater com eles.

            CONTINUA SENDO UM `<select>` NATIVO, e isso é escolha.

            O defeito que ele tinha era só de aparência: `appearance: auto`
            trazia a seta do sistema operacional para o meio de cinco campos com
            borda, raio e foco próprios, e a altura dava 47px contra os 48 dos
            irmãos (a entrelinha intrínseca do controle nativo). Os dois se
            resolvem com `appearance-none` mais uma seta desenhada aqui.

            A alternativa seria uma lista própria em divs. Ela custaria teclado
            (abrir, setas, Enter, Esc, devolver o foco), leitor de tela
            (`role="listbox"`, `aria-activedescendant`, anúncio do valor), e o
            seletor nativo do celular — a roda que o telefone abre no pé da
            tela, que é melhor que qualquer lista que eu desenhasse. Trocar tudo
            isso por uma seta é o contrário de acabamento. */}
        <div className="relative">
          <select
            id="waitlist-nationality"
            name="nationality"
            defaultValue="BR"
            disabled={isLoading}
            className={`${FIELD_BASE} cursor-pointer appearance-none border-line-strong pr-11`}
          >
            {form.countries.map((country) => (
              <option key={country.code} value={country.code} className="bg-ink-900">
                {country.label}
              </option>
            ))}
          </select>
          {/* `pointer-events-none`: o clique atravessa e abre o select, como
              atravessaria a seta nativa. */}
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2 text-muted"
          />
        </div>
      </div>

      {/* Os dois opcionais dividem uma linha a partir de `sm`: são o par de
          contato, lêem-se juntos e, empilhados, custavam 88px numa seção que
          fechava em 828 contra um alvo de 800. No celular continuam um embaixo
          do outro, porque lado a lado o campo fica estreito demais para um
          telefone com DDI. */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="waitlist-telegram" className={LABEL}>
            {form.telegram} <span className="text-faint">{form.optional}</span>
          </label>
          <input
            id="waitlist-telegram"
            name="telegram"
            type="text"
            maxLength={120}
            disabled={isLoading}
            placeholder={form.telegramPlaceholder}
            className={`${FIELD_BASE} border-line-strong`}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="waitlist-phone" className={LABEL}>
            {form.phone} <span className="text-faint">{form.optional}</span>
          </label>
          <input
            id="waitlist-phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            maxLength={120}
            disabled={isLoading}
            placeholder={form.phonePlaceholder}
            className={`${FIELD_BASE} border-line-strong`}
          />
        </div>
      </div>

      {/* A ARMADILHA. Único acréscimo visual do formulário — e visual ele não é.

          Robô de spam preenche formulário por nome de campo, e `website` é um
          nome que todo formulário de cadastro tem; é por isso que ele se chama
          assim e não `honeypot`. Quem preenche recebe 201 igual ao sucesso e
          nada é gravado (veja `HONEYPOT_FIELD` em `src/lib/waitlist-validate.ts`):
          a armadilha é a camada zero do rate limit, anterior a qualquer
          contagem, porque um robô barrado por ela não deve gastar cota de
          ninguém — nem receber resposta diferente, ou aprende a diferença.

          Esconder bem é o trabalho todo. As três coisas juntas:

          - `aria-hidden` no embrulho tira o par rótulo/campo da árvore de
            acessibilidade: leitor de tela não anuncia um campo que não existe
            para o visitante.
          - `tabIndex={-1}` tira do caminho do Tab, senão quem navega por teclado
            pararia num campo invisível entre o telefone e o botão.
          - fora da tela (`-left-[9999px]`) e não `display:none` nem
            `visibility:hidden`: os dois são o primeiro sinal que um robô
            procura para ignorar o campo. Um `h-px w-px` com `overflow-hidden`
            ocupa o lugar de nada no fluxo e, para quem lê o HTML, é um campo
            comum.

          `autoComplete="off"` é para o navegador: sem ele, o gerenciador de
          senhas pode preencher o campo sozinho e reprovar um visitante de
          verdade. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="waitlist-website">Site</label>
        <input
          id="waitlist-website"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          defaultValue=""
        />
      </div>

      {/* Par de fecho: o botão e, ao lado, o link de texto. O ícone `Send` e o
          `Loader2` girando saíram — enviando, o que informa é o rótulo
          ("Enviando…"), e a seta do botão é a do `CtaButton`. */}
      <div className="mt-2 flex flex-wrap items-center gap-6">
        <CtaButton type="submit" loading={isLoading}>
          {isLoading ? form.sending : form.submit}
        </CtaButton>

        {TELEGRAM_URL && (
          <TextLink href={TELEGRAM_URL} external>
            {cta.telegramLink}
          </TextLink>
        )}
      </div>

      <p aria-live="polite" className="min-h-4 text-[13px] font-medium text-red-400">
        {status === "error" ? waitlistMessage(form.errors, errorCode) : ""}
      </p>

      <p className="text-[13px] text-faint">{form.disclaimer}</p>
    </form>
  );
}
