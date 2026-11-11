import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * `/robots.txt`.
 *
 * Sem este arquivo o site não dizia nada aos buscadores — o que até funciona
 * (ausência é permissão), mas também não aponta o sitemap, e é lá que o Google
 * descobre a página sem depender de link externo.
 *
 * A rota de API fica de fora do rastreamento: `/api/waitlist` só aceita POST,
 * então um robô que a visite só coleta um 405.
 *
 * `/admin/` também, e por outro motivo: não é que o rastreamento seja inútil
 * ali — é que a área não deve aparecer em resultado de busca nenhum. Isto aqui
 * é só a metade educada da defesa: `robots.txt` é um PEDIDO, que robô honesto
 * atende e robô ruim ignora. O que vale de fato é o `X-Robots-Tag: noindex,
 * nofollow` que o `src/proxy.ts` põe em toda resposta da área (esse o buscador
 * obedece mesmo tendo entrado) e a sessão assinada, que é quem de fato fecha a
 * porta.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/admin/"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
