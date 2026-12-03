import { useId } from "react";

/**
 * A marca da Wone em VETOR — o ícone sozinho (`WoneIcon`) e a marca completa,
 * ícone + "wone" por extenso (`WoneLogo`).
 *
 * Pedido do dono em 02/12/2026: "melhore o logo da wone, deixe com a cara de
 * uma nova era da tecnologia", e em seguida "leve o mesmo acabamento para
 * ícone e favicon". O desenho é o MESMO da marca oficial
 * (`public/images/logo.png` e `logo-icon.png`, que continuam no repositório,
 * intocados): dois anéis abertos e entrelaçados, os chevrons em creme, "wone"
 * em traço único. O que mudou é o acabamento:
 *
 * 1. Os anéis se ENTRELAÇAM de verdade — o da esquerda passa por cima no alto e
 *    por baixo no pé, com um respiro fino no cruzamento. No PNG eles eram uma
 *    mancha só. O respiro é uma máscara, não uma cor: funciona sobre qualquer
 *    fundo.
 * 2. O laranja ganhou luz: um gradiente do âmbar ao laranja fundo, na diagonal,
 *    no lugar do chapado.
 * 3. Um SINAL corre pelos anéis — um traço claro que dá a volta nos dois, como
 *    um pulso num circuito. Só na marca completa (cabeçalho e rodapé); o ícone
 *    sozinho vive a 9–12 px dentro dos mockups, onde o traço seria ruído. Para
 *    com `prefers-reduced-motion`.
 * 4. Vetor: nítido em qualquer densidade de tela e sem pedido de rede — o SVG
 *    já vem dentro do HTML.
 *
 * POR QUE NÃO `next/image` NEM `<img>` (a história, para ninguém voltar atrás):
 * em 14/10 o `next/image` emitia `loading="lazy"` na primeira dobra e arrastava
 * ~16 kB de componente de cliente — trocar por `<img>` cru valeu TBT 209 → 99 ms
 * e +3 pontos no desempenho móvel. O SVG inline é o passo seguinte que aquele
 * comentário já previa: o pedido de rede desaparece de vez.
 *
 * Nada aqui nasce invisível: a marca está pintada no primeiro paint.
 *
 * `width`/`height` só fixam a proporção; quem desenha é o `className` (`h-*` +
 * `w-auto`). Os ids de gradiente e máscara saem do `useId` porque a marca
 * aparece várias vezes na mesma página.
 *
 * O favicon (`src/app/icon.png`, `icon1.png`, `apple-icon.png`) é este mesmo
 * desenho rasterizado por `scripts/gerar-icones.mjs` — mudou a geometria aqui,
 * mude lá e rode o script.
 *
 * `logo-icon.png` continua sendo lido como SILHUETA em três lugares (a marca de
 * partículas do campo, o letreiro da torre de São Paulo e uma máscara em
 * `globals.css`): ali só o contorno importa, e o contorno é o mesmo.
 */
const ANEL_A = "M84.9 105.2A228.5 228.5 0 1 1 84.9 416.8";
const ANEL_B = "M753.1 105.2A228.5 228.5 0 1 0 753.1 416.8";
/** Comprimento de cada anel (228,5 × 274° em radianos): o passo do sinal. */
const VOLTA = 1093;

/** O ícone — anéis + chevrons — no sistema de coordenadas 838×522. */
function Marca({ id, sinal }: { id: string; sinal: boolean }) {
  const luz = `wl-luz-${id}`;
  const sobA = `wl-sob-a-${id}`;
  const sobB = `wl-sob-b-${id}`;
  return (
    <>
      {sinal && (
        <style>{`
          @keyframes wl-sinal { to { stroke-dashoffset: -${VOLTA}; } }
          .wl-sinal { animation: wl-sinal 5.2s linear infinite; }
          .wl-sinal-b { animation-delay: -2.6s; }
          @media (prefers-reduced-motion: reduce) { .wl-sinal { animation: none; opacity: 0; } }
        `}</style>
      )}
      <defs>
        <linearGradient id={luz} gradientUnits="userSpaceOnUse" x1="40" y1="0" x2="800" y2="522">
          <stop offset="0" stopColor="#ffab4a" />
          <stop offset="0.45" stopColor="#ff7700" />
          <stop offset="1" stopColor="#f25200" />
        </linearGradient>
        {/* O anel B passa POR BAIXO do A no cruzamento do alto… */}
        <mask id={sobB} maskUnits="userSpaceOnUse" x="0" y="0" width="840" height="522">
          <rect width="840" height="522" fill="#fff" />
          <path d="M311.1 40.3A228.5 228.5 0 0 1 472.7 201.9" stroke="#000" strokeWidth="92" />
        </mask>
        {/* …e o A passa por baixo do B no cruzamento do pé. */}
        <mask id={sobA} maskUnits="userSpaceOnUse" x="0" y="0" width="840" height="522">
          <rect width="840" height="522" fill="#fff" />
          <path d="M365.3 320.1A228.5 228.5 0 0 0 526.9 481.7" stroke="#000" strokeWidth="92" />
        </mask>
      </defs>

      {/* Anéis */}
      <g stroke={`url(#${luz})`} strokeWidth="65">
        <path d={ANEL_B} mask={`url(#${sobB})`} />
        <path d={ANEL_A} mask={`url(#${sobA})`} />
      </g>

      {/* O sinal que percorre os anéis */}
      {sinal && (
        <g stroke="#fff4dc" strokeWidth="13" strokeLinecap="round" opacity="0.85">
          <path
            className="wl-sinal wl-sinal-b"
            d={ANEL_B}
            mask={`url(#${sobB})`}
            strokeDasharray={`46 ${VOLTA - 46}`}
          />
          <path
            className="wl-sinal"
            d={ANEL_A}
            mask={`url(#${sobA})`}
            strokeDasharray={`46 ${VOLTA - 46}`}
          />
        </g>
      )}

      {/* Chevrons */}
      <g stroke="#ffffe3" strokeWidth="54" strokeLinejoin="round">
        <path d="M14 160L170 198Q222 212 222 261Q222 310 170 324L12 350" />
        <path d="M824 160L668 198Q616 212 616 261Q616 310 668 324L826 350" />
      </g>
    </>
  );
}

function useIdSvg() {
  return useId().replace(/[^a-zA-Z0-9]/g, "");
}

/** O ícone sozinho (proporção 838:522 ≈ 1,6:1), sem o sinal. */
export function WoneIcon({ className = "h-8 w-auto" }: { className?: string }) {
  const id = useIdSvg();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 838 522"
      width={838}
      height={522}
      role="img"
      aria-label="Wone"
      className={className}
      fill="none"
    >
      <Marca id={id} sinal={false} />
    </svg>
  );
}

/** O "wone" em traço único da marca, sem os anéis — os mesmos quatro traços
 *  de `WoneLogo`, recortados pelo `viewBox`. Decorativo (o rodapé, h7-E): quem
 *  usa decide a cor por `color` (o traço é `currentColor`). */
export function WonePalavra({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="990 90 1600 332"
      width={1600}
      height={332}
      aria-hidden
      focusable="false"
      className={className}
      fill="none"
    >
      <g stroke="currentColor" strokeWidth="38" strokeLinecap="round" strokeLinejoin="round">
        <path d="M1012 112L1082 372Q1092 400 1106 400Q1122 400 1132 372L1196 150Q1206 122 1230 122Q1254 122 1264 150L1326 372Q1336 400 1352 400Q1368 400 1376 372L1446 112" />
        <circle cx="1690" cy="261" r="138" />
        <path d="M1938 399L1938 261A128 138 0 0 1 2194 261L2194 399" />
        <path d="M2292 261L2568 261A138 138 0 1 0 2535.7 349.7" />
      </g>
    </svg>
  );
}

/** A marca completa (proporção 4,97:1), com o sinal correndo pelos anéis. */
export function WoneLogo({ className = "h-9 w-auto" }: { className?: string }) {
  const id = useIdSvg();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 2592 522"
      width={2592}
      height={522}
      preserveAspectRatio="xMinYMid meet"
      role="img"
      aria-label="Wone"
      className={className}
      fill="none"
    >
      <Marca id={id} sinal />

      {/* wone */}
      <g stroke="#ffffe3" strokeWidth="38" strokeLinecap="round" strokeLinejoin="round">
        <path d="M1012 112L1082 372Q1092 400 1106 400Q1122 400 1132 372L1196 150Q1206 122 1230 122Q1254 122 1264 150L1326 372Q1336 400 1352 400Q1368 400 1376 372L1446 112" />
        <circle cx="1690" cy="261" r="138" />
        <path d="M1938 399L1938 261A128 138 0 0 1 2194 261L2194 399" />
        <path d="M2292 261L2568 261A138 138 0 1 0 2535.7 349.7" />
      </g>
    </svg>
  );
}
