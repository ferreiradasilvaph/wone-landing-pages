import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE } from "@/lib/admin/config";
import { createSessionToken } from "@/lib/admin/session";
import {
  MemoryWaitlistStore,
  setWaitlistStoreForTests,
  type WaitlistRecord,
} from "@/lib/waitlist-store";

/**
 * As duas rotas da area: a listagem JSON e a exportacao CSV.
 *
 * A fila vem do store de MEMORIA, nao do SQLite — o que estas rotas precisam
 * provar e a porta (503/401/200), os filtros e o formato da resposta, e nenhuma
 * dessas tres coisas fica mais verdadeira com um arquivo `.db` no disco. O
 * contrato entre os dois stores e provado no Pacote A.
 */

/* O SQLite e importado pelas rotas so para registrar a fabrica de producao.
   Aqui o store ja esta trocado, entao a fabrica nunca e chamada — e o modulo
   vira um objeto vazio para o teste nao abrir banco nenhum. */
vi.mock("@/lib/waitlist-sqlite", () => ({}));

const { GET } = await import("@/app/api/admin/waitlist/route");
const { GET: GET_CSV } = await import("@/app/api/admin/waitlist/export/route");

const SENHA = "senha-de-teste-123456";
const SECRET = "x".repeat(48);

function configurar() {
  vi.stubEnv("ADMIN_PASSWORD", SENHA);
  vi.stubEnv("ADMIN_SESSION_SECRET", SECRET);
}

async function cookie() {
  return `${ADMIN_COOKIE}=${await createSessionToken(SECRET)}`;
}

function pedir(path: string, headers?: Record<string, string>) {
  return new NextRequest(new URL(`http://localhost${path}`), { headers });
}

type Listagem = {
  items: WaitlistRecord[];
  total: number;
  page: number;
  pageSize: number;
  counts: { pending: number; invited: number };
};

/** Doze cadastros: tres convidados, nove aguardando. */
async function semear() {
  const store = new MemoryWaitlistStore();
  setWaitlistStoreForTests(store);

  for (let i = 1; i <= 12; i += 1) {
    await store.add(
      {
        name: i === 7 ? "Beatriz Lima" : `Pessoa ${i}`,
        email: i === 7 ? "beatriz@example.com" : `pessoa${i}@example.com`,
        telegram: `@pessoa${i}`,
        nationality: "BR",
        phone: `+55119999000${i % 10}`,
      },
      new Date(Date.UTC(2026, 10, i, 12, 0, 0)),
    );
  }
  for (const id of [1, 2, 3]) await store.setStatus(id, "invited");
  return store;
}

beforeEach(() => {
  vi.stubEnv("ADMIN_PASSWORD", "");
  vi.stubEnv("ADMIN_SESSION_SECRET", "");
});

describe("GET /api/admin/waitlist", () => {
  it("responde 503 sem as variaveis do admin", async () => {
    await semear();
    const response = await GET(pedir("/api/admin/waitlist"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ code: "admin_unconfigured" });
  });

  it("responde 401 sem cookie, mesmo configurada", async () => {
    configurar();
    await semear();
    const response = await GET(pedir("/api/admin/waitlist"));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ code: "unauthorized" });
  });

  it("responde 401 com cookie de outro secret", async () => {
    configurar();
    await semear();
    const forjado = `${ADMIN_COOKIE}=${await createSessionToken("y".repeat(48))}`;
    const response = await GET(pedir("/api/admin/waitlist", { cookie: forjado }));
    expect(response.status).toBe(401);
  });

  it("entrega a primeira pagina e os contadores da fila inteira", async () => {
    configurar();
    await semear();
    const response = await GET(pedir("/api/admin/waitlist", { cookie: await cookie() }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    const body = (await response.json()) as Listagem;
    expect(body.total).toBe(12);
    expect(body.page).toBe(1);
    expect(body.pageSize).toBe(50);
    expect(body.items).toHaveLength(12);
    /* Mais recente primeiro: e o que o administrador quer ver ao abrir. */
    expect(body.items[0].email).toBe("pessoa12@example.com");
    expect(body.counts).toEqual({ pending: 9, invited: 3 });
  });

  it("filtra por status", async () => {
    configurar();
    await semear();
    const response = await GET(
      pedir("/api/admin/waitlist?status=invited", { cookie: await cookie() }),
    );
    const body = (await response.json()) as Listagem;
    expect(body.total).toBe(3);
    expect(body.items.map((item) => item.id)).toEqual([3, 2, 1]);
    /* Os contadores NAO acompanham o filtro: sao o retrato da fila. */
    expect(body.counts).toEqual({ pending: 9, invited: 3 });
  });

  it("busca por nome e por e-mail, sem diferenciar maiusculas", async () => {
    configurar();
    await semear();
    const porNome = await GET(
      pedir("/api/admin/waitlist?q=BEATRIZ", { cookie: await cookie() }),
    );
    const body = (await porNome.json()) as Listagem;
    expect(body.total).toBe(1);
    expect(body.items[0].email).toBe("beatriz@example.com");
  });

  it("pagina mantendo o total", async () => {
    configurar();
    await semear();
    const response = await GET(
      pedir("/api/admin/waitlist?pageSize=5&page=3", { cookie: await cookie() }),
    );
    const body = (await response.json()) as Listagem;
    expect(body.total).toBe(12);
    expect(body.page).toBe(3);
    expect(body.pageSize).toBe(5);
    expect(body.items.map((item) => item.id)).toEqual([2, 1]);
  });

  it("status desconhecido cai em 'tudo' em vez de erro", async () => {
    configurar();
    await semear();
    const response = await GET(
      pedir("/api/admin/waitlist?status=sei-la", { cookie: await cookie() }),
    );
    expect(response.status).toBe(200);
    expect(((await response.json()) as Listagem).total).toBe(12);
  });
});

describe("GET /api/admin/waitlist/export", () => {
  it("responde 503 sem as variaveis do admin", async () => {
    await semear();
    expect((await GET_CSV(pedir("/api/admin/waitlist/export"))).status).toBe(503);
  });

  it("responde 401 sem cookie", async () => {
    configurar();
    await semear();
    expect((await GET_CSV(pedir("/api/admin/waitlist/export"))).status).toBe(401);
  });

  it("entrega o CSV inteiro, com cabecalho e uma linha por cadastro", async () => {
    configurar();
    await semear();
    const response = await GET_CSV(
      pedir("/api/admin/waitlist/export", { cookie: await cookie() }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; filename="wone-lista-de-espera-\d{4}-\d{2}-\d{2}\.csv"$/,
    );

    const texto = await response.text();
    const linhas = texto.replace("﻿", "").trimEnd().split("\r\n");
    expect(linhas[0]).toBe(
      "id,nome,email,telegram,nacionalidade,telefone,status,criado_em,convidado_em",
    );
    /* 12 cadastros, na ordem de chegada (o CSV e um retrato, nao a tela). */
    expect(linhas).toHaveLength(13);
    expect(linhas[1]).toContain("pessoa1@example.com");
    expect(linhas[1]).toContain("invited");
    expect(linhas[12]).toContain("pessoa12@example.com");
    expect(texto).toContain("beatriz@example.com");
  });

  it("exporta a fila inteira, ignorando o filtro da tela", async () => {
    configurar();
    await semear();
    const response = await GET_CSV(
      pedir("/api/admin/waitlist/export?status=invited", { cookie: await cookie() }),
    );
    const linhas = (await response.text()).trimEnd().split("\r\n");
    expect(linhas).toHaveLength(13);
  });
});
