import "@testing-library/jest-dom/vitest";
import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  beforeEach,
  afterEach,
} from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RecipeImport } from "../RecipeImport";
import { ApiError } from "@/lib/api";
import type {
  ImportConfirmResult,
  ImportDraft,
  ImportPreview,
} from "@/lib/types";

const mocks = vi.hoisted(() => ({
  importPreview: vi.fn(),
  importConfirm: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    recipes: {
      ...original.recipes,
      importPreview: mocks.importPreview,
      importConfirm: mocks.importConfirm,
    },
  };
});

const ID = "6f1b4d4e-8c1c-4c25-9f56-0a1f3a5c9d11";
const URL_TYPED = "https://exemple.fr/tarte";
const REVIEW_HEADING = "Relis la recette avant de l'enregistrer";

beforeAll(() => {
  // jsdom ne gère pas <dialog> modal : on reproduit l'ouverture et la fermeture.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

function draft(overrides: Partial<ImportDraft> = {}): ImportDraft {
  return {
    title: "Tarte aux pommes",
    description: "Une tarte simple.",
    servings: 6,
    prepTimeMin: 20,
    cookTimeMin: 45,
    sourceUrl: URL_TYPED,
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

function preview(
  overrides: Partial<ImportDraft> = {},
  extra: Partial<ImportPreview> = {},
): ImportPreview {
  return {
    draft: draft(overrides),
    warnings: [],
    quota: { limit: 10, remaining: 9 },
    ...extra,
  };
}

function saved(overrides: Partial<ImportConfirmResult> = {}) {
  return {
    id: "r1",
    title: "Tarte aux pommes",
    description: null,
    prepTimeMin: null,
    cookTimeMin: null,
    servings: 6,
    sourceUrl: URL_TYPED,
    createdAt: "2026-12-12T00:00:00.000Z",
    updatedAt: "2026-12-12T00:00:00.000Z",
    createdIngredients: [{ id: "n1", name: "Pommes" }],
    ...overrides,
  } satisfies ImportConfirmResult;
}

type User = ReturnType<typeof userEvent.setup>;

async function analyse(user: User, url = URL_TYPED) {
  await user.type(screen.getByLabelText(/^Adresse de la recette/), url);
  await user.click(screen.getByRole("button", { name: "Analyser" }));
}

async function openReview(user: User) {
  await analyse(user);
  return screen.findByRole("heading", { name: REVIEW_HEADING });
}

async function save(user: User) {
  await user.click(screen.getByRole("button", { name: "Enregistrer" }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.importPreview.mockResolvedValue(preview());
  mocks.importConfirm.mockResolvedValue(saved());
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Importer une recette : adresse et analyse", () => {
  it("propose un champ d'adresse libellé, de type url, et le bouton Analyser", () => {
    render(<RecipeImport />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Importer une recette" }),
    ).toBeInTheDocument();
    const field = screen.getByLabelText(/^Adresse de la recette/);
    expect(field).toHaveAttribute("type", "url");
    expect(field).toHaveAttribute("inputmode", "url");
    expect(field).toHaveAccessibleDescription(
      "Adresse de la page, commençant par https://",
    );
    expect(screen.getByRole("button", { name: "Analyser" })).toBeEnabled();
    expect(
      screen.getByRole("link", { name: /Retour à la saisie à la main/ }),
    ).toHaveAttribute("href", "/recipes/new");
  });

  it("n'affiche aucun compteur d'imports tant que le serveur ne l'a pas donné", () => {
    render(<RecipeImport />);
    expect(screen.queryByText(/imports? aujourd'hui/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Tu as utilisé tes/)).not.toBeInTheDocument();
  });

  it("analyse l'adresse rognée, affiche l'aperçu et place le focus sur son titre", async () => {
    const user = userEvent.setup();
    render(<RecipeImport />);
    await analyse(user, `  ${URL_TYPED}  `);

    const heading = await screen.findByRole("heading", {
      name: REVIEW_HEADING,
    });
    expect(mocks.importPreview).toHaveBeenCalledTimes(1);
    expect(mocks.importPreview).toHaveBeenCalledWith(URL_TYPED);
    expect(heading).toHaveFocus();
    expect(screen.getByLabelText(/^Titre/)).toHaveValue("Tarte aux pommes");
    expect(screen.getByLabelText("Description")).toHaveValue(
      "Une tarte simple.",
    );
    expect(screen.getByLabelText("Préparation (min)")).toHaveValue(20);
    expect(screen.getByLabelText("Cuisson (min)")).toHaveValue(45);
    expect(screen.getByLabelText("Portions")).toHaveValue(6);
    expect(screen.getByLabelText("Étape 1")).toHaveValue(
      "Préchauffer le four.",
    );
    expect(screen.getByLabelText("Étape 2")).toHaveValue("Cuire.");
    expect(
      screen.getByRole("link", { name: /^Source exemple\.fr/ }),
    ).toHaveAttribute("href", URL_TYPED);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("reprend l'adresse saisie comme source quand le brouillon n'en a pas", async () => {
    mocks.importPreview.mockResolvedValue(preview({ sourceUrl: undefined }));
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    expect(
      screen.getByRole("link", { name: /^Source exemple\.fr/ }),
    ).toHaveAttribute("href", URL_TYPED);
  });

  it("marque chaque ligne À créer ou Dans ton catalogue, avec un texte", async () => {
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    const [farine, pommes] = screen
      .getAllByRole("listitem")
      .filter((li) => li.querySelector("input[type=number]"));
    expect(within(farine).getByText("Dans ton catalogue")).toBeInTheDocument();
    expect(within(farine).getByText("Farine")).toBeInTheDocument();
    expect(within(farine).queryByLabelText(/^Nom/)).not.toBeInTheDocument();
    expect(within(pommes).getByText("À créer")).toBeInTheDocument();
    expect(within(pommes).getByLabelText(/^Nom/)).toHaveValue("Pommes");
    expect(within(farine).getByLabelText(/^Quantité/)).toHaveValue(200);
    expect(within(pommes).getByLabelText(/^Unité/)).toHaveValue("PIECE");
    expect(
      within(pommes).getByText("Texte d'origine : 3 pommes"),
    ).toBeInTheDocument();
  });

  it("affiche le compteur après l'aperçu, quand on revient à l'adresse", async () => {
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await user.click(
      screen.getByRole("button", { name: "Revenir à l'adresse" }),
    );
    await user.click(screen.getByRole("button", { name: "Abandonner" }));
    expect(
      screen.getByText("Il te reste 9 imports aujourd'hui sur 10."),
    ).toBeInTheDocument();
    const field = screen.getByLabelText(/^Adresse de la recette/);
    expect(field).toHaveValue(URL_TYPED);
    expect(field).toHaveFocus();
  });

  it("affiche les avertissements du serveur dans une zone role=status, comme texte", async () => {
    mocks.importPreview.mockResolvedValue(
      preview(
        {},
        {
          warnings: ["La quantité de « Sel » est absente.", "<b>gras</b>"],
        },
      ),
    );
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    const status = screen
      .getAllByRole("status")
      .find((el) => el.textContent?.includes("À vérifier"));
    expect(status).toBeDefined();
    expect(status).toHaveTextContent("La quantité de « Sel » est absente.");
    expect(status).toHaveTextContent("<b>gras</b>");
    expect(status?.querySelector("b")).toBeNull();
  });

  it("alerte quand l'unité lue ne correspond pas à l'ingrédient du catalogue", async () => {
    const base = draft();
    mocks.importPreview.mockResolvedValue(
      preview({
        ingredients: [{ ...base.ingredients[0], unitMismatch: true }],
      }),
    );
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    const unit = screen.getByLabelText(/^Unité/);
    expect(unit).toHaveAccessibleDescription(/Unité à vérifier/);
  });
});

describe("Importer une recette : attente", () => {
  it("désactive le bouton, annonce le chargement, puis un message d'attente après 6 s", async () => {
    vi.useFakeTimers();
    mocks.importPreview.mockReturnValue(new Promise(() => {}));
    render(<RecipeImport />);
    fireEvent.change(screen.getByLabelText(/^Adresse de la recette/), {
      target: { value: URL_TYPED },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyser" }));

    const button = screen.getByRole("button", { name: /Analyse…/ });
    expect(button).toBeDisabled();
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
      "Analyse de la page en cours…",
    );
    expect(
      screen.queryByText(/le serveur se réveille/),
    ).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(5900);
    });
    expect(
      screen.queryByText(/le serveur se réveille/),
    ).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      /le serveur se réveille ou le site répond lentement/,
    );
    expect(mocks.importPreview).toHaveBeenCalledTimes(1);
  });

  it("n'envoie qu'une analyse pour un double clic", async () => {
    mocks.importPreview.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    render(<RecipeImport />);
    await user.type(screen.getByLabelText(/^Adresse de la recette/), URL_TYPED);
    await user.dblClick(screen.getByRole("button", { name: "Analyser" }));
    expect(mocks.importPreview).toHaveBeenCalledTimes(1);
  });
});

describe("Importer une recette : erreurs de l'aperçu", () => {
  it.each([
    [new ApiError(400, "x"), /adresse est refusée ou invalide/],
    [new ApiError(422, "x"), /ne contient pas de recette exploitable/],
    [new ApiError(502, "x"), /injoignable ou trop lent/],
    [new ApiError(504, "x"), /injoignable ou trop lent/],
    [new ApiError(503, "x"), /service est occupé, réessaie dans un instant/],
    [new ApiError(500, "x"), /erreur est survenue pendant l'analyse/],
    [new ApiError(401, "x"), /session a expiré/],
    [new ApiError(429, "x"), /Trop de demandes en peu de temps/],
    [new TypeError("Failed to fetch"), /Impossible de joindre le serveur/],
  ])(
    "%s : message dans une alerte, focus dessus, adresse conservée",
    async (error, message) => {
      mocks.importPreview.mockRejectedValue(error);
      const user = userEvent.setup();
      render(<RecipeImport />);
      await analyse(user);

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(message);
      expect(alert).toHaveFocus();
      const field = screen.getByLabelText(/^Adresse de la recette/);
      expect(field).toHaveValue(URL_TYPED);
      expect(field).toHaveAccessibleDescription(message);
      expect(screen.getByRole("button", { name: "Analyser" })).toBeEnabled();
    },
  );

  it("400 : marque le champ invalide", async () => {
    mocks.importPreview.mockRejectedValue(new ApiError(400, "x"));
    const user = userEvent.setup();
    render(<RecipeImport />);
    await analyse(user);
    await screen.findByRole("alert");
    expect(screen.getByLabelText(/^Adresse de la recette/)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  it("422 : propose de saisir la recette à la main", async () => {
    mocks.importPreview.mockRejectedValue(new ApiError(422, "x"));
    const user = userEvent.setup();
    render(<RecipeImport />);
    await analyse(user);
    await screen.findByRole("alert");
    expect(
      screen.getByRole("link", { name: "Saisir la recette à la main" }),
    ).toHaveAttribute("href", "/recipes/new");
  });

  it("429 de quota : annonce les 10 imports utilisés et affiche le compteur", async () => {
    mocks.importPreview.mockRejectedValue(
      new ApiError(429, "x", { quota: { limit: 10, remaining: 0 } }),
    );
    const user = userEvent.setup();
    render(<RecipeImport />);
    await analyse(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Tu as utilisé tes 10 imports du jour.",
    );
    expect(
      screen.getAllByText(/Tu as utilisé tes 10 imports du jour\./),
    ).toHaveLength(2);
    expect(
      screen.getByRole("link", { name: "Saisir la recette à la main" }),
    ).toBeInTheDocument();
  });

  it("401 : propose de se reconnecter", async () => {
    mocks.importPreview.mockRejectedValue(new ApiError(401, "x"));
    const user = userEvent.setup();
    render(<RecipeImport />);
    await analyse(user);
    await screen.findByRole("alert");
    expect(
      screen.getByRole("link", { name: "Se reconnecter" }),
    ).toHaveAttribute("href", "/login");
  });

  it("503 : on peut réessayer avec le même bouton", async () => {
    mocks.importPreview
      .mockRejectedValueOnce(new ApiError(503, "x"))
      .mockResolvedValueOnce(preview());
    const user = userEvent.setup();
    render(<RecipeImport />);
    await analyse(user);
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Analyser" }));
    expect(
      await screen.findByRole("heading", { name: REVIEW_HEADING }),
    ).toBeInTheDocument();
    expect(mocks.importPreview).toHaveBeenCalledTimes(2);
  });

  it.each([[""], ["   "], ["pas une adresse"], ["javascript:alert(1)"]])(
    "adresse %j : refus local, sans appel ni import décompté",
    async (value) => {
      const user = userEvent.setup();
      render(<RecipeImport />);
      if (value)
        await user.type(screen.getByLabelText(/^Adresse de la recette/), value);
      await user.click(screen.getByRole("button", { name: "Analyser" }));
      expect(await screen.findByRole("alert")).toBeInTheDocument();
      expect(mocks.importPreview).not.toHaveBeenCalled();
    },
  );
});

describe("Importer une recette : relecture et enregistrement", () => {
  it("modifie un champ, retire une ligne et une étape, ajoute une étape, puis envoie la charge utile", async () => {
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);

    const title = screen.getByLabelText(/^Titre/);
    await user.clear(title);
    await user.type(title, "Tarte maison");
    await user.clear(screen.getByLabelText("Quantité pour Pommes"));
    await user.type(screen.getByLabelText("Quantité pour Pommes"), "4");
    await user.selectOptions(screen.getByLabelText("Unité pour Pommes"), "KG");
    await user.clear(screen.getByLabelText("Nom (ligne 2)"));
    await user.type(screen.getByLabelText("Nom (ligne 2)"), "Pommes reinettes");

    await user.click(
      screen.getByRole("button", { name: "Retirer l'ingrédient Farine" }),
    );
    expect(screen.queryByText("Farine")).not.toBeInTheDocument();
    expect(screen.getByText(/Ingrédients \(1\)/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retirer l'étape 1" }));
    expect(screen.getByLabelText("Étape 1")).toHaveValue("Cuire.");
    expect(screen.queryByLabelText("Étape 2")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Ajouter une étape" }));
    const added = screen.getByLabelText("Étape 2");
    expect(added).toHaveFocus();
    await user.type(added, "Laisser refroidir.");

    await save(user);

    await waitFor(() => expect(mocks.importConfirm).toHaveBeenCalledTimes(1));
    expect(mocks.importConfirm).toHaveBeenCalledWith({
      title: "Tarte maison",
      description: "Une tarte simple.",
      servings: 6,
      prepTimeMin: 20,
      cookTimeMin: 45,
      sourceUrl: URL_TYPED,
      ingredients: [{ name: "Pommes reinettes", quantity: 4, unit: "KG" }],
      steps: [
        { stepOrder: 1, instruction: "Cuire." },
        { stepOrder: 2, instruction: "Laisser refroidir." },
      ],
    });
  });

  it("envoie ingredientId seul pour une ligne du catalogue et omet les champs vides", async () => {
    mocks.importPreview.mockResolvedValue(
      preview({
        description: undefined,
        servings: undefined,
        prepTimeMin: undefined,
        cookTimeMin: undefined,
        steps: [],
      }),
    );
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await save(user);
    await waitFor(() => expect(mocks.importConfirm).toHaveBeenCalledTimes(1));
    expect(mocks.importConfirm).toHaveBeenCalledWith({
      title: "Tarte aux pommes",
      sourceUrl: URL_TYPED,
      ingredients: [
        { ingredientId: ID, quantity: 200, unit: "G" },
        { name: "Pommes", quantity: 3, unit: "PIECE" },
      ],
    });
  });

  it("bloque l'envoi quand des quantités manquent, nomme le nombre et place le focus sur la première", async () => {
    const base = draft();
    mocks.importPreview.mockResolvedValue(
      preview({
        ingredients: [
          { ...base.ingredients[0], quantity: null },
          base.ingredients[1],
          { ...base.ingredients[1], name: "Sucre", quantity: null },
        ],
      }),
    );
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);

    const first = screen.getByLabelText("Quantité pour Farine");
    expect(first).toHaveAttribute("aria-invalid", "true");
    expect(first).toHaveAccessibleDescription(/Quantité à compléter/);
    expect(screen.getByLabelText("Quantité pour Pommes")).not.toHaveAttribute(
      "aria-invalid",
    );

    await save(user);

    expect(mocks.importConfirm).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "2 lignes d'ingrédients sont à compléter",
    );
    expect(first).toHaveFocus();

    // Le 0 est refusé comme le vide, puis tout est complété.
    await user.type(first, "0");
    await save(user);
    expect(mocks.importConfirm).not.toHaveBeenCalled();
    await user.clear(first);
    await user.type(first, "150");
    await user.type(screen.getByLabelText("Quantité pour Sucre"), "50");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await save(user);
    await waitFor(() => expect(mocks.importConfirm).toHaveBeenCalledTimes(1));
  });

  it("refuse un titre vide et y place le focus", async () => {
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    const title = screen.getByLabelText(/^Titre/);
    await user.clear(title);
    await save(user);
    expect(mocks.importConfirm).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Le titre est obligatoire.",
    );
    expect(title).toHaveFocus();
    expect(title).toHaveAttribute("aria-invalid", "true");
  });

  it("refuse une recette sans ingrédient et propose la saisie à la main", async () => {
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await user.click(
      screen.getByRole("button", { name: "Retirer l'ingrédient Farine" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Retirer l'ingrédient Pommes" }),
    );
    expect(
      screen.getByRole("link", { name: "saisis la recette à la main" }),
    ).toHaveAttribute("href", "/recipes/new");
    await save(user);
    expect(mocks.importConfirm).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "au moins un ingrédient",
    );
  });

  it("désactive Enregistrer dès le premier clic : un double clic n'envoie qu'une requête", async () => {
    mocks.importConfirm.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await user.dblClick(screen.getByRole("button", { name: "Enregistrer" }));
    expect(mocks.importConfirm).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: /Enregistrement…/ }),
    ).toBeDisabled();
    expect(
      screen.getByText("Enregistrement de la recette en cours…"),
    ).toBeInTheDocument();
  });

  it("affiche un message d'attente après 6 s d'enregistrement", async () => {
    vi.useFakeTimers();
    mocks.importConfirm.mockReturnValue(new Promise(() => {}));
    render(<RecipeImport />);
    fireEvent.change(screen.getByLabelText(/^Adresse de la recette/), {
      target: { value: URL_TYPED },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Analyser" }));
    });
    expect(
      screen.getByRole("heading", { name: REVIEW_HEADING }),
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    });
    expect(
      screen.queryByText(/Le serveur met du temps/),
    ).not.toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(6100);
    });
    expect(
      screen.getByText(/Le serveur met du temps à répondre/),
    ).toBeInTheDocument();
    expect(mocks.importConfirm).toHaveBeenCalledTimes(1);
  });

  it("refuse avant l'envoi un corps de plus de 64 Ko", async () => {
    mocks.importPreview.mockResolvedValue(
      preview({
        steps: Array.from({ length: 40 }, (_, i) => ({
          stepOrder: i + 1,
          instruction: "é".repeat(1000),
        })),
      }),
    );
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await save(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /trop volumineuse/,
    );
    expect(mocks.importConfirm).not.toHaveBeenCalled();
  });

  it("succès : annonce la recette et les ingrédients créés, avec un lien vers la recette", async () => {
    mocks.importConfirm.mockResolvedValue(
      saved({
        id: "r42",
        createdIngredients: [
          { id: "n1", name: "Pommes" },
          { id: "n2", name: "Cannelle" },
        ],
      }),
    );
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await save(user);

    const heading = await screen.findByRole("heading", {
      name: "Recette enregistrée",
    });
    expect(heading).toHaveFocus();
    const status = screen
      .getAllByRole("status")
      .find((el) => el.textContent?.includes("a été créée"));
    expect(status).toHaveTextContent(
      "La recette « Tarte aux pommes » a été créée.",
    );
    expect(status).toHaveTextContent(
      "2 ingrédients ont été ajoutés à ton catalogue",
    );
    expect(within(status as HTMLElement).getAllByRole("listitem")).toHaveLength(
      2,
    );
    expect(
      screen.getByRole("link", { name: "Ouvrir la recette" }),
    ).toHaveAttribute("href", "/recipes/r42");
    expect(
      screen.queryByRole("button", { name: "Enregistrer" }),
    ).not.toBeInTheDocument();
  });

  it("succès sans ingrédient créé : le dit", async () => {
    mocks.importConfirm.mockResolvedValue(saved({ createdIngredients: [] }));
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await save(user);
    expect(
      await screen.findByText(/Aucun ingrédient créé : tous existaient déjà/),
    ).toBeInTheDocument();
  });

  it("permet d'importer une autre recette sans recharger la page", async () => {
    mocks.importPreview
      .mockResolvedValueOnce(preview())
      .mockResolvedValueOnce(preview({ title: "Gratin" }));
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await save(user);
    await user.click(
      await screen.findByRole("button", { name: "Importer une autre recette" }),
    );

    const field = screen.getByLabelText(/^Adresse de la recette/);
    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
    await user.type(field, "https://exemple.fr/gratin");
    await user.click(screen.getByRole("button", { name: "Analyser" }));
    await screen.findByRole("heading", { name: REVIEW_HEADING });
    expect(screen.getByLabelText(/^Titre/)).toHaveValue("Gratin");
    expect(mocks.importPreview).toHaveBeenLastCalledWith(
      "https://exemple.fr/gratin",
    );
  });

  it("revenir à l'adresse demande confirmation, puis garde l'adresse saisie", async () => {
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await user.click(
      screen.getByRole("button", { name: "Revenir à l'adresse" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/ne seront pas enregistrées/);
    await user.click(within(dialog).getByRole("button", { name: "Annuler" }));
    expect(
      screen.getByRole("heading", { name: REVIEW_HEADING }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Revenir à l'adresse" }),
    );
    await user.click(screen.getByRole("button", { name: "Abandonner" }));
    expect(screen.getByLabelText(/^Adresse de la recette/)).toHaveValue(
      URL_TYPED,
    );
  });
});

describe("Importer une recette : erreurs de la confirmation", () => {
  it.each([
    [new ApiError(404, "x"), /ingrédient de ton catalogue est introuvable/],
    [new ApiError(409, "x"), /vient d'être créé par une autre demande/],
    [new ApiError(413, "x"), /trop volumineuse/],
    [
      new ApiError(502, "x"),
      /Le serveur n'a pas répondu à temps\. La recette a peut-être été enregistrée/,
    ],
    [
      new ApiError(504, "x"),
      /Le serveur n'a pas répondu à temps\. La recette a peut-être été enregistrée/,
    ],
    [new ApiError(429, "x"), /Trop de demandes en peu de temps/],
    [new ApiError(503, "x"), /service est occupé, réessaie dans un instant/],
    [new ApiError(500, "x"), /pendant l'enregistrement/],
    [new ApiError(401, "x"), /session a expiré/],
    [new TypeError("Failed to fetch"), /a peut-être été enregistrée/],
  ])(
    "%s : alerte, focus dessus, modifications conservées, nouvel essai possible",
    async (error, message) => {
      mocks.importConfirm.mockRejectedValueOnce(error);
      const user = userEvent.setup();
      render(<RecipeImport />);
      await openReview(user);

      const title = screen.getByLabelText(/^Titre/);
      await user.clear(title);
      await user.type(title, "Ma version");
      await user.click(
        screen.getByRole("button", { name: "Retirer l'étape 1" }),
      );
      await save(user);

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(message);
      expect(alert).toHaveFocus();
      expect(screen.getByLabelText(/^Titre/)).toHaveValue("Ma version");
      expect(screen.getByLabelText("Étape 1")).toHaveValue("Cuire.");
      expect(screen.getByRole("button", { name: "Enregistrer" })).toBeEnabled();

      await save(user);
      await waitFor(() => expect(mocks.importConfirm).toHaveBeenCalledTimes(2));
    },
  );

  it("400 de validation : affiche les messages du serveur sous le formulaire", async () => {
    mocks.importConfirm.mockRejectedValue(
      new ApiError(400, "a, b", {
        messages: [
          "Le nombre de portions doit être un entier",
          "La quantité ne peut pas dépasser 1000000",
        ],
      }),
    );
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await save(user);
    const alert = await screen.findByRole("alert");
    expect(
      within(alert)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Le nombre de portions doit être un entier",
      "La quantité ne peut pas dépasser 1000000",
    ]);
    expect(screen.getByLabelText(/^Titre/)).toHaveValue("Tarte aux pommes");
  });

  it("404 : l'alerte explique comment relancer l'analyse", async () => {
    mocks.importConfirm.mockRejectedValue(new ApiError(404, "x"));
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    await save(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Reviens à l'adresse et relance l'analyse/,
    );
    expect(
      screen.getByRole("button", { name: "Revenir à l'adresse" }),
    ).toBeEnabled();
  });
});

describe("Importer une recette : bornes numériques", () => {
  it.each([
    ["Portions", "501", /Portions : indique un nombre entier de 1 à 500/],
    ["Portions", "0", /Portions : indique/],
    ["Préparation (min)", "43201", /Préparation : indique/],
    ["Cuisson (min)", "-1", /Cuisson : indique/],
  ])(
    "%s = %s : envoi bloqué, champ nommé, focus dessus",
    async (label, value, message) => {
      const user = userEvent.setup();
      render(<RecipeImport />);
      await openReview(user);
      const field = screen.getByLabelText(label);
      await user.clear(field);
      await user.type(field, value);
      await save(user);

      expect(mocks.importConfirm).not.toHaveBeenCalled();
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(field).toHaveFocus();
      expect(field).toHaveAttribute("aria-invalid", "true");
      expect(field).toHaveAccessibleDescription(message);
    },
  );

  it("accepte les limites et envoie les valeurs", async () => {
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    for (const [label, value] of [
      ["Portions", "500"],
      ["Préparation (min)", "43200"],
      ["Cuisson (min)", "0"],
    ]) {
      const field = screen.getByLabelText(label);
      await user.clear(field);
      await user.type(field, value);
    }
    await save(user);
    await waitFor(() => expect(mocks.importConfirm).toHaveBeenCalledTimes(1));
    expect(mocks.importConfirm.mock.calls[0][0]).toMatchObject({
      servings: 500,
      prepTimeMin: 43200,
      cookTimeMin: 0,
    });
  });

  it("quantité au-delà de 1 000 000 : bloquée, ligne signalée, focus dessus", async () => {
    const user = userEvent.setup();
    render(<RecipeImport />);
    await openReview(user);
    const quantity = screen.getByLabelText("Quantité pour Farine");
    await user.clear(quantity);
    await user.type(quantity, "1000001");
    await save(user);
    expect(mocks.importConfirm).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "1 quantité dépasse 1 000 000",
    );
    expect(quantity).toHaveFocus();
    expect(quantity).toHaveAccessibleDescription(/1 000 000 au plus/);

    await user.clear(quantity);
    await user.type(quantity, "1000000");
    await save(user);
    await waitFor(() => expect(mocks.importConfirm).toHaveBeenCalledTimes(1));
  });
});

describe("Importer une recette : texte venu de la page", () => {
  it("affiche balises, entités et esperluette comme du texte, sans rien interpréter", async () => {
    mocks.importPreview.mockResolvedValue(
      preview(
        {
          title: "<script>alert(1)</script>Tarte & <b>crème</b>",
          description: "<img src=x onerror=alert(1)>",
          steps: [{ stepOrder: 1, instruction: "<b>Mélanger</b> &amp; cuire" }],
        },
        { warnings: ["<i>Vérifie</i>"] },
      ),
    );
    const user = userEvent.setup();
    const { container } = render(<RecipeImport />);
    await openReview(user);

    expect(screen.getByLabelText(/^Titre/)).toHaveValue(
      "<script>alert(1)</script>Tarte & <b>crème</b>",
    );
    expect(screen.getByLabelText("Description")).toHaveValue(
      "<img src=x onerror=alert(1)>",
    );
    expect(screen.getByLabelText("Étape 1")).toHaveValue(
      "<b>Mélanger</b> &amp; cuire",
    );
    expect(screen.getByText("<i>Vérifie</i>")).toBeInTheDocument();
    expect(container.querySelector("script, img, b, i")).toBeNull();
  });

  it("affiche le texte du serveur tel quel à l'enregistrement, sans le décoder", async () => {
    // Limite connue : l'API remplace « & » par « &amp; » à l'enregistrement.
    // L'écran n'invente aucun décodage : il montre ce que le serveur renvoie.
    mocks.importConfirm.mockResolvedValue(
      saved({
        title: "Mac &amp; Cheese <b>",
        createdIngredients: [{ id: "n1", name: "Sel &amp; poivre" }],
      }),
    );
    const user = userEvent.setup();
    const { container } = render(<RecipeImport />);
    await openReview(user);
    await save(user);
    await screen.findByRole("heading", { name: "Recette enregistrée" });
    expect(screen.getByText(/Mac &amp; Cheese <b>/)).toBeInTheDocument();
    expect(screen.getByText("Sel &amp; poivre")).toBeInTheDocument();
    expect(container.querySelector("b")).toBeNull();
  });
});
