"use client";

import { useActionState } from "react";
import { CtaButton } from "@/components/CtaButton";
import { login, type LoginState } from "../login/actions";

const ESTADO_INICIAL: LoginState = { error: null };

const FIELD =
  "w-full rounded-field border border-line-strong bg-transparent px-4 py-3 text-[15px] text-cream placeholder:text-faint outline-none transition-colors focus:border-brand";

/**
 * O formulario do login, em `useActionState`.
 *
 * Este e o unico componente de cliente da area, e ele existe por dois motivos
 * que um `<form action={login}>` em componente de servidor nao daria: a
 * MENSAGEM de erro de volta na tela (sem recarregar e sem pendurar o erro na
 * URL, onde ele ficaria no historico) e o `pending`, que desabilita o botao
 * para nao haver dois envios — dois envios de senha errada consomem duas
 * fichas da politica de rate limit.
 *
 * O erro vai num `aria-live="polite"`: ele aparece DEPOIS do envio, e sem a
 * regiao viva o leitor de tela nao anuncia nada — a pessoa fica com o foco no
 * botao, sem saber que a tentativa foi recusada.
 *
 * O destino (`next`) viaja em campo escondido, nao na URL do envio: a acao
 * roda como POST para esta mesma rota, e o `?next=` da barra de endereco nao
 * chega a ela.
 */
export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(login, ESTADO_INICIAL);

  return (
    <div className="mx-auto max-w-sm py-10">
      <p className="t-kicker mb-6">Area do administrador</p>
      <h1 className="t-h2 text-cream">Entrar.</h1>

      <form action={formAction} className="mt-8 flex flex-col gap-4">
        <input type="hidden" name="next" value={next} />

        <div className="flex flex-col gap-1.5">
          <label htmlFor="admin-password" className="text-[13px] font-medium text-muted">
            Senha
          </label>
          <input
            id="admin-password"
            name="password"
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            aria-required
            aria-invalid={Boolean(state.error)}
            disabled={pending}
            className={FIELD}
          />
        </div>

        <div className="mt-2">
          <CtaButton type="submit" loading={pending} arrow={false}>
            {pending ? "Entrando…" : "Entrar"}
          </CtaButton>
        </div>

        <p
          aria-live="polite"
          className="min-h-4 text-[13px] font-medium text-red-400"
        >
          {state.error ?? ""}
        </p>
      </form>

      <p className="mt-6 text-[13px] text-faint">
        Area interna, so em portugues. A sessao vale 12 horas e o acesso nao e
        indexado por buscador.
      </p>
    </div>
  );
}
