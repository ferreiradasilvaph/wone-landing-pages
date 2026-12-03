/**
 * A GUARDA DOS SHADERS (h7-D) — o 3D nunca mais congela a página compilando.
 *
 * ------------------------------------------------------------------------------
 * O PROBLEMA, MEDIDO
 * ------------------------------------------------------------------------------
 * No perfil de produção (desktop, CPU 1×) as tarefas longas depois da carga
 * eram quase todas UMA função do three: o `onFirstUse` do `WebGLProgram`, que
 * na primeira vez que um programa é usado pergunta ao driver `LINK_STATUS` e
 * lê os uniformes. As duas perguntas BLOQUEIAM até o driver terminar de
 * compilar e linkar — 135, 220, 306 e 82 ms, uma tarefa por leva de
 * programas (a cena, o compositor do bloom, a troca do FXAA). Era isso o TBT
 * de 435 ms do desktop.
 *
 * ------------------------------------------------------------------------------
 * A SAÍDA: COMPILAR EM PARALELO E SÓ DESENHAR O QUE JÁ ESTÁ PRONTO
 * ------------------------------------------------------------------------------
 * Com `KHR_parallel_shader_compile` (Chrome, Edge, Firefox e Safari recentes) o
 * driver compila fora da thread principal, e `COMPLETION_STATUS_KHR` responde
 * "já terminou?" sem esperar. O three expõe isso como `program.isReady()` e
 * usa no `compileAsync`. Esta guarda faz o mesmo POR QUADRO, embrulhando o
 * `render` e o `clear` do renderer:
 *
 *   1. cada cena desenhada tem uma ASSINATURA (os materiais e as versões deles,
 *      o alvo — tela ou textura — e o material de substituição, se houver). Uma
 *      assinatura nova passa por `renderer.compile()`, que CRIA os programas
 *      sem esperar por eles;
 *   2. na cena principal, o objeto cujo programa ainda não ficou pronto fica
 *      de fora DESTE desenho (os outros saem normalmente) — é o caso da cidade
 *      e das nuvens, que nascem depois e simplesmente aparecem quando prontas;
 *   3. nas cenas das passadas do compositor (quadros de tela cheia) e nas
 *      passadas com material de substituição, desenhar sem o programa não tem
 *      meio-termo: o QUADRO INTEIRO é pulado — todo `render` e `clear`
 *      seguinte dele vira nada, e o canvas continua mostrando o quadro
 *      anterior (sem `preserveDrawingBuffer`, um canvas em que ninguém desenhou
 *      não é recomposto).
 *
 * O `HeroGlobe3D` só acende o canvas (o crossfade sobre o 2D) depois de quadros
 * LIMPOS — sem objeto de fora e sem quadro pulado —, então a compilação inteira
 * acontece com o canvas ainda invisível, e o visitante vê o mesmo de antes.
 *
 * Sem a extensão, `isReady()` do three responde `true` sempre, e esta guarda
 * vira um repasse: o comportamento antigo, com as travadas antigas, que é o
 * melhor que um navegador sem compilação paralela consegue.
 */

import {
  WebGLRenderTarget,
  type Camera,
  type Material,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";

type Programa = { isReady?: () => boolean };
type Renderizavel = Object3D & { material?: Material | Material[] };

export type Guarda = {
  /** Antes de cada quadro (o `advance` do r3f). */
  inicio(): void;
  /** Depois do quadro. `true` se ele saiu inteiro. */
  fim(): boolean;
  /** Quadros inteiros seguidos (zera em todo quadro com algo de fora). */
  limpos(): number;
  /** Recomeça a contagem — quando a cena muda de natureza (compositor, nuvens). */
  zera(): void;
  /** Devolve o renderer ao estado original. */
  desliga(): void;
};

/** A guarda do canvas do planeta, instalada no `onCreated` dele. */
export const GUARDA: { atual: Guarda | null } = { atual: null };

/** Todos os programas que este material já ganhou (uma variante por alvo). */
export function materialPronto(gl: WebGLRenderer, material: Material) {
  const props = gl.properties.get(material) as { programs?: Map<string, Programa> };
  const programas = props.programs;
  if (!programas || programas.size === 0) return false;
  for (const p of programas.values()) if (p.isReady && !p.isReady()) return false;
  return true;
}

function materiais(o: Object3D): Material[] {
  const m = (o as Renderizavel).material;
  if (!m) return [];
  return Array.isArray(m) ? m : [m];
}

function ehDesenhavel(o: Object3D) {
  const x = o as Object3D & { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
  return !!(x.isMesh || x.isPoints || x.isLine || x.isSprite);
}

/** O `id` que o three dá a todo material (existe, mas não está nos tipos). */
const idDe = (m: Material) => (m as Material & { id: number }).id;

/** Número que muda quando muda o que o `render` vai precisar compilar. */
function assinatura(cena: Object3D, alvo: number) {
  const sub = (cena as Scene).overrideMaterial;
  let h = alvo * 7919 + (sub ? idDe(sub) * 104729 + sub.version : 0);
  let n = 0;
  cena.traverse((o) => {
    if (!ehDesenhavel(o)) return;
    for (const m of materiais(o)) {
      n += 1;
      h = (Math.imul(h, 31) + idDe(m) * 131 + m.version) | 0;
    }
  });
  return h * 4096 + n;
}

/** Programas que o `render` desta cena vai pedir, criados sem esperar. */
function compila(gl: WebGLRenderer, cena: Object3D, camera: Camera) {
  const sub = (cena as Scene).overrideMaterial;
  if (!sub) {
    gl.compile(cena, camera);
    return;
  }
  /* O `compile` do three ignora o material de substituição: ele é trocado à
     mão em cada objeto pelo tempo da chamada, e devolvido em seguida. */
  const trocados: [Renderizavel, Material | Material[] | undefined][] = [];
  cena.traverse((o) => {
    if (!ehDesenhavel(o)) return;
    const r = o as Renderizavel;
    trocados.push([r, r.material]);
    r.material = sub;
  });
  try {
    gl.compile(cena, camera);
  } finally {
    for (const [r, m] of trocados) r.material = m;
  }
}

export function instalaGuarda(gl: WebGLRenderer, principal: Object3D): Guarda {
  const temParalelo = gl.extensions.has("KHR_parallel_shader_compile");
  const renderOriginal = gl.render;
  const clearOriginal = gl.clear;

  /** Por cena: as assinaturas já vistas, e se estavam inteiras prontas. */
  const vistas = new WeakMap<Object3D, Map<number, boolean>>();
  let pulou = false;
  let deFora = false;
  let seguidos = 0;

  function prontaInteira(cena: Object3D) {
    const sub = (cena as Scene).overrideMaterial;
    if (sub && !materialPronto(gl, sub)) return false;
    let ok = true;
    cena.traverse((o) => {
      if (!ok || !ehDesenhavel(o)) return;
      for (const m of materiais(o)) if (!materialPronto(gl, m)) ok = false;
    });
    return ok;
  }

  function render(cena: Object3D, camera: Camera) {
    if (pulou) return;
    if (!temParalelo) return renderOriginal.call(gl, cena, camera);

    const alvo = gl.getRenderTarget() ? 1 : 0;
    const ass = assinatura(cena, alvo);
    let mapa = vistas.get(cena);
    if (!mapa) {
      mapa = new Map();
      vistas.set(cena, mapa);
    }
    const sabida = mapa.get(ass);
    if (sabida === true) return renderOriginal.call(gl, cena, camera);
    if (sabida === undefined) {
      /* Uma assinatura nova por cena é rara (troca de alvo, material novo);
         o teto só existe para um material que se marque `needsUpdate` a todo
         quadro não fazer o mapa crescer sem fim. */
      if (mapa.size > 32) mapa.clear();
      compila(gl, cena, camera);
    }
    if (prontaInteira(cena)) {
      mapa.set(ass, true);
      return renderOriginal.call(gl, cena, camera);
    }
    mapa.set(ass, false);

    if (cena !== principal || (cena as Scene).overrideMaterial) {
      pulou = true;
      return;
    }
    /* A cena principal sai sem quem ainda está compilando. */
    deFora = true;
    const escondidos: Object3D[] = [];
    cena.traverse((o) => {
      if (!o.visible || !ehDesenhavel(o)) return;
      if (materiais(o).some((m) => !materialPronto(gl, m))) {
        o.visible = false;
        escondidos.push(o);
      }
    });
    try {
      renderOriginal.call(gl, cena, camera);
    } finally {
      for (const o of escondidos) o.visible = true;
    }
  }

  function clear(cor?: boolean, prof?: boolean, est?: boolean) {
    if (pulou) return;
    clearOriginal.call(gl, cor, prof, est);
  }

  gl.render = render;
  gl.clear = clear;

  return {
    inicio() {
      pulou = false;
      deFora = false;
    },
    fim() {
      const inteiro = !pulou && !deFora;
      seguidos = inteiro ? seguidos + 1 : 0;
      pulou = false;
      return inteiro;
    },
    limpos: () => seguidos,
    zera() {
      seguidos = 0;
    },
    desliga() {
      gl.render = renderOriginal;
      gl.clear = clearOriginal;
    },
  };
}

/**
 * Compila um objeto que AINDA NÃO está na cena, sem travar: os programas nas
 * duas variantes que ele vai usar (direto na tela e dentro do compositor, que
 * desenha numa textura) e a promessa só resolve quando o driver avisa que
 * terminou. É o que a cidade de São Paulo usa antes de entrar no grafo.
 */
export async function precompila(
  gl: WebGLRenderer,
  objeto: Object3D,
  camera: Camera,
  cena: Scene,
  variantes: { tela: boolean; textura: boolean },
) {
  const antes = gl.getRenderTarget();
  const mats = new Set<Material>();
  objeto.traverse((o) => materiais(o).forEach((m) => mats.add(m)));
  if (variantes.tela) {
    gl.setRenderTarget(null);
    gl.compile(objeto, camera, cena);
  }
  if (variantes.textura) {
    const rt = new WebGLRenderTarget(1, 1);
    gl.setRenderTarget(rt);
    gl.compile(objeto, camera, cena);
    gl.setRenderTarget(antes);
    rt.dispose();
  }
  gl.setRenderTarget(antes);
  await new Promise<void>((resolve) => {
    const olha = () => {
      for (const m of mats) if (!materialPronto(gl, m)) return window.setTimeout(olha, 16);
      resolve();
    };
    olha();
  });
}
