/**
 * A tela de "area desligada".
 *
 * Aparece quando faltam `ADMIN_PASSWORD` ou `ADMIN_SESSION_SECRET`, e existe
 * porque o alternativo seria pior nos dois sentidos: uma senha padrao abriria a
 * fila de espera inteira para quem achasse a URL, e um 503 seco mandaria quem
 * administra procurar no log do container o que esta faltando.
 *
 * Ela nao diz se as variaveis existem e estao curtas ou se nao existem: para
 * quem configura, a instrucao e a mesma, e para quem passou por ali sem ser
 * convidado nao ha informacao nenhuma a colher.
 */
export function AdminUnconfigured() {
  return (
    <div className="mx-auto max-w-xl py-10">
      <p className="t-kicker mb-6">Area do administrador</p>
      <h1 className="t-h2 text-cream">Area nao configurada.</h1>

      <p className="t-lead mt-6">
        Esta area fica desligada ate o servidor receber as duas variaveis abaixo.
        Nao existe senha padrao — e de proposito.
      </p>

      <dl className="mt-8 divide-y divide-line border-y border-line">
        <div className="grid gap-1 py-4 sm:grid-cols-[14rem_1fr] sm:gap-4">
          <dt className="text-[15px] font-semibold text-cream">
            <code className="text-cream">ADMIN_PASSWORD</code>
          </dt>
          <dd className="text-[15px] text-muted">
            A senha de entrada. Minimo de 12 caracteres.
          </dd>
        </div>
        <div className="grid gap-1 py-4 sm:grid-cols-[14rem_1fr] sm:gap-4">
          <dt className="text-[15px] font-semibold text-cream">
            <code className="text-cream">ADMIN_SESSION_SECRET</code>
          </dt>
          <dd className="text-[15px] text-muted">
            O segredo que assina o cookie de sessao. Minimo de 32 caracteres;
            gere um com <code className="text-cream">openssl rand -base64 32</code>.
          </dd>
        </div>
      </dl>

      <p className="mt-8 text-[13px] text-faint">
        As duas sao variaveis de servidor (sem o prefixo <code>NEXT_PUBLIC_</code>):
        um restart do container ja as enxerga, sem build novo. No Easypanel elas
        entram em Environment, junto de <code>DATA_DIR</code>.
      </p>
    </div>
  );
}
