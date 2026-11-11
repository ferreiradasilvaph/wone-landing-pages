/* O import e por EFEITO COLATERAL: `waitlist-sqlite` registra a fabrica do
   store de producao ao ser carregado. Fica aqui, e nao em `waitlist.ts`, para
   que `node:sqlite` entre no grafo so desta rota — e para que os testes, que
   trocam o store antes de chamar o `POST`, possam exercitar a gravacao sem
   abrir arquivo nenhum. */
import "@/lib/waitlist-sqlite";

import { saveWaitlistEntry } from "@/lib/waitlist";
import { clientAddress, waitlistPolicy } from "@/lib/rate-limit";
import { parseWaitlistBody } from "@/lib/waitlist-validate";
import type { WaitlistErrorCode, WaitlistFieldErrors } from "@/lib/waitlist-errors";

/**
 * Resposta de erro: um codigo, nunca uma frase.
 *
 * O corpo e `{ "code": "invalid_fields" }`, e `{ code, fields }` quando ha erro
 * por campo. Quem escolhe a frase e o dicionario do cliente, que sabe o idioma;
 * esta rota nao sabe, e o motivo esta em `src/lib/waitlist-errors.ts`. O tipo
 * `WaitlistErrorCode` e o que impede um codigo inventado aqui de passar sem a
 * traducao correspondente nos dois dicionarios.
 */
function erro(
  code: WaitlistErrorCode,
  status: number,
  opcoes?: { fields?: WaitlistFieldErrors; headers?: HeadersInit },
) {
  const { fields, headers } = opcoes ?? {};
  return Response.json(fields ? { code, fields } : { code }, { status, headers });
}

/**
 * `POST /api/waitlist` — entrar na fila de espera.
 *
 * A ordem das quatro etapas e deliberada:
 *
 * 1. LER E VALIDAR o corpo, com teto de 4 kB antes de qualquer coisa.
 * 2. ARMADILHA: se `website` veio preenchido, 201 e nada e gravado.
 * 3. RATE LIMIT, em camadas (`waitlistPolicy`).
 * 4. GRAVAR e responder 201 — igual para cadastro novo e repetido.
 *
 * Por que o rate limit vem DEPOIS da validacao de formato: cota e de gente, e
 * corpo invalido quase nunca e gente mal-intencionada — e um `curl` de teste,
 * um retry de um cliente antigo, um proxy que mexeu no corpo. Contar esses
 * pedidos deixaria o visitante seguinte, atras do mesmo IP de operadora, sem
 * cota por causa de um erro que nao foi dele. O custo de validar antes de
 * contar e limitado de proposito pelo teto de 4 kB, que e conferido na PRIMEIRA
 * linha de `parseWaitlistBody`: um corpo gigante e recusado sem `JSON.parse`,
 * então o pior caso de quem martela a rota com lixo e um parse de 4 kB.
 *
 * E a armadilha vem antes do rate limit porque ela nao e rate limit, e a camada
 * zero: um robo barrado por ela nao deve gastar cota nenhuma — nem a dele, nem
 * a do site — e nao pode receber resposta diferente de quem passou, ou aprende
 * a diferenca.
 */
export async function POST(request: Request) {
  /* O corpo e lido como texto antes de virar JSON: assim o tamanho e conferido
     com o que realmente chegou, e nao com o que o cliente diz no
     `Content-Length`, que ninguem e obrigado a mandar nem a mandar certo. */
  const parsed = parseWaitlistBody(await request.text());

  if (parsed.ok && parsed.honeypot) {
    /* 201 identico ao sucesso: para o robo, indistinguivel de ter funcionado. */
    console.log("[waitlist] armadilha preenchida; cadastro descartado");
    return Response.json({ ok: true }, { status: 201 });
  }

  if (!parsed.ok) {
    return erro(parsed.code, parsed.status, { fields: parsed.fields });
  }

  const decision = waitlistPolicy.check({
    ip: clientAddress(request),
    email: parsed.entry.email,
    /* Chave fixa: o balde do site inteiro tem um balde so. */
    global: "site",
  });

  if (!decision.allowed) {
    console.warn(
      `[waitlist] limite de ${decision.strategy} atingido; 429 por ${decision.retryAfterSeconds}s`,
    );
    return erro("rate_limited", 429, {
      /* O numero vem de quem negou — cada estrategia sabe quando a vaga volta.
         Antes era "60" cravado, que mentia para as janelas longas. */
      headers: { "Retry-After": String(decision.retryAfterSeconds) },
    });
  }

  try {
    await saveWaitlistEntry(parsed.entry);
  } catch (error) {
    console.error("[waitlist] falha ao registrar cadastro", error);
    return erro("save_failed", 500);
  }

  /* O MESMO 201 para cadastro novo e para e-mail repetido. Dizer "voce ja esta
     na fila" transformaria a rota em consulta: qualquer um descobriria, um
     e-mail por vez, quem esta na lista. */
  return Response.json({ ok: true }, { status: 201 });
}
