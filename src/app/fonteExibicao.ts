import { Unbounded } from "next/font/google";

/**
 * A FONTE DE EXIBIÇÃO DO HERO (rodada h7-B): Unbounded, variável (200–900).
 *
 * Por que ela: o logotipo "wone" é traço único, geométrico e de cantos
 * redondos (círculos fechados no "o", arcos no "n", ver `WoneMark`), e o
 * planeta de partículas é uma esfera — a Unbounded é uma geométrica LARGA, de
 * bojos quase circulares e terminais arredondados. Ela conversa com as duas
 * peças sem imitar nenhuma. Larga também quer dizer que uma frase pequena
 * ocupa área, e é isso que faz o enxame de pontos (`FraseEnxame`) ler bem:
 * hastes grossas e abertas dão pontos de sobra para cada letra.
 *
 * `next/font/google` baixa o arquivo no build e o serve do próprio site —
 * nenhum pedido sai para o Google no navegador. `display: swap` com o
 * fallback de métricas ajustadas que o Next gera (`adjustFontFallback`, o
 * padrão): o `<h1>` pinta na primeira pintura com a Arial corrigida para a
 * largura e a altura da Unbounded, e a troca não desloca linha nenhuma (cada
 * linha do título é um bloco próprio, ver `.ent-linha`).
 *
 * Só o subconjunto latino: os textos do hero (PT, EN e as frases dos sete
 * países, com "É" e "Ó") cabem nele.
 *
 * h7-C, pesos: o hero usa só 500 (kicker) e 600 (título, frase do enxame,
 * números dos benefícios). Testado e medido: `weight: "500 600"` não é aceito
 * por este Next para a Unbounded ("Unknown weight"), e `weight: ["500","600"]`
 * gera duas @font-face que apontam para O MESMO arquivo latino de 50.892 bytes
 * (o Google serve a variável inteira). Sem ganho — fica a variável, um
 * arquivo só, só latino, e apenas eixo `wght` (sem `axes` extras).
 */
export const unbounded = Unbounded({
  subsets: ["latin"],
  variable: "--font-unbounded",
  display: "swap",
});
