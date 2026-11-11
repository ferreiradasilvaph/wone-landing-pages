import { requireAdmin } from "@/lib/admin/auth";
import { adminHref, parseAdminQuery, toStoreQuery, type StatusFilter } from "@/lib/admin/query";
import { getWaitlistStore } from "@/lib/waitlist-store";
/* Efeito colateral: registra a fabrica do store de producao (SQLite). Sem este
   import, `getWaitlistStore()` nao tem o que devolver no servidor. */
import "@/lib/waitlist-sqlite";
import { setStatus, sair } from "./actions";
import { AdminUnconfigured } from "./_components/AdminUnconfigured";
import { StatusChip } from "./_components/StatusChip";

/**
 * A fila de espera, para quem administra.
 *
 * Tudo nesta tela e `GET` com estado na URL — filtro, busca e pagina. Nao ha
 * estado de cliente e nao ha um unico `useState`: o endereco da tela E o
 * estado, o que torna cada vista compartilhavel, recarregavel e capaz de voltar
 * no botao do navegador. Sao links e um formulario `GET`; as duas unicas coisas
 * que mudam dados sao Server Actions em formulario POST.
 *
 * A pagina e dinamica por natureza (le o cookie pela DAL), entao nao carrega
 * `export const dynamic`: nada aqui pode ser prerenderizado por acidente.
 */

/* `America/Sao_Paulo` cravado: as datas sao gravadas em UTC e quem le a tela
   trabalha no fuso do Brasil. Sem o fuso explicito, a data sairia no do
   servidor — e um container em UTC mostraria "ontem 21:30" para um cadastro de
   hoje as 18:30. */
const DATA = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

const FILTROS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "pending", label: "Aguardando convite" },
  { value: "invited", label: "Convidados" },
];

const CELULA = "px-3 py-3 align-middle text-[14px] text-cream";

const PILULA =
  "rounded-full border border-line-strong px-3.5 py-1.5 text-[13px] font-medium text-muted transition-colors hover:text-cream";

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  /* Primeiro a porta, depois o banco: nenhuma leitura acontece antes de a
     sessao ser conferida aqui dentro (sem sessao, isto redireciona e lanca). */
  const gate = await requireAdmin();
  if (gate === "unconfigured") return <AdminUnconfigured />;

  const query = parseAdminQuery(await searchParams);
  const store = getWaitlistStore();
  const [page, counts] = await Promise.all([
    store.list(toStoreQuery(query)),
    store.counts(),
  ]);

  const total = counts.pending + counts.invited;
  const ultimaPagina = Math.max(1, Math.ceil(page.total / page.pageSize));
  const primeiro = page.total === 0 ? 0 : (page.page - 1) * page.pageSize + 1;
  const ultimo = Math.min(page.page * page.pageSize, page.total);
  const filtrando = Boolean(query.search) || query.status !== "all";

  return (
    <div className="py-10">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="t-kicker mb-6">Lista de espera</p>
          <h1 className="t-h2 text-cream">Quem esta na fila.</h1>
        </div>

        <div className="flex flex-wrap items-center gap-6">
          <a
            href="/api/admin/waitlist/export"
            className="text-[14px] font-semibold text-brand underline decoration-1 decoration-brand/40 underline-offset-[6px] transition-colors hover:text-brand-soft"
          >
            Exportar CSV
          </a>
          {/* "Sair" e mutacao (apaga cookie), entao e formulario com POST, e
              nunca um link: um GET que desloga e disparado por qualquer coisa
              que pre-carregue a URL. */}
          <form action={sair}>
            <button
              type="submit"
              className="text-[14px] font-medium text-muted underline decoration-1 decoration-line-strong underline-offset-[6px] transition-colors hover:text-cream"
            >
              Sair
            </button>
          </form>
        </div>
      </div>

      {/* Os tres numeros do cabecalho. Vem de `counts()`, nao da pagina atual:
          sao o retrato da fila inteira, e nao mudam quando se filtra. */}
      <dl className="mt-10 grid grid-cols-3 gap-x-8 gap-y-6 border-y border-line py-6">
        {[
          { label: "Aguardando convite", value: counts.pending },
          { label: "Convidados", value: counts.invited },
          { label: "Total", value: total },
        ].map((item) => (
          <div key={item.label}>
            <dd className="tnum text-[2rem] leading-none font-semibold text-cream">
              {item.value}
            </dd>
            <dt className="mt-2 text-[13px] text-muted">{item.label}</dt>
          </div>
        ))}
      </dl>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-6">
        {/* Filtro em LINKS, nao em botoes: cada vista tem endereco proprio. */}
        <nav aria-label="Filtrar por status" className="flex flex-wrap items-center gap-2">
          {FILTROS.map((filtro) => {
            const ativo = query.status === filtro.value;
            return (
              <a
                key={filtro.value}
                href={adminHref(query, { status: filtro.value, page: 1 })}
                aria-current={ativo ? "page" : undefined}
                className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                  ativo
                    ? "border-brand/40 bg-brand/10 text-brand"
                    : "border-line-strong text-muted hover:text-cream"
                }`}
              >
                {filtro.label}
              </a>
            );
          })}
        </nav>

        {/* Busca por `GET`: o termo fica na URL, a vista e compartilhavel, e o
            status atual viaja num campo escondido para a busca nao jogar o
            filtro fora. */}
        <form action="/admin" method="get" className="flex items-center gap-2">
          {query.status !== "all" && (
            <input type="hidden" name="status" value={query.status} />
          )}
          <label htmlFor="admin-busca" className="sr-only">
            Buscar por nome ou e-mail
          </label>
          <input
            id="admin-busca"
            name="q"
            type="search"
            defaultValue={query.search}
            placeholder="Nome ou e-mail"
            maxLength={120}
            className="w-56 rounded-field border border-line-strong bg-transparent px-4 py-2 text-[14px] text-cream placeholder:text-faint outline-none transition-colors focus:border-brand"
          />
          <button type="submit" className={PILULA}>
            Buscar
          </button>
        </form>
      </div>

      {page.items.length === 0 ? (
        <p className="mt-12 text-[15px] text-muted">
          {filtrando ? (
            <>
              Nenhum cadastro com esse filtro.{" "}
              <a href="/admin" className="text-brand underline underline-offset-4">
                Ver todos
              </a>
            </>
          ) : (
            "Ninguem na fila ainda. O primeiro cadastro da landing aparece aqui."
          )}
        </p>
      ) : (
        <>
          {/* A tabela rola na horizontal no celular em vez de encolher a coluna
              do e-mail ate ela quebrar letra a letra. */}
          <div className="mt-8 overflow-x-auto">
            <table className="w-full min-w-[56rem] border-collapse text-left">
              <thead>
                <tr className="border-b border-line-strong">
                  {["Nome", "E-mail", "Telegram", "Pais", "Telefone", "Entrou", "Status"].map(
                    (titulo) => (
                      <th key={titulo} scope="col" className="t-label px-3 pb-3 font-medium">
                        {titulo}
                      </th>
                    ),
                  )}
                  <th scope="col" className="px-3 pb-3">
                    <span className="sr-only">Acao</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((row) => {
                  const convidado = row.status === "invited";
                  return (
                    <tr key={row.id} className="border-b border-line">
                      <td className={`${CELULA} font-medium`}>{row.name}</td>
                      <td className={CELULA}>{row.email}</td>
                      <td className={CELULA}>
                        {row.telegram ? (
                          /* O arroba e posto aqui, nao gravado: o visitante
                             digita com ou sem ele, e a coluna tem de ler igual
                             nos dois casos. */
                          <code className="text-cream">
                            {row.telegram.startsWith("@") ? row.telegram : `@${row.telegram}`}
                          </code>
                        ) : (
                          <span className="text-faint">&mdash;</span>
                        )}
                      </td>
                      <td className={CELULA}>
                        {row.nationality ? (
                          <code className="text-cream">{row.nationality}</code>
                        ) : (
                          <span className="text-faint">&mdash;</span>
                        )}
                      </td>
                      <td className={CELULA}>
                        {row.phone || <span className="text-faint">&mdash;</span>}
                      </td>
                      <td className={`${CELULA} tnum whitespace-nowrap text-muted`}>
                        {DATA.format(new Date(row.createdAt))}
                      </td>
                      <td className={CELULA}>
                        <StatusChip status={row.status} />
                      </td>
                      <td className={`${CELULA} text-right whitespace-nowrap`}>
                        {/* `bind` em vez de campos escondidos: o id e o status
                            viajam assinados pelo Next, e nao ha corpo de
                            formulario a reescrever no console. A DAL revalida
                            a sessao do outro lado de qualquer forma. */}
                        <form
                          action={setStatus.bind(null, row.id, convidado ? "pending" : "invited")}
                        >
                          <button
                            type="submit"
                            className="rounded-full border border-line-strong px-3 py-1.5 text-[13px] font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand"
                          >
                            {convidado ? "Voltar para pendente" : "Marcar convidado"}
                          </button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
            <p className="tnum text-[13px] text-faint">
              {primeiro}&ndash;{ultimo} de {page.total}
            </p>

            <nav aria-label="Paginacao" className="flex items-center gap-2">
              {page.page > 1 && (
                <a href={adminHref(query, { page: page.page - 1 })} className={PILULA}>
                  Anterior
                </a>
              )}
              {page.page < ultimaPagina && (
                <a href={adminHref(query, { page: page.page + 1 })} className={PILULA}>
                  Proxima
                </a>
              )}
            </nav>
          </div>
        </>
      )}
    </div>
  );
}
