/**
 * As nacionalidades aceitas e o ponto unico de gravacao da fila de espera.
 *
 * Este modulo nao importa `node:sqlite` de proposito: quem traz a implementacao
 * de producao e a rota (`import "@/lib/waitlist-sqlite"`), e o store chega aqui
 * pelo registro de `waitlist-store.ts`. Assim `saveWaitlistEntry` pode ser
 * testada contra o store de memoria sem abrir banco, e a lista de
 * nacionalidades — que o formulario alcanca por tipos — nao arrasta um modulo
 * de servidor para o bundle do navegador.
 */

import { after } from "next/server";
import {
  getWaitlistStore,
  type AddResult,
  type NewWaitlistEntry,
  type WaitlistRecord,
} from "./waitlist-store";

/**
 * As nacionalidades aceitas. Esta lista e a fonte da verdade.
 *
 * A rota aceitava qualquer string de ate 120 caracteres em `nationality`, então
 * o lead podia chegar ao webhook com qualquer coisa no campo — e quem le a
 * planilha do outro lado nao tem como saber se "BR", "Brasil" e "br" sao a
 * mesma pessoa de tres cadastros ou tres lixos de um POST na mao.
 *
 * Os rotulos traduzidos vivem em `form.countries` de `src/i18n/pt.ts` e
 * `en.ts`, porque cada idioma escreve "Brasil"/"Brazil" do seu jeito; mas os
 * CODIGOS sao estes, e o dicionario e a traducao da lista, nao a lista.
 */
export const NATIONALITIES = ["BR", "AR", "MX", "CO", "OT"] as const;

export type Nationality = (typeof NATIONALITIES)[number];

/** Guarda de tipo para a string que chega no corpo do POST. */
export function isNationality(value: string): value is Nationality {
  return (NATIONALITIES as readonly string[]).includes(value);
}

/**
 * O que a rota entrega para gravar.
 *
 * Virou apelido de `NewWaitlistEntry` quando o cadastro passou a ir para o
 * banco: o `createdAt` que este tipo carregava era inventado pela rota, e agora
 * quem o escreve e o store — e e ele que vale, porque e o que fica no disco.
 */
export type WaitlistEntry = NewWaitlistEntry;

/** Depois disto o destino do webhook e considerado fora do ar. */
const TIMEOUT_MS = 8_000;

/** E-mail no log sai mascarado: log de producao nao e lugar de dado pessoal. */
function masked(entry: NewWaitlistEntry) {
  return {
    ...entry,
    email: entry.email.replace(/^(.).*(@.*)$/, "$1***$2"),
    phone: entry.phone ? `***${entry.phone.slice(-4)}` : undefined,
  };
}

/**
 * Roda a tarefa depois da resposta, quando ha uma resposta para esperar.
 *
 * `after()` e a forma do Next 16 de fazer trabalho que nao deve atrasar o 201 —
 * e o webhook e exatamente isso: o visitante nao tem por que esperar o n8n de
 * alguem responder para ler "voce esta na fila". Mas `after()` so existe dentro
 * do escopo de um pedido; chamada fora dele (nos testes, num script) ela lanca.
 * O `catch` nao e preguica: fora de um pedido nao existe "depois da resposta",
 * então executar na hora e a unica leitura possivel da mesma intencao.
 */
function scheduleAfterResponse(task: () => void | Promise<void>) {
  try {
    /* `require` sincrono disfarcado de import dinamico nao da: `after` precisa
       ser chamada DENTRO do escopo do pedido, e um `await` aqui ja sairia dele.
       Por isso o import e estatico, no topo do modulo. */
    after(task);
  } catch {
    void task();
  }
}

/**
 * Avisa o destino externo, se houver um.
 *
 * O webhook deixou de ser o lugar onde o cadastro vive e virou notificacao: o
 * dado esta no banco antes de a resposta sair. Por isso a falha aqui e log e
 * nao erro — com `after()`, a resposta 201 ja foi enviada quando isto roda, e
 * nao existe status HTTP para devolver a ninguem. Antes era o contrario: o
 * webhook era a unica copia, então a falha dele tinha de virar 500.
 */
async function notify(destination: string, record: WaitlistRecord) {
  try {
    const response = await fetch(destination, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!response.ok) {
      console.error(
        `[waitlist] webhook respondeu ${response.status} ${response.statusText}`,
      );
    }
  } catch (error) {
    console.error("[waitlist] webhook nao respondeu", error);
  }
}

/**
 * Ponto unico de persistencia da fila de espera.
 *
 * Grava no store ANTES de a rota responder 201 — o visitante so le "voce esta
 * na fila" depois de a linha existir. O webhook, que era o destino, agora e
 * aviso: sai depois da resposta e so para cadastro novo, porque notificar de
 * novo quem ja estava na fila so faria barulho do outro lado.
 *
 * E-mail repetido NAO e erro e nao e dito a ninguem: devolve a linha que ja
 * existia, a rota responde o mesmo 201 do primeiro cadastro, e assim a rota nao
 * serve de oraculo para descobrir quem esta na lista.
 */
export async function saveWaitlistEntry(entry: NewWaitlistEntry): Promise<AddResult> {
  const result = await getWaitlistStore().add(entry);

  console.log(
    result.created ? "[waitlist] novo cadastro" : "[waitlist] cadastro repetido",
    JSON.stringify(masked(result.record)),
  );

  /* Lida na chamada, e nao no topo do modulo: `process.env` no topo congela o
     valor na primeira importacao, o que no `next dev` significa congelar entre
     recargas e, nos testes, tornar `vi.stubEnv` inutil. */
  const destination = process.env.WAITLIST_WEBHOOK_URL;

  if (destination && result.created) {
    const record = result.record;
    scheduleAfterResponse(() => notify(destination, record));
  }

  return result;
}
