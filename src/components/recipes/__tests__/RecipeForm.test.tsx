import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RecipeForm } from "../RecipeForm";
import { ApiError } from "@/lib/api";
import type { Recipe } from "@/lib/types";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
}));

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  get: vi.fn(),
  replaceSteps: vi.fn(),
  addIngredient: vi.fn(),
  updateIngredient: vi.fn(),
  removeIngredient: vi.fn(),
  listIngredients: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    recipes: {
      ...original.recipes,
      create: mocks.create,
      update: mocks.update,
      get: mocks.get,
      replaceSteps: mocks.replaceSteps,
      addIngredient: mocks.addIngredient,
      updateIngredient: mocks.updateIngredient,
      removeIngredient: mocks.removeIngredient,
    },
    ingredients: { ...original.ingredients, list: mocks.listIngredients },
  };
});

const API_MESSAGE =
  "L'adresse de la source doit être une URL http ou https valide, sans identifiants (2048 caractères au plus)";

function recipe(overrides: Partial<Recipe> = {}): Recipe {
  return {
    id: "r1",
    title: "Tarte aux pommes",
    description: null,
    prepTimeMin: null,
    cookTimeMin: null,
    servings: 4,
    sourceUrl: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    recipeIngredients: [],
    steps: [],
    ...overrides,
  };
}

describe("RecipeForm : adresse de la source", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listIngredients.mockResolvedValue([]);
    mocks.create.mockResolvedValue(recipe());
    mocks.update.mockResolvedValue(recipe());
    mocks.replaceSteps.mockResolvedValue(undefined);
  });

  it("propose un champ optionnel avec aide, type url et saisie adaptée", async () => {
    render(<RecipeForm />);
    const field = await screen.findByLabelText("Adresse de la source");
    expect(field).toHaveAttribute("type", "url");
    expect(field).toHaveAttribute("inputmode", "url");
    expect(field).toHaveAttribute("autocomplete", "off");
    expect(field).not.toBeRequired();
    expect(field).toHaveAccessibleDescription(
      "Adresse de la page d'origine, commençant par https://",
    );
  });

  it.each([[""], ["   "]])(
    "création : champ %j omis de la requête",
    async (value) => {
      const user = userEvent.setup();
      render(<RecipeForm />);
      await user.type(await screen.findByLabelText(/^Titre/), "Tarte");
      if (value) {
        await user.type(screen.getByLabelText("Adresse de la source"), value);
      }
      await user.click(screen.getByRole("button", { name: "Enregistrer" }));
      await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
      expect(mocks.create.mock.calls[0][0]).not.toHaveProperty("sourceUrl");
    },
  );

  it("création : envoie l'adresse rognée", async () => {
    const user = userEvent.setup();
    render(<RecipeForm />);
    await user.type(await screen.findByLabelText(/^Titre/), "Tarte");
    await user.type(
      screen.getByLabelText("Adresse de la source"),
      "  https://exemple.fr/tarte  ",
    );
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      sourceUrl: "https://exemple.fr/tarte",
    });
  });

  it("modification : préremplit le champ avec la source existante", async () => {
    mocks.get.mockResolvedValue(recipe({ sourceUrl: "https://exemple.fr/a" }));
    render(<RecipeForm recipeId="r1" />);
    expect(await screen.findByLabelText("Adresse de la source")).toHaveValue(
      "https://exemple.fr/a",
    );
  });

  it("modification : champ vidé, envoie null", async () => {
    mocks.get.mockResolvedValue(recipe({ sourceUrl: "https://exemple.fr/a" }));
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await user.clear(await screen.findByLabelText("Adresse de la source"));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    expect(mocks.update.mock.calls[0][1]).toHaveProperty("sourceUrl", null);
  });

  it("modification : champ rempli, envoie la chaîne rognée", async () => {
    mocks.get.mockResolvedValue(recipe({ sourceUrl: "https://exemple.fr/a" }));
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    const field = await screen.findByLabelText("Adresse de la source");
    await user.clear(field);
    await user.type(field, " https://autre.fr/b ");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    expect(mocks.update.mock.calls[0][1]).toHaveProperty(
      "sourceUrl",
      "https://autre.fr/b",
    );
  });

  it("modification : champ non modifié, n'envoie pas la source", async () => {
    mocks.get.mockResolvedValue(recipe({ sourceUrl: "https://exemple.fr/a" }));
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await screen.findByLabelText("Adresse de la source");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    expect(mocks.update.mock.calls[0][1]).not.toHaveProperty("sourceUrl");
  });

  it("affiche le refus 400 de l'API sous le champ", async () => {
    mocks.create.mockRejectedValue(new ApiError(400, API_MESSAGE));
    const user = userEvent.setup();
    render(<RecipeForm />);
    await user.type(await screen.findByLabelText(/^Titre/), "Tarte");
    const field = screen.getByLabelText("Adresse de la source");
    await user.type(field, "ftp://exemple.fr");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/L'adresse de la source doit être/);
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(/L'adresse de la source/);
    expect(field).toHaveFocus();
    expect(push).not.toHaveBeenCalled();
  });
});

const text = (length: number) => "a".repeat(length);

describe("RecipeForm : longueur des textes (#111)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listIngredients.mockResolvedValue([]);
    mocks.create.mockResolvedValue(recipe());
    mocks.update.mockResolvedValue(recipe());
    mocks.replaceSteps.mockResolvedValue(undefined);
  });

  it("limite le titre à 200 caractères : la borne exacte est acceptée et envoyée", async () => {
    const user = userEvent.setup();
    render(<RecipeForm />);
    const title = await screen.findByLabelText(/^Titre/);
    expect(title).toHaveAttribute("maxlength", "200");
    await user.click(title);
    await user.paste(text(200));
    expect(title).toHaveValue(text(200));
    await user.keyboard("b");
    expect(title).toHaveValue(text(200));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0][0].title).toHaveLength(200);
  });

  it("tronque un titre collé plus long que la borne", async () => {
    const user = userEvent.setup();
    render(<RecipeForm />);
    const title = await screen.findByLabelText(/^Titre/);
    await user.click(title);
    await user.paste(text(500));
    expect(title).toHaveValue(text(200));
  });

  it("limite la description à 2000 caractères et tronque un texte collé", async () => {
    const user = userEvent.setup();
    render(<RecipeForm />);
    const description = await screen.findByLabelText("Description");
    expect(description).toHaveAttribute("maxlength", "2000");
    await user.click(description);
    await user.paste(text(2500));
    expect(description).toHaveValue(text(2000));
  });

  it("compte un emoji pour deux unités, comme l'API", async () => {
    const user = userEvent.setup();
    render(<RecipeForm />);
    const title = await screen.findByLabelText(/^Titre/);
    await user.click(title);
    await user.paste("😀".repeat(150));
    expect(title).toHaveValue("😀".repeat(100));
  });

  it("description : pas de compteur loin de la borne, compteur près de la borne", async () => {
    const user = userEvent.setup();
    render(<RecipeForm />);
    const description = await screen.findByLabelText("Description");
    await user.click(description);
    await user.paste(text(1599));
    expect(screen.queryByText(/caractères/)).not.toBeInTheDocument();
    await user.keyboard("a");
    expect(description).toHaveAccessibleDescription(
      /1.600 \/ 2.000 caractères/,
    );
  });

  it("description : annonce polie au franchissement du seuil, pas à chaque caractère", async () => {
    const user = userEvent.setup();
    const { container } = render(<RecipeForm />);
    const description = await screen.findByLabelText("Description");
    const live = () =>
      container.querySelector('#description-count + [aria-live="polite"]');
    await user.click(description);
    await user.paste(text(1599));
    expect(live()).toBeEmptyDOMElement();
    await user.keyboard("a");
    expect(live()).toHaveTextContent(/Il te reste 400 caractères/);
    await user.keyboard("a");
    expect(live()).toHaveTextContent(/Il te reste 400 caractères/);
  });

  it("étape : limite, troncature et compteur près de la borne", async () => {
    const user = userEvent.setup();
    render(<RecipeForm />);
    await user.click(
      await screen.findByRole("button", { name: /Ajouter une étape/ }),
    );
    const step = screen.getByLabelText("Étape 1");
    expect(step).toHaveAttribute("maxlength", "2000");
    await user.click(step);
    await user.paste(text(1500));
    expect(step).not.toHaveAccessibleDescription(/caractères/);
    await user.paste(text(1000));
    expect(step).toHaveValue(text(2000));
    expect(step).toHaveAccessibleDescription(
      /2.000 \/ 2.000 caractères : limite atteinte/,
    );
  });

  it("affiche le refus 400 « trop long » du serveur sans le chemin brut", async () => {
    mocks.create.mockRejectedValue(
      new ApiError(
        400,
        "steps.0.L'instruction ne peut pas dépasser 2000 caractères",
        {
          messages: [
            "steps.0.L'instruction ne peut pas dépasser 2000 caractères",
          ],
        },
      ),
    );
    const user = userEvent.setup();
    render(<RecipeForm />);
    await user.type(await screen.findByLabelText(/^Titre/), "Tarte");
    await user.click(screen.getByRole("button", { name: /Ajouter une étape/ }));
    await user.type(screen.getByLabelText("Étape 1"), "Mélanger");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Étape 1 : l'instruction ne peut pas dépasser 2000 caractères",
    );
    expect(alert).not.toHaveTextContent("steps.0");
    expect(push).not.toHaveBeenCalled();
  });

  it("numérote l'étape fautive comme à l'écran quand une étape vide est ignorée", async () => {
    mocks.create.mockRejectedValue(
      new ApiError(400, "x", {
        messages: [
          "steps.1.L'instruction ne peut pas dépasser 2000 caractères",
        ],
      }),
    );
    const user = userEvent.setup();
    render(<RecipeForm />);
    await user.type(await screen.findByLabelText(/^Titre/), "Tarte");
    const add = screen.getByRole("button", { name: /Ajouter une étape/ });
    await user.click(add);
    await user.click(add);
    await user.click(add);
    await user.type(screen.getByLabelText("Étape 1"), "Un");
    await user.type(screen.getByLabelText("Étape 3"), "Trois");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /^Étape 3 : l'instruction/,
    );
  });

  it("modification : affiche aussi le refus du serveur sur les étapes", async () => {
    mocks.get.mockResolvedValue(recipe());
    mocks.replaceSteps.mockRejectedValue(
      new ApiError(400, "x", {
        messages: [
          "steps.0.L'instruction ne peut pas dépasser 2000 caractères",
        ],
      }),
    );
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await user.click(
      await screen.findByRole("button", { name: /Ajouter une étape/ }),
    );
    await user.type(screen.getByLabelText("Étape 1"), "Mélanger");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Étape 1 : l'instruction ne peut pas dépasser 2000 caractères",
    );
  });

  it("un texte déjà enregistré plus long que la borne reste lisible et signalé", async () => {
    mocks.get.mockResolvedValue(recipe({ description: text(2300) }));
    render(<RecipeForm recipeId="r1" />);
    const description = await screen.findByLabelText("Description");
    expect(description).toHaveValue(text(2300));
    expect(description).toHaveAccessibleDescription(/300 en trop/);
  });
});

describe("RecipeForm : ingrédient d'un autre utilisateur, 403 (#117)", () => {
  const farine = { id: "i1", name: "Farine", defaultUnit: "G" };
  const FORBIDDEN = "Tu n'as pas accès à cette ressource";

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listIngredients.mockResolvedValue([farine]);
    mocks.create.mockResolvedValue(recipe());
    mocks.update.mockResolvedValue(recipe());
    mocks.replaceSteps.mockResolvedValue(undefined);
  });

  it("création : affiche le refus lisible, garde la saisie et reste sur la page", async () => {
    mocks.create.mockRejectedValue(new ApiError(403, FORBIDDEN));
    const user = userEvent.setup();
    render(<RecipeForm />);
    const title = await screen.findByLabelText(/^Titre/);
    await user.type(title, "Tarte");
    await user.click(
      await screen.findByRole("button", { name: /Ajouter un ingrédient/ }),
    );
    await user.click(screen.getByRole("button", { name: /Ajouter une étape/ }));
    await user.type(screen.getByLabelText("Étape 1"), "Mélanger");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(FORBIDDEN);
    expect(title).toHaveValue("Tarte");
    expect(screen.getByLabelText("Étape 1")).toHaveValue("Mélanger");
    expect(screen.getByLabelText("Ingrédient")).toHaveValue("i1");
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Enregistrer" })).toBeEnabled();
  });

  it("modification : le 403 d'une ligne de recette garde la saisie", async () => {
    mocks.get.mockResolvedValue(recipe());
    mocks.addIngredient.mockRejectedValue(new ApiError(403, FORBIDDEN));
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await user.click(
      await screen.findByRole("button", { name: /Ajouter un ingrédient/ }),
    );
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(FORBIDDEN);
    expect(screen.getByLabelText(/^Titre/)).toHaveValue("Tarte aux pommes");
    expect(screen.getByLabelText("Ingrédient")).toHaveValue("i1");
    expect(push).not.toHaveBeenCalled();
  });
});

describe("RecipeForm : enregistrement des lignes d'ingrédients (#131)", () => {
  const CAP_MESSAGE = "La recette ne peut pas avoir plus de 100 ingrédients";
  const catalogue = Array.from({ length: 101 }, (_, n) => ({
    id: `i${n}`,
    name: `Ingrédient ${n}`,
    defaultUnit: "G",
  }));
  // Catalogue réduit pour les recettes à 100 lignes : 100 listes de 101 options
  // ralentiraient le test sans rien prouver de plus (seul l'état des lignes compte).
  const shortCatalogue = [catalogue[0], catalogue[100]];
  let calls: string[];

  function recipeWithLines(count: number) {
    return recipe({
      recipeIngredients: Array.from({ length: count }, (_, n) => ({
        id: `ri${n}`,
        ingredientId: `i${n}`,
        quantity: 1,
        unit: "G" as const,
      })),
    });
  }

  function deferred() {
    let resolve!: (value?: unknown) => void;
    const promise = new Promise((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  // `hidden: true` : le test à 100 lignes serait trop lent avec le calcul d'accessibilité.
  const lineSelects = () =>
    Array.from(
      document.querySelectorAll<HTMLSelectElement>("select[id^=ing-]"),
    );
  const save = () =>
    screen.getByRole("button", { name: /^Enregistr/, hidden: true });

  beforeEach(() => {
    vi.resetAllMocks();
    calls = [];
    mocks.listIngredients.mockResolvedValue(catalogue);
    mocks.update.mockImplementation(async () => {
      calls.push("update recette");
      return recipe();
    });
    mocks.removeIngredient.mockImplementation(async (_id, ingredientId) => {
      calls.push(`retrait ${ingredientId}`);
    });
    mocks.updateIngredient.mockImplementation(async (_id, ingredientId) => {
      calls.push(`modification ${ingredientId}`);
    });
    mocks.addIngredient.mockImplementation(async (_id, data) => {
      calls.push(`ajout ${data.ingredientId}`);
    });
    mocks.replaceSteps.mockImplementation(async () => {
      calls.push("étapes");
    });
  });

  it("une recette à 100 lignes dont on remplace une ligne s'enregistre", async () => {
    mocks.get.mockResolvedValue(recipeWithLines(100));
    mocks.listIngredients.mockResolvedValue(shortCatalogue);
    render(<RecipeForm recipeId="r1" />);
    await waitFor(() => expect(lineSelects()).toHaveLength(100));
    const selects = lineSelects();
    expect(selects).toHaveLength(100);
    fireEvent.change(selects[0], { target: { value: "i100" } });
    fireEvent.click(save());

    await waitFor(() => expect(push).toHaveBeenCalledWith("/recipes/r1"));
    expect(mocks.removeIngredient).toHaveBeenCalledWith("r1", "i0");
    expect(mocks.addIngredient).toHaveBeenCalledWith("r1", {
      ingredientId: "i100",
      quantity: 1,
      unit: "G",
    });
    expect(calls).toEqual([
      "update recette",
      "retrait i0",
      "ajout i100",
      "étapes",
    ]);
  }, 20000);

  it("envoie les retraits, puis les modifications, puis les ajouts, puis les étapes", async () => {
    mocks.get.mockResolvedValue(recipeWithLines(3));
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await screen.findAllByLabelText("Ingrédient");
    // Saisie volontairement dans le désordre : ajout, modification, retrait.
    await user.click(
      screen.getByRole("button", { name: /Ajouter un ingrédient/ }),
    );
    await user.selectOptions(screen.getAllByLabelText("Ingrédient")[3], "i50");
    await user.clear(screen.getAllByLabelText("Quantité")[1]);
    await user.type(screen.getAllByLabelText("Quantité")[1], "250");
    await user.click(
      screen.getAllByRole("button", { name: "Retirer cet ingrédient" })[0],
    );
    await user.click(save());

    await waitFor(() => expect(push).toHaveBeenCalledWith("/recipes/r1"));
    expect(calls).toEqual([
      "update recette",
      "retrait i0",
      "modification i1",
      "ajout i50",
      "étapes",
    ]);
  });

  it("n'envoie la requête suivante qu'une fois la précédente terminée", async () => {
    mocks.get.mockResolvedValue(recipeWithLines(2));
    const firstRemoval = deferred();
    mocks.removeIngredient.mockImplementationOnce(() => firstRemoval.promise);
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await screen.findAllByLabelText("Ingrédient");
    await user.click(
      screen.getAllByRole("button", { name: "Retirer cet ingrédient" })[1],
    );
    await user.click(
      screen.getAllByRole("button", { name: "Retirer cet ingrédient" })[0],
    );
    await user.click(save());

    await waitFor(() =>
      expect(mocks.removeIngredient).toHaveBeenCalledTimes(1),
    );
    await new Promise((r) => setTimeout(r, 30));
    expect(mocks.removeIngredient).toHaveBeenCalledTimes(1);
    expect(mocks.replaceSteps).not.toHaveBeenCalled();

    firstRemoval.resolve();
    await waitFor(() =>
      expect(mocks.removeIngredient).toHaveBeenCalledTimes(2),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/recipes/r1"));
  });

  it("bloque le bouton pendant l'enregistrement et montre l'avancement", async () => {
    mocks.get.mockResolvedValue(recipeWithLines(1));
    const pendingRemoval = deferred();
    mocks.removeIngredient.mockImplementation(() => pendingRemoval.promise);
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await screen.findAllByLabelText("Ingrédient");
    await user.click(
      screen.getByRole("button", { name: "Retirer cet ingrédient" }),
    );
    await user.click(save());

    const button = await screen.findByRole("button", {
      name: "Enregistrement (0 sur 1)…",
    });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.removeIngredient).toHaveBeenCalledTimes(1);

    pendingRemoval.resolve();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/recipes/r1"));
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it("refus du plafond : message de l'API, saisie gardée, ce qui est enregistré est dit", async () => {
    mocks.get.mockResolvedValue(recipeWithLines(100));
    mocks.listIngredients.mockResolvedValue(shortCatalogue);
    mocks.addIngredient.mockRejectedValue(new ApiError(400, CAP_MESSAGE));
    render(<RecipeForm recipeId="r1" />);
    const titleField = await screen.findByDisplayValue("Tarte aux pommes");
    await waitFor(() => expect(lineSelects()).toHaveLength(100));
    fireEvent.click(screen.getByText(/Ajouter un ingrédient/));
    fireEvent.change(lineSelects()[100], {
      target: { value: "i100" },
    });
    fireEvent.change(titleField, {
      target: { value: "Nouveau titre" },
    });
    fireEvent.click(save());

    const alert = (await screen.findByText(CAP_MESSAGE)).closest(
      "[role=alert]",
    );
    expect(alert).toHaveTextContent(CAP_MESSAGE);
    expect(alert).toHaveTextContent(
      "informations de la recette enregistrées, 0 changement d'ingrédients sur 1, étapes pas encore enregistrées",
    );
    expect(titleField).toHaveValue("Nouveau titre");
    expect(lineSelects()).toHaveLength(101);
    expect(lineSelects()[100]).toHaveValue("i100");
    expect(mocks.replaceSteps).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(save()).toBeEnabled();
  }, 20000);

  it("échec partiel : un nouvel enregistrement ne renvoie pas ce qui est déjà fait", async () => {
    mocks.get.mockResolvedValue(recipeWithLines(2));
    mocks.addIngredient.mockRejectedValueOnce(new ApiError(400, CAP_MESSAGE));
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await screen.findAllByLabelText("Ingrédient");
    await user.click(
      screen.getAllByRole("button", { name: "Retirer cet ingrédient" })[0],
    );
    await user.click(
      screen.getByRole("button", { name: /Ajouter un ingrédient/ }),
    );
    await user.selectOptions(screen.getAllByLabelText("Ingrédient")[1], "i50");
    await user.click(save());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "informations de la recette enregistrées, 1 changement d'ingrédients sur 2",
    );
    expect(calls).toEqual(["update recette", "retrait i0"]);

    await user.click(save());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/recipes/r1"));
    // Le retrait n'est pas rejoué (il recevrait un 404) : seul l'ajout repart.
    expect(mocks.removeIngredient).toHaveBeenCalledTimes(1);
    expect(mocks.addIngredient).toHaveBeenCalledTimes(2);
    expect(calls.at(-1)).toBe("étapes");
  });

  it("échec sur les étapes : dit que les lignes sont enregistrées", async () => {
    mocks.get.mockResolvedValue(recipeWithLines(1));
    mocks.replaceSteps.mockRejectedValue(new ApiError(500, "Erreur serveur"));
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await screen.findAllByLabelText("Ingrédient");
    await user.click(save());
    const alert = await screen.findByRole("alert", { hidden: true });
    expect(alert).toHaveTextContent("Erreur serveur");
    expect(alert).toHaveTextContent(
      "informations et ingrédients enregistrés, étapes pas encore enregistrées",
    );
  });

  it("serveur occupé (503) : message de l'API, saisie gardée, bouton bloqué un instant", async () => {
    mocks.get.mockResolvedValue(recipeWithLines(1));
    mocks.addIngredient.mockRejectedValueOnce(
      new ApiError(503, "Le serveur est occupé : réessaie dans un instant", {
        retryAfterSeconds: 1,
      }),
    );
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await screen.findAllByLabelText("Ingrédient");
    await user.click(
      screen.getByRole("button", { name: /Ajouter un ingrédient/ }),
    );
    await user.selectOptions(screen.getAllByLabelText("Ingrédient")[1], "i50");
    await user.click(save());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Le serveur est occupé : réessaie dans un instant",
    );
    expect(screen.getAllByLabelText("Ingrédient")).toHaveLength(2);
    expect(save()).toBeDisabled();
    await waitFor(() => expect(save()).toBeEnabled(), { timeout: 3000 });
  });

  it("limiteur de débit (429) : texte fixe en français", async () => {
    mocks.get.mockResolvedValue(recipeWithLines(1));
    mocks.removeIngredient.mockRejectedValueOnce(
      new ApiError(429, "ThrottlerException: Too Many Requests"),
    );
    const user = userEvent.setup();
    render(<RecipeForm recipeId="r1" />);
    await screen.findAllByLabelText("Ingrédient");
    await user.click(
      screen.getByRole("button", { name: "Retirer cet ingrédient" }),
    );
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Trop de demandes en peu de temps : réessaie dans une minute",
    );
  });
});
