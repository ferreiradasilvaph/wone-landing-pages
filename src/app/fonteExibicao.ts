import localFont from "next/font/local";

/**
 * A FONTE DE EXIBIÇÃO DO HERO (rodada h7-B): Unbounded.
 *
 * Por que ela: o logotipo "wone" é traço único, geométrico e de cantos
 * redondos (círculos fechados no "o", arcos no "n", ver `WoneMark`), e o
 * planeta de partículas é uma esfera — a Unbounded é uma geométrica LARGA, de
 * bojos quase circulares e terminais arredondados. Ela conversa com as duas
 * peças sem imitar nenhuma. Larga também quer dizer que uma frase pequena
 * ocupa área, e é isso que faz o enxame de pontos (`FraseEnxame`) ler bem:
 * hastes grossas e abertas dão pontos de sobra para cada letra.
 *
 * h7-E, DESEMPENHO: de `next/font/google` (a variável inteira, 200–900, 50.892
 * bytes de woff2 PRÉ-CARREGADOS no caminho crítico) para dois arquivos locais
 * estáticos, um por peso, recortados do mesmo arquivo do Google com o
 * fontTools (`varLib.instancer` no peso + `pyftsubset` em Latin básico,
 * Latin-1, travessões, aspas, reticências e €): 13.892 bytes o 600 e 13.864 o
 * 500. O Lighthouse do celular soma no LCP simulado todo byte de prioridade
 * alta que chega antes da pintura — a fonte cheia pesava ~0,25 s ali sozinha.
 * Licença SIL OFL 1.1 (sem nome reservado), gravada na tabela `name` dos
 * próprios arquivos (IDs 13 e 14), como a OFL permite.
 *
 *  - 600 (`--font-unbounded`): título, frase do enxame, números dos
 *    benefícios, fechamento. Pré-carregado: o `<h1>` é a primeira dobra.
 *  - 500 (`--font-unbounded-500`): só o kicker do hero, e só a partir de `sm`
 *    (no celular ele é Geist). SEM pré-carga: o celular nunca o baixa.
 *
 * `display: swap` com o fallback de métricas ajustadas que o Next gera
 * (`adjustFontFallback`, Arial por padrão em fonte local): o `<h1>` pinta na
 * primeira pintura com a Arial corrigida para a largura e a altura da
 * Unbounded, e a troca não desloca linha nenhuma (cada linha do título é um
 * bloco próprio, ver `.ent-linha`).
 *
 * Para regerar (outra letra, outro peso): baixe a variável latina do Google,
 * `fonttools varLib.instancer <arq> wght=600`, depois
 * `pyftsubset --unicodes="U+0020-007E,U+00A0,U+00AB,U+00B7,U+00BB,U+00C0-00FF,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026,U+20AC" --layout-features='kern,liga,calt,ccmp,locl,mark,mkmk' --name-IDs='*' --flavor=woff2`.
 */
export const unbounded = localFont({
  src: "./fontes/unbounded-600-latin.woff2",
  weight: "600",
  variable: "--font-unbounded",
  display: "swap",
});

export const unboundedLeve = localFont({
  src: "./fontes/unbounded-500-latin.woff2",
  weight: "500",
  variable: "--font-unbounded-500",
  display: "swap",
  preload: false,
});
