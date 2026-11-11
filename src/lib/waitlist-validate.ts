/**
 * O corpo do cadastro: ler, normalizar, validar. Uma funcao pura.
 *
 * Isto morava dentro de `POST /api/waitlist`, e enquanto morava la a unica
 * forma de provar "corpo de 5 kB responde 413" era montar um `Request`, chamar
 * a rota e abrir a resposta — um teste de integracao para uma regra de duas
 * linhas. Aqui entra texto e sai decisao, e a rota fica com o que e dela:
 * escolher a resposta HTTP e gravar.
 *
 * Os codigos e os status sao os mesmos de antes, propositalmente: o formulario
 * que esta no ar ja traduz cada um deles (`form.errors` em `pt.ts` e `en.ts`),
 * e mudar um codigo aqui seria quebrar um contrato publicado para ganhar nada.
 */

import { isNationality } from "./waitlist";
import {
  EMAIL_PATTERN,
  type WaitlistErrorCode,
  type WaitlistFieldErrors,
} from "./waitlist-errors";
import type { NewWaitlistEntry } from "./waitlist-store";

/** O mesmo 120 do `maxLength` dos campos do formulario. */
export const MAX_FIELD_LENGTH = 120;

/** Corpo maior que isto nao e um cadastro, e alguem testando a rota. */
export const MAX_BODY_BYTES = 4_096;

/**
 * O campo armadilha.
 *
 * `website` e nao `honeypot_nao_preencha`: o nome tem de parecer um campo de
 * verdade para o robo que preenche formulario por nome de campo cair nele.
 * Gente nunca preenche porque gente nunca ve — ele esta fora da arvore de
 * acessibilidade e fora da tela (veja `WaitlistForm`).
 */
export const HONEYPOT_FIELD = "website";

export type ParsedWaitlistBody =
  | {
      ok: true;
      entry: NewWaitlistEntry;
      /** `true` = a armadilha foi preenchida. A rota responde 201 e nao grava. */
      honeypot: boolean;
    }
  | {
      ok: false;
      code: WaitlistErrorCode;
      status: number;
      /** So em `invalid_fields`: um codigo por campo reprovado. */
      fields?: WaitlistFieldErrors;
    };

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parseWaitlistBody(raw: string): ParsedWaitlistBody {
  /* O tamanho e conferido sobre o texto que realmente chegou, e nao sobre o
     `Content-Length`, que ninguem e obrigado a mandar nem a mandar certo. */
  if (raw.length > MAX_BODY_BYTES) {
    return { ok: false, code: "too_large", status: 413 };
  }

  let payload: Record<string, unknown>;

  try {
    payload = JSON.parse(raw);
    if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("corpo nao e um objeto");
    }
  } catch {
    return { ok: false, code: "unreadable_body", status: 400 };
  }

  const name = asTrimmedString(payload.name);
  const email = asTrimmedString(payload.email).toLowerCase();
  const telegram = asTrimmedString(payload.telegram).replace(/^@/, "");
  const nationality = asTrimmedString(payload.nationality);
  const phone = asTrimmedString(payload.phone);

  const entry: NewWaitlistEntry = {
    name,
    email,
    telegram: telegram || undefined,
    nationality: isNationality(nationality) ? nationality : undefined,
    phone: phone || undefined,
  };

  /* A armadilha e decidida ANTES de qualquer validacao, e isso e o ponto dela.
     Um robo que preenche `website` costuma preencher o resto errado; se ele
     recebesse 400 aqui, aprenderia qual envio e aceito e qual nao e, e bastaria
     variar os campos ate achar o que passa. Respondendo 201 para tudo o que vem
     com a armadilha, ele nao distingue sucesso de recusa — e por isso nenhuma
     outra regra tem o direito de falar antes desta. */
  if (asTrimmedString(payload[HONEYPOT_FIELD]) !== "") {
    return { ok: true, entry, honeypot: true };
  }

  if (
    name.length > MAX_FIELD_LENGTH ||
    email.length > MAX_FIELD_LENGTH ||
    telegram.length > MAX_FIELD_LENGTH ||
    nationality.length > MAX_FIELD_LENGTH ||
    phone.length > MAX_FIELD_LENGTH
  ) {
    /* Pelo formulario isto nao acontece: os quatro campos de texto tem
       `maxLength` de 120 e a nacionalidade e um `select` de codigos de duas
       letras. Quem chega aqui esta mandando POST na mao — e recebe um codigo,
       nao uma aula sobre o limite. */
    return { ok: false, code: "field_too_long", status: 400 };
  }

  /* As duas primeiras regras sao as mesmas que o formulario aplica antes de
     mandar o POST — a de e-mail e literalmente a mesma expressao, importada,
     para nao haver duas. A repeticao nao e desperdicio: a validacao do cliente
     existe para poupar a ida a rede, nao para proteger a rota, e quem chega por
     `curl` nao passou por ela. */
  const fields: WaitlistFieldErrors = {};
  if (name.length < 2) {
    fields.name = "name_missing";
  }
  if (!EMAIL_PATTERN.test(email)) {
    fields.email = "email_invalid";
  }
  /* Nacionalidade segue opcional — POST sem o campo passa, como antes —, mas e
     uma lista fechada: aceitar qualquer texto de ate 120 caracteres era deixar
     o campo do lead valer o que o remetente quisesse. */
  if (nationality !== "" && !isNationality(nationality)) {
    fields.nationality = "nationality_invalid";
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, code: "invalid_fields", status: 400, fields };
  }

  return { ok: true, entry, honeypot: false };
}
