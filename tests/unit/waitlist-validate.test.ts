/**
 * A leitura do corpo do cadastro, agora fora da rota.
 *
 * Era um bloco de 60 linhas dentro do `POST`, e para testar "corpo de 5 kB
 * responde 413" era preciso montar `Request`, chamar a rota e ler a resposta —
 * o que testa a rota, nao a regra. Separada, a regra e uma funcao pura: entra
 * texto, sai decisao.
 */
import { describe, expect, it } from "vitest";
import {
  HONEYPOT_FIELD,
  MAX_BODY_BYTES,
  MAX_FIELD_LENGTH,
  parseWaitlistBody,
} from "@/lib/waitlist-validate";

const valido = {
  name: "Ana Souza",
  email: "ana@exemplo.com",
  telegram: "@anasouza",
  nationality: "BR",
  phone: "+55 11 90000-0000",
};

function parse(body: unknown) {
  return parseWaitlistBody(typeof body === "string" ? body : JSON.stringify(body));
}

describe("parseWaitlistBody", () => {
  it("aceita o cadastro completo e normaliza o que a rota gravaria", () => {
    const result = parse({
      ...valido,
      name: "  Ana Souza  ",
      email: "  ANA@Exemplo.COM ",
    });

    expect(result).toEqual({
      ok: true,
      honeypot: false,
      entry: {
        name: "Ana Souza",
        email: "ana@exemplo.com",
        /* O `@` que o visitante digita no usuario do Telegram sai: o que se
           guarda e o identificador, nao a mencao. */
        telegram: "anasouza",
        nationality: "BR",
        phone: "+55 11 90000-0000",
      },
    });
  });

  it("os opcionais vazios saem como ausentes", () => {
    const result = parse({ name: "Ana", email: "ana@exemplo.com", telegram: "  ", phone: "" });

    expect(result).toMatchObject({
      ok: true,
      entry: { telegram: undefined, nationality: undefined, phone: undefined },
    });
  });

  it("campo que nao e string conta como vazio, nao como erro de tipo", () => {
    const result = parse({ name: "Ana", email: "ana@exemplo.com", telegram: 42, phone: null });

    expect(result).toMatchObject({ ok: true, entry: { telegram: undefined } });
  });

  it("corpo maior que o teto: `too_large`, 413", () => {
    const gordo = JSON.stringify({ ...valido, phone: "9".repeat(MAX_BODY_BYTES) });

    expect(parseWaitlistBody(gordo)).toEqual({
      ok: false,
      code: "too_large",
      status: 413,
    });
    expect(MAX_BODY_BYTES).toBe(4_096);
  });

  it("o que nao e objeto JSON: `unreadable_body`, 400", () => {
    for (const corpo of ["", "nao e json", "[]", "null", '"texto"', "12"]) {
      expect(parseWaitlistBody(corpo)).toEqual({
        ok: false,
        code: "unreadable_body",
        status: 400,
      });
    }
  });

  it("campo acima de 120 caracteres: `field_too_long`, 400", () => {
    expect(MAX_FIELD_LENGTH).toBe(120);

    const limite = "a".repeat(MAX_FIELD_LENGTH);
    expect(parse({ name: limite, email: "ana@exemplo.com" })).toMatchObject({ ok: true });

    for (const campo of ["name", "email", "telegram", "nationality", "phone"]) {
      expect(parse({ ...valido, [campo]: "a".repeat(MAX_FIELD_LENGTH + 1) })).toEqual({
        ok: false,
        code: "field_too_long",
        status: 400,
      });
    }
  });

  it("campos reprovados: `invalid_fields`, 400, com um codigo por campo", () => {
    expect(parse({ name: "A", email: "sem-arroba", nationality: "ZZ" })).toEqual({
      ok: false,
      code: "invalid_fields",
      status: 400,
      fields: {
        name: "name_missing",
        email: "email_invalid",
        nationality: "nationality_invalid",
      },
    });
  });

  it("nacionalidade ausente continua valendo; fora da lista, nao", () => {
    expect(parse({ name: "Ana", email: "ana@exemplo.com" })).toMatchObject({ ok: true });
    expect(parse({ name: "Ana", email: "ana@exemplo.com", nationality: "" })).toMatchObject(
      { ok: true },
    );
    expect(
      parse({ name: "Ana", email: "ana@exemplo.com", nationality: "br" }),
    ).toMatchObject({ fields: { nationality: "nationality_invalid" } });
  });

  it("armadilha preenchida: passa como armadilha, sem exigir validade", () => {
    const result = parse({ ...valido, [HONEYPOT_FIELD]: "https://spam.example" });
    expect(result).toMatchObject({ ok: true, honeypot: true });

    /* O robo que preenche a armadilha costuma preencher tudo errado tambem; se
       a validacao viesse antes, ele receberia 400 e aprenderia a diferenca
       entre um envio aceito e um recusado — que e exatamente o que a armadilha
       existe para esconder. */
    const lixo = parse({ name: "", email: "x", [HONEYPOT_FIELD]: "a" });
    expect(lixo).toMatchObject({ ok: true, honeypot: true });
  });

  it("armadilha so com espaco nao conta: campo em branco e o normal", () => {
    expect(parse({ ...valido, [HONEYPOT_FIELD]: "   " })).toMatchObject({
      honeypot: false,
    });
    expect(parse({ ...valido, [HONEYPOT_FIELD]: "" })).toMatchObject({ honeypot: false });
  });

  it("a armadilha nao escapa do teto do corpo", () => {
    const gordo = JSON.stringify({ ...valido, [HONEYPOT_FIELD]: "a".repeat(MAX_BODY_BYTES) });
    expect(parseWaitlistBody(gordo)).toMatchObject({ code: "too_large" });
  });
});
