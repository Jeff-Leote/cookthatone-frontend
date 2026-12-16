import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const css = readFileSync(
  path.resolve(import.meta.dirname, "..", "..", "app", "globals.css"),
  "utf8",
);

/** Contenu du premier bloc `{ ... }` qui suit le sélecteur donné. */
function blockAfter(source: string, selector: string): string {
  const start = source.indexOf(selector);
  if (start === -1) throw new Error(`Sélecteur introuvable : ${selector}`);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  throw new Error(`Bloc non fermé : ${selector}`);
}

function tokens(block: string): Record<string, string> {
  return Object.fromEntries(
    [...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]),
  );
}

const darkRule = css.slice(css.indexOf(':root,\n:root[data-theme="dark"]'));
const dark = tokens(blockAfter(darkRule, ":root"));
const mediaBlock = blockAfter(css, "@media (prefers-color-scheme: light)");
const lightAuto = tokens(blockAfter(mediaBlock, ":root:not([data-theme])"));
const lightExplicit = tokens(blockAfter(css, ':root[data-theme="light"]'));

describe("thèmes dans globals.css", () => {
  it("le sombre sert à la fois par défaut et à data-theme=dark", () => {
    expect(darkRule.startsWith(':root,\n:root[data-theme="dark"]')).toBe(true);
    expect(Object.keys(dark).length).toBeGreaterThan(10);
  });

  it("le bloc système clair n'agit que sans choix explicite", () => {
    expect(mediaBlock).toContain(":root:not([data-theme])");
  });

  it("les jetons clairs de « Automatique » et de « Clair » sont identiques", () => {
    expect(lightExplicit).toEqual(lightAuto);
  });

  it("le clair et le sombre définissent les mêmes jetons", () => {
    expect(Object.keys(lightExplicit).sort()).toEqual(Object.keys(dark).sort());
  });

  it("color-scheme suit le choix explicite", () => {
    expect(blockAfter(css, ':root[data-theme="light"]')).toContain(
      "color-scheme: light",
    );
    expect(
      blockAfter(css, ':root[data-theme="dark"] {\n  color-scheme'),
    ).toContain("color-scheme: dark");
  });
});
