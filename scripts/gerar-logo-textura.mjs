/**
 * Gera `public/images/logo-icon-novo.png`: a marca NOVA (anéis entrelaçados com
 * respiro no cruzamento, gradiente âmbar → laranja, chevrons creme) como
 * TEXTURA para a cena 3D — o letreiro da torre de São Paulo (`SaoPauloCena`).
 * Reforma da landing, etapa 3.
 *
 *   node scripts/gerar-logo-textura.mjs
 *
 * O desenho é o MESMO de `src/components/WoneMark.tsx` e de
 * `scripts/gerar-icones.mjs`. A proporção é a do `logo-icon.png` antigo
 * (642×400 ≈ 838×522), que as placas da torre cravam — aqui em 2× (1284×800)
 * para o retrato de perto. Fundo transparente.
 *
 * NÃO sobrescreve `logo-icon.png` nem `logo.png`: eles continuam sendo a
 * SILHUETA da marca de partículas do campo e da máscara em CSS.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const sharp = require(require.resolve("sharp", { paths: [require.resolve("next/package.json")] }));

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/* O respiro do cruzamento é o do cabeçalho (92 − 65 = 27). Os 8 de folga em
   volta do viewBox evitam que o traço da ponta dos chevrons encoste na borda. */
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 854 538" width="1284" height="800" fill="none" preserveAspectRatio="xMidYMid meet">
  <defs>
    <linearGradient id="luz" gradientUnits="userSpaceOnUse" x1="40" y1="0" x2="800" y2="522">
      <stop offset="0" stop-color="#ffab4a"/><stop offset="0.45" stop-color="#ff7700"/><stop offset="1" stop-color="#f25200"/>
    </linearGradient>
    <mask id="sobB" maskUnits="userSpaceOnUse" x="-8" y="-8" width="860" height="540">
      <rect x="-8" y="-8" width="860" height="540" fill="#fff"/>
      <path d="M311.1 40.3A228.5 228.5 0 0 1 472.7 201.9" stroke="#000" stroke-width="92"/>
    </mask>
    <mask id="sobA" maskUnits="userSpaceOnUse" x="-8" y="-8" width="860" height="540">
      <rect x="-8" y="-8" width="860" height="540" fill="#fff"/>
      <path d="M365.3 320.1A228.5 228.5 0 0 0 526.9 481.7" stroke="#000" stroke-width="92"/>
    </mask>
  </defs>
  <g stroke="url(#luz)" stroke-width="65">
    <path d="M753.1 105.2A228.5 228.5 0 1 0 753.1 416.8" mask="url(#sobB)"/>
    <path d="M84.9 105.2A228.5 228.5 0 1 1 84.9 416.8" mask="url(#sobA)"/>
  </g>
  <g stroke="#ffffe3" stroke-width="54" stroke-linejoin="round">
    <path d="M14 160L170 198Q222 212 222 261Q222 310 170 324L12 350"/>
    <path d="M824 160L668 198Q616 212 616 261Q616 310 668 324L826 350"/>
  </g>
</svg>`;

const destino = path.join(raiz, "public/images/logo-icon-novo.png");
const png = await sharp(Buffer.from(svg), { density: 300 }).resize(1284, 800).png({ compressionLevel: 9 }).toBuffer();
await sharp(png).toFile(destino);
console.log(`public/images/logo-icon-novo.png  1284×800  ${png.length} bytes`);
