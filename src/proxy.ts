/**
 * O porteiro da area do administrador.
 *
 * `proxy.ts` e a convencao desta versao do Next: o antigo `middleware.ts` esta
 * deprecado e foi renomeado (o arquivo mora ao lado de `app/`, aqui dentro de
 * `src/`). Roda antes de a rota ser renderizada, no runtime do Node.
 *
 * O que ele faz, e so isto:
 *  - devolve 401/503 em JSON para `/api/admin/*` sem sessao ou sem configuracao;
 *  - redireciona `/admin/*` sem sessao para o login, guardando o destino;
 *  - tira de `/admin/login` quem JA tem sessao;
 *  - poe `X-Robots-Tag: noindex, nofollow` em TODA resposta da area, inclusive
 *    nas que passam adiante — a area nao tem nada que deva ser indexado, e o
 *    `robots.txt` e um pedido, nao uma garantia.
 *
 * O que ele NAO faz: ser a unica barreira. Ele confere assinatura e validade do
 * cookie, nada mais; quem le o banco revalida pela DAL (`requireAdmin`), como
 * manda o guia de seguranca desta versao — Server Actions nao sao rotas
 * proprias e um matcher editado tira a cobertura daqui sem avisar.
 *
 * Sem `ADMIN_PASSWORD`/`ADMIN_SESSION_SECRET` as PAGINAS passam adiante de
 * proposito: nao ha sessao possivel, e quem explica o que falta e a propria
 * pagina (`AdminUnconfigured`). O proxy nao sabe renderizar instrucao; a API,
 * que nao tem tela, responde 503 aqui mesmo.
 */

import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, getAdminConfig, safeAdminPath } from "@/lib/admin/config";
import { verifySessionToken } from "@/lib/admin/session";

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};

const ROBOTS = "noindex, nofollow";

function passar() {
  return NextResponse.next({ headers: { "X-Robots-Tag": ROBOTS } });
}

function json(body: unknown, status: number) {
  return Response.json(body, {
    status,
    headers: { "X-Robots-Tag": ROBOTS, "Cache-Control": "no-store" },
  });
}

function redirecionar(url: URL) {
  /* 307 e nao 302: preserva o metodo. Um POST de Server Action que perdeu a
     sessao tem de chegar ao login como POST para falhar de forma previsivel, em
     vez de virar um GET que "deu certo". */
  const response = NextResponse.redirect(url, 307);
  response.headers.set("X-Robots-Tag", ROBOTS);
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/admin");
  const isLogin = pathname === "/admin/login" || pathname.startsWith("/admin/login/");

  const admin = getAdminConfig();
  if (!admin) {
    return isApi ? json({ code: "admin_unconfigured" }, 503) : passar();
  }

  const token = request.cookies.get(ADMIN_COOKIE)?.value;
  const session = token ? await verifySessionToken(admin.secret, token) : null;
  const autenticado = session?.valid === true;

  if (isLogin) {
    if (!autenticado) return passar();
    /* Ja entrou: a tela de login nao tem o que oferecer. O `?next=` e filtrado
       por `safeAdminPath` — sem isso, `/admin/login?next=//evil.com` faria a
       nossa propria tela empurrar quem acabou de autenticar para fora. */
    const destino = safeAdminPath(request.nextUrl.searchParams.get("next"));
    return redirecionar(new URL(destino, request.url));
  }

  if (autenticado) return passar();

  if (isApi) return json({ code: "unauthorized" }, 401);

  const url = new URL("/admin/login", request.url);
  /* O destino viaja na URL para o login devolver a pessoa onde ela estava. */
  url.searchParams.set("next", pathname);
  return redirecionar(url);
}
