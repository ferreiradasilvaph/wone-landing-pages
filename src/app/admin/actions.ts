"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { logout, requireAdmin } from "@/lib/admin/auth";
import { isWaitlistStatus, getWaitlistStore, type WaitlistStatus } from "@/lib/waitlist-store";
/* Efeito colateral: registra a fabrica do store de producao (SQLite). A acao
   roda no servidor e pode ser a primeira coisa do processo a tocar o store. */
import "@/lib/waitlist-sqlite";

/**
 * As duas mutacoes da area, finas de proposito: conferem quem esta pedindo,
 * chamam o store e invalidam a tela.
 *
 * `requireAdmin()` no inicio de CADA uma, e nao so no proxy. Server Action nao
 * e rota propria — ela viaja como POST para a rota onde foi usada —, entao um
 * matcher editado ou esta acao movida de arquivo tirariam a cobertura do proxy
 * sem nenhum sinal. Quem decide se pode mutar e a DAL.
 */
export async function setStatus(id: number, status: WaitlistStatus): Promise<void> {
  const gate = await requireAdmin();
  if (gate !== "ok") return;

  /* Os argumentos vem do cliente (a Server Action e um endpoint publico com
     nome ilegivel, nao um canal confiavel), entao sao conferidos aqui. */
  if (!Number.isInteger(id) || id <= 0 || !isWaitlistStatus(status)) return;

  await getWaitlistStore().setStatus(id, status);

  /* A tela e dinamica (le cookie), mas a invalidacao e o que faz a resposta da
     propria acao ja vir com a linha no estado novo, em vez de a pessoa ver o
     chip antigo ate recarregar. */
  revalidatePath("/admin");
}

/** Sessao sem estado: apagar o cookie e o logout. */
export async function sair(): Promise<void> {
  await logout();
  redirect("/admin/login");
}
