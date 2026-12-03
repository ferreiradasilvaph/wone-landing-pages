/**
 * Os ATRIBUTOS DE PALCO que uma seção põe para o campo de partículas ler.
 *
 * Leve (sem three): é importado pelo `Section`, pelo hero e pelo rodapé. O
 * campo (`campo.ts`) lê o DOM, não esta função — os atributos são o contrato,
 * e qualquer elemento pode escrevê-los à mão:
 *
 *   data-stage="marca|globo|funil|espaco"
 *   data-stage-x / -y        deslocamento, em fração da largura/altura visível
 *                            (0 = centro; 0.27 = 27% da largura para a direita)
 *   data-stage-scale         escala da forma (1 = ~3,4 unidades de largura)
 *   data-stage-opacity       opacidade do campo enquanto a seção domina (0–1)
 *   data-stage-mx/-my/-ms/-mo  as mesmas quatro abaixo de 1024px
 *   data-stage-ancora        seletor de um elemento: a forma SEGUE o centro
 *                            vertical dele na tela (e `-y` vira um ajuste a
 *                            partir dali). Etapa 3: a marca do fechamento fica
 *                            atrás do título pixel, e não atrás do formulário.
 *
 * O peso de cada elemento é (fração da janela que ele ocupa)^1,6, e o alvo da
 * cena é a média ponderada de todos os que estão à vista.
 */
export type FormaPalco = "marca" | "globo" | "funil" | "espaco";

export type Palco = {
  forma: FormaPalco;
  x?: number;
  y?: number;
  escala?: number;
  opacidade?: number;
  /** Variantes de celular (abaixo de 1024px). */
  mx?: number;
  my?: number;
  ms?: number;
  mo?: number;
  /** Seletor do elemento cujo centro a forma segue. */
  ancora?: string;
  /** Com âncora: `escala` passa a ser relativa à largura dela. */
  ajusta?: boolean;
};

export function atributosPalco(p?: Palco): Record<string, string> {
  if (!p) return {};
  const a: Record<string, string> = { "data-stage": p.forma };
  const poe = (k: string, v?: number) => {
    if (v !== undefined) a[k] = String(v);
  };
  poe("data-stage-x", p.x);
  poe("data-stage-y", p.y);
  poe("data-stage-scale", p.escala);
  poe("data-stage-opacity", p.opacidade);
  poe("data-stage-mx", p.mx);
  poe("data-stage-my", p.my);
  poe("data-stage-ms", p.ms);
  poe("data-stage-mo", p.mo);
  if (p.ancora) a["data-stage-ancora"] = p.ancora;
  if (p.ajusta) a["data-stage-ajusta"] = "";
  return a;
}
