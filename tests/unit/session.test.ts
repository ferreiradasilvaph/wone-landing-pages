import { describe, expect, it } from "vitest";
import { SESSION_TTL_MS } from "@/lib/admin/config";
import {
  createSessionToken,
  sessionCookieOptions,
  verifySessionToken,
} from "@/lib/admin/session";

/**
 * O token de sessao do administrador.
 *
 * Este arquivo e o que separa "sessao assinada" de "cookie com data dentro". O
 * que ele prova nao e que o caminho felix funciona (isso o e2e tambem mostra),
 * e sim que cada forma de falsificacao conhecida e recusada COM O MOTIVO CERTO:
 * payload reescrito, assinatura trocada, outro secret, versao diferente, prazo
 * vencido. Um `verify` que devolvesse `false` para tudo passaria em metade dos
 * testes abaixo e esconderia um bug de categoria.
 */

const SECRET = "x".repeat(48);
const AGORA = 1_762_000_000_000;

function parts(token: string) {
  const [body, signature] = token.split(".");
  return { body, signature };
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64url(value: unknown) {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

/** Assina como o modulo assina: e assim que se monta um token "legitimo" com
    conteudo escolhido a mao (outra versao, payload sem prazo). */
async function assinar(secret: string, body: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return toBase64Url(new Uint8Array(bytes));
}

describe("createSessionToken", () => {
  it("devolve duas partes em base64url", async () => {
    const token = await createSessionToken(SECRET, AGORA);
    expect(token.split(".")).toHaveLength(2);
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it("expira em 12 h a partir de `now`", async () => {
    const token = await createSessionToken(SECRET, AGORA);
    const resultado = await verifySessionToken(SECRET, token, AGORA);
    expect(resultado).toEqual({ valid: true, exp: AGORA + SESSION_TTL_MS });
  });

  it("muda a cada instante: dois tokens do mesmo secret nao sao iguais", async () => {
    const a = await createSessionToken(SECRET, AGORA);
    const b = await createSessionToken(SECRET, AGORA + 1);
    expect(a).not.toBe(b);
  });
});

describe("verifySessionToken", () => {
  it("aceita o token dentro da validade", async () => {
    const token = await createSessionToken(SECRET, AGORA);
    const quase = AGORA + SESSION_TTL_MS - 1;
    expect(await verifySessionToken(SECRET, token, quase)).toEqual({
      valid: true,
      exp: AGORA + SESSION_TTL_MS,
    });
  });

  it("recusa no instante exato da expiracao", async () => {
    const token = await createSessionToken(SECRET, AGORA);
    expect(await verifySessionToken(SECRET, token, AGORA + SESSION_TTL_MS)).toEqual({
      valid: false,
      reason: "expired",
    });
  });

  it("recusa depois de expirado", async () => {
    const token = await createSessionToken(SECRET, AGORA);
    const resultado = await verifySessionToken(SECRET, token, AGORA + SESSION_TTL_MS + 60_000);
    expect(resultado).toEqual({ valid: false, reason: "expired" });
  });

  it("recusa payload adulterado: a assinatura nao cobre o prazo novo", async () => {
    const token = await createSessionToken(SECRET, AGORA);
    const { signature } = parts(token);
    /* O ataque obvio: esticar o `exp` para dez anos e reusar a assinatura. */
    const esticado = base64url({ v: 1, iat: AGORA, exp: AGORA + 10 * 365 * 86_400_000 });
    const resultado = await verifySessionToken(SECRET, `${esticado}.${signature}`, AGORA);
    expect(resultado).toEqual({ valid: false, reason: "signature" });
  });

  it("recusa assinatura adulterada", async () => {
    const token = await createSessionToken(SECRET, AGORA);
    const { body, signature } = parts(token);
    /* O PRIMEIRO caractere, nao o ultimo: 32 bytes em base64url cabem em 43
       caracteres com 2 bits sobrando no fim, e trocar o ultimo caractere por um
       vizinho pode mexer so nesses bits — os bytes decodificados sairiam
       identicos e o teste passaria sem ter adulterado nada. */
    const trocado = (signature.startsWith("A") ? "B" : "A") + signature.slice(1);
    const resultado = await verifySessionToken(SECRET, `${body}.${trocado}`, AGORA);
    expect(resultado).toEqual({ valid: false, reason: "signature" });
  });

  it("recusa token assinado com outro secret", async () => {
    const token = await createSessionToken("y".repeat(48), AGORA);
    const resultado = await verifySessionToken(SECRET, token, AGORA);
    expect(resultado).toEqual({ valid: false, reason: "signature" });
  });

  it("recusa outra versao do formato, mesmo bem assinada", async () => {
    /* Assinado com o secret certo: so a versao e outra. Isto e o que impede um
       token antigo de continuar valendo quando o formato mudar. */
    const body = base64url({ v: 2, iat: AGORA, exp: AGORA + SESSION_TTL_MS });
    const signature = await assinar(SECRET, body);

    const resultado = await verifySessionToken(SECRET, `${body}.${signature}`, AGORA);
    expect(resultado).toEqual({ valid: false, reason: "version" });
  });

  it.each([
    ["vazio", ""],
    ["sem ponto", "abcdef"],
    ["com dois pontos", "a.b.c"],
    ["payload fora do alfabeto", "nao!base64.AAAA"],
    ["so o ponto", "."],
  ])("recusa token malformado (%s)", async (_rotulo, token) => {
    expect(await verifySessionToken(SECRET, token, AGORA)).toEqual({
      valid: false,
      reason: "malformed",
    });
  });

  it("recusa payload que nao e o JSON esperado", async () => {
    /* Base64url valido, assinatura valida, conteudo sem `iat`/`exp`: tem de
       cair em `malformed`, nunca em "valido com campos faltando". */
    const body = base64url({ v: 1, quem: "eu" });
    const signature = await assinar(SECRET, body);

    expect(await verifySessionToken(SECRET, `${body}.${signature}`, AGORA)).toEqual({
      valid: false,
      reason: "malformed",
    });
  });

  it("recusa quando falta o secret", async () => {
    const token = await createSessionToken(SECRET, AGORA);
    expect(await verifySessionToken("", token, AGORA)).toEqual({
      valid: false,
      reason: "malformed",
    });
  });
});

describe("sessionCookieOptions", () => {
  it("fecha o cookie para script e para outro site", () => {
    expect(sessionCookieOptions(true)).toEqual({
      httpOnly: true,
      sameSite: "strict",
      secure: true,
      path: "/",
      maxAge: SESSION_TTL_MS / 1000,
    });
  });

  it("deixa `secure` de fora quando pedido (login em http://localhost)", () => {
    expect(sessionCookieOptions(false).secure).toBe(false);
  });
});
