import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEFAULT_THEME,
  EXPLICIT_THEMES,
  THEME_ATTRIBUTE,
  THEME_CHOICES,
  THEME_STORAGE_KEY,
  applyTheme,
  parseThemeChoice,
  readAppliedTheme,
  readStoredTheme,
  restoreStoredTheme,
  setTheme,
  subscribeToTheme,
  writeStoredTheme,
  type ThemeChoice,
} from "../theme";

const brokenStorage = {
  getItem: () => {
    throw new Error("stockage bloqué");
  },
  setItem: () => {
    throw new Error("stockage bloqué");
  },
};

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute(THEME_ATTRIBUTE);
  window.localStorage.clear();
});

describe("parseThemeChoice", () => {
  it.each(["light", "dark", "system"] as const)("accepte « %s »", (value) => {
    expect(parseThemeChoice(value)).toBe(value);
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["chaîne vide", ""],
    ["valeur inconnue", "sepia"],
    ["majuscules", "LIGHT"],
    ["espaces autour", " dark "],
    ["objet", { theme: "dark" }],
    ["nombre", 1],
  ])("retombe sur Automatique pour %s", (_nom, value) => {
    expect(parseThemeChoice(value)).toBe("system");
  });

  it("Automatique est la valeur par défaut", () => {
    expect(DEFAULT_THEME).toBe("system");
    expect(EXPLICIT_THEMES).toEqual(["light", "dark"]);
  });
});

describe("lecture et écriture du stockage", () => {
  it("relit la valeur écrite", () => {
    expect(writeStoredTheme("dark")).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(readStoredTheme()).toBe("dark");
  });

  it("ignore une valeur inconnue en stockage", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "sepia");
    expect(readStoredTheme()).toBe("system");
  });

  it("utilise une clé préfixée unique", () => {
    expect(THEME_STORAGE_KEY).toBe("cto-theme");
  });

  it("ne lève rien si la lecture échoue", () => {
    expect(readStoredTheme(brokenStorage)).toBe("system");
  });

  it("ne lève rien si l'écriture échoue et le signale", () => {
    expect(writeStoredTheme("dark", brokenStorage)).toBe(false);
  });

  it("gère l'absence de stockage", () => {
    expect(readStoredTheme(null)).toBe("system");
    expect(writeStoredTheme("light", null)).toBe(false);
  });

  it("gère un accès à window.localStorage qui lève", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("accès refusé");
    });
    expect(readStoredTheme()).toBe("system");
    expect(writeStoredTheme("dark")).toBe(false);
  });
});

describe("application de l'attribut", () => {
  it.each(["light", "dark"] as const)("pose data-theme pour « %s »", (c) => {
    applyTheme(c);
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe(c);
    expect(readAppliedTheme()).toBe(c);
  });

  it("Automatique retire l'attribut", () => {
    applyTheme("dark");
    applyTheme("system");
    expect(document.documentElement.hasAttribute(THEME_ATTRIBUTE)).toBe(false);
    expect(readAppliedTheme()).toBe("system");
  });

  it("setTheme applique et mémorise, même si le stockage échoue", () => {
    setTheme("light");
    expect(readAppliedTheme()).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");

    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("accès refusé");
    });
    expect(() => setTheme("dark")).not.toThrow();
    expect(readAppliedTheme()).toBe("dark");
  });

  it("restoreStoredTheme rétablit le choix mémorisé si la page n'en a aucun", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    restoreStoredTheme();
    expect(readAppliedTheme()).toBe("dark");
  });

  it("restoreStoredTheme ne touche pas à un choix déjà appliqué", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    applyTheme("light");
    restoreStoredTheme();
    expect(readAppliedTheme()).toBe("light");
  });
});

describe("abonnement", () => {
  it("notifie à chaque changement et cesse après désabonnement", () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeToTheme(onChange);
    applyTheme("dark");
    expect(onChange).toHaveBeenCalledTimes(1);
    unsubscribe();
    applyTheme("light");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("suit un changement fait dans un autre onglet", () => {
    const unsubscribe = subscribeToTheme(() => {});
    window.dispatchEvent(
      new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "dark" }),
    );
    expect(readAppliedTheme()).toBe("dark");
    window.dispatchEvent(
      new StorageEvent("storage", { key: "autre-cle", newValue: "light" }),
    );
    expect(readAppliedTheme()).toBe("dark");
    unsubscribe();
  });
});

describe("liste de valeurs", () => {
  it("contient exactement Automatique, Clair et Sombre", () => {
    const choices: readonly ThemeChoice[] = THEME_CHOICES;
    expect([...choices]).toEqual(["system", "light", "dark"]);
  });
});
