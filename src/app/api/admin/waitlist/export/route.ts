import type { NextRequest } from "next/server";
import { requireAdminFromHeaders } from "@/lib/admin/auth";
import { toCsv } from "@/lib/admin/csv";
import { getWaitlistStore } from "@/lib/waitlist-store";
/* Efeito colateral: registra a fabrica do store de producao (SQLite). */
import "@/lib/waitlist-sqlite";

/**
 * `GET /api/admin/waitlist/export` — a fila inteira em CSV.
 *
 * Sem filtro e sem paginacao de proposito: exportacao e para levar a fila
 * embora (planilha, ferramenta de convite), e um CSV que obedecesse ao filtro
 * da tela produziria arquivos parciais com o mesmo nome, indistinguiveis depois
 * na pasta de downloads.
 *
 * O nome do arquivo leva a data porque o arquivo e um retrato: dois downloads
 * no mesmo dia se sobrescrevem, de dias diferentes convivem.
 */
export async function GET(request: NextRequest) {
  const gate = await requireAdminFromHeaders(request.headers);
  if (gate === "unconfigured") {
    return Response.json({ code: "admin_unconfigured" }, { status: 503 });
  }
  if (gate === "unauthorized") {
    return Response.json({ code: "unauthorized" }, { status: 401 });
  }

  const rows = await getWaitlistStore().all();
  const dia = new Date().toISOString().slice(0, 10);

  return new Response(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="wone-lista-de-espera-${dia}.csv"`,
      /* O arquivo tem nome e telefone de gente: nao fica guardado em lugar
         nenhum do caminho. */
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
