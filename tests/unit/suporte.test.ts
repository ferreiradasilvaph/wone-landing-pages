import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { pt } from "@/i18n/pt";
import { acharResposta } from "@/lib/suporte";

const acha = (d: typeof pt, texto: string) =>
  acharResposta(texto, d.faq.items.map((i) => i.question), d.suporte.chaves);

describe("bot de dúvidas", () => {
  it.each([pt, en])("cada pergunta do FAQ tem chaves e acha a si mesma", (d) => {
    expect(d.suporte.chaves).toHaveLength(d.faq.items.length);
    d.faq.items.forEach((item, i) => expect(acha(d, item.question), item.question).toBe(i));
  });

  it("entende texto solto, com e sem acento", () => {
    expect(acha(pt, "tem que saber código?")).toBe(0);
    expect(acha(pt, "como eu saco meu DINHEIRO")).toBe(1);
    expect(acha(pt, "vende no méxico")).toBe(3);
    expect(acha(en, "can my buyers pay from abroad")).toBe(3);
  });

  it("diz que não sabe em vez de chutar", () => {
    for (const t of ["", "???", "qual a previsão do tempo", "bom dia"]) expect(acha(pt, t)).toBe(-1);
  });
});
