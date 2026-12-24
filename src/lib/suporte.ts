/**
 * O bot de dúvidas da landing entende texto livre por PALAVRA-CHAVE, no
 * navegador: nenhuma mensagem sai da página. Cada pergunta do FAQ tem as suas
 * chaves no dicionário (`suporte.chaves`, na mesma ordem de `faq.items`).
 */
const limpa = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const palavras = (s: string) => limpa(s).match(/[a-z0-9]+/g) ?? [];

/**
 * O índice da pergunta que responde a `texto`, ou -1 quando nenhuma serve.
 * Uma chave casa com o COMEÇO da palavra ("program" pega "programar") e vale
 * 2; palavra longa que aparece na própria pergunta vale 1. Abaixo de 2 é
 * coincidência, e o bot diz que não sabe em vez de chutar.
 */
export function acharResposta(texto: string, perguntas: string[], chaves: string[][]): number {
  const ditas = [...new Set(palavras(texto))];
  let melhor = -1;
  let maior = 1;
  perguntas.forEach((pergunta, i) => {
    const daPergunta = new Set(palavras(pergunta).filter((p) => p.length >= 5));
    let pontos = 0;
    for (const p of ditas) {
      if (chaves[i]?.some((c) => p.startsWith(limpa(c)))) pontos += 2;
      else if (daPergunta.has(p)) pontos += 1;
    }
    if (pontos > maior) {
      maior = pontos;
      melhor = i;
    }
  });
  return melhor;
}
