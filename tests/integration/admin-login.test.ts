import { describe, expect, it } from "vitest";
import { decideLogin, verifyPassword } from "@/lib/admin/auth";
import { createAdminLoginPolicy } from "@/lib/rate-limit";

/**
 * A decisao do login do administrador.
 *
 * O fluxo completo (cookie, redirecionamento, tela) e coberto pelo e2e, que e
 * onde `cookies()` existe de verdade. O que se prova aqui e a parte que decide,
 * e sao tres regras que, erradas, nao aparecem na tela:
 *
 *  1. a politica e consultada ANTES de a senha ser conferida — quem esta
 *     bloqueado nao tem palpite avaliado;
 *  2. so a tentativa ERRADA consome cota — senao o administrador que entra e
 *     sai cinco vezes num dia se tranca para fora sozinho;
 *  3. a senha e comparada em tempo constante e sem vazar tamanho.
 */

const SENHA = "senha-de-teste-123456";

/**
 * Uma politica falsa com a forma do contrato do Pacote A, e com o
 * comportamento que a espec descreve para o login: janela deslizante de 5 por
 * IP contando so o que foi consumido.
 *
 * Falsa de proposito: o que esta sob teste e QUEM chama `peek`/`consume` e em
 * que ordem, nao a aritmetica da janela (essa e testada no Pacote A). A
 * politica falsa tambem registra as chamadas, que e como se prova que uma senha
 * certa nao consumiu nada.
 */
function politicaFalsa(limite = 5) {
  const gastos = new Map<string, number>();
  const chamadas: string[] = [];

  const decidir = (keys: Record<string, string | undefined>) => {
    const usados = gastos.get(keys.ip ?? "?") ?? 0;
    return usados >= limite
      ? { allowed: false as const, retryAfterSeconds: 900, strategy: "sliding-window" }
      : { allowed: true as const };
  };

  return {
    chamadas,
    peek(keys: Record<string, string | undefined>) {
      chamadas.push(`peek:${keys.ip}:${keys.global}`);
      return decidir(keys);
    },
    consume(keys: Record<string, string | undefined>) {
      chamadas.push(`consume:${keys.ip}:${keys.global}`);
      gastos.set(keys.ip ?? "?", (gastos.get(keys.ip ?? "?") ?? 0) + 1);
    },
    check(keys: Record<string, string | undefined>) {
      const decision = decidir(keys);
      if (decision.allowed) this.consume(keys);
      return decision;
    },
  };
}

describe("verifyPassword", () => {
  it("aceita a senha igual", () => {
    expect(verifyPassword(SENHA, SENHA)).toBe(true);
  });

  it("recusa a senha diferente", () => {
    expect(verifyPassword("outra-senha-123456", SENHA)).toBe(false);
  });

  it("recusa diferenca de um caractere", () => {
    expect(verifyPassword(`${SENHA}7`, SENHA)).toBe(false);
  });

  it("recusa vazia", () => {
    expect(verifyPassword("", SENHA)).toBe(false);
  });

  it("nao lanca com tamanhos diferentes", () => {
    /* `timingSafeEqual` LANCA quando os vetores tem tamanhos diferentes, e a
       excecao denunciaria o tamanho da senha certa. O SHA-256 dos dois lados e
       o que iguala o tamanho antes da comparacao — e este teste e o que impede
       alguem de "simplificar" o hash para fora. */
    expect(() => verifyPassword("a", SENHA)).not.toThrow();
    expect(verifyPassword("a", SENHA)).toBe(false);
    expect(verifyPassword("a".repeat(500), SENHA)).toBe(false);
  });

  it("e sensivel a maiusculas e a espaco na beirada", () => {
    expect(verifyPassword(SENHA.toUpperCase(), SENHA)).toBe(false);
    expect(verifyPassword(` ${SENHA}`, SENHA)).toBe(false);
  });
});

describe("decideLogin", () => {
  it("aprova a senha certa", () => {
    const policy = politicaFalsa();
    expect(decideLogin({ password: SENHA, expected: SENHA, ip: "1.1.1.1", policy })).toEqual({
      ok: true,
    });
  });

  it("senha certa NAO consome cota", () => {
    const policy = politicaFalsa();
    for (let i = 0; i < 10; i += 1) {
      decideLogin({ password: SENHA, expected: SENHA, ip: "1.1.1.1", policy });
    }
    expect(policy.chamadas.filter((c) => c.startsWith("consume"))).toHaveLength(0);
    /* Dez entradas num dia de trabalho e um administrador normal, nao um
       ataque: a decima tem de continuar passando. */
    expect(decideLogin({ password: SENHA, expected: SENHA, ip: "1.1.1.1", policy })).toEqual({
      ok: true,
    });
  });

  it("senha errada consome uma ficha e devolve `wrong`", () => {
    const policy = politicaFalsa();
    expect(decideLogin({ password: "errada", expected: SENHA, ip: "1.1.1.1", policy })).toEqual({
      ok: false,
      reason: "wrong",
    });
    expect(policy.chamadas).toEqual([
      "peek:1.1.1.1:admin-login",
      "consume:1.1.1.1:admin-login",
    ]);
  });

  it("consulta a politica ANTES de conferir a senha", () => {
    const policy = politicaFalsa();
    decideLogin({ password: SENHA, expected: SENHA, ip: "1.1.1.1", policy });
    expect(policy.chamadas[0]).toBe("peek:1.1.1.1:admin-login");
  });

  it("bloqueia depois de 5 tentativas erradas, com o prazo da estrategia", () => {
    const policy = politicaFalsa();
    for (let i = 0; i < 5; i += 1) {
      expect(
        decideLogin({ password: "errada", expected: SENHA, ip: "1.1.1.1", policy }),
      ).toEqual({ ok: false, reason: "wrong" });
    }

    expect(decideLogin({ password: "errada", expected: SENHA, ip: "1.1.1.1", policy })).toEqual({
      ok: false,
      reason: "limited",
      retryAfterSeconds: 900,
    });
  });

  it("bloqueado, nem a senha CERTA e avaliada", () => {
    const policy = politicaFalsa();
    for (let i = 0; i < 5; i += 1) {
      decideLogin({ password: "errada", expected: SENHA, ip: "1.1.1.1", policy });
    }
    const antes = policy.chamadas.length;

    expect(decideLogin({ password: SENHA, expected: SENHA, ip: "1.1.1.1", policy })).toEqual({
      ok: false,
      reason: "limited",
      retryAfterSeconds: 900,
    });
    /* Uma chamada so (o `peek`): nada foi consumido, e a senha nao foi lida. */
    expect(policy.chamadas.length - antes).toBe(1);
  });

  it("o bloqueio e por IP: outro endereco continua podendo tentar", () => {
    const policy = politicaFalsa();
    for (let i = 0; i < 5; i += 1) {
      decideLogin({ password: "errada", expected: SENHA, ip: "1.1.1.1", policy });
    }

    expect(decideLogin({ password: SENHA, expected: SENHA, ip: "2.2.2.2", policy })).toEqual({
      ok: true,
    });
  });

  it("usa as chaves do contrato: `ip` e `global: admin-login`", () => {
    const policy = politicaFalsa();
    decideLogin({ password: "errada", expected: SENHA, ip: "9.9.9.9", policy });
    expect(policy.chamadas).toEqual([
      "peek:9.9.9.9:admin-login",
      "consume:9.9.9.9:admin-login",
    ]);
  });
});

/**
 * O mesmo fluxo contra a politica DE VERDADE (`createAdminLoginPolicy`), com o
 * relogio injetado.
 *
 * A politica falsa acima prova a ordem das chamadas; este bloco prova que as
 * chaves que a decisao passa (`ip`, `global`) sao as que a politica real espera
 * — um nome de chave trocado nao quebraria nenhum teste de cima e desligaria o
 * freio por completo, deixando o login aberto a forca bruta.
 */
describe("decideLogin contra a politica real", () => {
  it("bloqueia na sexta tentativa errada e libera depois da janela", () => {
    let agora = 1_762_000_000_000;
    const policy = createAdminLoginPolicy(() => agora);
    const tentar = (password: string) =>
      decideLogin({ password, expected: SENHA, ip: "203.0.113.9", policy });

    for (let i = 0; i < 5; i += 1) {
      expect(tentar("errada")).toEqual({ ok: false, reason: "wrong" });
      agora += 1_000;
    }

    const bloqueado = tentar(SENHA);
    expect(bloqueado.ok).toBe(false);
    expect(bloqueado.ok === false && bloqueado.reason).toBe("limited");
    expect(bloqueado.ok === false && bloqueado.retryAfterSeconds).toBeGreaterThan(0);

    /* Passada a janela de 15 min, a senha certa entra — o freio e temporario,
       nao um banimento. */
    agora += 15 * 60_000;
    expect(tentar(SENHA)).toEqual({ ok: true });
  });

  it("acertos repetidos nao gastam cota na politica real", () => {
    let agora = 1_762_000_000_000;
    const policy = createAdminLoginPolicy(() => agora);
    for (let i = 0; i < 20; i += 1) {
      expect(
        decideLogin({ password: SENHA, expected: SENHA, ip: "203.0.113.9", policy }),
      ).toEqual({ ok: true });
      agora += 1_000;
    }
  });
});
