/**
 * Gera o favicon da Wone a partir do MESMO desenho vetorial de
 * `src/components/WoneMark.tsx` (anéis entrelaçados com gradiente + chevrons
 * em creme), no mesmo formato que cada arquivo já tinha (fundo escuro só no da Apple).
 *
 *   node scripts/gerar-icones.mjs
 *
 * Reescreve `src/app/icon.png`, `src/app/icon1.png` e `src/app/apple-icon.png`
 * nas medidas que cada arquivo já tem. O `sharp` usado é o que vem com o Next
 * (não é dependência direta do projeto).
 *
 * Mudou a geometria da marca no componente? Mude aqui e rode de novo.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const sharp = require(require.resolve("sharp", { paths: [require.resolve("next/package.json")] }));

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * A marca (838×522) centrada num quadrado de 1000, com `largura` de 1000.
 * `respiro` é a largura do corte no cruzamento dos anéis: em ícone pequeno ele
 * precisa ser mais largo que na marca do cabeçalho, senão some na redução.
 */
function svg({ chao, largura, respiro }) {
  const escala = largura / 838;
  const dx = (1000 - largura) / 2;
  const dy = (1000 - 522 * escala) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" fill="none">
  <defs>
    <linearGradient id="chao" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#16110d"/><stop offset="1" stop-color="#050506"/>
    </linearGradient>
    <linearGradient id="luz" gradientUnits="userSpaceOnUse" x1="40" y1="0" x2="800" y2="522">
      <stop offset="0" stop-color="#ffab4a"/><stop offset="0.45" stop-color="#ff7700"/><stop offset="1" stop-color="#f25200"/>
    </linearGradient>
    <mask id="sobB" maskUnits="userSpaceOnUse" x="0" y="0" width="840" height="522">
      <rect width="840" height="522" fill="#fff"/>
      <path d="M311.1 40.3A228.5 228.5 0 0 1 472.7 201.9" stroke="#000" stroke-width="${65 + respiro}"/>
    </mask>
    <mask id="sobA" maskUnits="userSpaceOnUse" x="0" y="0" width="840" height="522">
      <rect width="840" height="522" fill="#fff"/>
      <path d="M365.3 320.1A228.5 228.5 0 0 0 526.9 481.7" stroke="#000" stroke-width="${65 + respiro}"/>
    </mask>
  </defs>
  ${chao ? `<rect width="1000" height="1000" fill="url(#chao)"/>` : ""}
  <g transform="translate(${dx} ${dy}) scale(${escala})">
    <g stroke="url(#luz)" stroke-width="65">
      <path d="M753.1 105.2A228.5 228.5 0 1 0 753.1 416.8" mask="url(#sobB)"/>
      <path d="M84.9 105.2A228.5 228.5 0 1 1 84.9 416.8" mask="url(#sobA)"/>
    </g>
    <g stroke="${chao ? "#ffffe3" : "#ffb04f"}" stroke-width="54" stroke-linejoin="round">
      <path d="M14 160L170 198Q222 212 222 261Q222 310 170 324L12 350"/>
      <path d="M824 160L668 198Q616 212 616 261Q616 310 668 324L826 350"/>
    </g>
  </g>
</svg>`;
}

const alvos = [
  // O ícone da Apple é mascarado pelo sistema: quadrado cheio, sem canto.
  { arquivo: "src/app/apple-icon.png", chao: true, largura: 780, respiro: 30 },
  // Os dois da aba e do atalho seguem como eram: fundo transparente e a marca
  // de ponta a ponta, que é o que mantém o desenho legível a 32 px. Sem fundo, os
  // chevrons vão em âmbar e não em creme: numa aba de tema claro o creme some.
  { arquivo: "src/app/icon.png", chao: false, largura: 980, respiro: 46 },
  { arquivo: "src/app/icon1.png", chao: false, largura: 980, respiro: 30 },
];

for (const { arquivo, chao, largura, respiro } of alvos) {
  const destino = path.join(raiz, arquivo);
  const { width, height } = await sharp(destino).metadata();
  const png = await sharp(Buffer.from(svg({ chao, largura, respiro })), { density: 300 })
    .resize(width, height)
    .png()
    .toBuffer();
  await sharp(png).toFile(destino);
  console.log(`${arquivo}  ${width}×${height}  ${png.length} bytes`);
}
