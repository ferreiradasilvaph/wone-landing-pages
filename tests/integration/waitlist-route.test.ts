/**
 * `POST /api/waitlist` de verdade, contra SQLite de verdade.
 *
 * A rota e importada como a aplicacao a importa (`@/app/api/waitlist/route`) e
 * recebe `Request` montados a mao; o que muda e o store, trocado por um
 * `SqliteWaitlistStore` apontado para um arquivo em `os.tmpdir()`. Nenhum mock
 * de banco: o que o teste afirma sobre "a linha ficou gravada" e lido do mesmo
 * SQLite que roda no container.
 *
 * POR QUE `vi.resetModules()` ANTES DE CADA TESTE: `waitlistPolicy` e um
 * singleton do modulo `rate-limit`, com o relogio real, e a rota o importa
 * direto. Sem reiniciar os modulos, os dez POSTs do teste de 429 deixariam o
 * balde do site gasto para os testes seguintes — e a ordem dos testes passaria
 * a importar. As duas alternativas eram piores: expor um injetor de politica na
 * rota (API de producao que so o teste usa) ou passar a politica por parametro
 * (mudar a assinatura de um Route Handler). Recarregar o modulo e um exagero
 * barato que mantem a rota exatamente como a aplicacao a usa.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setWaitlistStoreForTests, type WaitlistStore } from "@/lib/waitlist-store";
import { SqliteWaitlistStore } from "@/lib/waitlist-sqlite";

type Handler = (request: Request) => Promise<Response>;

let pasta: string;
let store: SqliteWaitlistStore;
let POST: Handler;

async function loadRoute(): Promise<Handler> {
  vi.resetModules();
  const mod = await import("@/app/api/waitlist/route");
  return mod.POST as Handler;
}

beforeEach(async () => {
  pasta = mkdtempSync(join(tmpdir(), "wone-rota-"));
  store = new SqliteWaitlistStore(join(pasta, "wone.db"));
  setWaitlistStoreForTests(store);
  POST = await loadRoute();
});

afterEach(() => {
  store.close();
  rmSync(pasta, { recursive: true, force: true });
});

const cadastro = {
  name: "Ana Souza",
  email: "ANA@Exemplo.com",
  telegram: "@anasouza",
  nationality: "BR",
  phone: "+55 11 90000-0000",
};

function pedido(body: unknown, ip = "203.0.113.7") {
  return new Request("https://wone.bot/api/waitlist", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** Deixa a fila de microtarefas andar: o webhook sai depois da resposta. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

describe("POST /api/waitlist, caminho feliz", () => {
  it("responde 201 e grava a linha com os campos normalizados", async () => {
    const response = await POST(pedido(cadastro));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true });

    const linhas = await store.all();
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({
      name: "Ana Souza",
      email: "ana@exemplo.com",
      telegram: "anasouza",
      nationality: "BR",
      phone: "+55 11 90000-0000",
      status: "pending",
      invitedAt: null,
    });
    /* A data e do store, nao do corpo do POST: o cliente nao escolhe quando
       entrou na fila. */
    expect(linhas[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("cadastro sem os opcionais tambem passa", async () => {
    const response = await POST(pedido({ name: "Bia", email: "bia@exemplo.com" }));

    expect(response.status).toBe(201);
    expect((await store.all())[0]).toMatchObject({
      name: "Bia",
      telegram: undefined,
      nationality: undefined,
      phone: undefined,
    });
  });

  it("e-mail repetido responde o MESMO 201 e nao cria segunda linha", async () => {
    const primeiro = await POST(pedido(cadastro));
    const segundo = await POST(pedido({ ...cadastro, name: "Outro Nome" }));

    expect(primeiro.status).toBe(201);
    expect(segundo.status).toBe(201);
    expect(await segundo.json()).toEqual({ ok: true });
    /* Nenhum cabecalho, codigo ou corpo denuncia a repeticao: senao a rota
       viraria consulta de quem esta na lista. */
    expect(await store.all()).toHaveLength(1);
  });
});

describe("POST /api/waitlist, armadilha", () => {
  it("campo `website` preenchido: 201 e ZERO linhas", async () => {
    const response = await POST(
      pedido({ ...cadastro, website: "https://spam.example" }),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true });
    expect(await store.all()).toHaveLength(0);
  });

  it("a armadilha nao gasta cota: depois dela, o cadastro de verdade passa", async () => {
    for (let i = 0; i < 30; i += 1) {
      await POST(pedido({ ...cadastro, email: `robo${i}@x.com`, website: "x" }));
    }

    const response = await POST(pedido(cadastro));
    expect(response.status).toBe(201);
    expect(await store.all()).toHaveLength(1);
  });
});

describe("POST /api/waitlist, corpo recusado", () => {
  it("corpo que nao e objeto JSON: 400 `unreadable_body`", async () => {
    const response = await POST(pedido("nao e json"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ code: "unreadable_body" });
    expect(await store.all()).toHaveLength(0);
  });

  it("campos reprovados: 400 `invalid_fields` com um codigo por campo", async () => {
    const response = await POST(pedido({ name: "A", email: "sem-arroba" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      code: "invalid_fields",
      fields: { name: "name_missing", email: "email_invalid" },
    });
  });

  it("corpo acima de 4 kB: 413 `too_large`", async () => {
    const response = await POST(pedido({ ...cadastro, phone: "9".repeat(5_000) }));

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ code: "too_large" });
  });

  it("campo acima de 120 caracteres: 400 `field_too_long`", async () => {
    const response = await POST(pedido({ ...cadastro, name: "a".repeat(121) }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ code: "field_too_long" });
  });

  it("corpo invalido nao gasta cota do IP", async () => {
    /* Vinte corpos ilegiveis — o dobro do limite por minuto — e o cadastro
       seguinte do mesmo endereco ainda e aceito. */
    for (let i = 0; i < 20; i += 1) {
      expect((await POST(pedido("{"))).status).toBe(400);
    }

    expect((await POST(pedido(cadastro))).status).toBe(201);
  });
});

describe("POST /api/waitlist, rate limit", () => {
  it("o 11o cadastro do mesmo IP no minuto leva 429 com `Retry-After`", async () => {
    for (let i = 0; i < 10; i += 1) {
      /* E-mails diferentes de proposito: com o mesmo e-mail, a regra de 3 por
         24 h negaria no quarto e o teste provaria a outra camada. */
      const response = await POST(pedido({ ...cadastro, email: `p${i}@exemplo.com` }));
      expect(response.status).toBe(201);
    }

    const negado = await POST(pedido({ ...cadastro, email: "p10@exemplo.com" }));

    expect(negado.status).toBe(429);
    expect(await negado.json()).toEqual({ code: "rate_limited" });

    const retry = Number(negado.headers.get("Retry-After"));
    expect(retry).toBeGreaterThanOrEqual(1);
    expect(retry).toBeLessThanOrEqual(60);

    /* O 11o nao foi gravado, e os dez primeiros foram. */
    expect(await store.all()).toHaveLength(10);
  });

  it("outro IP no mesmo instante continua passando", async () => {
    for (let i = 0; i < 10; i += 1) {
      await POST(pedido({ ...cadastro, email: `p${i}@exemplo.com` }, "203.0.113.7"));
    }

    const outro = await POST(
      pedido({ ...cadastro, email: "outro@exemplo.com" }, "198.51.100.4"),
    );
    expect(outro.status).toBe(201);
  });

  it("o 4o cadastro do mesmo e-mail leva 429 mesmo trocando de IP", async () => {
    for (let i = 0; i < 3; i += 1) {
      const response = await POST(pedido(cadastro, `198.51.100.${i}`));
      expect(response.status).toBe(201);
    }

    const negado = await POST(pedido(cadastro, "198.51.100.9"));
    expect(negado.status).toBe(429);
    /* O e-mail e o mesmo, então so a primeira gravou. */
    expect(await store.all()).toHaveLength(1);
  });
});

describe("POST /api/waitlist, webhook", () => {
  it("com `WAITLIST_WEBHOOK_URL`, avisa o destino com o registro gravado", async () => {
    vi.stubEnv("WAITLIST_WEBHOOK_URL", "https://hooks.example/wone");
    const fetchMock = vi.fn(async () => new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(pedido(cadastro));
    expect(response.status).toBe(201);

    await tick();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://hooks.example/wone");
    expect(init.method).toBe("POST");

    const enviado = JSON.parse(String(init.body));
    expect(enviado).toMatchObject({
      name: "Ana Souza",
      email: "ana@exemplo.com",
      status: "pending",
    });
    /* O `createdAt` que o destino recebe e o do banco. */
    expect(enviado.createdAt).toBe((await store.all())[0].createdAt);
    expect(enviado.id).toBe((await store.all())[0].id);
  });

  it("webhook respondendo 500 nao muda o 201 do visitante", async () => {
    vi.stubEnv("WAITLIST_WEBHOOK_URL", "https://hooks.example/wone");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(pedido(cadastro));
    await tick();

    expect(response.status).toBe(201);
    expect(await store.all()).toHaveLength(1);
    expect(erro).toHaveBeenCalled();
  });

  it("webhook que nem responde nao muda o 201 nem derruba o processo", async () => {
    vi.stubEnv("WAITLIST_WEBHOOK_URL", "https://hooks.example/wone");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
    );
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(pedido(cadastro));
    await tick();

    expect(response.status).toBe(201);
    expect(await store.all()).toHaveLength(1);
    expect(erro).toHaveBeenCalled();
  });

  it("sem a variavel, nenhuma chamada externa sai", async () => {
    vi.stubEnv("WAITLIST_WEBHOOK_URL", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect((await POST(pedido(cadastro))).status).toBe(201);
    await tick();

    expect(fetchMock).not.toHaveBeenCalled();
    /* E o cadastro continua existindo: o banco e o destino, o webhook e aviso. */
    expect(await store.all()).toHaveLength(1);
  });

  it("cadastro repetido nao avisa o destino de novo", async () => {
    vi.stubEnv("WAITLIST_WEBHOOK_URL", "https://hooks.example/wone");
    const fetchMock = vi.fn(async () => new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await POST(pedido(cadastro));
    await POST(pedido(cadastro));
    await tick();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/waitlist, falha ao gravar", () => {
  it("store que lanca vira 500 `save_failed`, e nao 201 mentiroso", async () => {
    const quebrado: WaitlistStore = {
      ...store,
      add: async () => {
        throw new Error("disco cheio");
      },
    } as unknown as WaitlistStore;
    setWaitlistStoreForTests(quebrado);
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(pedido(cadastro));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ code: "save_failed" });
    expect(erro).toHaveBeenCalled();
  });
});
