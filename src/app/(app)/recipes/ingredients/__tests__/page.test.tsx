import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import IngredientsPage from "../page";
import { ApiError } from "@/lib/api";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    ingredients: {
      ...original.ingredients,
      list: mocks.list,
      create: mocks.create,
      update: mocks.update,
      remove: mocks.remove,
    },
  };
});

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

const text = (length: number) => "a".repeat(length);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.list.mockResolvedValue([]);
});

describe("Catalogue d'ingrédients : longueur du nom (#111)", () => {
  it("limite le nom à 120 caractères et tronque un texte collé", async () => {
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const name = await screen.findByLabelText("Nom de l'ingrédient");
    expect(name).toHaveAttribute("maxlength", "120");
    await user.click(name);
    await user.paste(text(300));
    expect(name).toHaveValue(text(120));
    await user.keyboard("b");
    expect(name).toHaveValue(text(120));
  });

  it("envoie un nom d'exactement 120 caractères", async () => {
    mocks.create.mockResolvedValue({
      id: "i1",
      name: text(120),
      defaultUnit: "G",
    });
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const name = await screen.findByLabelText("Nom de l'ingrédient");
    await user.click(name);
    await user.paste(text(120));
    await user.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0][0].name).toHaveLength(120);
  });

  it("affiche le refus « trop long » du serveur dans l'alerte", async () => {
    mocks.create.mockRejectedValue(
      new ApiError(400, "Le nom ne peut pas dépasser 120 caractères"),
    );
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await user.type(await screen.findByLabelText("Nom de l'ingrédient"), "Sel");
    await user.click(screen.getByRole("button", { name: "Ajouter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Le nom ne peut pas dépasser 120 caractères",
    );
  });
});

describe("Catalogue d'ingrédients : renommer un ingrédient (#113)", () => {
  const carotte = { id: "i1", name: "Carrote", defaultUnit: "G" };
  const farine = { id: "i2", name: "Farine", defaultUnit: "G" };
  const sel = { id: "i3", name: "Sel", defaultUnit: "G" };

  async function openRename(
    user: ReturnType<typeof userEvent.setup>,
    name: string,
  ) {
    await user.click(
      await screen.findByRole("button", { name: `Renommer ${name}` }),
    );
    return screen.findByLabelText(`Nouveau nom de ${name}`);
  }

  function rowNames() {
    return screen
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.querySelector("td")?.textContent);
  }

  beforeEach(() => {
    mocks.list.mockResolvedValue([carotte, farine, sel]);
  });

  it("ouvre un champ prérempli qui prend le focus", async () => {
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await openRename(user, "Carrote");
    expect(field).toHaveValue("Carrote");
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute("maxlength", "120");
  });

  it("renomme, garde le tri alphabétique et annonce le résultat", async () => {
    mocks.update.mockResolvedValue({ ...carotte, name: "Zeste" });
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await openRename(user, "Carrote");
    await user.clear(field);
    await user.type(field, "Zeste");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith("i1", { name: "Zeste" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "« Zeste » renommé.",
    );
    expect(rowNames()).toEqual(["Farine", "Sel", "Zeste"]);
    expect(screen.queryByLabelText(/Nouveau nom/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Renommer Zeste" }),
    ).toHaveFocus();
  });

  it("valide avec Entrée", async () => {
    mocks.update.mockResolvedValue({ ...carotte, name: "Carotte" });
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await openRename(user, "Carrote");
    await user.clear(field);
    await user.type(field, "Carotte{Enter}");
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith("i1", { name: "Carotte" }),
    );
    expect(await screen.findByText("Carotte")).toBeInTheDocument();
  });

  it("n'envoie qu'un seul appel pendant l'attente", async () => {
    let resolve: (value: unknown) => void = () => {};
    mocks.update.mockReturnValue(new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await openRename(user, "Carrote");
    await user.type(field, "x{Enter}{Enter}");
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "Enregistrement…" }),
    ).toBeDisabled();
    resolve({ ...carotte, name: "Carrotex" });
    await waitFor(() =>
      expect(screen.queryByLabelText(/Nouveau nom/)).not.toBeInTheDocument(),
    );
  });

  it("annule avec Échap sans appeler l'API et rend le focus au bouton", async () => {
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await openRename(user, "Carrote");
    await user.type(field, "zzz");
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText(/Nouveau nom/)).not.toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(screen.getByText("Carrote")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Renommer Carrote" }),
    ).toHaveFocus();
  });

  it("annule avec le bouton Annuler", async () => {
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await openRename(user, "Carrote");
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.queryByLabelText(/Nouveau nom/)).not.toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Renommer Carrote" }),
    ).toHaveFocus();
  });

  it("referme sans appel quand le nom est inchangé", async () => {
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await openRename(user, "Carrote");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(mocks.update).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/Nouveau nom/)).not.toBeInTheDocument();
  });

  it("refuse un nom vide sans appel et garde l'édition ouverte", async () => {
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await openRename(user, "Carrote");
    await user.clear(field);
    await user.type(field, "   {Enter}");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Le nom est requis.",
    );
    expect(field).toHaveFocus();
  });

  it("affiche le 409 et conserve la saisie", async () => {
    mocks.update.mockRejectedValue(
      new ApiError(409, "Cet ingrédient existe déjà"),
    );
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await openRename(user, "Carrote");
    await user.clear(field);
    await user.type(field, "Farine");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Cet ingrédient existe déjà",
    );
    expect(field).toHaveValue("Farine");
    expect(field).toHaveAttribute("aria-invalid", "true");
    // L'erreur s'affiche sous le champ, dans la ligne en édition.
    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("id", "rename-error");
    expect(field.closest("tr")).toContainElement(alert);
    expect(field).toHaveAccessibleDescription(/Cet ingrédient existe déjà/);
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.getByRole("button", { name: "Annuler" })).toBeEnabled();
  });

  it("affiche le 400 du serveur", async () => {
    mocks.update.mockRejectedValue(
      new ApiError(400, "Le nom ne peut pas dépasser 120 caractères"),
    );
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await openRename(user, "Carrote");
    await user.type(screen.getByLabelText(/Nouveau nom/), "x{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Le nom ne peut pas dépasser 120 caractères",
    );
    const field = screen.getByLabelText(/Nouveau nom/);
    expect(field).toHaveValue("Carrotex");
  });

  it("ferme l'édition et recharge la liste après un 404", async () => {
    mocks.update.mockRejectedValue(new ApiError(404, "Ingrédient introuvable"));
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await openRename(user, "Carrote");
    mocks.list.mockResolvedValue([farine, sel]);
    await user.type(screen.getByLabelText(/Nouveau nom/), "x{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ingrédient introuvable",
    );
    expect(screen.queryByLabelText(/Nouveau nom/)).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(rowNames()).toEqual(["Farine", "Sel"]));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Ingrédient introuvable",
    );
  });

  it("renomme un ingrédient en ne changeant que la casse", async () => {
    mocks.list.mockResolvedValue([{ ...farine, name: "farine" }, sel]);
    mocks.update.mockResolvedValue(farine);
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await openRename(user, "farine");
    await user.clear(field);
    await user.type(field, "Farine{Enter}");
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith("i2", { name: "Farine" }),
    );
    await waitFor(() => expect(rowNames()).toEqual(["Farine", "Sel"]));
  });

  it("garde l'erreur de renommage quand une autre action réussit, et inversement", async () => {
    mocks.update.mockImplementation((id: string, data: { name?: string }) =>
      data.name
        ? Promise.reject(new ApiError(409, "Cet ingrédient existe déjà"))
        : Promise.resolve({ ...farine, id, defaultUnit: "KG" }),
    );
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await openRename(user, "Carrote");
    await user.type(field, "x{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Cet ingrédient existe déjà",
    );

    await user.selectOptions(screen.getByLabelText("Unité de Farine"), "kg");
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith("i2", { defaultUnit: "KG" }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Cet ingrédient existe déjà",
    );
    expect(field).toHaveAttribute("aria-invalid", "true");
  });

  it("n'efface pas une erreur de la page en ouvrant un renommage", async () => {
    mocks.update.mockRejectedValue(new ApiError(400, "Unité refusée"));
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await user.selectOptions(
      await screen.findByLabelText("Unité de Farine"),
      "kg",
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Unité refusée");
    const field = await openRename(user, "Sel");
    expect(screen.getByRole("alert")).toHaveTextContent("Unité refusée");
    expect(field).toHaveAttribute("aria-invalid", "false");
  });

  it("désactive « Renommer » pendant l'enregistrement de l'unité de la même ligne", async () => {
    let resolve: (value: unknown) => void = () => {};
    mocks.update.mockReturnValue(new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await user.selectOptions(
      await screen.findByLabelText("Unité de Farine"),
      "kg",
    );
    expect(
      screen.getByRole("button", { name: "Renommer Farine" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Renommer Sel" })).toBeEnabled();
    resolve({ ...farine, defaultUnit: "KG" });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Renommer Farine" }),
      ).toBeEnabled(),
    );
  });

  it("limite la saisie à 120 caractères", async () => {
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await openRename(user, "Carrote");
    await user.clear(field);
    await user.paste(text(300));
    expect(field).toHaveValue(text(120));
    expect(screen.getByText(/120 \/ 120 caractères/)).toBeInTheDocument();
  });

  it("n'ouvre qu'une seule édition à la fois", async () => {
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await openRename(user, "Carrote");
    await user.click(screen.getByRole("button", { name: "Renommer Sel" }));
    expect(screen.getAllByLabelText(/Nouveau nom/)).toHaveLength(1);
    expect(screen.getByLabelText("Nouveau nom de Sel")).toHaveValue("Sel");
    expect(screen.getByLabelText("Nouveau nom de Sel")).toHaveFocus();
  });
});

describe("Catalogue d'ingrédients : changement d'unité refusé (#116)", () => {
  const carotte = { id: "i1", name: "Carotte", defaultUnit: "G" };
  const REFUSALS = [
    [
      409,
      "Une autre opération est en cours sur cet élément, réessaie dans un instant",
    ],
    [429, "Trop d'opérations de stock sont en cours, réessaie dans un instant"],
    [503, "Le serveur est occupé, réessaie dans un instant"],
  ] as const;

  beforeEach(() => {
    mocks.list.mockResolvedValue([carotte]);
  });

  async function changeUnit(user: ReturnType<typeof userEvent.setup>) {
    render(<IngredientsPage />);
    const select = await screen.findByLabelText("Unité de Carotte");
    await user.selectOptions(select, "KG");
    return select;
  }

  it.each(REFUSALS)(
    "affiche le message du serveur pour un refus %i, garde l'ancienne unité et bloque le sélecteur",
    async (status, message) => {
      mocks.update.mockRejectedValue(new ApiError(status, message));
      const user = userEvent.setup();
      const select = await changeUnit(user);
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(select).toHaveValue("G");
      expect(select).toBeDisabled();
    },
  );

  it("libère le sélecteur après le délai", async () => {
    mocks.update.mockRejectedValue(new ApiError(503, "x, réessaie"));
    const user = userEvent.setup();
    const select = await changeUnit(user);
    await screen.findByRole("alert");
    await waitFor(() => expect(select).toBeEnabled(), { timeout: 3000 });
  });

  it("affiche le texte fixe pour le 429 du limiteur global", async () => {
    mocks.update.mockRejectedValue(
      new ApiError(429, "ThrottlerException: Too Many Requests"),
    );
    const user = userEvent.setup();
    await changeUnit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Trop de demandes en peu de temps : réessaie dans une minute",
    );
  });
});

describe("Catalogue d'ingrédients : ingrédient d'un autre utilisateur, 403 (#117)", () => {
  const carotte = { id: "i1", name: "Carotte", defaultUnit: "G" };
  const farine = { id: "i2", name: "Farine", defaultUnit: "G" };
  const sel = { id: "i3", name: "Sel", defaultUnit: "G" };
  const FORBIDDEN = () =>
    new ApiError(403, "Tu n'as pas accès à cette ressource");
  const NEUTRAL = "Cet ingrédient n'est plus disponible dans ton catalogue.";

  function rowNames() {
    return screen
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.querySelector("td")?.textContent);
  }

  // Le catalogue rechargé ne contient plus l'ingrédient concerné.
  async function expectReloaded(names: string[]) {
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(rowNames()).toEqual(names));
  }

  beforeEach(() => {
    mocks.list.mockResolvedValue([carotte, farine, sel]);
  });

  it("renommage : ferme l'édition, recharge la liste et affiche le message neutre", async () => {
    mocks.update.mockRejectedValue(FORBIDDEN());
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await user.click(
      await screen.findByRole("button", { name: "Renommer Carotte" }),
    );
    mocks.list.mockResolvedValue([farine, sel]);
    await user.type(screen.getByLabelText(/Nouveau nom/), "x{Enter}");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(NEUTRAL);
    expect(alert).not.toHaveTextContent(/accès/);
    expect(screen.queryByLabelText(/Nouveau nom/)).not.toBeInTheDocument();
    await expectReloaded(["Farine", "Sel"]);
    expect(screen.getByRole("alert")).toHaveTextContent(NEUTRAL);
  });

  it("unité : garde la page, recharge la liste et affiche le message neutre", async () => {
    mocks.update.mockRejectedValue(FORBIDDEN());
    const user = userEvent.setup();
    render(<IngredientsPage />);
    mocks.list.mockResolvedValue([farine, sel]);
    await user.selectOptions(
      await screen.findByLabelText("Unité de Carotte"),
      "KG",
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(NEUTRAL);
    await expectReloaded(["Farine", "Sel"]);
    expect(screen.getByRole("alert")).toHaveTextContent(NEUTRAL);
  });

  it("unité : un 404 recharge aussi la liste, avec le message du serveur", async () => {
    mocks.update.mockRejectedValue(new ApiError(404, "Ingrédient introuvable"));
    const user = userEvent.setup();
    render(<IngredientsPage />);
    mocks.list.mockResolvedValue([farine, sel]);
    await user.selectOptions(
      await screen.findByLabelText("Unité de Carotte"),
      "KG",
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ingrédient introuvable",
    );
    await expectReloaded(["Farine", "Sel"]);
  });

  it("unité : un renommage ouvert sur une autre ligne reste ouvert", async () => {
    mocks.update.mockRejectedValue(FORBIDDEN());
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await user.click(
      await screen.findByRole("button", { name: "Renommer Sel" }),
    );
    const field = screen.getByLabelText("Nouveau nom de Sel");
    await user.type(field, "x");
    mocks.list.mockResolvedValue([farine, sel]);
    await user.selectOptions(screen.getByLabelText("Unité de Carotte"), "KG");
    expect(await screen.findByText(NEUTRAL)).toBeInTheDocument();
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Renommer Carotte" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Nouveau nom de Sel")).toHaveValue("Selx");
  });

  it("équivalence : recharge la liste et affiche le message neutre", async () => {
    mocks.update.mockRejectedValue(FORBIDDEN());
    const user = userEvent.setup();
    render(<IngredientsPage />);
    const field = await screen.findByLabelText(
      /Poids d'une c\. à soupe de Carotte/,
    );
    mocks.list.mockResolvedValue([farine, sel]);
    await user.type(field, "12");
    await user.tab();
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith("i1", {
        gramsPerTablespoon: 12,
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(NEUTRAL);
    await expectReloaded(["Farine", "Sel"]);
  });

  it("suppression : recharge la liste et affiche le message neutre", async () => {
    mocks.remove.mockRejectedValue(FORBIDDEN());
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await user.click(
      await screen.findByRole("button", {
        name: "Retirer Carotte du catalogue",
      }),
    );
    mocks.list.mockResolvedValue([farine, sel]);
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Retirer",
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(NEUTRAL);
    expect(screen.getByRole("alert")).not.toHaveTextContent(
      "Impossible de supprimer",
    );
    await expectReloaded(["Farine", "Sel"]);
  });

  it("suppression : un 404 retire la ligne et recharge, sans message d'erreur", async () => {
    mocks.remove.mockRejectedValue(new ApiError(404, "Ingrédient introuvable"));
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await user.click(
      await screen.findByRole("button", {
        name: "Retirer Carotte du catalogue",
      }),
    );
    mocks.list.mockResolvedValue([farine, sel]);
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Retirer",
      }),
    );
    await expectReloaded(["Farine", "Sel"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("suppression : un autre échec garde le message générique, sans recharger", async () => {
    mocks.remove.mockRejectedValue(new ApiError(500, "Erreur"));
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await user.click(
      await screen.findByRole("button", {
        name: "Retirer Carotte du catalogue",
      }),
    );
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Retirer",
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Impossible de supprimer cet ingrédient.",
    );
    expect(mocks.list).toHaveBeenCalledTimes(1);
  });
});

describe("Catalogue d'ingrédients : cibles tactiles de 44 px (#120)", () => {
  it("donne min-h-11 au lien de retour et aux champs d'ajout", async () => {
    render(<IngredientsPage />);
    expect(await screen.findByRole("link", { name: /Recettes/ })).toHaveClass(
      "min-h-11",
    );
    expect(screen.getByLabelText("Nom de l'ingrédient")).toHaveClass(
      "min-h-11",
    );
    expect(screen.getByLabelText("Unité par défaut")).toHaveClass("min-h-11");
    expect(screen.getByLabelText(/^Poids d'une c\. à soupe/)).toHaveClass(
      "min-h-11",
    );
  });

  it("donne min-h-11 aux champs et aux boutons de chaque ligne", async () => {
    mocks.list.mockResolvedValue([
      { id: "i1", name: "Carotte", defaultUnit: "G" },
    ]);
    render(<IngredientsPage />);
    expect(await screen.findByLabelText("Unité de Carotte")).toHaveClass(
      "min-h-11",
    );
    expect(
      screen.getByLabelText(/^Poids d'une c\. à soupe de Carotte/),
    ).toHaveClass("min-h-11");
    for (const name of ["Renommer Carotte", "Retirer Carotte du catalogue"]) {
      expect(screen.getByRole("button", { name })).toHaveClass(
        "min-h-11",
        "min-w-11",
      );
    }
  });

  it("donne min-h-11 au champ de renommage", async () => {
    mocks.list.mockResolvedValue([
      { id: "i1", name: "Carotte", defaultUnit: "G" },
    ]);
    const user = userEvent.setup();
    render(<IngredientsPage />);
    await user.click(
      await screen.findByRole("button", { name: "Renommer Carotte" }),
    );
    expect(await screen.findByLabelText("Nouveau nom de Carotte")).toHaveClass(
      "min-h-11",
    );
  });
});
