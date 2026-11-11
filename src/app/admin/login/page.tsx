import { getAdminConfig, safeAdminPath } from "@/lib/admin/config";
import { AdminUnconfigured } from "../_components/AdminUnconfigured";
import { LoginForm } from "../_components/LoginForm";

/**
 * `/admin/login`.
 *
 * O proxy deixa esta rota passar sem cookie (senao nao haveria como entrar) e
 * tira daqui quem ja tem sessao valida. O que sobra para a pagina decidir e o
 * caso de area desligada: sem as variaveis, nao ha senha a conferir, e mostrar
 * um campo que vai recusar qualquer coisa seria mentir sobre o que esta errado.
 */
export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!getAdminConfig()) return <AdminUnconfigured />;

  const params = await searchParams;
  return <LoginForm next={safeAdminPath(params.next)} />;
}
