/**
 * Os filtros da fila, lidos da URL — uma vez, para a pagina e para a rota JSON.
 *
 * A tela do administrador e `GET /api/admin/waitlist` mostram a MESMA lista com
 * os MESMOS filtros. Se cada uma interpretasse `?status=`, `?q=` e `?page=` do
 * seu jeito, bastaria um ajuste num lado para a rota passar a responder outra
 * coisa que a tela — e ninguem notaria, porque as duas continuariam
 * respondendo.
 *
 * `status=all` (ou ausente) significa sem filtro. Valor desconhecido NAO e erro:
 * cai em "tudo", porque link quebrado ou colado pela metade e caso comum e uma
 * tela de erro para isso nao ajuda quem administra.
 */

import {
  DEFAULT_PAGE_SIZE,
  isWaitlistStatus,
  MAX_PAGE_SIZE,
  type WaitlistQuery,
  type WaitlistStatus,
} from "@/lib/waitlist-store";

/** O filtro como ele aparece na URL e nos links da tela. */
export type StatusFilter = WaitlistStatus | "all";

export type AdminQuery = Required<Pick<WaitlistQuery, "page" | "pageSize">> & {
  status: StatusFilter;
  search: string;
};

function first(value: string | string[] | undefined | null): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

/**
 * Aceita os dois formatos em que os filtros chegam: o `searchParams` de uma
 * pagina (objeto) e o `URLSearchParams` de uma rota.
 */
export function parseAdminQuery(
  input: URLSearchParams | Record<string, string | string[] | undefined>,
): AdminQuery {
  const read = (key: string) =>
    input instanceof URLSearchParams ? (input.get(key) ?? "") : first(input[key]);

  const rawStatus = read("status");
  const status: StatusFilter = isWaitlistStatus(rawStatus) ? rawStatus : "all";

  const search = read("q").trim().slice(0, 120);

  const rawPage = Number.parseInt(read("page"), 10);
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const rawSize = Number.parseInt(read("pageSize"), 10);
  const pageSize =
    Number.isInteger(rawSize) && rawSize > 0
      ? Math.min(rawSize, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;

  return { status, search, page, pageSize };
}

/** O mesmo filtro no formato que o store entende (`all` deixa de existir). */
export function toStoreQuery(query: AdminQuery): WaitlistQuery {
  return {
    status: query.status === "all" ? undefined : query.status,
    search: query.search || undefined,
    page: query.page,
    pageSize: query.pageSize,
  };
}

/** Monta o endereco da tela preservando os filtros atuais. */
export function adminHref(query: AdminQuery, changes: Partial<AdminQuery> = {}): string {
  const next = { ...query, ...changes };
  const params = new URLSearchParams();
  if (next.status !== "all") params.set("status", next.status);
  if (next.search) params.set("q", next.search);
  if (next.page > 1) params.set("page", String(next.page));
  const qs = params.toString();
  return qs ? `/admin?${qs}` : "/admin";
}
