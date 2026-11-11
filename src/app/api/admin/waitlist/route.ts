import type { NextRequest } from "next/server";
import { requireAdminFromHeaders } from "@/lib/admin/auth";
import { parseAdminQuery, toStoreQuery } from "@/lib/admin/query";
import { getWaitlistStore } from "@/lib/waitlist-store";
/* Efeito colateral: registra a fabrica do store de producao (SQLite). */
import "@/lib/waitlist-sqlite";

/**
 * `GET /api/admin/waitlist` — a mesma fila da tela, em JSON.
 *
 * Existe para quem precisa dos dados fora do navegador (um script de convite,
 * uma planilha que puxa sozinha) sem ter de raspar HTML. Os filtros sao os
 * mesmos da tela, lidos pelo mesmo `parseAdminQuery`, para as duas nunca
 * discordarem sobre o que `?status=` significa.
 *
 * A autorizacao e conferida AQUI, com os cabecalhos desta requisicao, e nao se
 * apoia no proxy: rota e Server Action podem perder a cobertura do matcher sem
 * nenhum sinal, e o guia de seguranca desta versao do Next e explicito em pedir
 * a checagem junto da fonte de dados.
 */
export async function GET(request: NextRequest) {
  const gate = await requireAdminFromHeaders(request.headers);
  if (gate === "unconfigured") {
    return Response.json({ code: "admin_unconfigured" }, { status: 503 });
  }
  if (gate === "unauthorized") {
    return Response.json({ code: "unauthorized" }, { status: 401 });
  }

  const query = parseAdminQuery(request.nextUrl.searchParams);
  const store = getWaitlistStore();
  const [page, counts] = await Promise.all([
    store.list(toStoreQuery(query)),
    store.counts(),
  ]);

  return Response.json(
    { items: page.items, total: page.total, page: page.page, pageSize: page.pageSize, counts },
    {
      headers: {
        /* Dado pessoal de quem se cadastrou nao fica em cache de ninguem — nem
           do navegador, nem do Cloudflare que esta na frente do container. */
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
}
