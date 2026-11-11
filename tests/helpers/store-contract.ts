/**
 * O contrato do `WaitlistStore`, escrito uma vez e rodado contra as duas
 * implementacoes.
 *
 * `MemoryWaitlistStore` e a referencia de comportamento e `SqliteWaitlistStore`
 * e a de producao; se as duas tiverem suite propria, elas divergem no primeiro
 * detalhe que alguem esquecer de copiar — e o detalhe que divergir sera
 * exatamente o que o teste de memoria nao cobre. Aqui as duas respondem as
 * mesmas perguntas: so o que criar o store muda.
 *
 * `factory` devolve o store e como fecha-lo: o de SQLite abre arquivo e precisa
 * de `close()`; o de memoria nao, e devolve um `close` vazio.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WaitlistStore } from "@/lib/waitlist-store";

export type StoreHandle = {
  store: WaitlistStore;
  close(): Promise<void> | void;
};

export function describeWaitlistStoreContract(
  name: string,
  factory: () => Promise<StoreHandle>,
) {
  describe(name, () => {
    let handle: StoreHandle;
    let store: WaitlistStore;

    beforeEach(async () => {
      handle = await factory();
      store = handle.store;
    });

    afterEach(async () => {
      await handle.close();
    });

    const ana = {
      name: "Ana Souza",
      email: "ana@exemplo.com",
      telegram: "anasouza",
      nationality: "BR" as const,
      phone: "+55 11 90000-0000",
    };

    it("grava o cadastro e devolve a linha com id, status e datas", async () => {
      const result = await store.add(ana, new Date("2026-01-02T03:04:05.000Z"));

      expect(result.created).toBe(true);
      expect(result.record).toMatchObject({
        name: "Ana Souza",
        email: "ana@exemplo.com",
        telegram: "anasouza",
        nationality: "BR",
        phone: "+55 11 90000-0000",
        status: "pending",
        createdAt: "2026-01-02T03:04:05.000Z",
        updatedAt: "2026-01-02T03:04:05.000Z",
        invitedAt: null,
      });
      expect(result.record.id).toBeGreaterThan(0);
    });

    it("guarda os opcionais ausentes como ausentes, nao como string vazia", async () => {
      const { record } = await store.add({ name: "Bia", email: "bia@exemplo.com" });

      expect(record.telegram).toBeUndefined();
      expect(record.nationality).toBeUndefined();
      expect(record.phone).toBeUndefined();
    });

    it("e-mail repetido devolve a linha existente e nao cria outra", async () => {
      const primeiro = await store.add(ana);
      const segundo = await store.add({ ...ana, name: "Outro Nome" });

      expect(segundo.created).toBe(false);
      expect(segundo.record.id).toBe(primeiro.record.id);
      /* O nome da segunda tentativa NAO sobrescreve o da primeira: quem chegou
         primeiro e quem esta na fila. */
      expect(segundo.record.name).toBe("Ana Souza");
      expect(await store.all()).toHaveLength(1);
    });

    it("lista do mais recente para o mais antigo", async () => {
      await store.add({ name: "Um", email: "um@exemplo.com" });
      await store.add({ name: "Dois", email: "dois@exemplo.com" });
      await store.add({ name: "Tres", email: "tres@exemplo.com" });

      const page = await store.list();
      expect(page.items.map((row) => row.email)).toEqual([
        "tres@exemplo.com",
        "dois@exemplo.com",
        "um@exemplo.com",
      ]);
      expect(page.total).toBe(3);
      expect(page.page).toBe(1);
      expect(page.pageSize).toBe(50);
    });

    it("filtra por status", async () => {
      const um = await store.add({ name: "Um", email: "um@exemplo.com" });
      await store.add({ name: "Dois", email: "dois@exemplo.com" });
      await store.setStatus(um.record.id, "invited");

      const convidados = await store.list({ status: "invited" });
      expect(convidados.total).toBe(1);
      expect(convidados.items[0].email).toBe("um@exemplo.com");

      const pendentes = await store.list({ status: "pending" });
      expect(pendentes.total).toBe(1);
      expect(pendentes.items[0].email).toBe("dois@exemplo.com");
    });

    it("busca por trecho de nome ou e-mail, sem diferenciar maiusculas", async () => {
      await store.add({ name: "Ana Souza", email: "ana@exemplo.com" });
      await store.add({ name: "Bruno Lima", email: "bruno@outro.com" });

      expect((await store.list({ search: "SOU" })).items.map((r) => r.name)).toEqual([
        "Ana Souza",
      ]);
      expect((await store.list({ search: "ana" })).items.map((r) => r.name)).toEqual([
        "Ana Souza",
      ]);
      expect((await store.list({ search: "OUTRO.COM" })).items.map((r) => r.name)).toEqual([
        "Bruno Lima",
      ]);
      expect((await store.list({ search: "  bruno  " })).total).toBe(1);
      expect((await store.list({ search: "ninguem" })).total).toBe(0);
    });

    it("busca combina com o filtro de status", async () => {
      const ana2 = await store.add({ name: "Ana Souza", email: "ana@exemplo.com" });
      await store.add({ name: "Ana Prado", email: "prado@exemplo.com" });
      await store.setStatus(ana2.record.id, "invited");

      const page = await store.list({ search: "ana", status: "pending" });
      expect(page.total).toBe(1);
      expect(page.items[0].email).toBe("prado@exemplo.com");
    });

    it("`%` e `_` na busca sao texto, nao curinga", async () => {
      await store.add({ name: "Cem por Cento", email: "cem@exemplo.com" });
      await store.add({ name: "100%_real", email: "real@exemplo.com" });

      expect((await store.list({ search: "%" })).total).toBe(1);
      expect((await store.list({ search: "0%_r" })).items[0].email).toBe(
        "real@exemplo.com",
      );
      expect((await store.list({ search: "c_m" })).total).toBe(0);
    });

    it("pagina mantendo a ordem e o total", async () => {
      for (let i = 1; i <= 5; i += 1) {
        await store.add({ name: `Pessoa ${i}`, email: `p${i}@exemplo.com` });
      }

      const segunda = await store.list({ page: 2, pageSize: 2 });
      expect(segunda.items.map((row) => row.email)).toEqual([
        "p3@exemplo.com",
        "p2@exemplo.com",
      ]);
      expect(segunda.total).toBe(5);
      expect(segunda.page).toBe(2);
      expect(segunda.pageSize).toBe(2);

      const terceira = await store.list({ page: 3, pageSize: 2 });
      expect(terceira.items.map((row) => row.email)).toEqual(["p1@exemplo.com"]);

      /* Pagina depois do fim e vazia, nao erro: o administrador pode ter
         filtrado estando na pagina 4. */
      expect((await store.list({ page: 9, pageSize: 2 })).items).toEqual([]);
    });

    it("`get` acha pelo id e devolve `null` para id que nao existe", async () => {
      const { record } = await store.add(ana);

      expect((await store.get(record.id))?.email).toBe("ana@exemplo.com");
      expect(await store.get(record.id + 999)).toBeNull();
    });

    it("`findByEmail` acha pelo e-mail normalizado", async () => {
      await store.add(ana);

      expect((await store.findByEmail("ana@exemplo.com"))?.name).toBe("Ana Souza");
      expect(await store.findByEmail("ninguem@exemplo.com")).toBeNull();
    });

    it("`setStatus` marca convidado com data e volta para pendente sem ela", async () => {
      const { record } = await store.add(ana, new Date("2026-01-01T00:00:00.000Z"));

      const convidado = await store.setStatus(
        record.id,
        "invited",
        new Date("2026-02-03T04:05:06.000Z"),
      );
      expect(convidado).toMatchObject({
        status: "invited",
        invitedAt: "2026-02-03T04:05:06.000Z",
        updatedAt: "2026-02-03T04:05:06.000Z",
        /* A data de chegada na fila nao se mexe ao convidar. */
        createdAt: "2026-01-01T00:00:00.000Z",
      });

      const voltou = await store.setStatus(
        record.id,
        "pending",
        new Date("2026-03-03T00:00:00.000Z"),
      );
      expect(voltou).toMatchObject({
        status: "pending",
        invitedAt: null,
        updatedAt: "2026-03-03T00:00:00.000Z",
      });

      /* E o que ficou gravado e o que foi devolvido, nao so o retorno. */
      expect((await store.get(record.id))?.invitedAt).toBeNull();
    });

    it("`setStatus` em id inexistente devolve `null`", async () => {
      expect(await store.setStatus(4_242, "invited")).toBeNull();
    });

    it("`counts` traz os dois status, inclusive o zerado", async () => {
      expect(await store.counts()).toEqual({ pending: 0, invited: 0 });

      const um = await store.add({ name: "Um", email: "um@exemplo.com" });
      await store.add({ name: "Dois", email: "dois@exemplo.com" });
      expect(await store.counts()).toEqual({ pending: 2, invited: 0 });

      await store.setStatus(um.record.id, "invited");
      expect(await store.counts()).toEqual({ pending: 1, invited: 1 });
    });

    it("`all` devolve tudo na ordem de chegada, para o CSV", async () => {
      await store.add({ name: "Um", email: "um@exemplo.com" });
      await store.add({ name: "Dois", email: "dois@exemplo.com" });

      expect((await store.all()).map((row) => row.email)).toEqual([
        "um@exemplo.com",
        "dois@exemplo.com",
      ]);
    });

    it("`list` nao devolve a linha por referencia: mexer no retorno nao mexe no store", async () => {
      const { record } = await store.add(ana);
      const page = await store.list();
      page.items[0].name = "Mexido";

      expect((await store.get(record.id))?.name).toBe("Ana Souza");
    });
  });
}
