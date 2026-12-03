import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { geraFormas } from "@/components/field/formas";

/**
 * h7-E: o que saiu por ser da referência (xbot.global) e não da Wone não
 * volta sem alguém decidir de propósito — as fontes Geist Pixel e Geist Mono,
 * o utilitário `font-mono` fora de `<code>`, e a forma `funil` do campo.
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

  it("o campo de partículas não gera mais o funil", () => {
    const f = geraFormas(64, null) as Record<string, unknown>;
    expect(f.funil).toBeUndefined();
    expect(Object.keys(f)).toEqual(expect.arrayContaining(["marca", "globo", "espaco"]));
  });
});
