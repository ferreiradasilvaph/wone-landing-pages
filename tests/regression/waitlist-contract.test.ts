/**
 * O contrato que ja existia e nao pode quebrar.
 *
 * Nada aqui testa comportamento novo: sao as travas das decisoes tomadas antes
 * deste pacote. A rota devolve CODIGO e o dicionario escolhe a frase; a lista de
 * nacionalidades e uma e os dois dicionarios a traduzem; o `EMAIL_PATTERN` e o
 * mesmo dos dois lados; codigo desconhecido cai em `unknown`. Cada uma dessas
 * frases ja foi um defeito de verdade — o erro em portugues no site em ingles
 * esta no comentario de `waitlist-errors.ts`.
 */
import { describe, expect, it } from "vitest";
import {
  EMAIL_PATTERN,
  waitlistMessage,
  WAITLIST_ERROR_CODES,
  WAITLIST_FIELD_ERROR_CODES,
  type WaitlistMessages,
} from "@/lib/waitlist-errors";
import { MAX_FIELD_LENGTH } from "@/lib/waitlist-validate";
import { NATIONALITIES } from "@/lib/waitlist";
import { pt } from "@/i18n/pt";
import { en } from "@/i18n/en";

const dicionarios = { pt: pt.form, en: en.form };

describe("paridade pt/en de `form.errors`", () => {
  const codigos = [...WAITLIST_ERROR_CODES, ...WAITLIST_FIELD_ERROR_CODES];

  for (const [idioma, form] of Object.entries(dicionarios)) {
    it(`${idioma} tem frase para todos os ${codigos.length} codigos`, () => {
      for (const code of codigos) {
        const frase = (form.errors as WaitlistMessages)[code];
        expect(frase, `falta ${code} em ${idioma}`).toBeTruthy();
        expect(frase.trim()).not.toBe("");
      }
    });

    it(`${idioma} nao tem frase sobrando em \`errors\``, () => {
      /* O outro sentido: chave no dicionario que nao e codigo de ninguem e
         frase morta — alguem renomeou um codigo e esqueceu a antiga aqui. */
      expect(Object.keys(form.errors).sort()).toEqual([...codigos].sort());
    });
  }

  it("os dois dicionarios tem exatamente as mesmas chaves", () => {
    expect(Object.keys(pt.form.errors).sort()).toEqual(
      Object.keys(en.form.errors).sort(),
    );
  });

  it("as frases dos dois idiomas sao diferentes entre si", () => {
    /* Trava contra o copiar-e-colar: uma chave nova em `en.ts` com a frase em
       portugues passaria por todos os testes acima. */
    for (const code of codigos) {
      expect(
        (pt.form.errors as WaitlistMessages)[code],
        `${code} esta igual nos dois idiomas`,
      ).not.toBe((en.form.errors as WaitlistMessages)[code]);
    }
  });
});

describe("`NATIONALITIES` x `form.countries`", () => {
  for (const [idioma, form] of Object.entries(dicionarios)) {
    it(`${idioma} traduz exatamente a lista, na mesma ordem`, () => {
      /* A ordem importa: e dela que o `select` do formulario monta as opcoes, e
         "Brasil" primeiro nao e alfabetico, e escolha. */
      expect(form.countries.map((country) => country.code)).toEqual([
        ...NATIONALITIES,
      ]);
    });

    it(`${idioma} tem rotulo em todas as nacionalidades`, () => {
      for (const country of form.countries) {
        expect(country.label.trim(), `rotulo vazio em ${country.code}`).not.toBe("");
      }
    });
  }
});

describe("EMAIL_PATTERN", () => {
  it("aceita o que e endereco", () => {
    for (const email of [
      "ana@exemplo.com",
      "ana.souza@exemplo.com.br",
      "ana+lista@exemplo.io",
      "a@b.co",
      "ana_souza@sub.dominio.org",
    ]) {
      expect(EMAIL_PATTERN.test(email), email).toBe(true);
    }
  });

  it("recusa o que claramente nao e", () => {
    for (const email of [
      "",
      "ana",
      "ana@",
      "@exemplo.com",
      "ana@exemplo",
      "ana@exemplo.c",
      "ana souza@exemplo.com",
      "ana@exemplo .com",
      "ana@@exemplo.com",
    ]) {
      expect(EMAIL_PATTERN.test(email), email).toBe(false);
    }
  });
});

describe("waitlistMessage", () => {
  const messages = pt.form.errors as WaitlistMessages;

  it("traduz o codigo conhecido", () => {
    expect(waitlistMessage(messages, "rate_limited")).toBe(messages.rate_limited);
  });

  it("cai em `unknown` para o que nao e codigo deste build", () => {
    for (const code of ["codigo_que_nao_existe", 42, null, undefined, {}, []]) {
      expect(waitlistMessage(messages, code)).toBe(messages.unknown);
    }
  });

  it("`toString` nao passa por codigo", () => {
    /* Com `in` em vez de `hasOwnProperty`, "toString" seria "codigo valido" e a
       "mensagem" devolvida seria uma funcao herdada do prototipo. */
    expect(waitlistMessage(messages, "toString")).toBe(messages.unknown);
    expect(waitlistMessage(messages, "constructor")).toBe(messages.unknown);
    expect(waitlistMessage(messages, "__proto__")).toBe(messages.unknown);
  });
});

describe("o limite de 120 caracteres", () => {
  it("e o mesmo numero da rota e do `maxLength` dos campos", () => {
    /* O `maxLength=120` dos inputs e conferido em `waitlist-form.test.tsx`;
       aqui fica cravado o lado do servidor, que e a fonte. */
    expect(MAX_FIELD_LENGTH).toBe(120);
  });
});
