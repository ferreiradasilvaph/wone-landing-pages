import { describe, expect, it } from "vitest";
import { dinheiro, dinheiroTotal, LOCALE_DA_MOEDA, numero, simbolo, type Moeda } from "@/lib/money";

/**
 * h7-E: `money.ts` deixou de usar `Intl.NumberFormat` (custo de hidratação no
 * celular) e passou a formatar à mão. A regra é sair IGUAL ao `Intl` do
 * servidor — foi ele que pintou o HTML, e a hidratação repete o texto. Este
 * teste compara as duas coisas nas sete moedas, em valores fixos difíceis
 * (meio exato, vai-um até a casa nova, negativo, zero negativo) e em milhares
 * de valores sorteados com semente fixa.
 */
const MOEDAS = Object.keys(LOCALE_DA_MOEDA) as Moeda[];
const CASAS: Record<Moeda, number> = { BRL: 2, USD: 2, EUR: 2, GBP: 2, MXN: 0, ARS: 0, COP: 0 };

function intl(valor: number, moeda: Moeda, casas: number) {
  return new Intl.NumberFormat(LOCALE_DA_MOEDA[moeda], {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  }).format(valor);
}

/** mulberry32, para a amostra ser a mesma em toda máquina. */
function prng(semente: number) {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIXOS = [
  0, -0, 0.5, 1.5, 2.5, -2.5, -0.4, 0.004, 0.005, 0.015, 1.005, 999.995, 999.5, 9999.999, 1234, 1234.5, 12345.678,
  -1234, 155000, 38000, 197, 650, 4062, 99999.5, 1e6, 1234567.891, 12_345_678_901.25,
];

describe("money — formatação à mão igual ao Intl", () => {
  it("valores fixos, nas sete moedas, com as casas da moeda e com zero casas", () => {
    for (const m of MOEDAS) {
      for (const v of FIXOS) {
        expect(numero(v, m), `${m} ${v}`).toBe(intl(v, m, CASAS[m]));
        expect(dinheiroTotal(v, m), `${m} total ${v}`).toBe(`${simbolo(m)}${intl(v, m, 0)}`);
      }
    }
  });

  it("5.000 valores sorteados por moeda", () => {
    const rnd = prng(20261203);
    for (const m of MOEDAS) {
      for (let i = 0; i < 5000; i += 1) {
        const escala = 10 ** Math.floor(rnd() * 9);
        const v = Math.round((rnd() - 0.2) * escala * 1000) / 1000;
        expect(numero(v, m), `${m} ${v}`).toBe(intl(v, m, CASAS[m]));
      }
    }
  });

  it("símbolo colado e código desconhecido vazio", () => {
    expect(dinheiro(197, "USD")).toBe("$197.00");
    expect(dinheiro(197, "BRL")).toBe("R$197,00");
    expect(dinheiro(155000, "COP")).toBe("$155.000");
    expect(numero(1, "XYZ" as Moeda)).toBe("");
    expect(dinheiroTotal(1, "XYZ" as Moeda)).toBe("");
  });
});
