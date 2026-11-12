/**
 * Para onde o formulário da lista de espera envia o cadastro.
 *
 * Esta landing roda em DOIS lugares: no `pedrinho.wone.bot` (o `next start` de
 * sempre, que tem a rota `POST /api/waitlist`) e, exportada como página
 * estática, na raiz do `wone.bot`, servida pelo painel — onde não existe
 * servidor Next nenhum, e a rota mora na API da Wone.
 *
 * A URL da API muda por ambiente (teste e produção) e só o painel sabe qual é,
 * na hora do build DELE (`VITE_API_URL`). Então o `layout` emite a meta abaixo
 * com um placeholder, o build do painel troca o placeholder pela URL real em
 * `landing.html`, e o formulário lê a meta em tempo de execução. Sem meta
 * (pedrinho) ou com o placeholder ainda no lugar (`vite dev` do painel), o
 * destino é o relativo de sempre.
 */
export const WAITLIST_URL_META = "wone-waitlist-url";
export const WAITLIST_URL_PLACEHOLDER = "__WONE_WAITLIST_URL__";
const PADRAO = "/api/waitlist";

export function urlDoWaitlist(): string {
  if (typeof document === "undefined") return PADRAO;
  const content = document
    .querySelector<HTMLMetaElement>(`meta[name="${WAITLIST_URL_META}"]`)
    ?.content?.trim();
  if (!content || content === WAITLIST_URL_PLACEHOLDER) return PADRAO;
  return content;
}
