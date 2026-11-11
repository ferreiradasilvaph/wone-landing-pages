import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE, SESSION_TTL_MS } from "@/lib/admin/config";
import { createSessionToken } from "@/lib/admin/session";
import { proxy, config } from "@/proxy";

/**
 * O porteiro da area, com requisicoes de verdade.
 *
 * O que estes testes protegem e a tabela de decisao do `src/proxy.ts`, que tem
 * quatro entradas (pagina/API x configurado/nao) e dois estados de cookie. E
 * exatamente o tipo de logica que parece obvia lendo e que erra na beirada: o
 * caso que mais preocupa e o 503 da area desligada deixar a PAGINA passar (para
 * ela explicar o que falta) sem deixar a API passar.
 */

const SENHA = "senha-de-teste-123456";
const SECRET = "x".repeat(48);

function configurar() {
  vi.stubEnv("ADMIN_PASSWORD", SENHA);
  vi.stubEnv("ADMIN_SESSION_SECRET", SECRET);
}

function pedir(path: string, cookie?: string) {
  return new NextRequest(new URL(`http://localhost${path}`), {
    headers: cookie ? { cookie } : undefined,
  });
}

async function cookieValido(now = Date.now()) {
  return `${ADMIN_COOKIE}=${await createSessionToken(SECRET, now)}`;
}

beforeEach(() => {
  vi.stubEnv("ADMIN_PASSWORD", "");
  vi.stubEnv("ADMIN_SESSION_SECRET", "");
});

describe("matcher", () => {
  it("cobre a area e a API do admin, e mais nada", () => {
    expect(config.matcher).toEqual(["/admin/:path*", "/api/admin/:path*"]);
  });
});

describe("sem ADMIN_PASSWORD / ADMIN_SESSION_SECRET", () => {
  it("deixa a pagina passar, para ela mostrar as instrucoes", async () => {
    const response = await proxy(pedir("/admin"));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("responde 503 na API, que nao tem tela para explicar nada", async () => {
    const response = await proxy(pedir("/api/admin/waitlist"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ code: "admin_unconfigured" });
  });
});

describe("configurado, sem cookie", () => {
  beforeEach(configurar);

  it("redireciona a pagina para o login guardando o destino", async () => {
    const response = await proxy(pedir("/admin"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost/admin/login?next=%2Fadmin",
    );
  });

  it("guarda tambem um destino mais fundo", async () => {
    const response = await proxy(pedir("/admin/relatorio?status=pending"));
    expect(response.headers.get("location")).toBe(
      "http://localhost/admin/login?next=%2Fadmin%2Frelatorio",
    );
  });

  it("responde 401 JSON na API", async () => {
    const response = await proxy(pedir("/api/admin/waitlist"));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ code: "unauthorized" });
  });

  it("deixa `/admin/login` passar — senao nao haveria como entrar", async () => {
    const response = await proxy(pedir("/admin/login"));
    expect(response.status).toBe(200);
  });

  it("ignora cookie com token lixo", async () => {
    const response = await proxy(pedir("/admin", `${ADMIN_COOKIE}=nao-e-token`));
    expect(response.status).toBe(307);
  });
});

describe("configurado, com cookie", () => {
  beforeEach(configurar);

  it("deixa a pagina passar", async () => {
    const response = await proxy(pedir("/admin", await cookieValido()));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("deixa a API passar", async () => {
    const response = await proxy(pedir("/api/admin/waitlist", await cookieValido()));
    expect(response.status).toBe(200);
  });

  it("redireciona para `/admin` quem abre o login ja autenticado", async () => {
    const response = await proxy(pedir("/admin/login", await cookieValido()));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/admin");
  });

  it("volta ao destino guardado no `?next=`", async () => {
    const response = await proxy(
      pedir("/admin/login?next=%2Fadmin%3Fstatus%3Dinvited", await cookieValido()),
    );
    expect(response.headers.get("location")).toBe("http://localhost/admin?status=invited");
  });

  it.each([
    ["protocolo-relativo", "//evil.com"],
    ["outro dominio", "https://evil.com/x"],
    ["fora da area", "/outra"],
    ["raiz", "/"],
  ])("ignora `next` malicioso (%s) e volta para /admin", async (_rotulo, next) => {
    const response = await proxy(
      pedir(`/admin/login?next=${encodeURIComponent(next)}`, await cookieValido()),
    );
    expect(response.headers.get("location")).toBe("http://localhost/admin");
  });

  it("redireciona quando o cookie expirou", async () => {
    /* Token emitido ha 13 h: assinatura perfeita, prazo vencido. */
    const velho = await cookieValido(Date.now() - SESSION_TTL_MS - 60_000);
    const response = await proxy(pedir("/admin", velho));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost/admin/login?next=%2Fadmin",
    );
  });

  it("recusa cookie assinado com outro secret", async () => {
    const outro = `${ADMIN_COOKIE}=${await createSessionToken("y".repeat(48))}`;
    const response = await proxy(pedir("/api/admin/waitlist", outro));
    expect(response.status).toBe(401);
  });
});

describe("X-Robots-Tag", () => {
  beforeEach(configurar);

  it.each([
    ["pagina sem sessao (redirecionamento)", "/admin"],
    ["API sem sessao (401)", "/api/admin/waitlist"],
    ["login liberado", "/admin/login"],
  ])("acompanha toda resposta da area: %s", async (_rotulo, path) => {
    const response = await proxy(pedir(path));
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });
});
