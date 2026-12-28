import { describe, it, expect } from "vitest";
import { ApiError } from "../api";
import {
  MAX_INGREDIENTS,
  MAX_MINUTES,
  MAX_PAYLOAD_BYTES,
  MAX_QUANTITY,
  MAX_SERVINGS,
  quantityProblem,
  buildConfirmPayload,
  describeConfirmError,
  draftToReview,
  isPayloadTooLarge,
  parseQuantity,
  tooLargeError,
  validateReview,
  validationMessage,
  type ReviewDraft,
} from "../recipe-import";
import type { ImportDraft } from "../types";

const ID = "6f1b4d4e-8c1c-4c25-9f56-0a1f3a5c9d11";

function draft(overrides: Partial<ImportDraft> = {}): ImportDraft {
  return {
    title: "Tarte aux pommes",
    description: "Une tarte simple.",
    servings: 6,
    prepTimeMin: 20,
    cookTimeMin: 45,
    sourceUrl: "https://exemple.fr/tarte",
    ingredients: [
      {
        ingredientId: ID,
        quantity: 200,
        unit: "G",
        name: "Farine",
        rawText: "200 g de farine",
        toCreate: false,
        unitMismatch: false,
      },
      {
        ingredientId: null,
        quantity: 3,
        unit: "PIECE",
        name: "Pommes",
        rawText: "3 pommes",
        toCreate: true,
        unitMismatch: false,
      },
    ],
    steps: [
      { stepOrder: 1, instruction: "Préchauffer le four." },
      { stepOrder: 2, instruction: "Cuire." },
    ],
    ...overrides,
  };
}

function counter() {
  let n = 0;
  return () => `k${++n}`;
}

function review(overrides: Partial<ReviewDraft> = {}): ReviewDraft {
  return { ...draftToReview(draft(), counter()), ...overrides };
}

describe("draftToReview", () => {
  it("convertit le brouillon en état éditable, une clé par ligne", () => {
    const state = draftToReview(draft(), counter());
    expect(state).toMatchObject({
      title: "Tarte aux pommes",
      description: "Une tarte simple.",
      servings: "6",
      prepTimeMin: "20",
      cookTimeMin: "45",
      sourceUrl: "https://exemple.fr/tarte",
    });
    expect(state.ingredients.map((l) => l.key)).toEqual(["k1", "k2"]);
    expect(state.steps.map((s) => s.key)).toEqual(["k3", "k4"]);
    expect(state.ingredients[0]).toMatchObject({
      ingredientId: ID,
      quantity: "200",
      unit: "G",
      toCreate: false,
    });
    expect(state.ingredients[1]).toMatchObject({
      ingredientId: null,
      name: "Pommes",
      toCreate: true,
    });
  });

  it("laisse vides les champs absents et la quantité nulle", () => {
    const state = draftToReview(
      draft({
        description: undefined,
        servings: undefined,
        prepTimeMin: undefined,
        cookTimeMin: undefined,
        sourceUrl: undefined,
        ingredients: [
          {
            ingredientId: null,
            quantity: null,
            unit: "PIECE",
            name: "Sel",
            rawText: "sel",
            toCreate: true,
            unitMismatch: false,
          },
        ],
        steps: [],
      }),
      counter(),
    );
    expect(state.description).toBe("");
    expect(state.servings).toBe("");
    expect(state.prepTimeMin).toBe("");
    expect(state.cookTimeMin).toBe("");
    expect(state.sourceUrl).toBe("");
    expect(state.ingredients[0].quantity).toBe("");
    expect(state.steps).toEqual([]);
  });

  it("trie les étapes par rang et traite une ligne sans identifiant comme à créer", () => {
    const state = draftToReview(
      draft({
        ingredients: [
          {
            ingredientId: null,
            quantity: 1,
            unit: "G",
            name: "Beurre",
            rawText: "",
            toCreate: false,
            unitMismatch: false,
          },
        ],
        steps: [
          { stepOrder: 2, instruction: "Deux" },
          { stepOrder: 1, instruction: "Un" },
        ],
      }),
      counter(),
    );
    expect(state.steps.map((s) => s.instruction)).toEqual(["Un", "Deux"]);
    expect(state.ingredients[0].toCreate).toBe(true);
  });
});

describe("parseQuantity", () => {
  it.each([
    ["200", 200],
    [" 1,5 ", 1.5],
    ["0.25", 0.25],
  ])("%j donne %j", (text, expected) => {
    expect(parseQuantity(text)).toBe(expected);
  });

  it.each([[""], ["  "], ["0"], ["-2"], ["abc"], ["1e999"]])(
    "%j est refusé",
    (text) => {
      expect(parseQuantity(text)).toBeNull();
    },
  );
});

describe("validateReview", () => {
  it("accepte un brouillon complet", () => {
    const result = validateReview(review());
    expect(result).toEqual({
      ok: true,
      titleMissing: false,
      noIngredients: false,
      tooManyIngredients: false,
      fieldProblems: [],
      incompleteLines: [],
      oversizedLines: [],
    });
    expect(validationMessage(result)).toBe("");
  });

  it("signale un titre vide ou fait d'espaces", () => {
    expect(validateReview(review({ title: "   " })).titleMissing).toBe(true);
  });

  it("signale l'absence d'ingrédient", () => {
    const result = validateReview(review({ ingredients: [] }));
    expect(result.noIngredients).toBe(true);
    expect(result.ok).toBe(false);
  });

  it("liste les lignes sans quantité ou à quantité nulle, dans l'ordre", () => {
    const base = review();
    const result = validateReview({
      ...base,
      ingredients: [
        { ...base.ingredients[0], quantity: "0" },
        base.ingredients[1],
        { ...base.ingredients[0], key: "x", quantity: "" },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.incompleteLines).toEqual([
      {
        key: base.ingredients[0].key,
        quantityMissing: true,
        nameMissing: false,
      },
      { key: "x", quantityMissing: true, nameMissing: false },
    ]);
    expect(validationMessage(result)).toContain(
      "2 lignes d'ingrédients sont à compléter",
    );
  });

  it("exige un nom pour une ligne à créer, pas pour une ligne du catalogue", () => {
    const base = review();
    const result = validateReview({
      ...base,
      ingredients: [
        { ...base.ingredients[0], name: "" },
        { ...base.ingredients[1], name: "  " },
      ],
    });
    expect(result.incompleteLines).toEqual([
      {
        key: base.ingredients[1].key,
        quantityMissing: false,
        nameMissing: true,
      },
    ]);
  });

  it("accorde le message au singulier et nomme le titre", () => {
    const base = review();
    const message = validationMessage(
      validateReview({
        ...base,
        title: "",
        ingredients: [{ ...base.ingredients[0], quantity: "" }],
      }),
    );
    expect(message).toContain("Le titre est obligatoire.");
    expect(message).toContain("1 ligne d'ingrédient est à compléter");
  });
});

describe("buildConfirmPayload", () => {
  function build(state: ReviewDraft) {
    const built = buildConfirmPayload(state);
    if (!built.ok) throw new Error("brouillon incomplet");
    return built.payload;
  }

  it("envoie ingredientId seul pour une ligne du catalogue, name seul pour une ligne à créer", () => {
    const payload = build(review());
    expect(payload.ingredients).toEqual([
      { ingredientId: ID, quantity: 200, unit: "G" },
      { name: "Pommes", quantity: 3, unit: "PIECE" },
    ]);
    for (const line of payload.ingredients) {
      expect("ingredientId" in line && "name" in line).toBe(false);
    }
  });

  it("n'envoie ni rawText, ni toCreate, ni unitMismatch, ni clé", () => {
    const [first] = build(review()).ingredients;
    expect(Object.keys(first).sort()).toEqual([
      "ingredientId",
      "quantity",
      "unit",
    ]);
  });

  it("n'envoie jamais null : les champs vides sont omis", () => {
    const base = review();
    const payload = build({
      ...base,
      description: "  ",
      servings: "",
      prepTimeMin: "",
      cookTimeMin: " ",
      sourceUrl: "",
      steps: [],
    });
    expect(payload).toEqual({
      title: "Tarte aux pommes",
      ingredients: payload.ingredients,
    });
    expect(JSON.stringify(payload)).not.toContain("null");
  });

  it("rogne les textes et envoie les nombres", () => {
    const base = review();
    const payload = build({
      ...base,
      title: "  Tarte maison  ",
      description: " Bonne. ",
      servings: "8",
      prepTimeMin: "0",
      cookTimeMin: "30",
      sourceUrl: " https://exemple.fr/a ",
      ingredients: [
        { ...base.ingredients[1], name: "  Pommes  ", quantity: "1,5" },
      ],
    });
    expect(payload).toMatchObject({
      title: "Tarte maison",
      description: "Bonne.",
      servings: 8,
      prepTimeMin: 0,
      cookTimeMin: 30,
      sourceUrl: "https://exemple.fr/a",
      ingredients: [{ name: "Pommes", quantity: 1.5, unit: "PIECE" }],
    });
  });

  it("renumérote les étapes de 1 à n et retire les étapes vides", () => {
    const base = review();
    const payload = build({
      ...base,
      steps: [
        { key: "a", instruction: "  Mélanger  " },
        { key: "b", instruction: "   " },
        { key: "c", instruction: "Cuire" },
      ],
    });
    expect(payload.steps).toEqual([
      { stepOrder: 1, instruction: "Mélanger" },
      { stepOrder: 2, instruction: "Cuire" },
    ]);
  });

  it("refuse un brouillon incomplet et rend la validation", () => {
    const base = review();
    const built = buildConfirmPayload({
      ...base,
      ingredients: [{ ...base.ingredients[0], quantity: "" }],
    });
    expect(built.ok).toBe(false);
    if (!built.ok) expect(built.validation.incompleteLines).toHaveLength(1);
  });

  it("une ligne rapprochée dont l'identifiant manque est envoyée par son nom", () => {
    const base = review();
    const payload = build({
      ...base,
      ingredients: [
        { ...base.ingredients[0], ingredientId: null, toCreate: false },
      ],
    });
    expect(payload.ingredients).toEqual([
      { name: "Farine", quantity: 200, unit: "G" },
    ]);
  });
});

describe("isPayloadTooLarge", () => {
  it("accepte une recette ordinaire et refuse un corps de plus de 64 Ko", () => {
    const small = buildConfirmPayload(review());
    if (!small.ok) throw new Error("brouillon incomplet");
    expect(isPayloadTooLarge(small.payload)).toBe(false);

    const big = buildConfirmPayload(
      review({
        steps: Array.from({ length: 40 }, (_, i) => ({
          key: String(i),
          instruction: "é".repeat(1000),
        })),
      }),
    );
    if (!big.ok) throw new Error("brouillon incomplet");
    expect(MAX_PAYLOAD_BYTES).toBe(65536);
    expect(isPayloadTooLarge(big.payload)).toBe(true);
  });
});

const HINTS = { reconcileHint: "Indication fournie par la source." };

describe("describeConfirmError : statut vers message", () => {
  it.each([
    [new ApiError(401, "x"), "session", /session a expiré/],
    [
      new ApiError(403, "Tu n'as pas accès à cette ressource"),
      "forbidden",
      /^Un ingrédient de cette recette n'est pas dans ton catalogue\. /,
    ],
    [
      new ApiError(404, "x"),
      "not-found",
      /ingrédient de ton catalogue est introuvable/,
    ],
    [
      new ApiError(409, "x"),
      "conflict",
      /vient d'être créé par une autre demande/,
    ],
    [new ApiError(413, "x"), "too-large", /trop volumineuse/],
    [new ApiError(429, "x"), "rate", /Trop de demandes en peu de temps/],
    [
      new ApiError(503, "x"),
      "busy",
      /service est occupé, réessaie dans un instant/,
    ],
    [
      new ApiError(500, "x"),
      "server",
      /pendant l'enregistrement. Tes modifications sont conservées/,
    ],
    [new ApiError(418, "x"), "server", /pendant l'enregistrement/],
  ] as const)("%s : %s", (error, kind, message) => {
    const result = describeConfirmError(error, HINTS);
    expect(result.kind).toBe(kind);
    expect(result.message).toMatch(message);
  });

  it.each([
    ["réseau coupé", new TypeError("Failed to fetch"), "network"],
    ["408", new ApiError(408, "x"), "gateway"],
    ["502", new ApiError(502, "x"), "gateway"],
    ["504", new ApiError(504, "x"), "gateway"],
  ] as const)(
    "%s : avertit que la recette a peut-être été enregistrée, sans parler du site",
    (_label, error, kind) => {
      const result = describeConfirmError(error, HINTS);
      expect(result.kind).toBe(kind);
      expect(result.message).toMatch(
        /Le serveur n'a pas répondu à temps\. La recette a peut-être été enregistrée : vérifie ta liste de recettes avant de réessayer/,
      );
      expect(result.message).toMatch(/Tes modifications sont conservées/);
      expect(result.message).not.toMatch(/site|adresse/i);
    },
  );

  it("404 : ajoute l'indication fournie par la source, sans mot propre à une source", () => {
    const result = describeConfirmError(new ApiError(404, "x"), HINTS);
    expect(result.message).toMatch(/Indication fournie par la source\.$/);
    const generic = describeConfirmError(new ApiError(404, "x"), {
      reconcileHint: "",
    });
    expect(generic.message).not.toMatch(/adresse|analyse|import|quota/i);
  });

  it("403 : n'affiche pas le texte du serveur, ajoute l'indication de la source, sans mot propre à une source", () => {
    const result = describeConfirmError(
      new ApiError(403, "Tu n'as pas accès à cette ressource"),
      HINTS,
    );
    expect(result.message).toBe(
      "Un ingrédient de cette recette n'est pas dans ton catalogue. Indication fournie par la source.",
    );
    expect(result.details).toEqual([]);
    const generic = describeConfirmError(new ApiError(403, "x"), {
      reconcileHint: "",
    });
    expect(generic.message).not.toMatch(/adresse|analyse|import|quota/i);
  });

  it("400 : reprend les messages de validation du serveur", () => {
    const result = describeConfirmError(
      new ApiError(400, "a, b", {
        messages: ["Le titre est requis", "La quantité doit être positive"],
      }),
      HINTS,
    );
    expect(result.kind).toBe("validation");
    expect(result.details).toEqual([
      "Le titre est requis",
      "La quantité doit être positive",
    ]);
  });

  it("le plafond de 64 Ko a le même message que le 413", () => {
    expect(tooLargeError().kind).toBe("too-large");
  });
});

describe("bornes numériques", () => {
  function problems(overrides: Partial<ReviewDraft>) {
    return validateReview(review(overrides));
  }

  it.each([
    ["servings", "Portions", 1, MAX_SERVINGS],
    ["prepTimeMin", "Préparation", 0, MAX_MINUTES],
    ["cookTimeMin", "Cuisson", 0, MAX_MINUTES],
  ] as const)(
    "%s : bornes acceptées, hors bornes refusées",
    (field, name, min, max) => {
      for (const ok of [String(min), String(max), "", "  "]) {
        expect(problems({ [field]: ok }).ok).toBe(true);
      }
      for (const bad of [String(min - 1), String(max + 1), "2.5", "abc"]) {
        const result = problems({ [field]: bad });
        expect(result.ok).toBe(false);
        expect(result.fieldProblems.map((p) => p.field)).toEqual([field]);
        expect(validationMessage(result)).toContain(`${name} :`);
      }
    },
  );

  it("bornes des durées : 43 200 accepté, 43 201 refusé", () => {
    expect(MAX_MINUTES).toBe(43200);
    expect(problems({ prepTimeMin: "43200" }).ok).toBe(true);
    expect(problems({ prepTimeMin: "43201" }).ok).toBe(false);
    expect(problems({ servings: "500" }).ok).toBe(true);
    expect(problems({ servings: "501" }).ok).toBe(false);
    expect(problems({ servings: "0" }).ok).toBe(false);
  });

  it("liste les champs hors bornes dans l'ordre d'affichage", () => {
    const result = problems({
      servings: "0",
      prepTimeMin: "-1",
      cookTimeMin: "99999",
    });
    expect(result.fieldProblems.map((p) => p.field)).toEqual([
      "prepTimeMin",
      "cookTimeMin",
      "servings",
    ]);
  });

  it("quantité : 1 000 000 accepté, au-delà refusé", () => {
    const base = review();
    expect(quantityProblem(String(MAX_QUANTITY))).toBeNull();
    expect(quantityProblem(String(MAX_QUANTITY + 1))).toBe("too-large");
    expect(quantityProblem("")).toBe("missing");
    const accepted = validateReview({
      ...base,
      ingredients: [{ ...base.ingredients[0], quantity: "1000000" }],
    });
    expect(accepted.ok).toBe(true);
    const refused = validateReview({
      ...base,
      ingredients: [{ ...base.ingredients[0], quantity: "1000001" }],
    });
    expect(refused.ok).toBe(false);
    expect(refused.oversizedLines).toEqual([base.ingredients[0].key]);
    expect(refused.incompleteLines).toEqual([]);
    expect(validationMessage(refused)).toContain(
      "1 quantité dépasse 1 000 000",
    );
  });

  it("nombre de lignes : 100 accepté, 101 refusé", () => {
    const base = review();
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        ...base.ingredients[0],
        key: `l${i}`,
      }));
    expect(MAX_INGREDIENTS).toBe(100);
    expect(problems({ ingredients: lines(100) }).ok).toBe(true);
    const refused = problems({ ingredients: lines(101) });
    expect(refused.ok).toBe(false);
    expect(refused.tooManyIngredients).toBe(true);
    expect(validationMessage(refused)).toContain("plus de 100 ingrédients");
  });

  it("buildConfirmPayload refuse un champ hors bornes", () => {
    expect(buildConfirmPayload(review({ servings: "501" })).ok).toBe(false);
  });
});
