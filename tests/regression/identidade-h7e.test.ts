import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * h7-E e L2: o que saiu por ser da referência (xbot.global) e não da Wone não
 * volta sem alguém decidir de propósito — as fontes Geist Pixel e Geist Mono,
 * o utilitário `font-mono` fora de `<code>`, o campo de partículas de página
 * inteira (céu de estrelas, marca e globo em pontos, com o funil antes deles),
 * o botão flutuante "pular esta parte", a lista presa numerada de Recursos e a
 * palavra gigante cortada no rodapé. Fora do hero, a figura é o FIO da Wone.
 */
const RAIZ = path.resolve(__dirname, "../..");

function arquivos(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return arquivos(p);
    return /\.(tsx?|css)$/.test(d.name) ? [p] : [];
  });
}

const FONTES = arquivos(path.join(RAIZ, "src")).filter((f) => !f.includes(`${path.sep}i18n${path.sep}`));
const ler = (rel: string) => fs.readFileSync(path.join(RAIZ, rel), "utf8");

describe("identidade própria (h7-E)", () => {
  it("nenhuma Geist Pixel nem Geist Mono no código", () => {
    for (const f of FONTES) {
      const t = fs.readFileSync(f, "utf8");
      expect(t, f).not.toMatch(/geist-pixel|GeistPixel|--font-px-|geist\/font\/(pixel|mono)|Geist_Mono|GeistMono/);
    }
  });

  it("o utilitário font-mono não é usado em componente", () => {
    for (const f of FONTES.filter((x) => x.endsWith(".tsx"))) {
      expect(fs.readFileSync(f, "utf8"), f).not.toMatch(/className=[^>]*\bfont-mono\b/);
    }
  });
});

describe("o fio no lugar das partículas (L2)", () => {
  it("o campo de partículas de página inteira não volta", () => {
    expect(fs.existsSync(path.join(RAIZ, "src/components/field"))).toBe(false);
    for (const f of FONTES) {
      const t = fs.readFileSync(f, "utf8");
      expect(t, f).not.toMatch(/components\/field\/|CampoHome|atributosPalco|data-stage|campo-canvas|geraFormas|formas\.worker/);
    }
  });

  it("WebGL só no hero (e nas placas 3D da vitrine), nunca nas figuras do fio", () => {
    for (const f of arquivos(path.join(RAIZ, "src/components/fio"))) {
      expect(fs.readFileSync(f, "utf8"), f).not.toMatch(/from "three|@react-three|getContext\(|<canvas/);
    }
    expect(ler("src/app/page.tsx")).not.toMatch(/<canvas|Campo/);
  });

  it("nem o botão de pular, nem a lista presa de Recursos, nem a palavra gigante do rodapé", () => {
    expect(ler("src/i18n/pt.ts")).not.toMatch(/Pular esta parte/);
    expect(ler("src/i18n/en.ts")).not.toMatch(/Skip this part/);
    for (const f of FONTES) {
      const t = fs.readFileSync(f, "utf8");
      expect(t, f).not.toMatch(/BotaoPular|botao-pular|ListaPresa|rec-trilho|WonePalavra|rodape-marca/);
    }
  });

  it("toda seção leva o seu trecho do fio, e cada figura é traço", () => {
    expect(ler("src/components/Section.tsx")).toMatch(/fio-margem/);
    const figuras = ler("src/components/fio/figuras.tsx");
    for (const nome of ["FioAneis", "FioCaminho", "FioRegua", "FioGlobo", "FioGrafico", "FioCofre", "FioPremio", "FioCalmo", "FioFecho", "AssinaturaRodape"]) {
      expect(figuras).toMatch(new RegExp(`export function ${nome}\\b`));
    }
  });
});
