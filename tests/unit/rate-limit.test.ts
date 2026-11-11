/**
 * Rate limit: as tres estrategias, a politica que as compoe e as duas politicas
 * prontas (cadastro e login do admin).
 *
 * Tudo com relogio falso: um teste de janela que dependesse do relogio de
 * verdade ou seria lento (esperar 60 s) ou seria mentiroso (dormir 10 ms e
 * afirmar que a janela passou). As estrategias recebem o `now` em cada chamada
 * justamente para isto; as politicas recebem o `Clock`.
 */
import { describe, expect, it } from "vitest";
import {
  clientAddress,
  createAdminLoginPolicy,
  createPolicy,
  createWaitlistPolicy,
  fixedWindow,
  MAX_KEYS,
  slidingWindow,
  tokenBucket,
  UNKNOWN_ADDRESS,
} from "@/lib/rate-limit";

/** Encurta o teste: so o booleano, que e o que a maioria das asserções olha. */
function allowed(decision: { allowed: boolean }) {
  return decision.allowed;
}

describe("slidingWindow", () => {
  it("deixa passar ate o limite e nega o seguinte", () => {
    const janela = slidingWindow({ name: "ip", limit: 3, windowMs: 1_000 });

    for (let i = 0; i < 3; i += 1) {
      expect(allowed(janela.peek("1.1.1.1", 0))).toBe(true);
      janela.consume("1.1.1.1", 0);
    }

    const negado = janela.peek("1.1.1.1", 0);
    expect(negado).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
      strategy: "ip",
    });
  });

  it("desliza: o carimbo mais velho sai e a vaga volta", () => {
    const janela = slidingWindow({ name: "ip", limit: 2, windowMs: 1_000 });

    janela.consume("a", 0);
    janela.consume("a", 600);
    expect(allowed(janela.peek("a", 900))).toBe(false);

    /* Em 1000 o carimbo de 0 completou a janela e saiu; o de 600 ainda conta. */
    expect(allowed(janela.peek("a", 1_000))).toBe(true);
    janela.consume("a", 1_000);
    expect(allowed(janela.peek("a", 1_000))).toBe(false);
  });

  it("conta o `Retry-After` pelo carimbo mais velho, arredondando para cima", () => {
    const janela = slidingWindow({ name: "ip", limit: 1, windowMs: 60_000 });
    janela.consume("a", 0);

    const negado = janela.peek("a", 10_500);
    expect(negado).toMatchObject({ allowed: false, retryAfterSeconds: 50 });
  });

  it("nunca manda esperar menos de um segundo", () => {
    const janela = slidingWindow({ name: "ip", limit: 1, windowMs: 1_000 });
    janela.consume("a", 0);

    expect(janela.peek("a", 999)).toMatchObject({ retryAfterSeconds: 1 });
  });

  it("`limitFor` troca o teto por chave", () => {
    const janela = slidingWindow({
      name: "ip",
      limit: 2,
      windowMs: 1_000,
      limitFor: (key) => (key === UNKNOWN_ADDRESS ? 5 : 2),
    });

    for (let i = 0; i < 5; i += 1) janela.consume(UNKNOWN_ADDRESS, 0);
    expect(allowed(janela.peek(UNKNOWN_ADDRESS, 0))).toBe(false);

    janela.consume("1.1.1.1", 0);
    janela.consume("1.1.1.1", 0);
    expect(allowed(janela.peek("1.1.1.1", 0))).toBe(false);
  });

  it("expurga o que expirou quando passa do teto de chaves", () => {
    const janela = slidingWindow({ name: "ip", limit: 1, windowMs: 1_000 });

    for (let i = 0; i <= MAX_KEYS; i += 1) janela.consume(`ip-${i}`, 0);
    expect(janela.size()).toBe(MAX_KEYS + 1);

    /* Uma chave nova depois da janela: a faxina leva as velhas, nao a nova. */
    janela.consume("recente", 5_000);
    expect(janela.size()).toBe(1);
    expect(allowed(janela.peek("ip-0", 5_000))).toBe(true);
  });
});

describe("fixedWindow", () => {
  it("zera de uma vez na virada da janela", () => {
    const janela = fixedWindow({ name: "hora", limit: 2, windowMs: 1_000 });

    janela.consume("a", 1_200);
    janela.consume("a", 1_900);
    expect(janela.peek("a", 1_900)).toMatchObject({
      allowed: false,
      retryAfterSeconds: 1,
      strategy: "hora",
    });

    /* Janela alinhada ao epoch: em 2000 comeca outra e a cota volta inteira. */
    expect(allowed(janela.peek("a", 2_000))).toBe(true);
    janela.consume("a", 2_000);
    janela.consume("a", 2_000);
    expect(allowed(janela.peek("a", 2_000))).toBe(false);
  });

  it("manda esperar o que falta para a virada", () => {
    const janela = fixedWindow({ name: "dia", limit: 1, windowMs: 3_600_000 });
    janela.consume("a", 0);

    expect(janela.peek("a", 0)).toMatchObject({ retryAfterSeconds: 3_600 });
    expect(janela.peek("a", 1_800_000)).toMatchObject({ retryAfterSeconds: 1_800 });
  });

  it("expurga janelas vencidas quando passa do teto de chaves", () => {
    const janela = fixedWindow({ name: "hora", limit: 1, windowMs: 1_000 });

    for (let i = 0; i <= MAX_KEYS; i += 1) janela.consume(`ip-${i}`, 0);
    expect(janela.size()).toBe(MAX_KEYS + 1);

    janela.consume("recente", 5_000);
    expect(janela.size()).toBe(1);
  });
});

describe("tokenBucket", () => {
  it("gasta uma ficha por pedido e recarrega com o tempo", () => {
    const balde = tokenBucket({ name: "site", capacity: 2, refillPerSecond: 1 });

    balde.consume("site", 0);
    balde.consume("site", 0);
    expect(balde.peek("site", 0)).toMatchObject({
      allowed: false,
      retryAfterSeconds: 1,
      strategy: "site",
    });

    expect(allowed(balde.peek("site", 1_000))).toBe(true);
  });

  it("nao acumula acima da capacidade", () => {
    const balde = tokenBucket({ name: "site", capacity: 2, refillPerSecond: 1 });

    balde.consume("site", 0);
    /* Dez segundos parado dariam dez fichas; o balde cabe duas. */
    balde.consume("site", 10_000);
    balde.consume("site", 10_000);
    expect(allowed(balde.peek("site", 10_000))).toBe(false);
  });

  it("conta o `Retry-After` pela recarga", () => {
    const balde = tokenBucket({ name: "site", capacity: 1, refillPerSecond: 0.5 });
    balde.consume("site", 0);

    expect(balde.peek("site", 0)).toMatchObject({ retryAfterSeconds: 2 });
    expect(balde.peek("site", 1_000)).toMatchObject({ retryAfterSeconds: 1 });
  });

  it("expurga baldes cheios quando passa do teto de chaves", () => {
    const balde = tokenBucket({ name: "ip", capacity: 1, refillPerSecond: 1 });

    for (let i = 0; i <= MAX_KEYS; i += 1) balde.consume(`ip-${i}`, 0);
    expect(balde.size()).toBe(MAX_KEYS + 1);

    balde.consume("recente", 10_000);
    expect(balde.size()).toBe(1);
  });
});

describe("createPolicy", () => {
  it("`peek` nao consome", () => {
    const janela = slidingWindow({ name: "ip", limit: 1, windowMs: 1_000 });
    const politica = createPolicy([{ strategy: janela, key: "ip" }], () => 0);

    expect(allowed(politica.peek({ ip: "a" }))).toBe(true);
    expect(allowed(politica.peek({ ip: "a" }))).toBe(true);
    expect(allowed(politica.check({ ip: "a" }))).toBe(true);
    expect(allowed(politica.check({ ip: "a" }))).toBe(false);
  });

  it("um pedido negado nao gasta cota das outras regras", () => {
    const porIp = slidingWindow({ name: "ip", limit: 2, windowMs: 1_000 });
    const porEmail = slidingWindow({ name: "email", limit: 1, windowMs: 1_000 });
    const politica = createPolicy(
      [
        { strategy: porIp, key: "ip" },
        { strategy: porEmail, key: "email" },
      ],
      () => 0,
    );

    expect(allowed(politica.check({ ip: "a", email: "x@y.z" }))).toBe(true);

    /* O e-mail ja estourou; o IP ainda tem uma vaga. */
    expect(politica.check({ ip: "a", email: "x@y.z" })).toMatchObject({
      allowed: false,
      strategy: "email",
    });

    /* Prova de que a vaga do IP continua la: uma consumida ainda passa, duas
       nao. Se o `check` negado tivesse consumido, isto ja estaria negado. */
    expect(allowed(porIp.peek("a", 0))).toBe(true);
    porIp.consume("a", 0);
    expect(allowed(porIp.peek("a", 0))).toBe(false);
  });

  it("regra sem chave no mapa e regra pulada", () => {
    const porEmail = slidingWindow({ name: "email", limit: 1, windowMs: 1_000 });
    const politica = createPolicy([{ strategy: porEmail, key: "email" }], () => 0);

    for (let i = 0; i < 5; i += 1) {
      expect(allowed(politica.check({ ip: "a" }))).toBe(true);
    }
    expect(allowed(porEmail.peek("x@y.z", 0))).toBe(true);
  });

  it("`consume` sem `peek` serve para contar so o que deu errado", () => {
    const janela = slidingWindow({ name: "ip", limit: 1, windowMs: 1_000 });
    const politica = createPolicy([{ strategy: janela, key: "ip" }], () => 0);

    politica.consume({ ip: "a" });
    expect(allowed(politica.peek({ ip: "a" }))).toBe(false);
  });
});

describe("createWaitlistPolicy", () => {
  it("o 11o pedido do mesmo IP no minuto e negado", () => {
    let agora = 0;
    const politica = createWaitlistPolicy(() => agora);

    for (let i = 0; i < 10; i += 1) {
      expect(
        allowed(politica.check({ ip: "1.1.1.1", email: `p${i}@x.com`, global: "site" })),
      ).toBe(true);
    }

    const negado = politica.check({ ip: "1.1.1.1", email: "p10@x.com", global: "site" });
    expect(negado).toMatchObject({ allowed: false });
    expect(negado.allowed === false && negado.retryAfterSeconds).toBeGreaterThan(0);

    /* Passado o minuto, a janela deslizante libera (o teto de 40/h nao). */
    agora = 60_001;
    expect(
      allowed(politica.check({ ip: "1.1.1.1", email: "p11@x.com", global: "site" })),
    ).toBe(true);
  });

  it("o IP desconhecido tem teto de 60, nao de 10", () => {
    const politica = createWaitlistPolicy(() => 0);

    for (let i = 0; i < 60; i += 1) {
      expect(
        allowed(
          politica.check({
            ip: UNKNOWN_ADDRESS,
            email: `p${i}@x.com`,
            global: "site",
          }),
        ),
      ).toBe(true);
    }

    expect(
      allowed(
        politica.check({ ip: UNKNOWN_ADDRESS, email: "p60@x.com", global: "site" }),
      ),
    ).toBe(false);
  });

  it("o 4o pedido do mesmo e-mail em 24 h e negado mesmo trocando de IP", () => {
    let agora = 0;
    const politica = createWaitlistPolicy(() => agora);

    for (let i = 0; i < 3; i += 1) {
      agora = i * 3_600_000;
      expect(
        allowed(politica.check({ ip: `10.0.0.${i}`, email: "ana@x.com", global: "site" })),
      ).toBe(true);
    }

    agora = 4 * 3_600_000;
    expect(
      politica.check({ ip: "10.0.0.9", email: "ana@x.com", global: "site" }),
    ).toMatchObject({ allowed: false });

    /* Outro e-mail, do mesmo IP novo, continua passando. */
    expect(
      allowed(politica.check({ ip: "10.0.0.9", email: "bia@x.com", global: "site" })),
    ).toBe(true);
  });

  it("o balde global nega a partir do 121o pedido de uma rajada", () => {
    const politica = createWaitlistPolicy(() => 0);

    for (let i = 0; i < 120; i += 1) {
      expect(
        allowed(politica.check({ ip: `10.1.${i >> 8}.${i & 255}`, email: `p${i}@x.com`, global: "site" })),
      ).toBe(true);
    }

    const negado = politica.check({ ip: "10.9.9.9", email: "p999@x.com", global: "site" });
    expect(negado).toMatchObject({ allowed: false, retryAfterSeconds: 1 });
  });
});

describe("createAdminLoginPolicy", () => {
  it("cinco tentativas erradas do mesmo IP bloqueiam", () => {
    const politica = createAdminLoginPolicy(() => 0);

    for (let i = 0; i < 5; i += 1) {
      expect(allowed(politica.peek({ ip: "1.1.1.1", global: "admin" }))).toBe(true);
      /* O login consome SO quando a senha esta errada. */
      politica.consume({ ip: "1.1.1.1", global: "admin" });
    }

    expect(politica.peek({ ip: "1.1.1.1", global: "admin" })).toMatchObject({
      allowed: false,
    });
  });

  it("`peek` repetido, sem erro de senha, nao bloqueia ninguem", () => {
    const politica = createAdminLoginPolicy(() => 0);

    for (let i = 0; i < 50; i += 1) {
      expect(allowed(politica.peek({ ip: "1.1.1.1", global: "admin" }))).toBe(true);
    }
  });

  it("o balde global segura 30 erros em 15 min, de qualquer IP", () => {
    const politica = createAdminLoginPolicy(() => 0);

    for (let i = 0; i < 30; i += 1) {
      politica.consume({ ip: `10.0.0.${i}`, global: "admin" });
    }

    expect(politica.peek({ ip: "10.0.1.1", global: "admin" })).toMatchObject({
      allowed: false,
      /* Recarga de 30 por 15 min = uma ficha a cada 30 s. */
      retryAfterSeconds: 30,
    });
  });
});

describe("clientAddress", () => {
  function pedido(headers: Record<string, string>) {
    return new Request("https://wone.bot/api/waitlist", { method: "POST", headers });
  }

  it("prefere `cf-connecting-ip`, o unico que o visitante nao forja", () => {
    expect(
      clientAddress(
        pedido({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4" }),
      ),
    ).toBe("203.0.113.9");
  });

  it("cai no primeiro endereco de `x-forwarded-for`", () => {
    expect(clientAddress(pedido({ "x-forwarded-for": " 1.2.3.4 , 5.6.7.8 " }))).toBe(
      "1.2.3.4",
    );
  });

  it("sem cabecalho nenhum, todos no balde `desconhecido`", () => {
    expect(clientAddress(pedido({}))).toBe(UNKNOWN_ADDRESS);
    expect(UNKNOWN_ADDRESS).toBe("desconhecido");
  });
});
