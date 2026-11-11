/**
 * O contrato do store, rodado nas duas implementacoes: memoria e SQLite.
 *
 * O de SQLite abre arquivo de verdade numa pasta temporaria do sistema (nao
 * `:memory:`) porque e o arquivo que a producao usa: migracao por
 * `PRAGMA user_version`, UNIQUE de e-mail valendo no disco, `LIKE` do SQLite de
 * verdade. Um banco em memoria passaria por tudo isso sem provar o caminho que
 * roda no container.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MemoryWaitlistStore, normalizeQuery } from "@/lib/waitlist-store";
import { SqliteWaitlistStore } from "@/lib/waitlist-sqlite";
import { describeWaitlistStoreContract } from "../helpers/store-contract";

const pastas: string[] = [];

afterAll(() => {
  for (const pasta of pastas) rmSync(pasta, { recursive: true, force: true });
});

describeWaitlistStoreContract("MemoryWaitlistStore", async () => ({
  store: new MemoryWaitlistStore(),
  close() {},
}));

describeWaitlistStoreContract("SqliteWaitlistStore", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "wone-waitlist-"));
  pastas.push(pasta);
  const store = new SqliteWaitlistStore(join(pasta, "wone.db"));
  return { store, close: () => store.close() };
});

describe("SqliteWaitlistStore, o que e so dele", () => {
  it("cria a pasta do banco se ela nao existir", async () => {
    const pasta = mkdtempSync(join(tmpdir(), "wone-waitlist-"));
    pastas.push(pasta);

    /* Duas pastas que ainda nao existem: e o caso do primeiro `docker run` com
       o volume montado vazio em `/app/data`. */
    const store = new SqliteWaitlistStore(join(pasta, "a", "b", "wone.db"));
    const { record } = await store.add({ name: "Ana", email: "ana@exemplo.com" });
    expect(record.id).toBe(1);
    store.close();
  });

  it("reabrir o mesmo arquivo encontra o que ja estava gravado", async () => {
    const pasta = mkdtempSync(join(tmpdir(), "wone-waitlist-"));
    pastas.push(pasta);
    const arquivo = join(pasta, "wone.db");

    const primeiro = new SqliteWaitlistStore(arquivo);
    await primeiro.add({ name: "Ana", email: "ana@exemplo.com" });
    primeiro.close();

    /* A migracao roda de novo e nao pode explodir nem duplicar nada: e o que
       acontece a cada reinicio do container. */
    const segundo = new SqliteWaitlistStore(arquivo);
    expect((await segundo.findByEmail("ana@exemplo.com"))?.name).toBe("Ana");
    expect(await segundo.all()).toHaveLength(1);
    segundo.close();
  });

  it("aceita `:memory:` sem tentar criar pasta", async () => {
    const store = new SqliteWaitlistStore(":memory:");
    const { record } = await store.add({ name: "Ana", email: "ana@exemplo.com" });
    expect(record.id).toBe(1);
    store.close();
  });
});

describe("normalizeQuery", () => {
  it("corrige pagina e tamanho invalidos em vez de reclamar", () => {
    expect(normalizeQuery()).toMatchObject({ page: 1, pageSize: 50 });
    expect(normalizeQuery({ page: 0 })).toMatchObject({ page: 1 });
    expect(normalizeQuery({ page: -3 })).toMatchObject({ page: 1 });
    expect(normalizeQuery({ page: 1.5 })).toMatchObject({ page: 1 });
    expect(normalizeQuery({ pageSize: 9_000 })).toMatchObject({ pageSize: 200 });
  });

  it("normaliza a busca: sem espaco nas pontas, em minusculas, vazia e nenhuma", () => {
    expect(normalizeQuery({ search: "  Ana  " }).search).toBe("ana");
    expect(normalizeQuery({ search: "   " }).search).toBeUndefined();
  });
});
