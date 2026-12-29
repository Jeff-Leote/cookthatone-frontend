import { describe, it, expect } from "vitest";
import { ApiError } from "../api";
import {
  apiErrorText,
  readableMessage,
  readableMessages,
} from "../validation-messages";

describe("readableMessage", () => {
  it("laisse intact un message sans chemin", () => {
    expect(
      readableMessage("Le titre ne peut pas dépasser 200 caractères"),
    ).toBe("Le titre ne peut pas dépasser 200 caractères");
  });

  it("remplace le chemin d'une étape par son numéro affiché", () => {
    expect(
      readableMessage(
        "steps.0.L'instruction ne peut pas dépasser 2000 caractères",
      ),
    ).toBe("Étape 1 : l'instruction ne peut pas dépasser 2000 caractères");
  });

  it("remplace le chemin d'une ligne d'ingrédient par son numéro", () => {
    expect(
      readableMessage(
        "ingredients.2.Le nom ne peut pas dépasser 120 caractères",
      ),
    ).toBe("Ingrédient 3 : le nom ne peut pas dépasser 120 caractères");
  });

  it("utilise la table des étapes envoyées quand des étapes vides ont été retirées", () => {
    expect(
      readableMessage(
        "steps.1.L'instruction ne peut pas dépasser 2000 caractères",
        {
          stepNumbers: [1, 3],
        },
      ),
    ).toMatch(/^Étape 3 : /);
  });

  it("ne baisse pas la majuscule d'un sigle", () => {
    expect(readableMessage("steps.0.URL invalide")).toBe(
      "Étape 1 : URL invalide",
    );
  });

  it("retire tout chemin d'une liste inconnue sans l'afficher", () => {
    expect(readableMessage("autres.0.Texte refusé")).toBe("Texte refusé");
  });

  it("ne laisse jamais de chemin brut", () => {
    const out = readableMessages([
      "steps.0.a",
      "ingredients.0.b",
      "steps.3.ingredients.1.c",
    ]).join(" ");
    expect(out).not.toMatch(/\b(steps|ingredients)\.\d/);
  });
});

describe("apiErrorText", () => {
  it("joint les messages lisibles d'une ApiError", () => {
    const error = new ApiError(400, "x", {
      messages: [
        "Le titre ne peut pas dépasser 200 caractères",
        "steps.0.L'instruction ne peut pas dépasser 2000 caractères",
      ],
    });
    expect(apiErrorText(error, "Erreur")).toBe(
      "Le titre ne peut pas dépasser 200 caractères, Étape 1 : l'instruction ne peut pas dépasser 2000 caractères",
    );
  });

  it("rend le texte de secours pour une autre erreur", () => {
    expect(apiErrorText(new Error("réseau"), "Une erreur est survenue.")).toBe(
      "Une erreur est survenue.",
    );
  });
});
