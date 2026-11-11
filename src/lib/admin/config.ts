/**
 * As credenciais da area do administrador, lidas do ambiente — e nada mais.
 *
 * Nao existe senha padrao, e e proposito: sem `ADMIN_PASSWORD` e
 * `ADMIN_SESSION_SECRET` a area inteira responde 503 e grita no log. Credencial
 * de fabrica num painel que lista e-mail e telefone de quem se cadastrou e o
 * tipo de atalho que vira incidente, nao conveniencia.
 *
 * As duas variaveis sao lidas DENTRO de `getAdminConfig()`, nunca no topo do
 * modulo. Lidas no topo, elas congelariam no primeiro `import`: os testes que
 * trocam o ambiente com `vi.stubEnv` veriam sempre o valor da primeira carga, e
 * em producao um restart do container seria a unica forma de a variavel nova
 * valer. Ler na chamada custa duas buscas em `process.env` por requisicao.
 */

/** Nome do cookie de sessao. O proxy e a DAL leem o mesmo. */
export const ADMIN_COOKIE = "wone_admin";

/** Validade da sessao: 12 h. Um turno de trabalho, nao uma semana. */
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/* Pisos de tamanho. A senha e digitada por uma pessoa (12 e o minimo que
   sobrevive a um ataque de dicionario); o secret e gerado por maquina
   (`openssl rand -base64 32` da 44 caracteres). */
const MIN_PASSWORD_LENGTH = 12;
const MIN_SECRET_LENGTH = 32;

export type AdminConfig = { password: string; secret: string };

/* O aviso sai UMA vez por processo. Sem este guarda, cada requisicao a area
   nao configurada escreveria o mesmo paragrafo no log do container — e um log
   que se repete mil vezes e um log que ninguem le. */
let avisou = false;

function avisar(motivo: string) {
  if (avisou) return;
  avisou = true;
  console.warn(
    `[admin] area do administrador DESLIGADA: ${motivo}. ` +
      "Defina ADMIN_PASSWORD (>= 12 caracteres) e ADMIN_SESSION_SECRET " +
      "(>= 32 caracteres; gere com `openssl rand -base64 32`) no ambiente do " +
      "servidor. Enquanto faltarem, /admin e /api/admin respondem 503.",
  );
}

/**
 * As credenciais, ou `null` quando faltam ou sao curtas demais.
 *
 * Quem chama trata `null` como "area nao configurada" (503 nas rotas, tela de
 * instrucoes nas paginas) — nunca como "pode entrar".
 */
export function getAdminConfig(): AdminConfig | null {
  const password = process.env.ADMIN_PASSWORD ?? "";
  const secret = process.env.ADMIN_SESSION_SECRET ?? "";

  if (!password || !secret) {
    avisar("ADMIN_PASSWORD e/ou ADMIN_SESSION_SECRET ausentes");
    return null;
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    avisar(`ADMIN_PASSWORD tem ${password.length} caracteres, o minimo e ${MIN_PASSWORD_LENGTH}`);
    return null;
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    avisar(`ADMIN_SESSION_SECRET tem ${secret.length} caracteres, o minimo e ${MIN_SECRET_LENGTH}`);
    return null;
  }

  return { password, secret };
}

/**
 * Para onde voltar depois do login, vindo do `?next=` da URL.
 *
 * Isto e um filtro de REDIRECIONAMENTO ABERTO, nao uma conveniencia: o
 * parametro chega de fora, e sem o filtro bastava `/admin/login?next=//evil.com`
 * para a nossa propria tela de login empurrar quem acabou de autenticar para
 * outro dominio — com a barra de endereco mostrando a nossa origem no clique.
 *
 * So passa caminho que comeca em `/admin`, o que de uma vez descarta o
 * protocolo-relativo (`//`), o absoluto (`https://`) e qualquer rota do site
 * fora da area. Qualquer outra coisa cai em `/admin`.
 */
export function safeAdminPath(value: unknown): string {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (typeof candidate !== "string") return "/admin";
  /* `//evil.com` comeca com `/` mas e URL absoluta para o navegador; e o
     `startsWith("/admin")` ja o recusa, assim como `/admin.evil.com` NAO passa
     porque o caractere seguinte tem de ser `/`, `?` ou o fim da string. */
  if (candidate !== "/admin" && !candidate.startsWith("/admin/") && !candidate.startsWith("/admin?")) {
    return "/admin";
  }
  return candidate;
}
