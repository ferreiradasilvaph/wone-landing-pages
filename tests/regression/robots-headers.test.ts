import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import robots from "@/app/robots";

/**
 * Regressao: o que diz aos robos e ao navegador o que eles podem fazer com o
 * site.
 *
 * Nada aqui muda um pixel, e e justamente por isso que precisa de teste: um
 * `disallow` que vira string em vez de lista, ou um cabecalho que alguem tira
 * ao mexer em cache, nao quebra nenhuma tela — passa no `build`, passa no olho,
 * e so aparece quando a area do admin estiver no Google ou o site dentro de um
 * iframe de terceiro.
 */

describe("robots.txt", () => {
  const regras = robots();

  it("proibe a API e a area do administrador", () => {
    expect(regras.rules).toEqual({
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/admin/"],
    });
  });

  it("aponta o sitemap", () => {
    expect(regras.sitemap).toMatch(/\/sitemap\.xml$/);
  });
});

describe("cabecalhos de seguranca do next.config.ts", () => {
  it("valem para todo o site", async () => {
    const headers = await nextConfig.headers!();
    const todos = headers.find((regra) => regra.source === "/:path*");
    expect(todos).toBeDefined();

    const mapa = new Map(todos!.headers.map((h) => [h.key, h.value]));
    expect(mapa.get("X-Frame-Options")).toBe("DENY");
    expect(mapa.get("X-Content-Type-Options")).toBe("nosniff");
    expect(mapa.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(mapa.get("Permissions-Policy")).toContain("camera=()");
    /* `frame-ancestors` e a forma moderna do X-Frame-Options; as duas juntas
       cobrem navegador novo e velho. */
    expect(mapa.get("Content-Security-Policy")).toBe("frame-ancestors 'none'");
  });

  it("mantem as artes trocadas a mao fora do cache de quatro horas", async () => {
    const headers = await nextConfig.headers!();
    const artes = headers.find((regra) => regra.source.includes("placas|images|arte"));
    expect(artes).toBeDefined();
    expect(artes!.headers).toEqual([{ key: "Cache-Control", value: "no-cache" }]);
  });
});
