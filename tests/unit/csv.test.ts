import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/admin/csv";
import type { WaitlistRecord } from "@/lib/waitlist-store";

/**
 * A exportacao CSV.
 *
 * Os casos aqui nao sao hipoteticos: o conteudo das celulas vem de um
 * formulario PUBLICO, entao nome com virgula, nome com aspas e nome que comeca
 * com `=` sao coisas que vao chegar. Cada `it` abaixo corresponde a um jeito
 * conhecido de o arquivo abrir errado (ou de executar formula) na maquina de
 * quem administra.
 */

const BOM = "﻿";

function registro(extra: Partial<WaitlistRecord> = {}): WaitlistRecord {
  return {
    id: 1,
    name: "Ana",
    email: "ana@example.com",
    telegram: "@ana",
    nationality: "BR",
    phone: "+5511999999999",
    status: "pending",
    createdAt: "2026-11-10T12:00:00.000Z",
    updatedAt: "2026-11-10T12:00:00.000Z",
    invitedAt: null,
    ...extra,
  };
}

/** As linhas sem o BOM, para comparar texto por texto. */
function linhas(csv: string) {
  return csv.replace(BOM, "").replace(/\r\n$/, "").split("\r\n");
}

describe("toCsv", () => {
  it("abre com BOM de UTF-8", () => {
    /* Sem o BOM o Excel do Windows le o arquivo como ANSI e "Joao Goncalves"
       aparece com os acentos quebrados na primeira coluna que alguem ve. */
    expect(toCsv([])).toMatch(/^﻿/);
  });

  it("tem o cabecalho fixo, em portugues e nesta ordem", () => {
    expect(linhas(toCsv([]))[0]).toBe(
      "id,nome,email,telegram,nacionalidade,telefone,status,criado_em,convidado_em",
    );
  });

  it("separa registros com CRLF e fecha a ultima linha", () => {
    const csv = toCsv([registro(), registro({ id: 2, email: "b@example.com" })]);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(4); /* cabecalho + 2 linhas + fim */
    expect(csv).not.toMatch(/[^\r]\n/);
  });

  it("escreve a linha completa, na ordem do cabecalho", () => {
    const csv = toCsv([registro({ invitedAt: "2026-11-11T09:00:00.000Z", status: "invited" })]);
    /* O apostrofo no `@ana` e no `+5511…` NAO e sujeira: `@` e `+` abrem
       formula no Excel, e e o apostrofo que faz a celula ser texto. A planilha
       nao o mostra — exibe `@ana` e `+5511999999999` —, e sem ele o telefone
       com DDI vira erro de formula na coluna inteira. */
    expect(linhas(csv)[1]).toBe(
      "1,Ana,ana@example.com,'@ana,BR,'+5511999999999,invited,2026-11-10T12:00:00.000Z,2026-11-11T09:00:00.000Z",
    );
  });

  it("deixa campos ausentes vazios, sem escrever `undefined` nem `null`", () => {
    const csv = toCsv([
      registro({ telegram: undefined, nationality: undefined, phone: undefined }),
    ]);
    expect(linhas(csv)[1]).toBe("1,Ana,ana@example.com,,,,pending,2026-11-10T12:00:00.000Z,");
  });

  it("poe entre aspas o campo com virgula", () => {
    const csv = toCsv([registro({ name: "Silva, Jr." })]);
    /* Sem as aspas, esta virgula empurraria todas as colunas seguintes desta
       linha uma casa para a direita. */
    expect(linhas(csv)[1]).toContain('"Silva, Jr."');
  });

  it("dobra as aspas de dentro do campo", () => {
    const csv = toCsv([registro({ name: 'Ana "Nina" Souza' })]);
    expect(linhas(csv)[1]).toContain('"Ana ""Nina"" Souza"');
  });

  it("poe entre aspas o campo com quebra de linha", () => {
    const csv = toCsv([registro({ name: "Ana\nSouza" })]);
    expect(csv).toContain('"Ana\nSouza"');
    /* A quebra de dentro do campo nao pode ser confundida com fim de registro:
       o arquivo continua com cabecalho + 1 linha. */
    expect(linhas(csv)).toHaveLength(2);
  });

  it.each([
    ["=1+1", "'=1+1"],
    ["+55 11 99999-9999", "'+55 11 99999-9999"],
    ["-2", "'-2"],
    ["@canal", "'@canal"],
  ])("neutraliza formula: %s", (entrada, esperado) => {
    /* Celula que comeca com `= + - @` e FORMULA para Excel e Sheets, e existem
       formulas que fazem pedido de rede. Como o valor vem de formulario
       publico, o apostrofo e o que impede a planilha de executar o que um
       visitante escreveu. */
    const csv = toCsv([registro({ name: entrada })]);
    expect(linhas(csv)[1].split(",")[1]).toBe(esperado);
  });

  it("neutraliza a formula ANTES de decidir as aspas", () => {
    const csv = toCsv([registro({ name: '=HYPERLINK("http://x","a")' })]);
    /* O valor tem virgula e aspas, entao vai entre aspas — com o apostrofo
       dentro, que e o que a planilha le primeiro. */
    expect(linhas(csv)[1]).toContain(`"'=HYPERLINK(""http://x"",""a"")"`);
  });

  it("sem registros entrega so o cabecalho", () => {
    expect(toCsv([])).toBe(
      `${BOM}id,nome,email,telegram,nacionalidade,telefone,status,criado_em,convidado_em\r\n`,
    );
  });
});
