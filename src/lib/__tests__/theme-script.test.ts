import { describe, it, expect, afterEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { THEME_SCRIPT } from "../theme-script";
import {
  THEME_ATTRIBUTE,
  THEME_CHOICES,
  THEME_STORAGE_KEY,
  EXPLICIT_THEMES,
} from "../theme";

/** Exécute le script comme le navigateur, avec un localStorage simulé. */
function run(storage: unknown): void {
  new Function("localStorage", "document", THEME_SCRIPT)(storage, document);
}

function storageWith(value: string | null) {
  return {
    getItem: (key: string) => (key === THEME_STORAGE_KEY ? value : null),
  };
}

afterEach(() => {
  document.documentElement.removeAttribute(THEME_ATTRIBUTE);
});

describe("script inline du thème", () => {
  it.each(["light", "dark"])("« %s » pose data-theme", (value) => {
    run(storageWith(value));
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe(value);
  });

  it.each([
    ["system", "system"],
    ["absent", null],
    ["inconnue", "sepia"],
    ["majuscules", "DARK"],
    ["vide", ""],
    ["tentative d'injection", '"><script>alert(1)</script>'],
  ])("%s ne pose rien", (_nom, value) => {
    run(storageWith(value));
    expect(document.documentElement.hasAttribute(THEME_ATTRIBUTE)).toBe(false);
  });

  it("un localStorage qui lève une exception ne casse rien", () => {
    const broken = {
      getItem: () => {
        throw new Error("stockage bloqué");
      },
    };
    expect(() => run(broken)).not.toThrow();
    expect(document.documentElement.hasAttribute(THEME_ATTRIBUTE)).toBe(false);
  });

  it("un localStorage absent (null) ne casse rien", () => {
    expect(() => run(null)).not.toThrow();
    expect(document.documentElement.hasAttribute(THEME_ATTRIBUTE)).toBe(false);
  });

  it("partage la clé, l'attribut et la liste de valeurs avec le composant", () => {
    expect(THEME_SCRIPT).toContain(JSON.stringify(THEME_STORAGE_KEY));
    expect(THEME_SCRIPT).toContain(JSON.stringify(THEME_ATTRIBUTE));
    expect(THEME_SCRIPT).toContain(JSON.stringify(EXPLICIT_THEMES));
    // Chaque valeur de la liste blanche est reconnue, rien d'autre.
    for (const choice of THEME_CHOICES) {
      document.documentElement.removeAttribute(THEME_ATTRIBUTE);
      run(storageWith(choice));
      expect(document.documentElement.hasAttribute(THEME_ATTRIBUTE)).toBe(
        choice !== "system",
      );
    }
  });

  it("est une constante minuscule, sans balise ni dépendance", () => {
    expect(THEME_SCRIPT.length).toBeLessThan(300);
    expect(THEME_SCRIPT).not.toContain("<");
    expect(THEME_SCRIPT).not.toMatch(/\b(import|require|fetch|eval)\b/);
    expect(THEME_SCRIPT.startsWith("(function(){try{")).toBe(true);
    expect(THEME_SCRIPT.endsWith("}catch(e){}})()")).toBe(true);
  });
});

describe("HTML brut", () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        return name === "__tests__" ? [] : sourceFiles(full);
      }
      return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [full] : [];
    });
  }

  it("seul ThemeScript injecte du HTML brut", () => {
    const root = path.resolve(import.meta.dirname, "..", "..");
    const offenders = sourceFiles(root)
      .filter((file) =>
        readFileSync(file, "utf8").includes("dangerouslySetInnerHTML"),
      )
      .map((file) => path.relative(root, file).replaceAll("\\", "/"));
    expect(offenders).toEqual(["components/theme/ThemeScript.tsx"]);
  });
});
