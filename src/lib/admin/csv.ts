/**
 * A fila de espera em CSV, para abrir no Excel ou no Sheets.
 *
 * Tres detalhes aqui nao sao preciosismo — cada um e um defeito que ja arruinou
 * exportacao de alguem:
 *
 * 1. ESCAPE (RFC 4180). Campo com virgula, aspas ou quebra de linha vai entre
 *    aspas, e aspas de dentro dobram. Sem isso, um nome "Silva, Jr." desloca
 *    todas as colunas daquela linha para a direita e o arquivo deixa de abrir
 *    como tabela.
 * 2. INJECAO DE FORMULA. Celula que comeca com `=`, `+`, `-` ou `@` e lida como
 *    FORMULA pelo Excel e pelo Sheets, e existem formulas que fazem pedido de
 *    rede (`=HYPERLINK`, `=WEBSERVICE`). Como o conteudo vem de um formulario
 *    publico, qualquer um poderia cadastrar o nome `=WEBSERVICE("...")` e
 *    exfiltrar a planilha no momento em que o administrador a abrisse. O
 *    apostrofo na frente neutraliza: o valor continua legivel e deixa de ser
 *    codigo.
 * 3. BOM e `\r\n`. O Excel no Windows abre CSV em UTF-8 como se fosse ANSI
 *    quando nao ha BOM — "Joao" vira "JoÃ£o" na primeira coluna que alguem ve.
 *    O CRLF e o que a RFC manda e o que o Excel espera como quebra de registro.
 */

import type { WaitlistRecord } from "@/lib/waitlist-store";

/* Cabecalho em portugues porque quem abre a planilha e o administrador, nao o
   banco. A ordem e fixa: scripts e planilhas de quem recebe o arquivo contam
   com ela. */
const HEADER = "id,nome,email,telegram,nacionalidade,telefone,status,criado_em,convidado_em";

/** O byte-order mark de UTF-8. */
const BOM = "﻿";

/** Caracteres que fazem o Excel tratar a celula como formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** Precisa de aspas: virgula (separador), aspas (delimitador) ou quebra. */
const NEEDS_QUOTES = /["\r\n,]/;

function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";

  let text = String(value);
  if (text === "") return "";

  if (FORMULA_START.test(text)) text = `'${text}`;
  if (NEEDS_QUOTES.test(text)) text = `"${text.replace(/"/g, '""')}"`;

  return text;
}

/** A fila inteira em CSV, pronta para `Content-Disposition: attachment`. */
export function toCsv(rows: WaitlistRecord[]): string {
  const lines = [
    HEADER,
    ...rows.map((row) =>
      [
        row.id,
        row.name,
        row.email,
        row.telegram,
        row.nationality,
        row.phone,
        row.status,
        row.createdAt,
        row.invitedAt,
      ]
        .map(cell)
        .join(","),
    ),
  ];

  /* Quebra tambem na ultima linha: a RFC a permite, e varios leitores engolem
     a ultima linha sem ela. */
  return `${BOM}${lines.join("\r\n")}\r\n`;
}
