/**
 * O SHADER DO GLOBO DE PARTÍCULAS, em pedaços de GLSL compartilhados pelos
 * dois globos da página: o do campo (`campo.ts`, Pagamentos) e o planeta do
 * hero (`hero/HeroGlobe3D.tsx`). Reforma, etapa 2 — pedido do dono: "o globo do
 * hero deve ser igual ao globo na seção de pagamentos, a mesma lógica".
 *
 * Os dois materiais mudam só no que é da câmera (perspectiva no campo,
 * ortográfica no hero); a COR, o PULSO dos sete países, o FEIXE, o FOCO e o
 * CALOR do cursor saem daqui, letra por letra. Quem usa declara os uniformes
 * `uCreme`, `uFrio`, `uAmbar` e `uLaranja` antes de incluir este trecho.
 *
 * Leve de propósito (só strings): o hero importa daqui sem puxar o campo.
 */
/**
 * A FORMA da área do cursor (pedido do dono): 0 = círculo, 1 = losango. É o
 * valor inicial do uniforme `uForma` nos dois globos; trocar aqui troca nos dois.
 */
export const FORMA_CURSOR = { circulo: 0, losango: 1 } as const;
export const FORMA_CURSOR_PADRAO: number = FORMA_CURSOR.losango;

export const GLSL_GLOBO = /* glsl */ `
/* A DISTÂNCIA AO CURSOR no plano da TELA (v = deslocamento em direita/cima da
   câmera): euclidiana para o círculo, norma L1 para o losango — de pé, pontas
   para cima, baixo, esquerda e direita, qualquer que seja o giro do globo. O
   0,8 deixa o losango com área parecida com a do círculo de mesmo raio. */
float distCursor(vec2 v, float forma) {
  return mix(length(v), (abs(v.x) + abs(v.y)) * 0.8, forma);
}

/* O REFORÇO DA ARESTA: uma faixa fina perto da borda, para a forma ler — com a
   queda para dentro continuando suave. */
float arestaCursor(float d, float r) {
  return smoothstep(r * 0.7, r * 0.9, d) * (1.0 - smoothstep(r * 0.9, r, d));
}

/* Ondulação própria: soma de senos defasados nos três eixos. */
vec3 onda(vec3 q, float t) {
  return vec3(
    sin(q.y * 1.9 + t * 0.7) + sin(q.z * 2.7 - t * 0.5),
    sin(q.z * 2.1 + t * 0.6) + sin(q.x * 1.7 + t * 0.8),
    sin(q.x * 2.3 - t * 0.9) + sin(q.y * 1.5 + t * 0.4)
  ) * 0.5;
}

/* COR EM REPOUSO: âmbar embaixo, um frio discreto no meio, creme no alto, tudo
   puxado para o creme — o globo é quente, não azul. h = altura 0–1. */
vec3 globoRepouso(float h) {
  vec3 cor = mix(uAmbar, uFrio, smoothstep(0.15, 0.55, h));
  cor = mix(cor, uCreme, smoothstep(0.45, 0.95, h));
  return mix(cor, uCreme, 0.45);
}

/* OS SETE PAÍSES: pulsam em laranja; o feixe vai do âmbar ao laranja; o país
   em foco (uFoco = índice + 1) brilha e cresce. 'peso' é o quanto o globo
   manda (1 no hero; o peso do palco no campo). */
void globoPais(float aPais, float foco1, float fase, float t, float peso,
               inout vec3 cor, inout float alfa, inout float tam) {
  float m = abs(aPais);
  if (m > 0.5) {
    float foco = 1.0 - step(0.5, abs(m - foco1));
    float pulso = 0.5 + 0.5 * sin(t * 2.2 - fase * 6.0 + m);
    vec3 cp = aPais < 0.0 ? mix(uAmbar, uLaranja, fase) : uLaranja;
    cor = mix(cor, cp, peso);
    alfa = mix(alfa, (0.6 + pulso * 0.4) * (1.0 + foco * 0.9), peso);
    tam *= mix(1.0, 1.1 + foco * 0.7, peso);
  }
}

/* A ONDA DO PAÍS (pedido do dono, "algo surreal"): quando o país em foco
   troca, um anel de luz nasce nele e corre pela superfície do globo — a frente
   anda 1,5 rad/s pelo ângulo entre o ponto e o país, larga de 0,16 rad, e se
   apaga em 2 s. 'dir' e 'origem' são vetores unitários do MESMO globo. */
float globoOnda(vec3 dir, vec3 origem, float t) {
  if (t < 0.0 || t > 2.0) return 0.0;
  float ang = acos(clamp(dot(dir, origem), -1.0, 1.0));
  float frente = t * 1.5;
  return (1.0 - smoothstep(0.0, 0.16, abs(ang - frente))) * (1.0 - t / 2.0) * smoothstep(0.0, 0.1, t);
}

void aplicaOnda(float onda, inout vec3 cor, inout float alfa, inout float tam) {
  cor = mix(cor, mix(uLaranja, uCreme, 0.25), onda * 0.85);
  alfa = alfa + onda * 0.7;
  tam *= 1.0 + onda * 0.6;
}

/* CALOR do cursor: creme → âmbar → laranja da marca. Nunca vermelho. */
vec3 globoCalor(vec3 cor, float calor) {
  vec3 quente = calor < 0.5 ? mix(uCreme, uAmbar, calor * 2.0) : mix(uAmbar, uLaranja, (calor - 0.5) * 2.0);
  return mix(cor, quente, smoothstep(0.02, 0.55, calor));
}
`;
