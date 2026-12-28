import { describe, it, expect } from "vitest";
import { ApiError } from "../api";
import {
  WEB_CONFIRM_HINTS,
  checkImportUrl,
  describePreviewError,
  quotaText,
  withSourceFallback,
} from "../recipe-import-url";
import { describeConfirmError } from "../recipe-import";
import type { ImportDraft } from "../types";

function draft(overrides: Partial<ImportDraft> = {}): ImportDraft {
  return {
    title: "Tarte aux pommes",
    sourceUrl: "https://exemple.fr/tarte",
    ingredients: [],
    steps: [],
    ...overrides,
  };
}

describe("withSourceFallback", () => {
  it("garde l'adresse du brouillon quand elle existe", () => {
    const result = withSourceFallback(draft(), "https://autre.fr/x");
    expect(result.sourceUrl).toBe("https://exemple.fr/tarte");
  });

  it("reprend l'adresse saisie quand le brouillon n'en a pas", () => {
    const result = withSourceFallback(
      draft({ sourceUrl: undefined }),
      "  https://exemple.fr/saisie  ",
    );
    expect(result.sourceUrl).toBe("https://exemple.fr/saisie");
  });

  it("n'invente rien quand l'adresse saisie n'est pas un lien sûr", () => {
    const result = withSourceFallback(
      draft({ sourceUrl: undefined }),
      "javascript:alert(1)",
    );
    expect(result.sourceUrl).toBeUndefined();
  });
});

describe("checkImportUrl", () => {
  it("rend l'adresse normalisée", () => {
    expect(checkImportUrl("  https://exemple.fr/tarte  ")).toEqual({
      ok: true,
      url: "https://exemple.fr/tarte",
    });
  });

  it("refuse une adresse vide sans appeler l'API", () => {
    const result = checkImportUrl("   ");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("empty");
  });

  it.each([
    ["javascript:alert(1)"],
    ["ftp://exemple.fr/x"],
    ["exemple.fr/tarte"],
    ["https://user:mdp@exemple.fr/"],
  ])("refuse %j", (raw) => {
    const result = checkImportUrl(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("refused");
  });
});

describe("describePreviewError : statut vers message", () => {
  const quota = { limit: 10, remaining: 0 };

  it.each([
    [new ApiError(400, "x"), "refused", /adresse est refusée ou invalide/],
    [new ApiError(401, "x"), "session", /session a expiré/],
    [
      new ApiError(422, "x"),
      "no-recipe",
      /ne contient pas de recette exploitable/,
    ],
    [new ApiError(429, "x", { quota }), "quota", /tes 10 imports du jour/],
    [new ApiError(429, "x"), "rate", /Trop de demandes en peu de temps/],
    [new ApiError(502, "x"), "unreachable", /injoignable ou trop lent/],
    [new ApiError(504, "x"), "unreachable", /injoignable ou trop lent/],
    [
      new ApiError(503, "x"),
      "busy",
      /service est occupé, réessaie dans un instant/,
    ],
    [new ApiError(500, "x"), "server", /erreur est survenue pendant l'analyse/],
    [new ApiError(418, "x"), "server", /pendant l'analyse/],
    [new TypeError("Failed to fetch"), "network", /joindre le serveur/],
  ] as const)("%s : %s", (error, kind, message) => {
    const result = describePreviewError(error);
    expect(result.kind).toBe(kind);
    expect(result.message).toMatch(message);
  });

  it("502 et 504 à l'aperçu parlent du site, pas d'un enregistrement", () => {
    for (const status of [502, 504]) {
      const result = describePreviewError(new ApiError(status, "x"));
      expect(result.message).toBe(
        "Le site est injoignable ou trop lent à répondre. Vérifie l'adresse, ou réessaie dans quelques instants.",
      );
      expect(result.message).not.toMatch(/enregistrée/);
    }
  });
});

describe("source web : indication du 404 à la confirmation", () => {
  it("renvoie à l'adresse, nomme le quota et le risque de perte", () => {
    const result = describeConfirmError(
      new ApiError(404, "x"),
      WEB_CONFIRM_HINTS,
    );
    expect(result.message).toContain(
      "Reviens à l'adresse et relance l'analyse pour mettre à jour le rapprochement",
    );
    expect(result.message).toContain("compte dans tes imports du jour");
    expect(result.message).toContain(
      "tes modifications actuelles seront perdues",
    );
  });
});

describe("source web : indication du 403 à la confirmation", () => {
  it("renvoie à l'adresse comme le 404, sans reprendre le texte du serveur", () => {
    const result = describeConfirmError(
      new ApiError(403, "Tu n'as pas accès à cette ressource"),
      WEB_CONFIRM_HINTS,
    );
    expect(result.kind).toBe("forbidden");
    expect(result.message).toContain(
      "Un ingrédient de cette recette n'est pas dans ton catalogue.",
    );
    expect(result.message).toContain(
      "Reviens à l'adresse et relance l'analyse pour mettre à jour le rapprochement",
    );
    expect(result.message).not.toContain("accès");
  });
});

describe("quotaText", () => {
  it("n'affiche rien tant que le compteur n'est pas connu", () => {
    expect(quotaText(null)).toBeNull();
  });

  it("accorde import au singulier et au pluriel", () => {
    expect(quotaText({ limit: 10, remaining: 7 })).toBe(
      "Il te reste 7 imports aujourd'hui sur 10.",
    );
    expect(quotaText({ limit: 10, remaining: 1 })).toBe(
      "Il te reste 1 import aujourd'hui sur 10.",
    );
  });

  it("annonce un quota épuisé", () => {
    expect(quotaText({ limit: 10, remaining: 0 })).toBe(
      "Tu as utilisé tes 10 imports du jour.",
    );
  });
});
