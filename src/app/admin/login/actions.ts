"use server";

import { redirect } from "next/navigation";
import {
  loginWithPassword,
  requestAddress,
  safeAdminPath,
  type LoginResult,
} from "@/lib/admin/auth";

export type LoginState = { error: string | null };

/** Codigo de recusa → frase. A area e interna e so em portugues, sem i18n. */
function mensagem(result: Extract<LoginResult, { ok: false }>): string {
  if (result.reason === "limited") {
    const segundos = Math.max(1, result.retryAfterSeconds ?? 60);
    return `Muitas tentativas. Aguarde ${segundos} s.`;
  }
  if (result.reason === "unconfigured") {
    return "Area nao configurada no servidor.";
  }
  /* "Senha incorreta." e tudo o que se diz. Nao existe usuario a enumerar aqui
     (ha uma senha so), e distinguir "senha curta" de "senha errada" seria
     entregar o formato da senha certa. */
  return "Senha incorreta.";
}

/**
 * A acao do login.
 *
 * `redirect()` fica FORA de qualquer `try`: ele funciona lancando, e um `catch`
 * em volta o transformaria em erro silencioso — e a pessoa autenticada ficaria
 * parada na tela de login, com o cookie no navegador.
 */
export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const password = String(formData.get("password") ?? "");
  const destino = safeAdminPath(formData.get("next"));

  const result = await loginWithPassword(password, await requestAddress());
  if (!result.ok) return { error: mensagem(result) };

  redirect(destino);
}
