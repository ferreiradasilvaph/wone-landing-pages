/**
 * Freio de mao das rotas publicas, em camadas.
 *
 * `/api/waitlist` aceita POST de qualquer um, sem autenticacao — que e o que
 * uma lista de espera precisa ser. Antes havia um limite so: dez por minuto por
 * endereco, janela deslizante em memoria. Ele resolve o laco de `curl` de um
 * endereco e nada mais: quem roda o mesmo laco atras de cem IPs residenciais
 * passa inteiro, e quem martela o MESMO e-mail de IPs diferentes tambem.
 *
 * Entao o limite virou uma POLITICA: uma lista de regras, cada uma com a sua
 * estrategia e a sua chave, todas consultadas antes de qualquer uma contar.
 * Essa ordem — `peek` em todas, `consume` so se todas permitem — e o ponto do
 * desenho. Se cada regra contasse na hora em que fosse consultada, um pedido
 * barrado pela quarta regra ja teria gasto cota nas tres primeiras, e um visitante
 * legitimo chegando logo depois pagaria pelo robo que acabou de ser barrado.
 *
 * O relogio e injetavel (`Clock`) porque janela de 24 h nao se testa esperando
 * 24 h — nem dormindo 10 ms e fingindo.
 *
 * A contagem e em memoria, de proposito. O site roda num container so atras do
 * Easypanel, então um `Map` no processo cobre o caso real sem acrescentar Redis
 * a infraestrutura. Se um dia houver mais de uma replica, cada uma passa a ter
 * o seu proprio limite — o teto efetivo multiplica pelo numero de replicas, e
 * ai vale trocar a implementacao das estrategias por um contador compartilhado.
 * A interface `Strategy` e o que torna essa troca local: `peek`/`consume` e tudo
 * o que a politica conhece.
 *
 * Reiniciar o container zera a contagem. Tambem de proposito: o limite existe
 * para conter abuso barato, nao para ser um registro duravel.
 */

/** Milissegundos desde o epoch. Injetavel para os testes. */
export type Clock = () => number;

export type Decision =
  | { allowed: true }
  /** `strategy` e o nome de quem negou: e o que vai para o log e para o 429. */
  | { allowed: false; retryAfterSeconds: number; strategy: string };

export interface Strategy {
  readonly name: string;
  /** Decide sem contar. Puro: nao escreve nada. */
  peek(key: string, now: number): Decision;
  /** Conta o pedido. Chamado so depois de todas as regras permitirem. */
  consume(key: string, now: number): void;
}

/** O que as fabricas devolvem: `Strategy` mais uma janela para os testes. */
export interface InspectableStrategy extends Strategy {
  /** Quantas chaves o Map guarda agora. So os testes olham. */
  size(): number;
}

/** Teto de chaves por estrategia, para o Map nao virar vazamento de memoria. */
export const MAX_KEYS = 5_000;

/** Chave de quem chegou sem endereco identificavel: todos no mesmo balde. */
export const UNKNOWN_ADDRESS = "desconhecido";

/** O 429 nunca manda esperar zero segundo: `Retry-After: 0` convida a insistir. */
function retryAfter(ms: number): number {
  return Math.max(1, Math.ceil(ms / 1_000));
}

/* ------------------------------------------------------------------------- */
/* Estrategias                                                               */
/* ------------------------------------------------------------------------- */

/**
 * Janela deslizante: guarda o carimbo de cada pedido e conta os que ainda estao
 * dentro da janela. E a mais justa das tres (nao tem a virada que a janela fixa
 * tem) e a mais caro em memoria — um numero por pedido —, o que e aceitavel em
 * limites curtos como 10 por minuto.
 *
 * `limitFor` existe para o endereco desconhecido: em producao o endereco sempre
 * vem (o Cloudflare poe `cf-connecting-ip`, o proxy do Easypanel poe
 * `x-forwarded-for`), então o balde comum e o do desenvolvimento local e o de
 * uma configuracao torta de proxy. Se ele usasse o teto normal, uma troca de
 * proxy transformaria a lista de espera inteira em dez cadastros por minuto para
 * o site todo — o remedio matando mais que a doenca.
 */
export function slidingWindow(options: {
  name: string;
  limit: number;
  windowMs: number;
  limitFor?: (key: string) => number;
}): InspectableStrategy {
  const { name, limit, windowMs, limitFor } = options;
  const hits = new Map<string, number[]>();

  const recentes = (key: string, now: number) =>
    (hits.get(key) ?? []).filter((at) => now - at < windowMs);

  return {
    name,
    size: () => hits.size,

    peek(key, now) {
      const ceiling = limitFor?.(key) ?? limit;
      const recent = recentes(key, now);
      if (recent.length < ceiling) return { allowed: true };

      /* Quem libera a vaga e o carimbo mais velho ainda contado. */
      const oldest = recent[recent.length - ceiling];
      return {
        allowed: false,
        retryAfterSeconds: retryAfter(windowMs - (now - oldest)),
        strategy: name,
      };
    },

    consume(key, now) {
      const recent = recentes(key, now);
      recent.push(now);
      hits.set(key, recent);

      /* Faxina preguicosa: so quando o Map passa do teto, e so do que ja
         expirou. Um `setInterval` global custaria mais do que isso resolve. */
      if (hits.size > MAX_KEYS) {
        for (const [outra, carimbos] of hits) {
          if (carimbos.every((at) => now - at >= windowMs)) hits.delete(outra);
        }
      }
    },
  };
}

/**
 * Janela fixa alinhada ao epoch: um contador por balde de `windowMs`. Barata —
 * um numero por chave, não um por pedido —, e por isso e ela que segura os
 * limites longos (40 por hora, 3 por dia), onde a janela deslizante guardaria
 * carimbos por 24 h.
 *
 * O defeito conhecido e a virada: 3 pedidos no fim de um balde e 3 no comeco do
 * seguinte passam, mesmo colados. Para o que ela guarda aqui — gotejamento
 * lento, e-mail martelado — a imprecisao de uma virada nao e o abuso que importa,
 * e a janela curta por IP continua valendo por cima.
 */
export function fixedWindow(options: {
  name: string;
  limit: number;
  windowMs: number;
  /** Mesmo papel que em `slidingWindow`: teto proprio para o balde comum. */
  limitFor?: (key: string) => number;
}): InspectableStrategy {
  const { name, limit, windowMs, limitFor } = options;
  const buckets = new Map<string, { bucket: number; count: number }>();

  const bucketOf = (now: number) => Math.floor(now / windowMs);
  const fim = (bucket: number) => (bucket + 1) * windowMs;

  return {
    name,
    size: () => buckets.size,

    peek(key, now) {
      const bucket = bucketOf(now);
      const atual = buckets.get(key);
      const count = atual && atual.bucket === bucket ? atual.count : 0;
      if (count < (limitFor?.(key) ?? limit)) return { allowed: true };

      return {
        allowed: false,
        retryAfterSeconds: retryAfter(fim(bucket) - now),
        strategy: name,
      };
    },

    consume(key, now) {
      const bucket = bucketOf(now);
      const atual = buckets.get(key);
      buckets.set(key, {
        bucket,
        count: atual && atual.bucket === bucket ? atual.count + 1 : 1,
      });

      if (buckets.size > MAX_KEYS) {
        for (const [outra, dados] of buckets) {
          if (dados.bucket !== bucket) buckets.delete(outra);
        }
      }
    },
  };
}

/**
 * Balde de fichas: capacidade para a rajada, recarga continua para o regime.
 *
 * E a estrategia do limite do site inteiro, porque e a unica das tres que
 * separa as duas coisas que importam numa enxurrada distribuida: quantos
 * pedidos simultaneos o site tolera de pe (a capacidade) e a que ritmo ele
 * aceita o fluxo depois disso (a recarga). Uma janela de 120 por minuto daria
 * o mesmo numero e um comportamento pior — 120 de uma vez e um muro de 60 s.
 */
export function tokenBucket(options: {
  name: string;
  capacity: number;
  refillPerSecond: number;
}): InspectableStrategy {
  const { name, capacity, refillPerSecond } = options;
  const baldes = new Map<string, { tokens: number; at: number }>();

  /* Fichas disponiveis agora: funcao pura do que havia e do tempo passado. */
  const disponiveis = (key: string, now: number) => {
    const balde = baldes.get(key);
    if (!balde) return capacity;
    const recarga = ((now - balde.at) / 1_000) * refillPerSecond;
    return Math.min(capacity, balde.tokens + Math.max(0, recarga));
  };

  return {
    name,
    size: () => baldes.size,

    peek(key, now) {
      const tokens = disponiveis(key, now);
      if (tokens >= 1) return { allowed: true };

      return {
        allowed: false,
        retryAfterSeconds: retryAfter(((1 - tokens) / refillPerSecond) * 1_000),
        strategy: name,
      };
    },

    consume(key, now) {
      const tokens = disponiveis(key, now);
      baldes.set(key, { tokens: Math.max(0, tokens - 1), at: now });

      /* Balde cheio e balde inexistente sao a mesma coisa: pode sair do Map. */
      if (baldes.size > MAX_KEYS) {
        for (const outra of [...baldes.keys()]) {
          if (outra !== key && disponiveis(outra, now) >= capacity) {
            baldes.delete(outra);
          }
        }
      }
    },
  };
}

/* ------------------------------------------------------------------------- */
/* Politica                                                                  */
/* ------------------------------------------------------------------------- */

/**
 * Uma regra = uma estrategia e o NOME da chave que a alimenta ("ip", "email",
 * "global"). O nome, e nao o valor, porque a politica e montada uma vez, no
 * carregamento do modulo, e os valores chegam a cada pedido.
 */
export type Rule = { strategy: Strategy; key: string };

export interface Policy {
  /** Decide sem contar. Para quem conta so o resultado errado (login do admin). */
  peek(keys: Record<string, string | undefined>, now?: number): Decision;
  /** Conta em todas as regras cuja chave veio no mapa. */
  consume(keys: Record<string, string | undefined>, now?: number): void;
  /** `peek` em todas; so se todas permitirem, `consume` em todas. */
  check(keys: Record<string, string | undefined>, now?: number): Decision;
}

/**
 * Chave ausente no mapa = regra pulada, nao regra negada.
 *
 * O caso real e o e-mail: a rota so sabe o e-mail depois de validar o corpo, e
 * num corpo invalido nao ha e-mail nenhum para contar. Negar seria transformar
 * "nao se aplica" em "proibido".
 */
export function createPolicy(rules: Rule[], clock: Clock = Date.now): Policy {
  const aplicaveis = (keys: Record<string, string | undefined>) =>
    rules.flatMap((rule) => {
      const value = keys[rule.key];
      return value === undefined ? [] : [{ strategy: rule.strategy, value }];
    });

  const peek: Policy["peek"] = (keys, now = clock()) => {
    for (const { strategy, value } of aplicaveis(keys)) {
      const decision = strategy.peek(value, now);
      if (!decision.allowed) return decision;
    }
    return { allowed: true };
  };

  const consume: Policy["consume"] = (keys, now = clock()) => {
    for (const { strategy, value } of aplicaveis(keys)) {
      strategy.consume(value, now);
    }
  };

  return {
    peek,
    consume,

    check(keys, now = clock()) {
      /* O MESMO `now` nas duas metades: com duas leituras do relogio, um pedido
         na virada de uma janela fixa poderia ser avaliado num balde e contado
         no seguinte. */
      const decision = peek(keys, now);
      if (!decision.allowed) return decision;
      consume(keys, now);
      return { allowed: true };
    },
  };
}

/* ------------------------------------------------------------------------- */
/* As politicas do site                                                      */
/* ------------------------------------------------------------------------- */

const MINUTO = 60_000;
const HORA = 3_600_000;
const DIA = 86_400_000;

/**
 * A politica de `POST /api/waitlist`, camada por camada (a tabela da espec):
 *
 * - IP, 10/60 s: o laco de `curl` de um endereco. Dez, e nao dois, porque o
 *   limite conta todo POST, inclusive os que a rota recusa por e-mail invalido;
 *   quem digita errado tres vezes e corrige na quarta e gente, nao robo.
 * - IP, 40/1 h: o gotejamento lento, que passa por baixo da janela do minuto.
 * - site inteiro, balde de 120 com recarga de 1 por segundo (= 60/min): a
 *   rotacao de IPs, em que nenhum endereco repete e as duas regras acima nunca
 *   disparam.
 * - e-mail, 3/24 h: o mesmo e-mail martelado de enderecos diferentes. A chave e
 *   o e-mail JA normalizado (minusculas, sem espaco), senao "Ana@x.com" e
 *   "ana@x.com" seriam duas cotas.
 *
 * A armadilha (`website`) nao esta aqui: ela e a camada zero, resolvida na
 * rota antes de qualquer contagem — robo que a preenche recebe 201 e nada e
 * gravado, e nao faz sentido gastar cota de ninguem com ele.
 */
export function createWaitlistPolicy(clock: Clock = Date.now): Policy {
  return createPolicy(
    [
      {
        strategy: slidingWindow({
          name: "ip-minuto",
          limit: 10,
          windowMs: MINUTO,
          limitFor: (key) => (key === UNKNOWN_ADDRESS ? 60 : 10),
        }),
        key: "ip",
      },
      {
        strategy: fixedWindow({
          name: "ip-hora",
          limit: 40,
          windowMs: HORA,
          /* O mesmo seis-por-um da janela do minuto. Sem isto, o teto de 60 por
             minuto do balde comum seria letra morta: o 41o pedido da hora
             bateria aqui, e em desenvolvimento local (onde TODO pedido cai no
             balde comum) o site inteiro viveria com 40 cadastros por hora. */
          limitFor: (key) => (key === UNKNOWN_ADDRESS ? 240 : 40),
        }),
        key: "ip",
      },
      {
        strategy: tokenBucket({ name: "site", capacity: 120, refillPerSecond: 1 }),
        key: "global",
      },
      { strategy: fixedWindow({ name: "email-dia", limit: 3, windowMs: DIA }), key: "email" },
    ],
    clock,
  );
}

/** A politica do processo. Os testes montam a sua com relogio proprio. */
export const waitlistPolicy: Policy = createWaitlistPolicy();

/**
 * A politica do login do admin: 5 por IP em 15 min, mais um balde global de 30
 * em 15 min para o caso de a tentativa vir de muitos enderecos.
 *
 * Quem chama conta SO a tentativa errada (`peek` ao receber, `consume` quando a
 * senha nao bate). Se contasse toda tentativa, o administrador que erra a senha
 * duas vezes e acerta na terceira gastaria tres das cinco fichas — e bastaria
 * um visitante curioso abrindo a tela para consumir cota de quem precisa entrar.
 */
export function createAdminLoginPolicy(clock: Clock = Date.now): Policy {
  return createPolicy(
    [
      {
        strategy: slidingWindow({ name: "admin-ip", limit: 5, windowMs: 15 * MINUTO }),
        key: "ip",
      },
      {
        strategy: tokenBucket({
          name: "admin-site",
          capacity: 30,
          /* 30 fichas por 15 min = uma a cada 30 s. */
          refillPerSecond: 30 / 900,
        }),
        key: "global",
      },
    ],
    clock,
  );
}

export const adminLoginPolicy: Policy = createAdminLoginPolicy();

/* ------------------------------------------------------------------------- */
/* De quem e o pedido                                                        */
/* ------------------------------------------------------------------------- */

/**
 * Endereco de quem esta chamando.
 *
 * Atras do Cloudflare, `cf-connecting-ip` e o unico cabecalho que o visitante
 * nao consegue forjar — a borda o reescreve. `x-forwarded-for` serve de reserva
 * para quando o site e servido direto, e ai so o primeiro endereco interessa:
 * os seguintes sao proxies no caminho.
 */
export function clientAddress(request: Request): string {
  const direct = request.headers.get("cf-connecting-ip");
  if (direct) return direct;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();

  return UNKNOWN_ADDRESS;
}
