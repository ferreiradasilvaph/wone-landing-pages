import type { Metadata } from "next";
import type { ReactNode } from "react";
import { WoneLogo } from "@/components/WoneMark";

/**
 * O casco da area do administrador: barra fina com a marca e o conteudo.
 *
 * Sem o header e o rodape da landing de proposito — nav de secoes, troca de
 * idioma e chamada para ação não têm o que fazer num painel interno —, e sem
 * `useContent`: a area é só em português, por decisão da espec. O
 * `LanguageProvider` do layout raiz continua em volta, e isso não incomoda:
 * ninguém aqui lê o dicionário.
 *
 * `robots: { index: false, follow: false }` escreve a metatag na pagina; o
 * `X-Robots-Tag` do proxy escreve o mesmo no cabecalho HTTP, que e o que vale
 * para arquivo que nao e HTML (o CSV, por exemplo) e para quem nunca renderiza
 * a pagina. As duas camadas dizem a mesma coisa em dois canais.
 *
 * O botao "Sair" NAO mora aqui: o layout nao sabe se ha sessao (nao chama a
 * DAL, para nao segurar o `{children}` atras de um `await` de cookie em toda
 * navegacao da area), e um botao de sair na tela de login seria um botao que
 * nao faz nada. Ele fica em `/admin`, onde a sessao e certa.
 */
export const metadata: Metadata = {
  title: "Wone · Admin",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-ink-950 text-cream">
      <header className="border-b border-line-strong">
        <div className="mx-auto flex w-full max-w-[72rem] items-center gap-3 px-6 py-4">
          <WoneLogo className="h-7 w-auto" />
          <span className="t-label">Admin</span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[72rem] flex-1 px-6 pb-16">{children}</main>
    </div>
  );
}
