import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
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
