/**
 * O token de sessao do administrador: assinado, sem estado, sem banco.
 *
 * Formato: `base64url(JSON{v,iat,exp}) + "." + base64url(HMAC-SHA256)`. Nao e
 * cifrado e nao precisa ser — o que vai dentro e um numero de versao e duas
 * datas, nada sobre a pessoa. O que a assinatura garante nao e sigilo, e
 * AUTORIA: o cookie so vale se foi este servidor que o escreveu.
 *
 * Por que Web Crypto (`crypto.subtle`) e nao `node:crypto`: este modulo e lido
 * pelo `src/proxy.ts`, que roda antes das rotas, e pela DAL, que roda dentro
 * delas. `crypto.subtle` existe nos dois lugares e no navegador; `node:crypto`
 * so no servidor. Um modulo, uma implementacao, nenhum `if` de ambiente.
 *
 * `iat` nao e decoracao: ele e o que permite, no dia em que fizer falta,
 * invalidar em bloco as sessoes abertas antes de um instante (troca de senha,
 * vazamento) sem precisar de lista de revogacao.
 */

import { SESSION_TTL_MS } from "./config";

/** Versao do formato. Token de outra versao nao e aceito, nem "convertido". */
const SESSION_VERSION = 1;

type SessionPayload = { v: number; iat: number; exp: number };

export type SessionVerification =
  | { valid: true; exp: number }
  | {
      valid: false;
      /**
       * `malformed` nao parece token; `signature` nao foi este servidor que
       * assinou (ou alguem editou o payload); `expired` passou da validade;
       * `version` e de um formato que nao falamos mais.
       */
      reason: "malformed" | "signature" | "expired" | "version";
    };

/* base64url na mao, com `btoa`/`atob`: as duas existem no Node e no runtime do
   proxy, enquanto `Buffer` e so do Node. A troca de `+/` por `-_` e a queda do
   `=` sao o que faz o token caber num cookie sem escape. */
function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** `null` quando o texto nao e base64url valido — entrada de fora, sem excecao. */
function fromBase64Url(text: string): Uint8Array | null {
  if (text.length === 0 || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

const encoder = new TextEncoder();

async function sign(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return new Uint8Array(signature);
}

/**
 * Comparacao em tempo constante.
 *
 * `a === b` sobre strings desiste no primeiro byte diferente, e o tempo que ela
 * leva conta quantos bytes iniciais estavam certos. Com isso se descobre uma
 * assinatura byte a byte, sem nunca precisar adivinha-la inteira. O laco abaixo
 * acumula a diferenca com XOR e percorre o mesmo numero de bytes sempre.
 */
function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  /* O tamanho nao e segredo (e sempre 32 bytes de SHA-256), mas comparar
     vetores de tamanhos diferentes byte a byte leria fora do menor. */
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Cria o token. `now` injetavel para os testes mandarem no relogio. */
export async function createSessionToken(secret: string, now = Date.now()): Promise<string> {
  const payload: SessionPayload = {
    v: SESSION_VERSION,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = toBase64Url(await sign(secret, body));
  return `${body}.${signature}`;
}

/**
 * Confere o token. A ordem das recusas e deliberada: primeiro a FORMA, depois a
 * ASSINATURA, e so em seguida o conteudo (versao, validade). Olhar a validade
 * antes de confirmar a autoria seria decidir com base num numero que qualquer
 * um pode escrever.
 */
export async function verifySessionToken(
  secret: string,
  token: string,
  now = Date.now(),
): Promise<SessionVerification> {
  if (!secret || typeof token !== "string") return { valid: false, reason: "malformed" };

  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false, reason: "malformed" };

  const [body, signature] = parts;
  const payloadBytes = fromBase64Url(body);
  const signatureBytes = fromBase64Url(signature);
  if (!payloadBytes || !signatureBytes) return { valid: false, reason: "malformed" };

  if (!timingSafeEqualBytes(signatureBytes, await sign(secret, body))) {
    return { valid: false, reason: "signature" };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return { valid: false, reason: "malformed" };
  }

  if (!payload || typeof payload !== "object") return { valid: false, reason: "malformed" };
  const { v, iat, exp } = payload as Partial<SessionPayload>;
  if (typeof iat !== "number" || typeof exp !== "number") {
    return { valid: false, reason: "malformed" };
  }
  if (v !== SESSION_VERSION) return { valid: false, reason: "version" };
  if (now >= exp) return { valid: false, reason: "expired" };

  return { valid: true, exp };
}

/**
 * As opcoes do cookie, num lugar so — login, logout e qualquer teste usam estas.
 *
 * `sameSite: "strict"` porque a area nao e alcancada de fora: ninguem chega a
 * `/admin` por um link de outro site, e com `strict` um POST disparado de
 * terceiro dominio nao leva o cookie, o que resolve CSRF nas Server Actions sem
 * token proprio. `secure` fica por conta de quem chama: em `http://localhost` um
 * cookie `secure` simplesmente nao e guardado, e o login local nunca entraria.
 */
export function sessionCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure,
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  };
}
