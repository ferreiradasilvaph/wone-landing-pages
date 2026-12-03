// @vitest-environment jsdom
/**
 * A landing como raiz do wone.bot (tarefa de 11/11/2026).
 *
 * Quatro contratos, todos travas do que o painel e o export dependem:
 *  1. o header tem um link "Login" para `/login` — rota do PAINEL, não do
 *     Next, por isso é `<a>` cru e o texto vem do dicionário (os dois idiomas);
 *  2. o formulário posta na URL da `<meta name="wone-waitlist-url">` quando ela
 *     existe e não é o placeholder — é o painel que grava a URL real no build
 *     dele —, e cai em `/api/waitlist` quando não há meta (o pedrinho segue
 *     igual) ou quando a meta ainda é o placeholder (dev do painel);
 *  3. o `layout` emite essa meta com o placeholder e a canônica aponta para a
 *     raiz (o `metadataBase` resolve para `NEXT_PUBLIC_SITE_URL`);
 *  4. `next.config` só vira `output: "export"` com `WONE_EXPORT=1`.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/i18n";
import { pt } from "@/i18n/pt";
import { en } from "@/i18n/en";
import { SiteHeader } from "@/components/SiteHeader";
import { WaitlistForm } from "@/components/WaitlistForm";
import {
  WAITLIST_URL_META,
  WAITLIST_URL_PLACEHOLDER,
  urlDoWaitlist,
} from "@/lib/waitlist-url";

/* O header observa as seções com `IntersectionObserver`, que o jsdom não tem. */
class ObservadorFalso {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

beforeEach(() => {
  window.localStorage.setItem("wone:locale", "pt");
  vi.stubGlobal("IntersectionObserver", ObservadorFalso);
});

afterEach(() => {
  cleanup();
  document.head.querySelectorAll(`meta[name="${WAITLIST_URL_META}"]`).forEach((m) => m.remove());
});

function meta(content: string) {
  const el = document.createElement("meta");
  el.name = WAITLIST_URL_META;
  el.content = content;
  document.head.appendChild(el);
}

describe("header: o botão Login", () => {
  it("é um link para /login com o rótulo do dicionário, nos dois idiomas", () => {
    expect(pt.header.login).toBe("Login");
    expect(en.header.login).toBeTruthy();

    render(
      <LanguageProvider>
        <SiteHeader />
      </LanguageProvider>,
    );
    const links = screen.getAllByRole("link", { name: pt.header.login });
    /* Um na barra (a partir de `sm`) — o do menu móvel só existe com o menu aberto. */
    expect(links.length).toBeGreaterThanOrEqual(1);
    for (const link of links) {
      expect(link.getAttribute("href")).toBe("/login");
    }
  });

  it("aparece também no menu móvel, acima do CTA", async () => {
    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <SiteHeader />
      </LanguageProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Abrir menu" }));
    const painel = document.querySelector(".header-menu-in nav")!;
    const textos = Array.from(painel.querySelectorAll("a, button")).map((el) => el.textContent?.trim());
    const login = textos.indexOf(pt.header.login);
    expect(login).toBeGreaterThanOrEqual(0);
    expect(login).toBeLessThan(textos.indexOf(pt.hero.ctaPrimary));
    expect(painel.querySelector(`a[href="/login"]`)).not.toBeNull();
  });
});

describe("urlDoWaitlist", () => {
  it("sem meta cai em /api/waitlist", () => {
    expect(urlDoWaitlist()).toBe("/api/waitlist");
  });

  it("com o placeholder ainda no lugar cai em /api/waitlist", () => {
    meta(WAITLIST_URL_PLACEHOLDER);
    expect(urlDoWaitlist()).toBe("/api/waitlist");
  });

  it("com a URL gravada pelo painel usa a URL", () => {
    meta("https://api.exemplo/api/waitlist");
    expect(urlDoWaitlist()).toBe("https://api.exemplo/api/waitlist");
  });
});

describe("WaitlistForm posta na URL resolvida", () => {
  it("envia o POST para a URL da meta", async () => {
    meta("https://api.exemplo/api/waitlist");
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify({ ok: true }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <WaitlistForm onSuccess={vi.fn()} />
      </LanguageProvider>,
    );
    await user.type(document.querySelector<HTMLInputElement>('[name="name"]')!, "Ana");
    await user.type(document.querySelector<HTMLInputElement>('[name="email"]')!, "ana@exemplo.com");
    await user.click(screen.getByRole("button", { name: pt.form.submit }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.exemplo/api/waitlist");
  });
});

describe("WaitlistForm não aceita um 200 que não seja {ok:true}", () => {
  it("HTML 200 (o SPA do painel respondendo no lugar da API) vira ERRO, não sucesso", async () => {
    /* Na raiz do wone.bot, um POST em /api/waitlist sem a URL injetada cai no catch-all do serve e volta
       o index.html do painel com 200. `response.ok` sozinho leria isso como "você está na fila". */
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async () => new Response("<!doctype html><title>painel</title>", { status: 200, headers: { "content-type": "text/html" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const onSuccess = vi.fn();
    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <WaitlistForm onSuccess={onSuccess} />
      </LanguageProvider>,
    );
    await user.type(document.querySelector<HTMLInputElement>('[name="name"]')!, "Ana");
    await user.type(document.querySelector<HTMLInputElement>('[name="email"]')!, "ana@exemplo.com");
    await user.click(screen.getByRole("button", { name: pt.form.submit }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(document.querySelector('[aria-live="polite"]')?.textContent?.trim()).toBeTruthy());
    expect(onSuccess).not.toHaveBeenCalled();
    /* O formulário continua na tela (não foi resetado como sucesso). */
    expect(document.querySelector<HTMLInputElement>('[name="email"]')?.value).toBe("ana@exemplo.com");
  });
});

describe("layout e next.config", () => {
  it("o layout emite a meta com o placeholder e a canônica da raiz", async () => {
    vi.doMock("next/font/google", () => ({
      Geist: () => ({ variable: "--font-geist-sans", className: "" }),
      /* A fonte de exibição do hero (h7-B), em `app/fonteExibicao.ts`. */
      Unbounded: () => ({ variable: "--font-unbounded", className: "" }),
    }));
    /* A Geist Pixel (etapa 1 da reforma) vem por `next/font/local`, que também
       só funciona dentro do compilador do Next. */
    vi.doMock("next/font/local", () => ({
      default: () => ({ variable: "--font-px", className: "", style: { fontFamily: "px" } }),
    }));
    const { metadata } = await import("@/app/layout");
    expect((metadata.other as Record<string, string>)[WAITLIST_URL_META]).toBe(WAITLIST_URL_PLACEHOLDER);
    expect(metadata.alternates?.canonical).toBe("/");
  });

  it("next.config só exporta estático com WONE_EXPORT=1", async () => {
    vi.resetModules();
    vi.stubEnv("WONE_EXPORT", "");
    const normal = (await import("../../next.config")).default;
    expect(normal.output).toBeUndefined();

    vi.resetModules();
    vi.stubEnv("WONE_EXPORT", "1");
    const exportado = (await import("../../next.config")).default;
    expect(exportado.output).toBe("export");
    /* `headers()` continua existindo nos dois modos (o teste de robots a chama). */
    expect(typeof exportado.headers).toBe("function");
  });
});
