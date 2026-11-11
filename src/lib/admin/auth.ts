/**
 * A DAL da area do administrador: o unico lugar que decide se alguem entra.
 *
 * O `src/proxy.ts` tambem confere a sessao, e isso NAO torna este modulo
 * redundante — e o contrario. O guia de seguranca desta versao do Next diz, com
 * todas as letras, que o proxy e uma checagem otimista e nao a barreira: Server
 * Actions nao sao rotas proprias (viajam como POST para a rota onde foram
 * usadas), um matcher editado ou uma acao movida de arquivo tiram a cobertura
 * do proxy sem avisar ninguem. Entao toda pagina, acao e rota da area comeca
 * chamando daqui.
 *
 * Divisao de trabalho:
 *  - `requireAdminFromHeaders(headers)` e a forma pura, para rotas: recebe os
 *    cabecalhos e devolve um veredito, sem saber de `next/headers`.
 *  - `requireAdmin()` e a forma das paginas e acoes: le o contexto da
 *    requisicao e, se nao houver sessao, redireciona para o login.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { adminLoginPolicy, clientAddress, type Policy } from "@/lib/rate-limit";
import { ADMIN_COOKIE, getAdminConfig, safeAdminPath } from "./config";
import { createSessionToken, sessionCookieOptions, verifySessionToken } from "./session";

/**
 * Senha conferida em tempo constante.
 *
 * O SHA-256 dos dois lados nao e "guardar a senha com hash" (ela esta em
 * variavel de ambiente, em claro): e o que da aos dois vetores o MESMO tamanho,
 * 32 bytes, porque `timingSafeEqual` lanca quando os tamanhos diferem — e a
 * excecao, apanhada ou nao, ja denunciaria o tamanho da senha certa. Com o
 * hash, uma senha de 3 e uma de 300 caracteres levam o mesmo tempo e chegam ao
 * mesmo ponto.
 */
export function verifyPassword(candidate: string, expected: string): boolean {
  const a = createHash("sha256").update(String(candidate), "utf8").digest();
  const b = createHash("sha256").update(String(expected), "utf8").digest();
  return timingSafeEqual(a, b);
}

/** Le o cookie da sessao de um cabecalho `Cookie` cru. */
export function readSessionFromCookieHeader(cookieHeader: string | null, secret: string) {
  const token = cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${ADMIN_COOKIE}=`))
    ?.slice(ADMIN_COOKIE.length + 1);

  if (!token) {
    return Promise.resolve({ valid: false as const, reason: "malformed" as const });
  }
  /* `decodeURIComponent` porque quem escreve o cookie e o `cookies()` do Next,
     que escapa o valor; o token e base64url e nao tem o que escapar, mas
     depender disso seria depender de um detalhe de outra biblioteca. */
  return verifySessionToken(secret, decodeURIComponent(token));
}

export type AdminGate = "ok" | "unconfigured" | "unauthorized";

/**
 * O veredito para as rotas: `unconfigured` vira 503, `unauthorized` vira 401,
 * `ok` segue. Nao redireciona e nao lanca — rota responde JSON, nao HTML.
 */
export async function requireAdminFromHeaders(requestHeaders: Headers): Promise<AdminGate> {
  const config = getAdminConfig();
  if (!config) return "unconfigured";

  const session = await readSessionFromCookieHeader(
    requestHeaders.get("cookie"),
    config.secret,
  );
  return session.valid ? "ok" : "unauthorized";
}

/**
 * O veredito para paginas e Server Actions.
 *
 * Sem sessao, redireciona para o login — e `redirect()` lanca, entao nada
 * depois desta chamada roda. Devolve `unconfigured` em vez de redirecionar
 * quando faltam as variaveis: a pagina mostra o que precisa ser definido
 * (`AdminUnconfigured`), que e informacao util para quem administra, enquanto
 * um laco de redirecionamentos para o login nao seria.
 */
export async function requireAdmin(): Promise<"ok" | "unconfigured"> {
  const config = getAdminConfig();
  if (!config) return "unconfigured";

  const store = await cookies();
  const token = store.get(ADMIN_COOKIE)?.value;
  const session = token
    ? await verifySessionToken(config.secret, token)
    : ({ valid: false } as const);

  if (!session.valid) redirect("/admin/login");
  return "ok";
}

export type LoginDecision =
  | { ok: true }
  | { ok: false; reason: "wrong" | "limited"; retryAfterSeconds?: number };

export type LoginResult =
  | { ok: true }
  | { ok: false; reason: "wrong" | "limited" | "unconfigured"; retryAfterSeconds?: number };

/**
 * A decisao do login, sem cookie, sem ambiente, sem relogio proprio — da para
 * testar inteira.
 *
 * A ordem importa, e e esta: PRIMEIRO `peek` da politica, DEPOIS a senha. Ao
 * contrario, quem esta bloqueado ainda teria o seu palpite conferido, e o
 * bloqueio deixaria de ser bloqueio.
 *
 * Quem consome cota e so a tentativa ERRADA (`consume` depois de reprovar).
 * Senha certa nao gasta nada: do contrario, o administrador que entra e sai
 * cinco vezes num dia de trabalho se trancaria para fora sozinho.
 */
export function decideLogin({
  password,
  expected,
  ip,
  policy,
}: {
  password: string;
  expected: string;
  ip: string;
  policy: Policy;
}): LoginDecision {
  const keys = { ip, global: "admin-login" };

  const decision = policy.peek(keys);
  if (!decision.allowed) {
    return { ok: false, reason: "limited", retryAfterSeconds: decision.retryAfterSeconds };
  }

  if (!verifyPassword(password, expected)) {
    policy.consume(keys);
    return { ok: false, reason: "wrong" };
  }

  return { ok: true };
}

/** Conferido o palpite, escreve o cookie. Quem redireciona e a acao. */
export async function loginWithPassword(password: string, ip: string): Promise<LoginResult> {
  const config = getAdminConfig();
  if (!config) return { ok: false, reason: "unconfigured" };

  const decision = decideLogin({
    password,
    expected: config.password,
    ip,
    policy: adminLoginPolicy,
  });
  if (!decision.ok) return decision;

  const store = await cookies();
  store.set(
    ADMIN_COOKIE,
    await createSessionToken(config.secret),
    /* `secure` so em producao: em `http://localhost` o navegador descarta
       cookie `secure` sem dizer nada, e o login local nunca completaria. */
    sessionCookieOptions(process.env.NODE_ENV === "production"),
  );
  return { ok: true };
}

/** Apaga o cookie. Sessao sem estado: apagar o cookie E o logout. */
export async function logout(): Promise<void> {
  const store = await cookies();
  store.delete(ADMIN_COOKIE);
}

/**
 * O endereco de quem esta pedindo, para a politica do login.
 *
 * `clientAddress` (Pacote A) recebe um `Request` porque a rota publica tem um;
 * numa Server Action so existem os cabecalhos. Em vez de repetir aqui a
 * precedencia `cf-connecting-ip` > primeiro `x-forwarded-for` — que e
 * exatamente o tipo de regra que se corrige num lugar e se esquece no outro —,
 * embrulhamos os cabecalhos num `Request` descartavel. A URL nao e usada por
 * ninguem.
 */
export async function requestAddress(): Promise<string> {
  const requestHeaders = await headers();
  return clientAddress(new Request("http://admin.local/", { headers: requestHeaders }));
}

/** Reexportado para as acoes e paginas nao importarem `config` so por isto. */
export { safeAdminPath };
